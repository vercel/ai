import {
  HarnessBridgeCapabilityUnsupportedError,
  runBridge,
  type BridgeEvent,
  type BridgeTurn,
} from '@ai-sdk/harness/bridge';
import * as acp from '@agentclientprotocol/sdk';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
import { argv, env as processEnv } from 'node:process';
import {
  ACP_BRIDGE_CONFIGURATION_ENV,
  readACPBridgeEnvironment,
} from './acp-v1-bridge-environment';
import type { ACPClientApp } from '../../acp-auth';
import type { StartMessage } from '../acp-v1-bridge-protocol';
import type { ACPAuthentication } from '../acp-v1-settings';
import type { ACPGatewayValues } from './profile-values';
import {
  assertACPAuthenticationMethod,
  createACPInitializeRequest,
  isACPImagePromptSupported,
  resolveACPLaunchEnvironment,
  validateACPProtocolVersion,
  type ACPInitializeResult,
} from './protocol-configuration';
import { captureACPStream, type ACPStreamCapture } from './acp-stream-capture';
import {
  createACPBridgeError,
  createACPInitializationDiagnostic,
} from './acp-diagnostics';
import { monitorACPAgentStderr } from './agent-stderr-monitor';
import { createEmitStreamEvent } from './create-emit-stream-event';
import { createHostToolCallResolver } from './host-tool-call-resolver';
import { resolveACPInstructionConfiguration } from './instruction-mapping';
import {
  startHostToolRelay,
  type HostToolRelay,
  type HostToolRelayTurn,
} from './host-tool-relay';
import { createHostToolRelayAuthorization } from './host-tool-relay-authorization';
import { createHostToolMcpServerDefinition } from './host-tool-mcp-definition';
import { dispatchTurnPrompt } from './dispatch-turn-prompt';
import { drainCancelledPrompt } from './drain-cancelled-prompt';
import { refreshHostToolCatalog } from './refresh-host-tool-catalog';
import { createACPPermissionController } from './permission-controller';
import { configureACPPermissionMode } from './permission-mode';
import { configureACPModel } from './model-mapping';
import { resolveACPModelId } from './resolve-acp-model-id';
import {
  assertACPResumeCapability,
  createACPRecoveredSession,
  createACPRecoveredSessionUpdates,
  type ACPActiveSession,
} from './recovered-session';
import {
  restoreACPBridgeSession,
  type ACPSessionRestorationMethod,
} from './session-lifecycle';

const HOST_TOOL_MCP_SERVER_NAME = 'ai-sdk-harness-tools';
const CATALOG_REFRESH_TIMEOUT_MS = 10_000;
/* Bounded below the bridge's 10 s turn teardown grace, so a stuck drain fails
 * the session before a replacement turn can start. */
const CANCELLED_PROMPT_DRAIN_TIMEOUT_MS = 5_000;

const args = parseArgs({ args: argv.slice(2) });
const workDir = requireArg({ value: args.workDir, name: '--workdir' });
const bridgeStateDir = requireArg({
  value: args.bridgeStateDir,
  name: '--bridge-state-dir',
});
const bridgeType = requireArg({
  value: args.bridgeType,
  name: '--bridge-type',
});
const bridgeConfiguration = await readACPBridgeEnvironment({ env: processEnv });

let child: ChildProcessWithoutNullStreams | undefined;
let agentResponseStreamFailure: Promise<never> | undefined;
let connection: acp.ClientConnection | undefined;
let session: ACPActiveSession | undefined;
let recoveredSessionUpdates:
  | ReturnType<typeof createACPRecoveredSessionUpdates>
  | undefined;
let recoveredSessionId: string | undefined;
let sessionSupportsImagePrompts = false;
let sessionConfigurationFingerprint: string | undefined;
let streamCapture: ACPStreamCapture | undefined;
let initializationDiagnostic: Record<string, unknown> | undefined;
let hostToolRelay: HostToolRelay | undefined;
let catalogRefreshError: HarnessBridgeCapabilityUnsupportedError | undefined;
let sessionPrompted = false;
let sessionConfigurationFailure: { readonly error: unknown } | undefined;
let historicalUpdatesSuppressed = false;
let coldRestorationMethod: ACPSessionRestorationMethod | undefined;
let currentModelId: string | undefined;
let activePermissionController:
  | ReturnType<typeof createACPPermissionController>
  | undefined;
let activeEmitStreamEvent: ReturnType<typeof createEmitStreamEvent> | undefined;
let activeQuestionRequest:
  | {
      method: string;
      turn: BridgeTurn;
      emitStreamEvent: ReturnType<typeof createEmitStreamEvent>;
    }
  | undefined;

await runBridge<StartMessage>({
  bridgeType,
  bridgeStateDir,
  ...(args.hostDisconnectTimeoutMs !== undefined
    ? { hostDisconnectTimeoutMs: args.hostDisconnectTimeoutMs }
    : {}),
  onStart: runTurn,
  onStop: () => (session == null ? {} : { sessionId: session.sessionId }),
  onExit: () => {
    let exited = false;
    const finish = () => {
      if (exited) return;
      exited = true;
      session?.dispose();
      connection?.close();
      child?.kill();
      process.exit(0);
    };
    if (hostToolRelay == null) {
      finish();
      return;
    }
    const timer = setTimeout(finish, 1000);
    timer.unref();
    void hostToolRelay.close().finally(() => {
      clearTimeout(timer);
      finish();
    });
  },
});

async function runTurn(start: StartMessage, turn: BridgeTurn): Promise<void> {
  let initialHostToolCatalogRefreshRequired: boolean;
  try {
    ({ initialHostToolCatalogRefreshRequired } = await ensureSession({
      start,
      turn,
    }));
    if (
      !sessionSupportsImagePrompts &&
      start.prompt.some(part => part.type === 'image')
    ) {
      throw new HarnessBridgeCapabilityUnsupportedError({
        harnessId: bridgeType,
        message: 'The ACP agent does not advertise support for image prompts.',
      });
    }
  } catch (error) {
    if (HarnessBridgeCapabilityUnsupportedError.isInstance(error)) throw error;
    throw createACPBridgeError({
      stage: 'session initialization',
      cause: error,
    });
  }
  const activeSession = session;
  if (activeSession == null) {
    throw new Error('ACP session initialization did not produce a session.');
  }
  const activeAgentResponseStreamFailure = agentResponseStreamFailure;
  if (activeAgentResponseStreamFailure == null) {
    throw new Error(
      'ACP session initialization did not start stderr monitoring.',
    );
  }
  const activeHostToolRelay = hostToolRelay;
  if (activeHostToolRelay == null) {
    throw new Error('The host tool MCP relay is unavailable.');
  }
  if (start.recoveryMode?.type === 'lossy-rerun') {
    const marker = {
      type: 'acp-recovery',
      mode: 'lossy-rerun',
      reason: start.recoveryMode.reason,
    } as const;
    turn.emit({ type: 'raw', rawValue: marker });
    turn.bridgeLog({
      level: 'warn',
      subsystem: 'acp.recovery',
      message:
        'The ACP process was replaced; the original prompt is being rerun against the resumed ACP session.',
      attrs: marker,
    });
    turn.emitWarning({
      message:
        'ACP process-loss recovery is rerunning the interrupted prompt and may repeat work.',
    });
  }
  turn.emit({
    type: 'bridge-thread',
    threadId: activeSession.sessionId,
  });
  if (initializationDiagnostic != null) {
    turn.bridgeLog({
      level: 'info',
      subsystem: 'acp.protocol',
      message: 'ACP session initialized.',
      attrs: initializationDiagnostic,
    });
  }
  if (start.recoveryMode?.type === 'cold-restore') {
    const marker = {
      type: 'acp-session-restored',
      method: coldRestorationMethod,
    } as const;
    turn.emit({ type: 'raw', rawValue: marker });
    turn.bridgeLog({
      level: 'info',
      subsystem: 'acp.lifecycle',
      message: 'ACP session restored in a replacement bridge process.',
      attrs: marker,
    });
    turn.emit({
      type: 'finish',
      finishReason: {
        unified: 'stop',
        raw: 'acp-session-restored',
      },
      totalUsage: unknownUsage(),
    });
    return;
  }

  const configuredModelId = await configureACPModel({
    agent: connection!.agent,
    sessionId: activeSession.sessionId,
    model: start.model,
    mapping: start.modelMapping,
  });
  if (configuredModelId != null) currentModelId = configuredModelId;

  let rejectCancellationFailure!: (error: unknown) => void;
  const cancellationFailure = new Promise<never>((_, reject) => {
    rejectCancellationFailure = reject;
  });
  void cancellationFailure.catch(() => {});
  let cancellationRequested = false;
  let cancellationFailureError: Error | undefined;
  const hostToolAuthorization = createHostToolRelayAuthorization();
  const hostToolCallResolver = createHostToolCallResolver({
    turn,
    serverName: HOST_TOOL_MCP_SERVER_NAME,
    toolNames: (start.tools ?? []).map(tool => tool.name),
  });
  const cancel = async () => {
    if (cancellationRequested) return;
    cancellationRequested = true;
    hostToolAuthorization.close();
    hostToolCallResolver.close();
    activePermissionController?.cancelAll();
    try {
      if (connection == null) {
        throw new Error('ACP connection closed before cancellation.');
      }
      await connection.agent.notify(acp.methods.agent.session.cancel, {
        sessionId: activeSession.sessionId,
      });
    } catch (error) {
      cancellationFailureError = createACPBridgeError({
        stage: 'session cancellation',
        cause: error,
      });
      rejectCancellationFailure(cancellationFailureError);
    }
  };
  const streamStartModelId = currentModelId ?? start.model;
  turn.emit({
    type: 'stream-start',
    ...(streamStartModelId ? { modelId: streamStartModelId } : {}),
  });
  const emitStreamEvent = createEmitStreamEvent({
    emit: event => turn.emit(event as BridgeEvent),
    emitToolCallCandidate: ({ toolCall }) => {
      const requestId = crypto.randomUUID();
      turn.emit({
        type: 'acp-tool-call-candidate',
        requestId,
        toolCall,
      });
      void turn.requestToolResult(requestId).then(result => {
        if (
          result.output != null &&
          typeof result.output === 'object' &&
          'suppress' in result.output &&
          result.output.suppress === true
        ) {
          emitStreamEvent.suppressToolCall({
            toolCallId: toolCall.toolCallId,
          });
        }
      });
    },
    builtinTools: start.builtinTools,
    hostToolServerName: HOST_TOOL_MCP_SERVER_NAME,
    hostTools: start.tools ?? [],
    hostToolCallResolver,
  });
  activeEmitStreamEvent = emitStreamEvent;
  if (bridgeConfiguration.askUserQuestionsRequestMethod != null) {
    activeQuestionRequest = {
      method: bridgeConfiguration.askUserQuestionsRequestMethod,
      turn,
      emitStreamEvent,
    };
  }
  const permissionController = createACPPermissionController({
    turn,
    sessionId: activeSession.sessionId,
    workDir,
    permissionMode: start.permissionMode ?? 'allow-all',
    hasPermissionModeMapping: start.permissionModeMapping != null,
    writeProtectedPaths: bridgeConfiguration.writeProtectedPaths,
    emitToolCall: emitStreamEvent.permissionToolCall,
    claimHostToolPermission: emitStreamEvent.claimHostToolPermission,
    onHostToolPermissionAllowed: hostToolAuthorization.authorizePermission,
  });
  activePermissionController = permissionController;
  const relayTurn: HostToolRelayTurn = {
    waitForToolCallAuthorization:
      hostToolAuthorization.waitForToolCallAuthorization,
    emitToolCall: emitStreamEvent.hostToolCall,
    emitToolResult: emitStreamEvent.hostToolResult,
    emitWarning: turn.emitWarning,
    requestToolResult: toolCallId => turn.requestToolResult(toolCallId),
    registerCorrelationInvocation:
      emitStreamEvent.registerHostToolCorrelationInvocation,
    removeCorrelationInvocation:
      emitStreamEvent.removeHostToolCorrelationInvocation,
  };
  activeHostToolRelay.bindTurn({ turn: relayTurn });
  try {
    const promptMeta = createOutputSchemaPromptMeta({ start });
    let promptStarted = false;
    const startPrompt = () => {
      promptStarted = true;
      sessionPrompted = true;
      return promptActiveSession({
        session: activeSession,
        agent: connection!.agent,
        prompt: start.prompt,
        meta: promptMeta,
      });
    };
    let promptDispatched: boolean;
    try {
      ({ promptDispatched } = await dispatchTurnPrompt({
        startPrompt,
        abortSignal: turn.abortSignal,
        cancel,
        initialCatalogRefresh: initialHostToolCatalogRefreshRequired
          ? {
              relay: activeHostToolRelay,
              tools: start.tools ?? [],
              harnessId: bridgeType,
              timeoutMs: CATALOG_REFRESH_TIMEOUT_MS,
            }
          : undefined,
        onAbortedBeforePrompt: () => {
          /*
           * Nothing is running in the ACP agent for a turn that was aborted
           * before its prompt was dispatched, so the turn only needs to wind
           * down and let the host settle its own abort.
           */
          turn.emit({
            type: 'finish',
            finishReason: { unified: 'other', raw: 'cancelled' },
            totalUsage: unknownUsage(),
          });
        },
      }));
    } catch (error) {
      if (turn.abortSignal.aborted) {
        /*
         * The host aborted a turn whose prompt is still in flight. The ACP
         * session keeps queueing that prompt's updates and its final stop, so
         * discard them before the next turn can read them as its own. A host
         * abort is not a session configuration failure: the session stays
         * usable once the agent acknowledges the cancellation.
         */
        if (promptStarted) {
          try {
            await drainCancelledPrompt({
              nextUpdate: () => activeSession.nextUpdate(),
              timeoutMs: CANCELLED_PROMPT_DRAIN_TIMEOUT_MS,
            });
            /* Captured frames of the discarded updates belong to this turn. */
            streamCapture?.drainRawValues();
          } catch (drainError) {
            sessionConfigurationFailure = { error: drainError };
            throw drainError;
          }
          /*
           * The cancel may have stopped the agent before it loaded the
           * session MCP servers, and a lazy agent only discovers them after
           * receiving a prompt. Route the next turn back through the
           * prompt-then-catalog path instead of waiting for a catalog without
           * prompting.
           */
          sessionPrompted = false;
        }
      } else {
        if (HarnessBridgeCapabilityUnsupportedError.isInstance(error)) {
          catalogRefreshError = error;
        }
        sessionConfigurationFailure = { error };
      }
      throw error;
    }
    if (!promptDispatched) return;
    let pendingHostToolResolutions: Promise<void> = Promise.resolve();
    for (;;) {
      let message: acp.ActiveSessionMessage;
      try {
        message = await Promise.race([
          activeSession.nextUpdate(),
          cancellationFailure,
          activeAgentResponseStreamFailure,
        ]);
      } catch (error) {
        for (const rawValue of streamCapture?.drainRawValues() ?? []) {
          emitStreamEvent.raw({ rawValue });
        }
        emitStreamEvent.close();
        if (error === cancellationFailureError) throw error;
        throw createACPBridgeError({
          stage: 'prompt update stream',
          cause: error,
        });
      }
      if (message.kind === 'session_update') {
        if (message.update.sessionUpdate === 'config_option_update') {
          currentModelId =
            resolveACPModelId({
              sessionState: message.update,
              modelMapping: start.modelMapping,
            }) ?? currentModelId;
        }
        const captured = streamCapture?.takeForUpdate({
          update: message.update,
        });
        const update = message.update;
        const isToolUpdate =
          update.sessionUpdate === 'tool_call' ||
          update.sessionUpdate === 'tool_call_update';
        for (const rawValue of captured?.precedingRawValues ?? []) {
          emitStreamEvent.raw({ rawValue });
        }
        if (!isToolUpdate) {
          hostToolAuthorization.observeUpdate({ update });
          emitStreamEvent.message({ message, rawUpdate: captured?.rawUpdate });
          continue;
        }
        /*
         * Host tool resolution requires a round trip to the host. Updates are
         * still recorded as soon as they arrive, so that a permission request
         * received meanwhile can be matched against them, and the resolution
         * is applied once it is known. Resolutions are applied in update
         * order. The flush hold keeps a host tool call from being released to
         * the stream while its resolution is pending. Released tool calls
         * still need resolution for relay authorization, even though their
         * stream events can no longer be suppressed.
         */
        const flushHold = emitStreamEvent.deferFlush();
        const resolution = hostToolCallResolver.resolveUpdate({ update });
        emitStreamEvent.message({ message, rawUpdate: captured?.rawUpdate });
        pendingHostToolResolutions = pendingHostToolResolutions
          .then(() => resolution)
          .catch(() => undefined)
          .then(hostToolCall => {
            hostToolAuthorization.observeUpdate({ update, hostToolCall });
            emitStreamEvent.applyHostToolCall({
              toolCallId: update.toolCallId,
              hostToolCall,
            });
          })
          .finally(() => flushHold.release());
        continue;
      }
      await pendingHostToolResolutions;
      for (const rawValue of streamCapture?.drainRawValues() ?? []) {
        emitStreamEvent.raw({ rawValue });
      }
      if (emitStreamEvent.message({ message })) return;
    }
  } finally {
    hostToolAuthorization.close();
    hostToolCallResolver.close();
    if (activeQuestionRequest?.turn === turn) {
      activeQuestionRequest = undefined;
    }
    if (activeEmitStreamEvent === emitStreamEvent) {
      activeEmitStreamEvent = undefined;
    }
    permissionController.cancelAll();
    activePermissionController = undefined;
    activeHostToolRelay.unbindTurn({ turn: relayTurn });
  }
}

async function ensureSession({
  start,
  turn,
}: {
  start: StartMessage;
  turn: BridgeTurn;
}): Promise<{ initialHostToolCatalogRefreshRequired: boolean }> {
  if (sessionConfigurationFailure != null) {
    throw sessionConfigurationFailure.error;
  }
  const fingerprint = JSON.stringify({
    authentication: bridgeConfiguration.authentication,
    providerAuthentication: bridgeConfiguration.providerAuthentication,
    providerEnvironment: bridgeConfiguration.providerEnvironment,
    sessionMeta: bridgeConfiguration.sessionMeta,
    instructionMapping: start.instructionMapping,
    permissionMode: start.permissionMode,
    permissionModeMapping: start.permissionModeMapping,
    mcpServers: start.mcpServers,
  });
  if (session != null) {
    if (catalogRefreshError != null) throw catalogRefreshError;
    if (sessionConfigurationFingerprint !== fingerprint) {
      throw new Error(
        'ACP authentication and session profile settings cannot change after the ACP session has started.',
      );
    }
    const relay = hostToolRelay;
    if (relay == null) {
      throw new Error('The host tool MCP relay is unavailable.');
    }
    if (!sessionPrompted) {
      return { initialHostToolCatalogRefreshRequired: true };
    }
    try {
      await refreshHostToolCatalog({
        relay,
        tools: start.tools ?? [],
        harnessId: bridgeType,
        timeoutMs: CATALOG_REFRESH_TIMEOUT_MS,
        abortSignal: turn.abortSignal,
      });
    } catch (error) {
      /*
       * An aborted turn never dispatched its prompt, so there is no catalog
       * failure to remember: the next turn must still refresh before
       * prompting.
       */
      if (turn.abortSignal.aborted) throw error;
      if (HarnessBridgeCapabilityUnsupportedError.isInstance(error)) {
        catalogRefreshError = error;
      }
      throw error;
    }
    return { initialHostToolCatalogRefreshRequired: false };
  }

  const clientApp = resolveClientApp();
  const authentication = bridgeConfiguration.authentication;
  const launchEnv =
    bridgeConfiguration.providerEnvironment ??
    resolveACPLaunchEnvironment({
      providerAuthentication: bridgeConfiguration.providerAuthentication,
      gateway:
        bridgeConfiguration.providerAuthentication?.type === 'ai-gateway'
          ? resolveGatewayValues({ clientApp })
          : undefined,
    });
  const instructionConfiguration = await resolveACPInstructionConfiguration({
    instructions: start.instructions,
    instructionMapping: start.instructionMapping,
    sessionMeta: bridgeConfiguration.sessionMeta,
    environment: {
      ...createChildEnvironment({
        launchEnv,
        home: bridgeConfiguration.agent.home,
      }),
    },
  });
  child = spawn(
    bridgeConfiguration.agent.command,
    [...bridgeConfiguration.agent.args],
    {
      cwd: workDir,
      env: instructionConfiguration.environment,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  agentResponseStreamFailure = monitorACPAgentStderr({
    stderr: child.stderr,
    onStderrLine: line => {
      turn.bridgeLog({
        level: 'warn',
        subsystem: 'acp.agent.stderr',
        message: line,
      });
    },
  });

  const input = Writable.toWeb(child.stdin);
  const output = Readable.toWeb(child.stdout) as ReadableStream<
    Uint8Array<ArrayBufferLike>
  >;
  const capturedStream = captureACPStream({
    stream: acp.ndJsonStream(input, output),
  });
  streamCapture = capturedStream.capture;
  let client = acp
    .client({ name: clientApp.name })
    .onRequest(
      acp.methods.client.session.requestPermission,
      ({ params }) =>
        activePermissionController?.requestPermission(params) ?? {
          outcome: { outcome: 'cancelled' },
        },
    )
    .onNotification(acp.methods.client.session.update, ({ params }) => {
      if (params.sessionId !== recoveredSessionId) return;
      if (historicalUpdatesSuppressed) return;
      recoveredSessionUpdates?.enqueue({
        kind: 'session_update',
        notification: params,
        update: params.update,
      });
    });
  if (bridgeConfiguration.askUserQuestionsRequestMethod != null) {
    const method = bridgeConfiguration.askUserQuestionsRequestMethod;
    client = client.onRequest<unknown, unknown>(
      method,
      value => value,
      async ({ params }) => {
        const active = activeQuestionRequest;
        if (active == null || active.method !== method) {
          throw acp.RequestError.methodNotFound(method);
        }
        const requestId = crypto.randomUUID();
        const nativeToolCallId = getNativeQuestionToolCallId({ params });
        active.turn.emit({
          type: 'acp-question-request',
          requestId,
          nativeRequest: params,
          ...(nativeToolCallId == null
            ? {}
            : {
                nativeToolCall:
                  active.emitStreamEvent.getToolCall({
                    toolCallId: nativeToolCallId,
                  }) ?? undefined,
              }),
        });
        const result = await active.turn.requestToolResult(requestId);
        const classification = result.output as
          | { type: 'unhandled' }
          | { type: 'handled'; toolCallId: string }
          | undefined;
        if (classification?.type !== 'handled') {
          throw acp.RequestError.methodNotFound(method);
        }
        active.emitStreamEvent.suppressToolCall({
          toolCallId: nativeToolCallId ?? classification.toolCallId,
        });
        active.turn.emit({
          type: 'finish-step',
          finishReason: { unified: 'tool-calls', raw: 'host-input' },
          usage: unknownUsage(),
          harnessMetadata: { acp: { inferredStep: true } },
        });
        try {
          const nativeResult = await active.turn.requestToolResult(
            classification.toolCallId,
          );
          return nativeResult.output;
        } finally {
          active.turn.emit({
            type: 'acp-question-resolved',
            requestId,
          });
        }
      },
    );
  }
  for (const method of bridgeConfiguration.customExtensionMethods ?? []) {
    client = client.onRequest<unknown, Record<string, never>>(
      method,
      value => value,
      ({ params }) => {
        activeEmitStreamEvent?.raw({
          rawValue: {
            method,
            params,
          },
        });
        return {};
      },
    );
  }
  connection = client.connect(capturedStream.stream);

  const initializeRequest = createACPInitializeRequest({
    protocolVersion: acp.PROTOCOL_VERSION,
    clientApp,
    authentication,
    clientCapabilities: bridgeConfiguration.clientCapabilities,
    supportsBooleanSessionConfigOptions: Object.values(
      start.permissionModeMapping ?? {},
    ).some(
      target =>
        target?.type === 'session-config-option' &&
        typeof target.value === 'boolean',
    ),
  });
  const initialization = await connection.agent.request<
    acp.InitializeResponse,
    typeof initializeRequest
  >(acp.methods.agent.initialize, initializeRequest);
  validateACPProtocolVersion({
    requested: acp.PROTOCOL_VERSION,
    initialization,
  });
  sessionSupportsImagePrompts = isACPImagePromptSupported({
    initialization,
    nonTextContentTypes: bridgeConfiguration.nonTextContentTypes,
  });

  if (authentication != null) {
    await authenticate({
      agent: connection.agent,
      initialization,
      authentication,
    });
  }
  const externalMcpServers = createExternalMcpServers({
    mcpServers: start.mcpServers,
    initialization,
  });
  const tools = start.tools ?? [];
  const mcpTransport = bridgeConfiguration.hostToolMcpTransport ?? 'stdio';
  const catalogPath = `${bridgeStateDir}/host-tools.json`;
  if (mcpTransport === 'stdio') {
    await writeFile(catalogPath, JSON.stringify(tools), { mode: 0o600 });
  }
  hostToolRelay = await startHostToolRelay({
    tools,
    serverName: HOST_TOOL_MCP_SERVER_NAME,
    mcpTransport,
    nonTextContentTypes: bridgeConfiguration.nonTextContentTypes,
  });

  const mcpServers: acp.McpServer[] = [
    ...externalMcpServers,
    createHostToolMcpServerDefinition({
      mcpTransport,
      relay: hostToolRelay,
      serverName: HOST_TOOL_MCP_SERVER_NAME,
      catalogPath,
      initialization,
      harnessId: bridgeType,
    }),
  ];
  let createdSession: ACPActiveSession;
  if (start.recoveryMode?.type === 'lossy-rerun') {
    assertACPResumeCapability({ initialization, harnessId: bridgeType });
    recoveredSessionId = start.recoveryMode.acpSessionId;
    recoveredSessionUpdates = createACPRecoveredSessionUpdates();
    const resumeResponse = await connection.agent.request<
      acp.ResumeSessionResponse,
      acp.ResumeSessionRequest
    >(acp.methods.agent.session.resume, {
      sessionId: recoveredSessionId,
      cwd: workDir,
      mcpServers,
      ...(instructionConfiguration.sessionMeta == null
        ? {}
        : { _meta: instructionConfiguration.sessionMeta }),
    });
    createdSession = createACPRecoveredSession({
      agent: connection.agent,
      sessionId: recoveredSessionId,
      restorationResponse: resumeResponse,
      updates: recoveredSessionUpdates,
    });
  } else if (start.recoveryMode?.type === 'cold-restore') {
    recoveredSessionId = start.recoveryMode.acpSessionId;
    recoveredSessionUpdates = createACPRecoveredSessionUpdates();
    const restored = await restoreACPBridgeSession({
      agent: connection.agent,
      initialization,
      sessionId: recoveredSessionId,
      cwd: workDir,
      mcpServers,
      meta: instructionConfiguration.sessionMeta,
      harnessId: bridgeType,
      setHistoricalUpdatesSuppressed: ({ suppressed }) => {
        historicalUpdatesSuppressed = suppressed;
      },
      discardCapturedHistory: () => {
        streamCapture?.drainRawValues();
      },
    });
    coldRestorationMethod = restored.method;
    createdSession = createACPRecoveredSession({
      agent: connection.agent,
      sessionId: recoveredSessionId,
      restorationResponse: restored.response,
      updates: recoveredSessionUpdates,
    });
  } else {
    createdSession = await connection.agent
      .buildSession({
        cwd: workDir,
        mcpServers,
        ...(instructionConfiguration.sessionMeta == null
          ? {}
          : { _meta: instructionConfiguration.sessionMeta }),
      })
      .start();
  }
  try {
    if (start.permissionModeMapping != null) {
      await configureACPPermissionMode({
        agent: connection.agent,
        sessionId: createdSession.sessionId,
        sessionConfiguration: createdSession.newSessionResponse,
        permissionModeMapping: start.permissionModeMapping,
        permissionMode: start.permissionMode ?? 'allow-all',
        harnessId: bridgeType,
      });
    }
  } catch (error) {
    createdSession.dispose();
    if (HarnessBridgeCapabilityUnsupportedError.isInstance(error)) {
      catalogRefreshError = error;
    }
    sessionConfigurationFailure = { error };
    throw error;
  }
  session = createdSession;
  currentModelId = resolveACPModelId({
    sessionState: createdSession.newSessionResponse,
    modelMapping: start.modelMapping,
  });
  initializationDiagnostic = createACPInitializationDiagnostic({
    initialization,
    sessionId: createdSession.sessionId,
  });
  sessionConfigurationFingerprint = fingerprint;
  return { initialHostToolCatalogRefreshRequired: tools.length > 0 };
}

function getNativeQuestionToolCallId({
  params,
}: {
  params: unknown;
}): string | undefined {
  if (!isRecord(params)) return undefined;
  if (typeof params.toolCallId === 'string') return params.toolCallId;
  const nestedParams = params.params;
  return isRecord(nestedParams) && typeof nestedParams.toolCallId === 'string'
    ? nestedParams.toolCallId
    : undefined;
}

function createExternalMcpServers({
  mcpServers,
  initialization,
}: {
  mcpServers: Record<string, unknown> | undefined;
  initialization: acp.InitializeResponse;
}): acp.McpServer[] {
  if (mcpServers == null) return [];
  return Object.entries(mcpServers).map(([name, value]) => {
    if (!isRecord(value)) {
      throw new Error(
        `ACP MCP server ${JSON.stringify(name)} must be configured with an object value.`,
      );
    }
    if (value.type === 'acp') {
      throw new HarnessBridgeCapabilityUnsupportedError({
        harnessId: bridgeType,
        message:
          'ACP-transport MCP servers require client-side mcp/connect handling, which this harness does not provide.',
      });
    }
    const mcpCapabilities = initialization.agentCapabilities?.mcpCapabilities;
    if (
      (value.type === 'http' && mcpCapabilities?.http !== true) ||
      (value.type === 'sse' && mcpCapabilities?.sse !== true)
    ) {
      throw new HarnessBridgeCapabilityUnsupportedError({
        harnessId: bridgeType,
        message: `The ACP agent does not advertise support for ${value.type.toUpperCase()} MCP servers.`,
      });
    }
    return { ...value, name } as acp.McpServer;
  });
}

function unknownUsage() {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

async function authenticate({
  agent,
  initialization,
  authentication,
}: {
  agent: acp.ClientContext;
  initialization: ACPInitializeResult;
  authentication: ACPAuthentication;
}): Promise<void> {
  assertACPAuthenticationMethod({
    initialization,
    methodId: authentication.methodId,
  });
  await agent.request(acp.methods.agent.authenticate, {
    methodId: authentication.methodId,
    ...(authentication.meta == null ? {} : { _meta: authentication.meta }),
  });
}

function resolveClientApp(): ACPClientApp {
  const name = processEnv.AI_SDK_ACP_CLIENT_APP_NAME;
  const version = processEnv.AI_SDK_ACP_CLIENT_APP_VERSION;
  if (name == null || version == null) {
    throw new Error('ACP client app values were not supplied to the bridge.');
  }
  return { name, version };
}

function resolveGatewayValues({
  clientApp,
}: {
  clientApp: ACPClientApp;
}): ACPGatewayValues {
  const apiKey = processEnv.AI_SDK_ACP_GATEWAY_API_KEY;
  const baseUrl = processEnv.AI_SDK_ACP_GATEWAY_BASE_URL;
  if (apiKey == null || baseUrl == null) {
    throw new Error(
      'AI Gateway profile values were not supplied to the ACP bridge.',
    );
  }
  return {
    apiKey,
    baseUrl,
    clientAppName: clientApp.name,
    clientAppVersion: clientApp.version,
  };
}

function createChildEnvironment({
  launchEnv,
  home,
}: {
  launchEnv: Readonly<Record<string, string>>;
  home: string | undefined;
}): NodeJS.ProcessEnv {
  const blocked = new Set([
    'BRIDGE_AUTH_PUBLIC_KEY',
    'BRIDGE_WS_PORT',
    'AI_SDK_ACP_GATEWAY_API_KEY',
    'AI_SDK_ACP_GATEWAY_BASE_URL',
    'AI_SDK_ACP_CLIENT_APP_NAME',
    'AI_SDK_ACP_CLIENT_APP_VERSION',
    ACP_BRIDGE_CONFIGURATION_ENV,
  ]);
  const environment = {
    ...Object.fromEntries(
      Object.entries(processEnv).filter(
        ([key, value]) => !blocked.has(key) && value != null,
      ),
    ),
    ...launchEnv,
  };
  if (home == null) return environment;

  const inheritedPath = environment.PATH;
  return {
    ...environment,
    HOME: home,
    PATH: [
      `${home}/.local/bin`,
      ...(inheritedPath == null || inheritedPath.length === 0
        ? []
        : [inheritedPath]),
    ].join(':'),
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function createOutputSchemaPromptMeta({
  start,
}: {
  start: StartMessage;
}): Record<string, unknown> | undefined {
  if (
    start.responseFormat?.type !== 'json' ||
    start.responseFormat.schema == null ||
    start.outputSchemaMapping?.type !== 'session-prompt-meta'
  ) {
    return undefined;
  }
  const root: Record<string, unknown> = {};
  let target = root;
  const path = start.outputSchemaMapping.path;
  for (let index = 0; index < path.length - 1; index++) {
    const child: Record<string, unknown> = {};
    target[path[index]!] = child;
    target = child;
  }
  target[path[path.length - 1]!] = start.responseFormat.schema;
  return root;
}

function promptActiveSession({
  session,
  agent,
  prompt,
  meta,
}: {
  session: ACPActiveSession;
  agent: acp.ClientContext;
  prompt: Array<acp.ContentBlock>;
  meta: Record<string, unknown> | undefined;
}): Promise<acp.PromptResponse> {
  if (meta == null) return session.prompt(prompt);
  if (session.promptWithMeta != null) {
    return session.promptWithMeta({ prompt, meta });
  }
  const updates = (
    session as unknown as {
      updates?: {
        clearErrors(): void;
        enqueue(value: acp.ActiveSessionMessage): void;
        reject(error: unknown): void;
      };
    }
  ).updates;
  if (updates == null) {
    throw new Error(
      'The installed ACP SDK cannot send session prompt metadata while preserving streamed updates.',
    );
  }
  updates.clearErrors();
  const response = agent.request<acp.PromptResponse, acp.PromptRequest>(
    acp.methods.agent.session.prompt,
    {
      sessionId: session.sessionId,
      prompt,
      _meta: meta,
    },
  );
  void response.then(
    value => {
      updates.enqueue({
        kind: 'stop',
        response: value,
        stopReason: value.stopReason,
      });
    },
    error => updates.reject(error),
  );
  return response;
}

function parseArgs({ args }: { args: ReadonlyArray<string> }): {
  workDir?: string;
  bridgeStateDir?: string;
  bridgeType?: string;
  hostDisconnectTimeoutMs?: number;
} {
  const result: {
    workDir?: string;
    bridgeStateDir?: string;
    bridgeType?: string;
    hostDisconnectTimeoutMs?: number;
  } = {};
  for (let index = 0; index < args.length; index++) {
    const value = args[index + 1];
    if (value == null) continue;
    if (args[index] === '--workdir') result.workDir = value;
    else if (args[index] === '--bridge-state-dir')
      result.bridgeStateDir = value;
    else if (args[index] === '--bridge-type') result.bridgeType = value;
    else if (args[index] === '--host-disconnect-timeout-ms')
      result.hostDisconnectTimeoutMs = Number(value);
  }
  return result;
}

function requireArg({
  value,
  name,
}: {
  value: string | undefined;
  name: string;
}): string {
  if (value == null || value.length === 0) {
    throw new Error(`Missing ${name} argument.`);
  }
  return value;
}
