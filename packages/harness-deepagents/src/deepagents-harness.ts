import { posix } from 'node:path';
import {
  commonTool,
  HarnessCapabilityUnsupportedError,
  harnessV1DiagnosticFromBridgeFrame,
  type HarnessV1,
  type HarnessV1BuiltinTool,
  type HarnessV1BuiltinToolFiltering,
  type HarnessV1ContinueTurnState,
  type HarnessV1CredentialForwarding,
  type HarnessV1MintBridgeTokenCallback,
  type HarnessV1PermissionMode,
  type HarnessV1PromptControl,
  type HarnessV1PortEndpoint,
  type HarnessV1ResumeSessionState,
  type HarnessV1Session,
  type HarnessV1StreamPart,
} from '@ai-sdk/harness';
import {
  applyCredentialForwarding,
  BRIDGE_AUTH_PUBLIC_KEY_ENV,
  createBridgeAuthKeyPair,
  createBridgeWebSocketConnect,
  resolveSandboxCredentialEnvironment,
  markBridgeStarting,
  createBridgeErrorHandler,
  createBridgeStartupError,
  drainBridgeProcessStream,
  extractHarnessPromptContent,
  forwardBridgeProcessStream,
  harnessSessionDataDirectoryPath,
  harnessStateDirectoryPath,
  resolveBridgeEndpoint,
  resolveBridgePort,
  resolveSandboxHomeDir,
  SandboxChannel,
  shellQuote,
  warnCredentialBrokeringUnavailable,
  warnMintBridgeTokenIgnored,
  waitForBridgeReady,
  writeSkills,
  type SandboxChannelReconnectOptions,
} from '@ai-sdk/harness/utils';
import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import {
  tool,
  type Experimental_SandboxProcess,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { WebSocket } from 'ws';
import { z } from 'zod/v4';
import {
  DEEPAGENTS_BOOTSTRAP_DIR as BOOTSTRAP_DIR,
  getDeepAgentsBootstrap,
} from './deepagents-bootstrap';
import {
  createDeepAgentsRequestTransformations,
  DEEPAGENTS_CREDENTIAL_ENVIRONMENT_VARIABLES,
  resolveDeepAgentsAuthenticationMode,
  resolveDeepAgentsEnv,
  type DeepAgentsAuthenticationMode,
} from './deepagents-auth';
import {
  outboundMessageSchema,
  type InboundMessage,
  type OutboundMessage,
} from './deepagents-bridge-protocol';
import { VERSION } from './version';

type DeepAgentsChannel = SandboxChannel<OutboundMessage, InboundMessage>;

/**
 * Value to use in User-Agent and `x-client-app` headers.
 */
const DEEPAGENTS_CLIENT_APP = `ai-sdk-harness-deepagents/${VERSION}`;

export type DeepAgentsThinkingConfig =
  | {
      readonly type: 'adaptive';
      readonly display?: 'summarized' | 'omitted';
    }
  | {
      readonly type: 'enabled';
      readonly budget_tokens: number;
      readonly display?: 'summarized' | 'omitted';
    }
  | {
      readonly type: 'disabled';
    };

// Skills source subpath, written under $HOME (out of the work dir so it can't clash with code cloned into the work dir) and also discovered from <workDir> for repo-provided skills.
const SKILLS_SOURCE_PATH = '/.agents/skills';

export type DeepAgentsHarnessSettings = {
  readonly auth?: DeepAgentsAuthenticationMode;
  /**
   * Customizes each credential value before it is forwarded into a sandbox
   * process. This does not restrict which credentials the harness adapter can
   * discover, read, or otherwise access in the host process.
   */
  readonly credentialForwarding?: HarnessV1CredentialForwarding;
  /**
   * Controls Anthropic extended thinking for the Deep Agents model. Unset
   * preserves the Deep Agents runtime default.
   */
  readonly thinking?: DeepAgentsThinkingConfig;
  /**
   * Controls how much effort Claude applies when adaptive thinking is enabled.
   * Unset uses the LangChain Anthropic client default.
   */
  readonly effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Bridge port override; defaults to `4319`. */
  readonly port?: number;
  /**
   * Override the host endpoint used to connect to the sandbox bridge. Use this
   * when the sandbox does not support exposing ports via `getPortEndpoint`.
   */
  readonly portEndpoint?: HarnessV1PortEndpoint;
  /** Maximum milliseconds to wait for the bridge to advertise its port. Defaults to 120000. */
  readonly startupTimeoutMs?: number;
  /**
   * Abort a running turn when its host disconnects and does not reconnect
   * within this many milliseconds, so the turn stops spending. A suspended
   * turn is exempt. Unset keeps the turn running until it finishes.
   */
  readonly hostDisconnectTimeoutMs?: number;
  /**
   * Configures reconnection attempts after an established bridge connection
   * drops. The reconnect window includes connection establishment and
   * backoff delays. Defaults to 30 seconds with exponential backoff from 50
   * milliseconds up to 2 seconds.
   */
  readonly reconnect?: SandboxChannelReconnectOptions;
  /**
   * WebSocket ping interval in milliseconds. Defaults to 20_000. Set to 0 to
   * disable. Two unanswered pings terminate the socket and trigger reconnect.
   */
  readonly keepAliveMs?: number;
  // TODO: Remove in the next major version.
  /**
   * @deprecated Sandbox bridge authentication now uses adapter-generated
   * Ed25519 keys. This setting is ignored and emits a warning.
   */
  readonly mintBridgeToken?: HarnessV1MintBridgeTokenCallback;
  /**
   * Maximum LangGraph super-steps per turn before it errors.
   * When omitted, the Deep Agents default applies.
   */
  readonly recursionLimit?: number;
  /**
   * MCP server definitions keyed by server name. Each definition uses the
   * underlying runtime's native MCP server configuration format.
   */
  readonly mcpServers?: Record<string, unknown>;
};

// Every model-callable DeepAgents built-in, keyed by what the bridge emits (commonName ?? nativeName); all must be listed or AI SDK throws AI_NoSuchToolError.
const DEEPAGENTS_BUILTIN_TOOLS = {
  read: commonTool('read', {
    nativeName: 'read_file',
    toolUseKind: 'readonly',
    description: 'Read file contents',
    inputSchema: z.object({ file_path: z.string() }),
  }),
  write: commonTool('write', {
    nativeName: 'write_file',
    toolUseKind: 'edit',
    description: 'Create a file',
    inputSchema: z.object({ file_path: z.string(), content: z.string() }),
  }),
  edit: commonTool('edit', {
    nativeName: 'edit_file',
    toolUseKind: 'edit',
    description: 'Perform exact string replacements in a file',
    inputSchema: z.object({
      file_path: z.string(),
      old_string: z.string(),
      new_string: z.string(),
    }),
  }),
  bash: commonTool('bash', {
    nativeName: 'execute',
    toolUseKind: 'bash',
    description: 'Run a shell command',
    inputSchema: z.object({ command: z.string() }),
  }),
  grep: commonTool('grep', {
    nativeName: 'grep',
    toolUseKind: 'readonly',
    description: 'Search file contents',
    inputSchema: z.object({ pattern: z.string() }),
  }),
  glob: commonTool('glob', {
    nativeName: 'glob',
    toolUseKind: 'readonly',
    description: 'Find files matching a glob pattern',
    inputSchema: z.object({ pattern: z.string() }),
  }),
  // No common-name equivalent — keyed by native name.
  delete: {
    ...tool({
      description: 'Delete a file or directory',
      inputSchema: z.object({ file_path: z.string() }),
    }),
    toolUseKind: 'edit',
  } as HarnessV1BuiltinTool<{ file_path: string }, any>,
  ls: tool({
    description: 'List files in a directory',
    inputSchema: z.object({ path: z.string().optional() }),
  }),
  task: tool({
    description: 'Spawn a subagent to handle a delegated task',
    inputSchema: z.object({
      description: z.string().optional(),
      subagent_type: z.string().optional(),
    }),
  }),
  write_todos: tool({
    description: 'Manage a structured todo list',
    inputSchema: z.object({ todos: z.array(z.unknown()).optional() }),
  }),
} as const satisfies Record<string, HarnessV1BuiltinTool<any, any>>;

// Live bridge coordinates returned by doDetach/doSuspendTurn so a later process can reattach.
const deepAgentsBridgeCoordsSchema = z.object({
  port: z.number(),
  privateKey: z.string(),
  lastSeenEventId: z.number(),
  sandboxId: z.string().optional(),
});
const deepAgentsResumeStateSchema = z.object({
  bridge: deepAgentsBridgeCoordsSchema.optional(),
  sandboxCredentialEnvironment: z.record(z.string(), z.string()).optional(),
});
type DeepAgentsBridgeCoords = z.infer<typeof deepAgentsBridgeCoordsSchema>;

export function createDeepAgents(
  settings: DeepAgentsHarnessSettings = {},
): HarnessV1<typeof DEEPAGENTS_BUILTIN_TOOLS> {
  warnMintBridgeTokenIgnored({
    harnessId: 'deepagents',
    mintBridgeToken: settings.mintBridgeToken,
  });
  return {
    specificationVersion: 'harness-v1',
    harnessId: 'deepagents',
    builtinTools: DEEPAGENTS_BUILTIN_TOOLS,
    // Built-in tool approvals are gated in-bridge via DeepAgents' interruptOn (HITL) middleware.
    supportsBuiltinToolApprovals: true,
    lifecycleStateSchema: deepAgentsResumeStateSchema,
    getBootstrap: getDeepAgentsBootstrap,
    doStart: async startOpts => {
      const permissionMode = startOpts.permissionMode;
      const sandbox = startOpts.sandbox;
      const workspace = sandbox.workspace;
      const sandboxId = sandbox.id;
      const lifecycleState = startOpts.continueFrom ?? startOpts.resumeFrom;
      const isResume = lifecycleState != null;
      const isContinue = startOpts.continueFrom != null;
      const resumeData =
        isResume && typeof lifecycleState?.data === 'object'
          ? (lifecycleState.data as {
              bridge?: DeepAgentsBridgeCoords;
              sandboxCredentialEnvironment?: Record<string, string>;
            })
          : undefined;
      const coords = resumeData?.bridge;
      const authenticationMode = resolveDeepAgentsAuthenticationMode({
        auth: settings.auth,
      });
      const resolvedAuthEnvironment = resolveDeepAgentsEnv({
        auth: settings.auth,
      });
      let sandboxAuthEnvironment = resolvedAuthEnvironment;
      let sandboxCredentialEnvironment: Record<string, string> | undefined;
      let credentialsBrokered = false;
      const candidateSandboxCredentialEnvironment =
        await resolveSandboxCredentialEnvironment({
          environment: resolvedAuthEnvironment,
          credentialEnvironmentVariables:
            DEEPAGENTS_CREDENTIAL_ENVIRONMENT_VARIABLES,
          credentialForwarding: settings.credentialForwarding,
          previousSandboxCredentialEnvironment:
            resumeData?.sandboxCredentialEnvironment,
        });
      const candidateSandboxAuthEnvironment = {
        ...resolvedAuthEnvironment,
        ...candidateSandboxCredentialEnvironment,
      };
      const requestTransformations = createDeepAgentsRequestTransformations({
        env: resolvedAuthEnvironment,
        sandboxEnv: candidateSandboxAuthEnvironment,
        auth: authenticationMode,
      });
      if (requestTransformations.length > 0) {
        try {
          await sandbox.addRequestTransformations({
            transformations: requestTransformations,
            abortSignal: startOpts.abortSignal,
          });
          sandboxCredentialEnvironment = candidateSandboxCredentialEnvironment;
          sandboxAuthEnvironment = candidateSandboxAuthEnvironment;
          credentialsBrokered = true;
        } catch (error) {
          if (
            !UnsupportedFunctionalityError.isInstance(error) ||
            error.functionality !== 'sandbox request transformations'
          ) {
            throw error;
          }
        }
      }
      // Harness SDK state (bootstrap, per-session runs) always lives under
      // the sandbox's own HOME, never the working directory, so it stays
      // out of a user-owned workspace.
      const homeDir = await resolveSandboxHomeDir({
        sandbox: workspace,
        abortSignal: startOpts.abortSignal,
      });
      const stateDir = harnessStateDirectoryPath({ sandboxHomeDir: homeDir });
      const bootstrapDir = posix.resolve(stateDir, BOOTSTRAP_DIR);

      const workDir = startOpts.sessionWorkDir;
      /*
       * Deep Agents discovers repository skills under the working directory.
       * Harness-provided skills use an absolute home-directory path listed
       * last, so they take precedence when names collide.
       */
      const homeSkillsRoot = `${homeDir}${SKILLS_SOURCE_PATH}`;
      const skillsPaths = [`${workDir}${SKILLS_SOURCE_PATH}`, homeSkillsRoot];
      const sessionDataDir = harnessSessionDataDirectoryPath({
        stateDirectory: stateDir,
        sessionId: startOpts.sessionId,
      });
      const bridgeStateDir = `${sessionDataDir}/bridge`;
      const timeoutMs = settings.startupTimeoutMs ?? 120_000;

      const report = startOpts.observability?.report;
      const onDiagnostic = report
        ? (frame: Parameters<typeof harnessV1DiagnosticFromBridgeFrame>[0]) =>
            report(
              harnessV1DiagnosticFromBridgeFrame(frame, {
                sessionId: startOpts.sessionId,
                timestamp: Date.now(),
              }),
            )
        : undefined;
      const onBridgeError = createBridgeErrorHandler({
        harnessId: 'deepagents',
        sessionId: startOpts.sessionId,
      });

      // Attach to the still-running bridge (continueFrom replays past the cursor); on failure fall through to a fresh spawn.
      if (coords) {
        try {
          const attachEndpoint = await resolveBridgeEndpoint({
            sandbox,
            port: coords.port,
            portEndpointOverride: settings.portEndpoint,
            abortSignal: startOpts.abortSignal,
          });
          const attachChannel: DeepAgentsChannel = new SandboxChannel({
            connect: createBridgeWebSocketConnect({
              endpoint: attachEndpoint,
              privateKey: coords.privateKey,
              webSocketConstructor: WebSocket,
            }),
            outboundSchema: outboundMessageSchema,
            initialLastSeenEventId: coords.lastSeenEventId,
            onDiagnostic,
            onBridgeError,
            reconnect: settings.reconnect,
            keepAliveMs: settings.keepAliveMs,
          });
          await attachChannel.open(isContinue ? { resume: true } : undefined);
          return createSession({
            sessionId: startOpts.sessionId,
            channel: attachChannel,
            proc: undefined,
            thinking: settings.thinking,
            effort: settings.effort,
            bridgePort: coords.port,
            bridgePrivateKey: coords.privateKey,
            sandboxId,
            sandboxCredentialEnvironment,
            isResume: true,
            sandbox: workspace,
            homeDir,
            skillsPaths,
            permissionMode,
            builtinToolFiltering: startOpts.builtinToolFiltering,
            recursionLimit: settings.recursionLimit,
            mcpServers: settings.mcpServers,
            headers: startOpts.headers,
          });
        } catch {
          // Bridge no longer reachable — recover by respawning below.
        }
      }

      const port = resolveBridgePort({
        portOverride: settings.port,
      });
      const preResolvedEndpoint =
        port > 0
          ? await resolveBridgeEndpoint({
              sandbox,
              port,
              portEndpointOverride: settings.portEndpoint,
              abortSignal: startOpts.abortSignal,
            })
          : undefined;
      const bridgeAuth = createBridgeAuthKeyPair();

      const forwardedAuthEnvironment = credentialsBrokered
        ? sandboxAuthEnvironment
        : await applyCredentialForwarding({
            environment: sandboxAuthEnvironment,
            credentialEnvironmentVariables:
              DEEPAGENTS_CREDENTIAL_ENVIRONMENT_VARIABLES,
            credentialForwarding: settings.credentialForwarding,
          });
      if (!credentialsBrokered) {
        warnCredentialBrokeringUnavailable({
          environment: resolvedAuthEnvironment,
          forwardedEnvironment: forwardedAuthEnvironment,
          credentialEnvironmentVariables:
            DEEPAGENTS_CREDENTIAL_ENVIRONMENT_VARIABLES,
        });
      }
      const env = {
        ...forwardedAuthEnvironment,
        AI_SDK_HARNESS_CLIENT_APP: DEEPAGENTS_CLIENT_APP,
        [BRIDGE_AUTH_PUBLIC_KEY_ENV]: bridgeAuth.publicKey,
        BRIDGE_WS_PORT: String(port),
      };

      await workspace.run({
        command: `mkdir -p ${shellQuote(workDir)} ${shellQuote(bridgeStateDir)}`,
        abortSignal: startOpts.abortSignal,
      });

      await markBridgeStarting({
        sandbox: workspace,
        bridgeStateDir,
        bridgeType: 'deepagents',
        abortSignal: startOpts.abortSignal,
      });

      const proc = await workspace.spawn({
        command: `node ${shellQuote(`${bootstrapDir}/bridge.mjs`)} --workdir ${shellQuote(workDir)} --home-dir ${shellQuote(homeDir)} --bridge-state-dir ${shellQuote(bridgeStateDir)} --bootstrap-dir ${shellQuote(bootstrapDir)}${isResume ? ' --resume true' : ''}${settings.hostDisconnectTimeoutMs !== undefined ? ` --host-disconnect-timeout-ms ${shellQuote(String(settings.hostDisconnectTimeoutMs))}` : ''}`,
        env,
        abortSignal: startOpts.abortSignal,
      });
      const stderrTail: string[] = [];
      const bridgeStderrDone = forwardBridgeProcessStream({
        stream: proc.stderr,
        streamName: 'stderr',
        source: 'deepagents',
        collectTail: stderrTail,
      });

      const { port: boundPort } = await waitForBridgeReady({
        proc,
        sandbox: workspace,
        bridgeStateDir,
        bridgeType: 'deepagents',
        timeoutMs,
        abortSignal: startOpts.abortSignal,
        createTimeoutError: ({ proc, stdoutTail }) =>
          createBridgeStartupError({
            message: 'deepagents bridge did not become ready in time.',
            proc,
            stdoutTail,
            stderrTail,
            stderrDone: bridgeStderrDone,
          }),
        createExitError: ({ proc, stdoutTail }) =>
          createBridgeStartupError({
            message: 'deepagents bridge exited before becoming ready.',
            proc,
            stdoutTail,
            stderrTail,
            stderrDone: bridgeStderrDone,
          }),
      });
      void drainBridgeProcessStream(proc.stdout);

      let bridgeEndpoint =
        preResolvedEndpoint != null && boundPort === port
          ? preResolvedEndpoint
          : undefined;
      if (bridgeEndpoint == null) {
        try {
          bridgeEndpoint = await resolveBridgeEndpoint({
            sandbox,
            port: boundPort,
            portEndpointOverride: settings.portEndpoint,
            abortSignal: startOpts.abortSignal,
          });
        } catch (error) {
          await proc.kill().catch(() => {});
          throw error;
        }
      }

      const channel: DeepAgentsChannel = new SandboxChannel({
        connect: createBridgeWebSocketConnect({
          endpoint: bridgeEndpoint,
          privateKey: bridgeAuth.privateKey,
          webSocketConstructor: WebSocket,
          openRetryTimeoutMs: timeoutMs,
          startAbortSignal: startOpts.abortSignal,
        }),
        outboundSchema: outboundMessageSchema,
        onDiagnostic,
        onBridgeError,
        reconnect: settings.reconnect,
        keepAliveMs: settings.keepAliveMs,
      });
      await channel.open();

      return createSession({
        sessionId: startOpts.sessionId,
        channel,
        proc,
        thinking: settings.thinking,
        effort: settings.effort,
        bridgePort: boundPort,
        bridgePrivateKey: bridgeAuth.privateKey,
        sandboxId,
        sandboxCredentialEnvironment,
        isResume,
        sandbox: workspace,
        homeDir,
        skillsPaths,
        permissionMode,
        builtinToolFiltering: startOpts.builtinToolFiltering,
        recursionLimit: settings.recursionLimit,
        mcpServers: settings.mcpServers,
        headers: startOpts.headers,
      });
    },
  };
}

function createSession({
  sessionId,
  channel,
  proc,
  thinking,
  effort,
  bridgePort,
  bridgePrivateKey,
  sandboxId,
  sandboxCredentialEnvironment,
  isResume,
  sandbox,
  homeDir,
  skillsPaths,
  permissionMode,
  builtinToolFiltering,
  recursionLimit,
  mcpServers,
  headers,
}: {
  sessionId: string;
  channel: DeepAgentsChannel;
  // Undefined on attach — the live bridge was spawned by another process.
  proc: Experimental_SandboxProcess | undefined;
  thinking: DeepAgentsThinkingConfig | undefined;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined;
  bridgePort: number;
  bridgePrivateKey: string;
  sandboxId: string | undefined;
  sandboxCredentialEnvironment: Record<string, string> | undefined;
  isResume: boolean;
  sandbox: SandboxWorkspace;
  homeDir: string;
  skillsPaths?: string[];
  permissionMode?: HarnessV1PermissionMode;
  builtinToolFiltering?: HarnessV1BuiltinToolFiltering;
  recursionLimit?: number;
  mcpServers?: Record<string, unknown>;
  headers?: Readonly<Record<string, string>>;
}): HarnessV1Session {
  let stopped = false;

  const wireTurn = (turnOpts: {
    emit: (event: HarnessV1StreamPart) => void;
    abortSignal?: AbortSignal;
  }): HarnessV1PromptControl => {
    let pendingResolve: (() => void) | undefined;
    let pendingReject: ((err: unknown) => void) | undefined;
    const done = new Promise<void>((resolve, reject) => {
      pendingResolve = resolve;
      pendingReject = reject;
    });

    const unsubs: Array<() => void> = [];
    const forward = (event: HarnessV1StreamPart) => {
      try {
        turnOpts.emit(event);
      } catch {}
    };

    const eventTypes = [
      'stream-start',
      'text-start',
      'text-delta',
      'text-end',
      'reasoning-start',
      'reasoning-delta',
      'reasoning-end',
      'tool-call',
      'tool-approval-request',
      'tool-result',
      'file-change',
      'finish-step',
      'raw',
    ] as const;
    let isSettled = false;
    const settleSuccess = () => {
      if (isSettled) return;
      isSettled = true;
      for (const u of unsubs) u();
      pendingResolve!();
    };
    const settleError = (err: unknown) => {
      if (isSettled) return;
      isSettled = true;
      for (const u of unsubs) u();
      pendingReject!(err);
    };

    for (const type of eventTypes) {
      unsubs.push(channel.on(type, msg => forward(msg)));
    }
    unsubs.push(
      channel.on('finish', msg => {
        forward(msg);
        settleSuccess();
      }),
    );
    unsubs.push(
      channel.on('error', msg => {
        forward(msg);
        settleError(msg.error);
      }),
    );

    // A `'suspended'` close is a graceful slice-boundary freeze (suspend/detach keep the bridge alive for continuation); end the turn cleanly. Any other close is an unexpected bridge failure.
    const onClose = (_code: number, reason: string) => {
      if (isSettled) return;
      if (reason === 'suspended') {
        settleSuccess();
        return;
      }
      settleError(
        new Error('deepagents bridge closed before the turn finished.'),
      );
    };
    channel.onClose(onClose);

    const onAbort = () => {
      if (isSettled) return;
      try {
        channel.send({ type: 'abort' });
      } catch {}
      settleError(
        turnOpts.abortSignal?.reason ??
          new DOMException('Aborted', 'AbortError'),
      );
    };
    if (turnOpts.abortSignal) {
      if (turnOpts.abortSignal.aborted) {
        onAbort();
      } else {
        turnOpts.abortSignal.addEventListener('abort', onAbort, { once: true });
      }
    }

    return {
      submitToolResult: async input => {
        channel.send({
          type: 'tool-result',
          toolCallId: input.toolCallId,
          output: input.output,
          isError: input.isError,
          ...(input.toolResult != null ? { toolResult: input.toolResult } : {}),
        });
      },
      submitToolApproval: async input => {
        channel.send({
          type: 'tool-approval-response',
          approvalId: input.approvalId,
          approved: input.approved,
          ...(input.reason != null ? { reason: input.reason } : {}),
        });
      },
      done,
    };
  };

  const unsupported = (capability: string): never => {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: 'deepagents',
      message: `Harness 'deepagents' does not support ${capability} yet.`,
    });
  };

  return {
    sessionId,
    isResume,
    doPromptTurn: async promptOpts => {
      if (
        promptOpts.responseFormat?.type === 'json' &&
        promptOpts.responseFormat.schema == null
      ) {
        throw new HarnessCapabilityUnsupportedError({
          message:
            "Harness 'deepagents' requires a JSON schema for structured output.",
          harnessId: 'deepagents',
        });
      }
      const skillWriteResult = await writeSkills({
        sandbox,
        homePath: homeDir,
        skillsDir: '.agents/skills',
        skills: promptOpts.skills,
        abortSignal: promptOpts.abortSignal,
        skillNamePattern: /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/,
        invalidSkillNameMessage: ({ name }) =>
          `Invalid deepagents skill name '${name}': must be lowercase alphanumeric with hyphens, 1-64 chars.`,
        filePathMode: 'strip-leading-slashes',
        invalidSkillFilePathMessage: ({ skillName, filePath }) =>
          `Invalid skill file path for '${skillName}': ${filePath}`,
      });
      const control = wireTurn({
        emit: promptOpts.emit,
        abortSignal: promptOpts.abortSignal,
      });

      channel.send({
        type: 'start',
        prompt: extractHarnessPromptContent({ prompt: promptOpts.prompt }),
        ...(promptOpts.instructions
          ? { instructions: promptOpts.instructions }
          : {}),
        tools: (promptOpts.tools ?? []).map(t => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
        ...(promptOpts.responseFormat == null
          ? {}
          : { responseFormat: promptOpts.responseFormat }),
        ...(promptOpts.model ? { model: promptOpts.model } : {}),
        ...(thinking ? { thinking } : {}),
        ...(effort ? { effort } : {}),
        ...(skillsPaths?.length ? { skillsPaths } : {}),
        skillsChanged: skillWriteResult.changed,
        ...(promptOpts.skills.length > 0
          ? {
              readableSkillRoots: promptOpts.skills.map(
                skill => `${homeDir}/.agents/skills/${skill.name}`,
              ),
            }
          : {}),
        ...(permissionMode ? { permissionMode } : {}),
        ...(builtinToolFiltering ? { builtinToolFiltering } : {}),
        ...(recursionLimit != null ? { recursionLimit } : {}),
        ...(mcpServers == null ? {} : { mcpServers }),
        ...(headers == null ? {} : { headers }),
      });

      return control;
    },
    doContinueTurn: async continueOpts => {
      if (
        continueOpts.responseFormat?.type === 'json' &&
        continueOpts.responseFormat.schema == null
      ) {
        throw new HarnessCapabilityUnsupportedError({
          message:
            "Harness 'deepagents' requires a JSON schema for structured output.",
          harnessId: 'deepagents',
        });
      }
      // Attach/replay: doStart opened with `{ resume: true }` so the bridge replays past the cursor; no `start` is sent (that would clear the replay log).
      return wireTurn({
        emit: continueOpts.emit,
        abortSignal: continueOpts.abortSignal,
      });
    },
    doSuspendTurn: async () => {
      if (stopped) {
        throw new Error(
          `deepagents session ${sessionId} is stopped; cannot suspend.`,
        );
      }
      stopped = true;
      // Freeze the active turn at the cursor, leaving the bridge running so the next slice replays the tail.
      const lastSeenEventId = await channel.suspend();
      const payload: HarnessV1ContinueTurnState = {
        type: 'continue-turn',
        harnessId: 'deepagents',
        specificationVersion: 'harness-v1',
        data: {
          ...(sandboxCredentialEnvironment == null
            ? {}
            : { sandboxCredentialEnvironment }),
          bridge: {
            port: bridgePort,
            privateKey: bridgePrivateKey,
            lastSeenEventId,
            ...(sandboxId == null ? {} : { sandboxId }),
          },
        },
      };
      return payload;
    },
    doDetach: async () => {
      if (stopped) {
        throw new Error(
          `deepagents session ${sessionId} is already stopped; cannot detach.`,
        );
      }
      stopped = true;
      // Park between turns: close the host socket but leave the bridge running for a later reattach via these coords.
      const lastSeenEventId = await channel.suspend();
      const payload: HarnessV1ResumeSessionState = {
        type: 'resume-session',
        harnessId: 'deepagents',
        specificationVersion: 'harness-v1',
        data: {
          ...(sandboxCredentialEnvironment == null
            ? {}
            : { sandboxCredentialEnvironment }),
          bridge: {
            port: bridgePort,
            privateKey: bridgePrivateKey,
            lastSeenEventId,
            ...(sandboxId == null ? {} : { sandboxId }),
          },
        },
      };
      return payload;
    },
    doCompact: async () => unsupported('manual compaction'),
    doStop: async () => {
      if (stopped) {
        throw new Error(
          `deepagents session ${sessionId} is already stopped; cannot stop.`,
        );
      }
      stopped = true;
      await teardown({ channel, proc, operation: 'stop' });
      const payload: HarnessV1ResumeSessionState = {
        type: 'resume-session',
        harnessId: 'deepagents',
        specificationVersion: 'harness-v1',
        data:
          sandboxCredentialEnvironment == null
            ? {}
            : { sandboxCredentialEnvironment },
      };
      return payload;
    },
    doDestroy: async () => {
      if (stopped) return;
      stopped = true;
      await teardown({ channel, proc, operation: 'destroy' });
    },
  };
}

async function teardown({
  channel,
  proc,
  operation,
}: {
  channel: DeepAgentsChannel;
  proc: Experimental_SandboxProcess | undefined;
  operation: 'stop' | 'destroy';
}): Promise<void> {
  channel.beginClose();
  try {
    if (!channel.isClosed()) {
      channel.send({ type: operation });
    }
  } catch {}
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (proc) {
      await Promise.race([
        proc.exited,
        new Promise<void>(resolve => {
          stopTimer = setTimeout(resolve, 5000);
          stopTimer.unref?.();
        }),
      ]);
    }
  } finally {
    if (stopTimer) clearTimeout(stopTimer);
    try {
      await proc?.kill();
    } catch {}
    channel.close();
  }
}
