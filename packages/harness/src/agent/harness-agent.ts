import { HarnessCapabilityUnsupportedError } from '../errors/harness-capability-unsupported-error';
import type {
  HarnessV1,
  HarnessV1Bootstrap,
  HarnessV1BuiltinToolFiltering,
  HarnessV1JSONSchema,
  HarnessV1NetworkSandboxSession,
  HarnessV1ResponseFormat,
} from '../v1';
import type { HarnessV2 } from '../v2/harness-v2';
import {
  asArray,
  asSchema,
  generateId,
  type InferToolSetContext,
  normalizeHeaders,
  validateTypes,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type ModelMessage,
  type SystemModelMessage,
  type ToolApprovalResponse,
  type ToolResultPart,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { mergeCallbacks, type ToolsContextSettings } from 'ai/internal';
import type {
  Agent,
  AgentCallParameters,
  AgentStreamParameters,
  GenerateTextResult,
  OutputInterface as Output,
  ReasoningFileOutput,
  ReasoningOutput,
  StopCondition,
  StreamTextResult,
} from 'ai';
import type {
  HarnessAgentSandboxConfig,
  HarnessAgentSandboxCreator,
  HarnessAgentSettings,
} from './harness-agent-settings';
import {
  HarnessAgent as HarnessAgentV2,
  type HarnessAgentDriveOutcome,
  type HarnessAgentReadStreamEnd,
  type HarnessAgentReadStreamStart,
  type HarnessAgentWithdrawResult,
} from './v2/harness-agent';
import type { HarnessAgentSession as HarnessAgentV2Session } from './v2/harness-agent-session';
import type { HarnessAllTools } from './harness-agent-tool-types';
import { HarnessAgentSession } from './harness-agent-session';
import type {
  HarnessAgentAdapter,
  HarnessAgentContinueTurnState,
  HarnessAgentPermissionMode,
  HarnessAgentPrompt,
  HarnessAgentResumeSessionState,
  HarnessAgentSkill,
  HarnessAgentToolSpec,
  HarnessSandboxTemplate,
} from './harness-agent-types';
import { collectHarnessAgentToolApprovalContinuations } from './harness-agent-tool-approval-continuation';
import { collectHarnessAgentToolResultContinuations } from './harness-agent-tool-result-continuation';
import {
  applyBootstrapRecipe,
  hashHarnessBootstrap,
} from './internal/bootstrap-recipe';
import {
  createSandboxBootstrapPlan,
  ensureSandboxDirectory,
  resolveSessionWorkDir,
  runSandboxBootstrap,
  validateSandboxBootstrapSettings,
} from './internal/sandbox-bootstrap';
import { buildObservability } from './internal/resolve-observability';
import {
  deferSandboxSession,
  deferSandboxSetup,
} from './internal/deferred-sandbox-setup';
import { validateLifecycleStateData } from './internal/lifecycle-state-validation';
import {
  permissionModeNeedsBuiltinSupport,
  resolvePermissionMode,
} from './internal/permission-mode';
import { resolveHarnessAgentToolFiltering } from './internal/tool-filtering';
import { resolveSandboxDefaultWorkingDirectory } from '../utils/resolve-sandbox-default-working-directory';
import { resolveSandboxHomeDir } from '../utils/sandbox-home-dir';
import { getRestrictedSandboxSession } from '../utils/get-restricted-sandbox-session';
import { harnessStateDirectoryPath } from '../utils/harness-state-directory-path';
import type { HarnessAgentLifecycleCallbacks } from './internal/turn-telemetry';
import { createHarnessSandboxTemplate } from './create-harness-sandbox-template';

export type { HarnessAllTools } from './harness-agent-tool-types';

/**
 * Required `session` extension on every `HarnessAgent.generate` /
 * `HarnessAgent.stream` call. The agent operates exclusively on the
 * `HarnessAgentSession` the caller passes in — it owns no session
 * state of its own.
 */
export interface HarnessAgentCallExtensions {
  /**
   * Active session returned by `agent.createSession(...)`. Drives the
   * underlying harness adapter for this turn.
   */
  session: HarnessAgentSession;
}

type HarnessAgentSessionFor<THarness extends HarnessAgentAdapter<any>> =
  THarness extends HarnessV2<any> ? HarnessAgentV2Session : HarnessAgentSession;

type HarnessAgentCallExtensionsFor<THarness extends HarnessAgentAdapter<any>> =
  {
    session: HarnessAgentSessionFor<THarness>;
  };

function isHarnessAgentV2Session(
  session: HarnessAgentSession | HarnessAgentV2Session,
): session is HarnessAgentV2Session {
  return 'sandboxId' in session;
}

type HarnessAgentCreateSessionOptions<
  TUserTools extends ToolSet,
  RUNTIME_CONTEXT extends Context,
> = {
  /**
   * Optional stable identifier for the underlying sandbox/session.
   * When omitted the agent generates one. Supply the original
   * `session.sessionId` together with `resumeFrom` to reattach a
   * previously ended session across processes.
   */
  sessionId?: string;
  /**
   * Resume payload returned by a prior `session.detach()` or
   * `session.stop()`. Must be accompanied by the original `sessionId`; the
   * framework validates it against `harness.lifecycleStateSchema` before
   * handing it to the adapter.
   */
  resumeFrom?: HarnessAgentResumeSessionState;
  /**
   * Continuation payload returned by a prior `session.suspendTurn()`. Must be
   * accompanied by the original `sessionId`; the framework validates it before
   * handing it to the adapter.
   */
  continueFrom?: HarnessAgentContinueTurnState;
  /**
   * Rebinds host-only tool context for an unfinished turn resumed with
   * `continueFrom` (directly or through `resumeFrom`). Tool context is not
   * serialized into lifecycle state because it may contain credentials or
   * non-serializable host objects.
   */
  toolsContext?: ToolsContextSettings<TUserTools>['toolsContext'];
  /**
   * Rebinds host-only runtime context for an unfinished turn resumed with
   * `continueFrom` (directly or through `resumeFrom`). Runtime context is
   * not serialized into lifecycle state.
   */
  runtimeContext?: RUNTIME_CONTEXT;
  /**
   * Optional existing sandbox session to run the harness in, or a
   * `HarnessAgentSandboxCreator` that creates it when it is needed. HarnessV2
   * can omit this and resolve the sandbox lazily from `sandboxId`.
   */
  sandboxSession?:
    | HarnessV1NetworkSandboxSession
    | SandboxSession
    | HarnessAgentSandboxCreator;
  /**
   * Stable identifier for a sandbox session when `sandboxSession` does not
   * expose an `id`, or when creating a HarnessV2 session without a sandbox
   * session object.
   */
  sandboxId?: string;
  /**
   * ID of the World run of an existing HarnessV2 session. When given, the
   * session is restored from that run instead of creating a new one. Only
   * supported with HarnessV2.
   */
  runId?: string;
  abortSignal?: AbortSignal;
};

function isHarnessV2Adapter<THarness extends HarnessAgentAdapter<any>>(
  harness: THarness,
): harness is Extract<THarness, HarnessV2<any>> {
  return harness.specificationVersion === 'harness-v2';
}

type HarnessAgentContinueTurnInput = {
  toolApprovalContinuations: readonly ToolApprovalResponse[];
  toolResultContinuations: readonly ToolResultPart[];
};

type PreparedHarnessAgentTurnSettings<
  THarness extends HarnessAgentAdapter<any>,
  TUserTools extends ToolSet,
> = {
  model: string | undefined;
  skills: ReadonlyArray<HarnessAgentSkill>;
  instructions: string | undefined;
  tools: HarnessAllTools<THarness, TUserTools>;
  toolsContext: InferToolSetContext<HarnessAllTools<THarness, TUserTools>>;
  activeTools: TUserTools;
  toolSpecs: HarnessAgentToolSpec[];
  builtinToolFiltering: HarnessV1BuiltinToolFiltering | undefined;
};

type PreparedHarnessAgentPromptTurnInput<
  THarness extends HarnessAgentAdapter<any>,
  TUserTools extends ToolSet,
  RUNTIME_CONTEXT extends Context,
> = PreparedHarnessAgentTurnSettings<THarness, TUserTools> & {
  prompt: HarnessAgentPrompt;
  runtimeContext: RUNTIME_CONTEXT;
};

type PreparedHarnessAgentContinueTurnInput<
  THarness extends HarnessAgentAdapter<any>,
  TUserTools extends ToolSet,
> = PreparedHarnessAgentTurnSettings<THarness, TUserTools> & {
  toolApprovalContinuations: readonly ToolApprovalResponse[];
  toolResultContinuations: readonly ToolResultPart[];
};

type HarnessAgentTurnResult<
  THarness extends HarnessAgentAdapter<any>,
  TUserTools extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> = {
  result: StreamTextResult<
    HarnessAllTools<THarness, TUserTools>,
    RUNTIME_CONTEXT,
    OUTPUT
  >;
  done: Promise<void>;
  ready: Promise<void>;
};

/**
 * AI SDK `Agent` implementation that drives a third-party agent runtime
 * through a harness adapter (Claude Code, Codex, …).
 *
 * Behaviour summary:
 *  - **Stateless definition.** Construct once at module scope. The agent
 *    holds the harness adapter, the merged tool surface, the sandbox
 *    provider and other config — never a live session. Per-call data
 *    (prompt, abort signal, the `HarnessAgentSession`) lives on
 *    `generate()` / `stream()`.
 *  - **Explicit sessions.** Callers spawn sessions with
 *    `agent.createSession(...)`, pass the returned
 *    `HarnessAgentSession` on every `generate` / `stream`, and end it via
 *    `session.detach()`, `session.stop()`, or `session.destroy()`.
 *  - **Cross-process resume.** `createSession({ sessionId, resumeFrom })`
 *    resumes from state previously returned by `session.detach()` or
 *    `session.stop()`. The framework validates `resumeFrom` against the
 *    harness's `lifecycleStateSchema` before handing it to the adapter.
 *    `createSession({ sessionId, continueFrom })` resumes from state returned
 *    by `session.suspendTurn()` before `continueStream()` /
 *    `continueGenerate()`.
 *  - **Host tool execution.** User tools passed in `settings.tools` are
 *    executed on the host whenever the underlying runtime calls them;
 *    the result is fed back to the harness via `submitToolResult`.
 *    Adapter builtin tools (e.g. Claude Code's `Bash`) pass through
 *    untouched.
 *  - **Sandbox propagation.** On `createSession`, the agent uses a
 *    caller-provided network or basic sandbox session when present; otherwise
 *    it calls the configured provider's `createSession()` (or
 *    `resumeSession()`). It passes the selected session into `doStart`. A
 *    tool-safe `SandboxSession` is handed to user-tool
 *    `execute()` calls via `experimental_sandbox`. Caller-provided sandboxes
 *    remain owned by the caller and are not stopped or destroyed by the
 *    harness layer.
 */
export class HarnessAgent<
  THarness extends HarnessAgentAdapter<any> = HarnessAgentAdapter,
  TUserTools extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
  CALL_OPTIONS = never,
> implements Agent<
  CALL_OPTIONS,
  HarnessAllTools<THarness, TUserTools>,
  RUNTIME_CONTEXT,
  OUTPUT
> {
  readonly version = 'agent-v1' as const;
  readonly id: string | undefined;

  /**
   * Merged tool set exposed to AI SDK consumers: harness builtins +
   * user-defined tools, with user tools overriding builtins on key
   * collision. Built once at construction time so the typed surface is
   * stable across calls.
   */
  readonly tools: HarnessAllTools<THarness, TUserTools>;

  /**
   * HarnessAgentSettings for this `HarnessAgent` implementation, i.e.
   * always using a `HarnessV1`. The newer `HarnessV2` spec relies on
   * the separate `HarnessAgent` implementation aliased `HarnessAgentV2`
   * here.
   */
  private readonly settings: HarnessAgentSettings<
    THarness,
    TUserTools,
    RUNTIME_CONTEXT,
    OUTPUT,
    CALL_OPTIONS
  > & { readonly harness: HarnessV1<any> };
  private readonly stopConditions: Array<
    StopCondition<HarnessAllTools<THarness, TUserTools>, RUNTIME_CONTEXT>
  >;
  private readonly sandboxConfig: HarnessAgentSandboxConfig;
  private readonly builtinToolFiltering:
    | HarnessV1BuiltinToolFiltering
    | undefined;
  private readonly permissionMode: HarnessAgentPermissionMode;
  private readonly headers: Readonly<Record<string, string>> | undefined;

  /**
   * Wrapped v2 implementation of `HarnessAgent`. This class entirely
   * proxies through to that class if the given harness is a `HarnessV2`.
   */
  private readonly harnessAgentV2:
    | HarnessAgentV2<
        Extract<THarness, HarnessV2<any>>,
        TUserTools,
        RUNTIME_CONTEXT,
        OUTPUT,
        CALL_OPTIONS
      >
    | undefined;

  constructor(
    inputSettings: HarnessAgentSettings<
      THarness,
      TUserTools,
      RUNTIME_CONTEXT,
      OUTPUT,
      CALL_OPTIONS
    > &
      (THarness extends HarnessV2<any> ? { harness: HarnessV2 } : unknown),
  ) {
    // If the given harness is a `HarnessV2`, create an instance of the
    // newer `HarnessAgent` implementation under the hood and proxy through
    // to it. The other properties in this class are then populated with
    // no-op values for TypeScript compliance.
    if (isHarnessV2Adapter(inputSettings.harness)) {
      const v2Settings = { ...inputSettings, harness: inputSettings.harness };
      const harnessAgentV2 = new HarnessAgentV2<
        Extract<THarness, HarnessV2<any>>,
        TUserTools,
        RUNTIME_CONTEXT,
        OUTPUT,
        CALL_OPTIONS
      >(v2Settings);
      this.harnessAgentV2 = harnessAgentV2;
      this.settings = {
        ...inputSettings,
        harness: {
          specificationVersion: 'harness-v1',
          harnessId: 'unused',
          builtinTools: {},
          doStart: async () => {
            throw new Error(
              'HarnessAgent: the fallback harness cannot start a session.',
            );
          },
        },
      } as HarnessAgentSettings<
        THarness,
        TUserTools,
        RUNTIME_CONTEXT,
        OUTPUT,
        CALL_OPTIONS
      > & { readonly harness: HarnessV1<any> };
      this.stopConditions = [];
      this.sandboxConfig = {};
      this.builtinToolFiltering = undefined;
      this.permissionMode = 'allow-all';
      this.headers = undefined;
      this.id = harnessAgentV2.id;
      this.tools = harnessAgentV2.tools as HarnessAllTools<
        THarness,
        TUserTools
      >;
      return;
    }

    if (inputSettings.mcpServers !== undefined) {
      throw new Error(
        'HarnessAgent: top-level `mcpServers` is only supported with HarnessV2. Configure MCP servers on the individual harness instead.',
      );
    }

    if (inputSettings.world !== undefined) {
      throw new Error(
        'HarnessAgent: `world` is only supported with HarnessV2.',
      );
    }

    if (inputSettings.getSandboxSession !== undefined) {
      throw new Error(
        'HarnessAgent: `getSandboxSession` is only supported with HarnessV2.',
      );
    }

    this.harnessAgentV2 = undefined;
    const settings = inputSettings as HarnessAgentSettings<
      THarness,
      TUserTools,
      RUNTIME_CONTEXT,
      OUTPUT,
      CALL_OPTIONS
    > & { readonly harness: HarnessV1<any> };

    if (settings.sandbox != null) {
      console.warn(
        'HarnessAgent: `sandbox` is deprecated. Supply `sandboxSession` to createSession() instead.',
      );
    }
    const sandboxConfig = resolveSandboxConfig(settings);
    if (sandboxConfig.trustPolicy !== undefined) {
      throw new Error(
        'HarnessAgent: `sandboxConfig.trustPolicy` is only supported with HarnessV2 adapters.',
      );
    }
    validateSandboxBootstrapSettings(sandboxConfig);
    this.settings = settings;
    this.stopConditions =
      settings.stopWhen == null ? [] : asArray(settings.stopWhen);
    this.sandboxConfig = sandboxConfig;
    const forbiddenHeaders = new Set([
      'authorization',
      'x-api-key',
      'user-agent',
      'x-client-app',
    ]);
    const forbiddenHeader = Object.keys(settings.headers ?? {})
      .map(name => name.toLowerCase())
      .find(name => forbiddenHeaders.has(name));
    if (forbiddenHeader != null) {
      throw new Error(
        `HarnessAgent: \`headers\` must not include the managed header \`${forbiddenHeader}\`.`,
      );
    }
    const headers = normalizeHeaders(settings.headers);
    this.headers = Object.keys(headers).length === 0 ? undefined : headers;
    this.id = settings.id;
    const userTools = settings.tools ?? ({} as TUserTools);
    assertNoReservedQuestionTool({
      harness: settings.harness,
      userTools,
    });
    this.permissionMode = resolvePermissionMode({
      permissionMode: settings.permissionMode,
    });
    const tools = {
      ...settings.harness.builtinTools,
      ...userTools,
    } as HarnessAllTools<THarness, TUserTools>;
    const toolFiltering = resolveHarnessAgentToolFiltering({
      harness: settings.harness,
      userTools,
      allTools: tools,
      activeTools: settings.activeTools,
      inactiveTools: settings.inactiveTools,
    });
    this.builtinToolFiltering = toolFiltering.builtinToolFiltering;
    if (
      Object.keys(settings.harness.builtinTools).length > 0 &&
      permissionModeNeedsBuiltinSupport({
        permissionMode: this.permissionMode,
      }) &&
      settings.harness.supportsBuiltinToolApprovals !== true
    ) {
      throw new HarnessCapabilityUnsupportedError({
        message: `Harness '${settings.harness.harnessId}' does not support built-in tool approval requests; use permissionMode: 'allow-all'.`,
        harnessId: settings.harness.harnessId,
      });
    }
    this.tools = tools;
  }

  /** Identifier of the harness backing this agent. */
  get harnessId(): string {
    if (this.harnessAgentV2 != null) return this.harnessAgentV2.harnessId;
    return this.settings.harness.harnessId;
  }

  /** Whether this agent parses completed turns with its configured output. */
  get hasOutput(): boolean {
    if (this.harnessAgentV2 != null) return this.harnessAgentV2.hasOutput;
    return this.settings.output != null;
  }

  getSandboxTemplate(): Promise<HarnessSandboxTemplate | undefined> {
    if (this.harnessAgentV2 != null) {
      return this.harnessAgentV2.getSandboxTemplate();
    }
    return createHarnessSandboxTemplate({
      harnesses: [this.settings.harness],
      sandboxConfig: this.sandboxConfig,
    });
  }

  /**
   * Start a fresh session, or resume from state previously returned by
   * `session.detach()` or `session.stop()`. The returned
   * `HarnessAgentSession` must be passed to subsequent `generate` / `stream`
   * calls; end it with `session.detach()`, `session.stop()`, or
   * `session.destroy()`.
   */
  createSession(
    options?: HarnessAgentCreateSessionOptions<TUserTools, RUNTIME_CONTEXT>,
  ): Promise<HarnessAgentSessionFor<THarness>>;
  async createSession(
    options?: HarnessAgentCreateSessionOptions<TUserTools, RUNTIME_CONTEXT>,
  ): Promise<HarnessAgentSession | HarnessAgentV2Session> {
    if (this.harnessAgentV2 != null) {
      if (
        options?.sandboxSession != null &&
        'createSandboxSession' in options.sandboxSession
      ) {
        throw new Error(
          'HarnessAgent.createSession: `HarnessAgentSandboxCreator` is not supported with HarnessV2.',
        );
      }

      return this.harnessAgentV2.createSession({
        sessionId: options?.sessionId,
        sandboxId: options?.sandboxId,
        sandboxSession: options?.sandboxSession,
        runId: options?.runId,
      });
    }

    if (options?.sandboxId != null) {
      throw new Error(
        'HarnessAgent.createSession: `sandboxId` is only supported with HarnessV2.',
      );
    }

    if (options?.runId != null) {
      throw new Error(
        'HarnessAgent.createSession: `runId` is only supported with HarnessV2.',
      );
    }

    const sessionId = options?.sessionId ?? generateId();
    const resumeFrom = options?.resumeFrom;
    const continueFrom = options?.continueFrom;
    const providedSandboxSession = options?.sandboxSession;
    const abortSignal = options?.abortSignal;
    const harness = this.settings.harness;
    const sandboxProvider = this.settings.sandbox;
    const ownsSandboxLifecycle = providedSandboxSession == null;

    if (resumeFrom != null && continueFrom != null) {
      throw new Error(
        'HarnessAgent.createSession: pass either `resumeFrom` or `continueFrom`, not both.',
      );
    }

    let validatedResumeFrom: HarnessAgentResumeSessionState | undefined;
    if (resumeFrom != null) {
      validatedResumeFrom = await validateLifecycleStateData({
        harness,
        state: resumeFrom,
        expectedType: 'resume-session',
      });
    }

    let validatedContinueFrom: HarnessAgentContinueTurnState | undefined;
    if (continueFrom != null) {
      validatedContinueFrom = await validateLifecycleStateData({
        harness,
        state: continueFrom,
        expectedType: 'continue-turn',
      });
    }

    const effectiveContinueFrom =
      validatedContinueFrom ?? validatedResumeFrom?.continueFrom;
    if (options?.toolsContext != null && effectiveContinueFrom == null) {
      throw new Error(
        'HarnessAgent.createSession: `toolsContext` can only rebind an unfinished turn from `continueFrom` or `resumeFrom`.',
      );
    }
    const isResumedSession =
      validatedResumeFrom != null || effectiveContinueFrom != null;

    // Acquires the concrete sandbox session, either by starting fresh and then
    // creating a post-bootstrap snapshot, or by reusing a previously created
    // snapshot based on the bootstrap-based hashes.
    let sandboxSession: HarnessV1NetworkSandboxSession | SandboxSession;
    let sessionWorkDir: string;
    let recipe: HarnessV1Bootstrap | undefined;
    // The session handed to the adapter and the host tools. For a harness with
    // a bootstrap recipe it is `sandboxSession`, set up before the adapter
    // starts. Otherwise it wraps the sandbox so the setup, and for a
    // `HarnessAgentSandboxCreator` the sandbox creation too, waits for the
    // first file, exec, or spawn operation.
    let adapterSandboxSession:
      | HarnessV1NetworkSandboxSession
      | SandboxSession
      | undefined;
    const setupSandboxSession = async ({
      session,
      abortSignal,
    }: {
      session: HarnessV1NetworkSandboxSession | SandboxSession;
      abortSignal?: AbortSignal;
    }) => {
      const restrictedSandboxSession = getRestrictedSandboxSession(session);
      await runSandboxBootstrap({
        session: restrictedSandboxSession,
        workDir: this.sandboxConfig.workDir,
        onBootstrap: this.sandboxConfig.onBootstrap,
        bootstrapHash: this.sandboxConfig.bootstrapHash,
        skipOnBootstrapIfMarked: true,
        abortSignal,
      });
      await ensureSandboxDirectory({
        session,
        workDir: sessionWorkDir,
        abortSignal,
      });
      if (this.sandboxConfig.onSession != null) {
        await this.sandboxConfig.onSession({
          session: restrictedSandboxSession,
          sessionWorkDir,
          abortSignal,
        });
      }
    };

    if (providedSandboxSession != null) {
      sessionWorkDir = resolveSessionWorkDir({
        defaultWorkingDirectory:
          'createSandboxSession' in providedSandboxSession
            ? providedSandboxSession.defaultWorkingDirectory
            : await resolveSandboxDefaultWorkingDirectory({
                sandboxSession: providedSandboxSession,
                abortSignal,
              }),
        harnessId: harness.harnessId,
        sessionId,
        workDir: this.sandboxConfig.workDir,
      });

      recipe = await harness.getBootstrap?.({ abortSignal });
      if (!('createSandboxSession' in providedSandboxSession)) {
        sandboxSession = providedSandboxSession;
      } else if (recipe == null) {
        // The lazy session is a plain `SandboxSession` without the network
        // methods of `HarnessV1NetworkSandboxSession`, because they cannot be
        // answered before the sandbox exists. Only bridge-backed harnesses that
        // run inside the sandbox need them, and those declare a bootstrap
        // recipe, so they take the branch below and get the created session.
        adapterSandboxSession = deferSandboxSession({
          defaultWorkingDirectory:
            providedSandboxSession.defaultWorkingDirectory,
          createSandboxSession: providedSandboxSession.createSandboxSession,
          setupSandboxSession,
        });
        sandboxSession = adapterSandboxSession;
      } else {
        sandboxSession = await providedSandboxSession.createSandboxSession({
          abortSignal,
        });
      }
      const toolSafeSandboxSession =
        getRestrictedSandboxSession(sandboxSession);
      if (recipe != null) {
        const recipeIdentity = await hashHarnessBootstrap(recipe);
        try {
          await applyBootstrapRecipe({
            session: toolSafeSandboxSession,
            recipe,
            identity: recipeIdentity,
            // Harness infrastructure always lives under the sandbox's own
            // HOME, never the session's working directory.
            stateDirectory: harnessStateDirectoryPath({
              sandboxHomeDir: await resolveSandboxHomeDir({
                sandbox: toolSafeSandboxSession,
                abortSignal,
              }),
            }),
            abortSignal,
          });
        } catch (err) {
          await cleanupAfterStartFailure({
            sandboxSession,
            ownsSandboxLifecycle,
          });
          throw err;
        }
      }
    } else {
      if (sandboxProvider == null) {
        throw new Error(
          'HarnessAgent.createSession: configure `sandbox` on HarnessAgent or pass `sandboxSession` to createSession().',
        );
      }

      recipe = await harness.getBootstrap?.({ abortSignal });
      if (isResumedSession) {
        if (sandboxProvider.resumeSession == null) {
          throw new HarnessCapabilityUnsupportedError({
            message: `Sandbox provider '${sandboxProvider.providerId}' does not support resume.`,
            harnessId: harness.harnessId,
          });
        }
        const resumedSandboxSession = await sandboxProvider.resumeSession({
          sessionId,
          abortSignal,
        });
        sandboxSession = resumedSandboxSession;
        sessionWorkDir = resolveSessionWorkDir({
          defaultWorkingDirectory:
            resumedSandboxSession.defaultWorkingDirectory,
          harnessId: harness.harnessId,
          sessionId,
          workDir: this.sandboxConfig.workDir,
        });

        // Ensure the harness bootstrap recipe on resumed sessions too. The
        // marker is keyed by recipe identity, so a resume whose bootstrap is
        // already current costs one file read, while a resume into a sandbox
        // bootstrapped by an older adapter build — a snapshot that outlived
        // the harness version that made it — would otherwise keep running a
        // stale bridge against a newer host, silently missing whatever the
        // newer protocol added.
        if (recipe != null) {
          const recipeIdentity = await hashHarnessBootstrap(recipe);
          try {
            await applyBootstrapRecipe({
              session: resumedSandboxSession.restricted(),
              recipe,
              identity: recipeIdentity,
              // Harness infrastructure always lives under the sandbox's own
              // HOME, never the working directory.
              stateDirectory: harnessStateDirectoryPath({
                sandboxHomeDir: await resolveSandboxHomeDir({
                  sandbox: resumedSandboxSession,
                  abortSignal,
                }),
              }),
              abortSignal,
            });
          } catch (err) {
            await cleanupAfterStartFailure({
              sandboxSession,
              ownsSandboxLifecycle,
            });
            throw err;
          }
        }
      } else {
        // Defines the hashes based on both harness bootstrap recipe and
        // consumer-defined onBootstrap callback.
        const sandboxBootstrapPlan = await createSandboxBootstrapPlan({
          recipe,
          settings: this.sandboxConfig,
        });

        const createdSandboxSession = await sandboxProvider.createSession({
          sessionId,
          abortSignal,
          identity: sandboxBootstrapPlan.identity,
          onFirstCreate: sandboxBootstrapPlan.onFirstCreate,
        });
        sandboxSession = createdSandboxSession;
        sessionWorkDir = resolveSessionWorkDir({
          defaultWorkingDirectory:
            createdSandboxSession.defaultWorkingDirectory,
          harnessId: harness.harnessId,
          sessionId,
          workDir: sandboxBootstrapPlan.workDir,
        });

        // In case the sandbox session was created with a custom sandbox, or in
        // case the sandbox provider doesn't respect `onFirstCreate`, we still
        // have to ensure the harness bootstrap recipe has run. In the common
        // scenario, this will be a cheap no-op based on just a marker check.
        if (
          sandboxBootstrapPlan.recipe != null &&
          sandboxBootstrapPlan.recipeIdentity != null
        ) {
          try {
            await applyBootstrapRecipe({
              session: createdSandboxSession.restricted(),
              recipe: sandboxBootstrapPlan.recipe,
              identity: sandboxBootstrapPlan.recipeIdentity,
              // Harness infrastructure always lives under the sandbox's own
              // HOME, never the working directory.
              stateDirectory: harnessStateDirectoryPath({
                sandboxHomeDir: await resolveSandboxHomeDir({
                  sandbox: createdSandboxSession,
                  abortSignal,
                }),
              }),
              abortSignal,
            });
          } catch (err) {
            await cleanupAfterStartFailure({
              sandboxSession,
              ownsSandboxLifecycle,
            });
            throw err;
          }
        }
      }
    }

    if (recipe != null) {
      try {
        await setupSandboxSession({ session: sandboxSession, abortSignal });
      } catch (err) {
        await cleanupAfterStartFailure({
          sandboxSession,
          ownsSandboxLifecycle,
        });
        throw err;
      }
    }
    // Without a recipe, an existing sandbox still defers its setup to the
    // first sandbox operation.
    adapterSandboxSession ??=
      recipe == null
        ? deferSandboxSetup({
            sandboxSession,
            setup: () => setupSandboxSession({ session: sandboxSession }),
          })
        : sandboxSession;

    try {
      const baseStartOptions = {
        sessionId,
        ...(this.headers == null ? {} : { headers: this.headers }),
        resumeFrom: validatedResumeFrom,
        continueFrom: effectiveContinueFrom,
        permissionMode: this.permissionMode,
        builtinToolFiltering: this.builtinToolFiltering,
        abortSignal,
        observability: buildObservability({ settings: this.settings }),
      };
      const underlyingSession = await harness.doStart({
        ...baseStartOptions,
        sandboxSession: adapterSandboxSession,
        sessionWorkDir,
      });
      return new HarnessAgentSession({
        sessionId,
        harness,
        underlyingSession,
        sandboxSession: adapterSandboxSession,
        ownsSandboxLifecycle,
        sessionWorkDir,
        toolApproval: this.settings.toolApproval,
        pendingToolApprovals: effectiveContinueFrom?.pendingToolApprovals,
        pendingToolResults: effectiveContinueFrom?.pendingToolResults,
        turnSettings: effectiveContinueFrom?.turnSettings,
        resumedToolsContext: options?.toolsContext,
        resumedRuntimeContext: options?.runtimeContext,
        turnState:
          effectiveContinueFrom == null
            ? 'idle'
            : effectiveContinueFrom.pendingToolApprovals != null &&
                effectiveContinueFrom.pendingToolApprovals.length > 0
              ? 'awaiting-approval'
              : effectiveContinueFrom.pendingToolResults != null &&
                  effectiveContinueFrom.pendingToolResults.length > 0
                ? 'awaiting-tool-result'
                : 'suspended',
      });
    } catch (error) {
      await cleanupAfterStartFailure({
        sandboxSession,
        ownsSandboxLifecycle,
      });
      throw error;
    }
  }

  async generate(
    input: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensionsFor<THarness>,
  ): Promise<
    GenerateTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    if (this.harnessAgentV2 != null) {
      const { session, ...callOptions } = input;
      if (!isHarnessAgentV2Session(session)) {
        throw new Error(
          'HarnessAgent: the session does not match the configured harness.',
        );
      }
      return this.harnessAgentV2.generate({ ...callOptions, session });
    }

    if (!(input.session instanceof HarnessAgentSession)) {
      throw new Error(
        'HarnessAgent: the session does not match the configured harness.',
      );
    }
    const options = { ...input, session: input.session };
    const continueTurnInput = this._resolveContinueTurnInput(options);
    const runtimeContext =
      this.settings.runtimeContext ?? ({} as RUNTIME_CONTEXT);
    const { result, done } =
      continueTurnInput == null
        ? await this._startPromptTurn({ options })
        : await this._startContinueTurn({
            session: options.session,
            turnInput: continueTurnInput,
            runtimeContext,
            abortSignal: options.abortSignal,
          });
    await done;
    return this._toGenerateResult(result);
  }

  async stream(
    input: AgentStreamParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensionsFor<THarness>,
  ): Promise<
    StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    if (this.harnessAgentV2 != null) {
      const { session, ...callOptions } = input;
      if (!isHarnessAgentV2Session(session)) {
        throw new Error(
          'HarnessAgent: the session does not match the configured harness.',
        );
      }
      return this.harnessAgentV2.stream({ ...callOptions, session });
    }

    if (!(input.session instanceof HarnessAgentSession)) {
      throw new Error(
        'HarnessAgent: the session does not match the configured harness.',
      );
    }
    const options = { ...input, session: input.session };
    const continueTurnInput = this._resolveContinueTurnInput(options);
    const runtimeContext =
      this.settings.runtimeContext ?? ({} as RUNTIME_CONTEXT);
    const { result, ready } =
      continueTurnInput == null
        ? await this._startPromptTurn({ options })
        : await this._startContinueTurn({
            session: options.session,
            turnInput: continueTurnInput,
            runtimeContext,
            abortSignal: options.abortSignal,
          });
    await ready;
    return result;
  }

  /**
   * Whether this agent runs durably: true if it was given a `world` other than
   * an `InMemoryWorld`, which is only supported with HarnessV2. A durable
   * agent's sessions survive process restarts and crashes, and background
   * drives continue their turns.
   */
  isDurable(): boolean {
    return this.harnessAgentV2?.isDurable() ?? false;
  }

  /**
   * Runs one drive of a HarnessV2 session without submitting a prompt,
   * continuing its unfinished turn after recovering from a crash, or starting
   * the turn of a prompt that has not started one. Only supported with
   * HarnessV2.
   */
  drive(options: {
    session: HarnessAgentV2Session;
    queueJobId?: string;
  }): Promise<HarnessAgentDriveOutcome> {
    if (this.harnessAgentV2 == null) {
      return Promise.reject(
        new Error('HarnessAgent: drive() is only supported with HarnessV2.'),
      );
    }
    return this.harnessAgentV2.drive(options);
  }

  /**
   * Appends a `prompt` submission to a HarnessV2 session's log without
   * starting a drive, in any process. Only supported with HarnessV2.
   */
  async prompt(options: {
    session: HarnessAgentV2Session;
    prompt: string | Array<ModelMessage>;
  }): Promise<{ readonly submissionId: string }> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: prompt() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.prompt(options);
  }

  /**
   * Reads a HarnessV2 session's stream without driving the session. Only
   * supported with HarnessV2.
   */
  async readStream(options: {
    session: HarnessAgentV2Session;
    start?: HarnessAgentReadStreamStart;
    end?: HarnessAgentReadStreamEnd;
    abortSignal?: AbortSignal;
  }): Promise<
    StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: readStream() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.readStream(options);
  }

  /**
   * Appends a `steer` submission to a HarnessV2 session's log without starting
   * a drive, in any process. Rejects when the session has no open turn. Only
   * supported with HarnessV2.
   */
  async steer(options: {
    session: HarnessAgentV2Session;
    prompt: string | Array<ModelMessage>;
  }): Promise<{ readonly submissionId: string }> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: steer() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.steer(options);
  }

  /**
   * Cancels the running turn of a HarnessV2 session, in any process. Only
   * supported with HarnessV2.
   */
  async cancel(options: {
    session: HarnessAgentV2Session;
  }): Promise<{ readonly submissionId: string }> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: cancel() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.cancel(options);
  }

  /**
   * Withdraws a previously submitted prompt, steering message, or cancel from
   * a HarnessV2 session before delivery, without starting a drive, in any
   * process. Only supported with HarnessV2.
   */
  async withdraw(options: {
    session: HarnessAgentV2Session;
    submissionId: string;
  }): Promise<HarnessAgentWithdrawResult> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: withdraw() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.withdraw(options);
  }

  /**
   * Records responses to tool approval requests of a HarnessV2 session's
   * running turn, without starting a drive, in any process. Only supported
   * with HarnessV2.
   */
  async respondToToolApprovals(options: {
    session: HarnessAgentV2Session;
    responses: ReadonlyArray<{
      approvalId: string;
      approved: boolean;
      reason?: string;
    }>;
  }): Promise<void> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: respondToToolApprovals() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.respondToToolApprovals(options);
  }

  /**
   * Crashes the process of the drive running a HarnessV2 session's current
   * turn, for testing crash recovery. Only supported with HarnessV2.
   */
  async experimental_crash(options: {
    session: HarnessAgentV2Session;
    recordCrash?: boolean;
  }): Promise<void> {
    if (this.harnessAgentV2 == null) {
      throw new Error(
        'HarnessAgent: experimental_crash() is only supported with HarnessV2.',
      );
    }
    return this.harnessAgentV2.experimental_crash(options);
  }

  /**
   * Continue the in-flight turn **without a new prompt**, draining it like
   * {@link generate}. Used after `createSession({ continueFrom })` to finish
   * consuming a turn that crossed a process boundary.
   */
  async continueGenerate(options: {
    session: HarnessAgentSession;
    toolApprovalContinuations?: readonly ToolApprovalResponse[];
    toolResultContinuations?: readonly ToolResultPart[];
    abortSignal?: AbortSignal;
  }): Promise<
    GenerateTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    if (this.harnessAgentV2 != null) {
      throw new Error(
        'HarnessAgent: continueGenerate() is not supported with HarnessV2.',
      );
    }

    const runtimeContext =
      this.settings.runtimeContext ?? ({} as RUNTIME_CONTEXT);
    const { result, done } = await this._startContinueTurn({
      session: options.session,
      turnInput: {
        toolApprovalContinuations: options.toolApprovalContinuations ?? [],
        toolResultContinuations: options.toolResultContinuations ?? [],
      },
      runtimeContext,
      abortSignal: options.abortSignal,
    });
    await done;
    return this._toGenerateResult(result);
  }

  /**
   * Continue the in-flight turn **without a new prompt**, streaming its events
   * like {@link stream}. Used to keep consuming a turn that is still running
   * (or finished) in the runtime after a process boundary — the workflow slice
   * loop calls this on every slice after the first. Routes through the adapter's
   * `doContinueTurn`; what it can guarantee (lossless attach vs. lossy rerun)
   * follows from how the adapter resumed the session.
   */
  async continueStream(options: {
    session: HarnessAgentSession;
    toolApprovalContinuations?: readonly ToolApprovalResponse[];
    toolResultContinuations?: readonly ToolResultPart[];
    abortSignal?: AbortSignal;
  }): Promise<
    StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    if (this.harnessAgentV2 != null) {
      throw new Error(
        'HarnessAgent: continueStream() is not supported with HarnessV2.',
      );
    }

    const runtimeContext =
      this.settings.runtimeContext ?? ({} as RUNTIME_CONTEXT);
    const { result, ready } = await this._startContinueTurn({
      session: options.session,
      turnInput: {
        toolApprovalContinuations: options.toolApprovalContinuations ?? [],
        toolResultContinuations: options.toolResultContinuations ?? [],
      },
      runtimeContext,
      abortSignal: options.abortSignal,
    });
    await ready;
    return result;
  }

  /**
   * Submit another user message to a currently running session turn.
   *
   * The returned promise resolves after the runtime has accepted the message
   * for its next safe input boundary. Output caused by the message remains in
   * the current turn's stream.
   */
  async experimental_steer(options: {
    session: HarnessAgentSession;
    text: string;
  }): Promise<void> {
    if (this.harnessAgentV2 != null) {
      throw new Error(
        'HarnessAgent: experimental_steer() is not supported with HarnessV2.',
      );
    }

    await options.session.experimental_steerTurn(options.text);
  }

  // ─── Internals ──────────────────────────────────────────────────────

  private async _startPromptTurn(input: {
    options: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensions;
  }): Promise<
    HarnessAgentTurnResult<THarness, TUserTools, RUNTIME_CONTEXT, OUTPUT>
  > {
    const turnInput = await this._preparePromptTurnInput(input.options);
    const responseFormat = await this._resolveResponseFormat();

    return input.options.session.promptTurn<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >({
      ...this._buildTurnOptions({
        turnSettings: turnInput,
        runtimeContext: turnInput.runtimeContext,
        abortSignal: input.options.abortSignal,
        responseFormat,
        callbacks: this._resolveLifecycleCallbacks(input.options),
      }),
      prompt: turnInput.prompt,
    });
  }

  private async _startContinueTurn(input: {
    session: HarnessAgentSession;
    turnInput: HarnessAgentContinueTurnInput;
    runtimeContext: RUNTIME_CONTEXT;
    abortSignal: AbortSignal | undefined;
  }): Promise<
    HarnessAgentTurnResult<THarness, TUserTools, RUNTIME_CONTEXT, OUTPUT>
  > {
    const turnInput = this._prepareContinueTurnInput(input.turnInput);
    const responseFormat = await this._resolveResponseFormat();

    return input.session.continueTurn<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >({
      ...this._buildTurnOptions({
        turnSettings: turnInput,
        runtimeContext: input.runtimeContext,
        abortSignal: input.abortSignal,
        responseFormat,
        callbacks: this._resolveLifecycleCallbacks(),
      }),
      toolApprovalContinuations: turnInput.toolApprovalContinuations,
      toolResultContinuations: turnInput.toolResultContinuations,
    });
  }

  private _buildTurnOptions(input: {
    turnSettings: PreparedHarnessAgentTurnSettings<THarness, TUserTools>;
    runtimeContext: RUNTIME_CONTEXT;
    abortSignal: AbortSignal | undefined;
    responseFormat: HarnessV1ResponseFormat | undefined;
    callbacks: HarnessAgentLifecycleCallbacks<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >;
  }) {
    return {
      model: input.turnSettings.model,
      skills: input.turnSettings.skills,
      instructions: input.turnSettings.instructions,
      tools: input.turnSettings.tools,
      toolsContext: input.turnSettings.toolsContext,
      activeTools: input.turnSettings.activeTools,
      toolSpecs: input.turnSettings.toolSpecs,
      builtinToolFiltering: input.turnSettings.builtinToolFiltering,
      runtimeContext: input.runtimeContext,
      abortSignal: input.abortSignal,
      responseFormat: input.responseFormat,
      output: this.settings.output,
      telemetry: this.settings.telemetry,
      callbacks: input.callbacks,
      stopConditions: this.stopConditions,
    };
  }

  private _resolveLifecycleCallbacks(
    call?: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    >,
  ): HarnessAgentLifecycleCallbacks<
    HarnessAllTools<THarness, TUserTools>,
    RUNTIME_CONTEXT,
    OUTPUT
  > {
    return {
      onStart: mergeCallbacks(
        this.settings.onStart,
        call?.onStart ?? call?.experimental_onStart,
      ),
      onStepStart: mergeCallbacks(
        this.settings.onStepStart,
        call?.onStepStart ?? call?.experimental_onStepStart,
      ),
      onLanguageModelCallStart: this.settings.onLanguageModelCallStart,
      onLanguageModelCallEnd: this.settings.onLanguageModelCallEnd,
      onToolExecutionStart: mergeCallbacks(
        this.settings.onToolExecutionStart,
        call?.onToolExecutionStart ?? call?.experimental_onToolCallStart,
      ),
      onToolExecutionEnd: mergeCallbacks(
        this.settings.onToolExecutionEnd,
        call?.onToolExecutionEnd ?? call?.experimental_onToolCallFinish,
      ),
      onStepEnd: mergeCallbacks(
        this.settings.onStepEnd,
        call?.onStepEnd ?? call?.onStepFinish,
      ),
      onEnd: mergeCallbacks(this.settings.onEnd, call?.onEnd ?? call?.onFinish),
    };
  }

  private _resolveContinueTurnInput(options: {
    prompt?: string | ModelMessage[];
    messages?: ModelMessage[];
  }): HarnessAgentContinueTurnInput | undefined {
    if (typeof options.prompt === 'string') {
      return undefined;
    }
    const messages = Array.isArray(options.prompt)
      ? options.prompt
      : options.messages;
    if (Array.isArray(messages)) {
      const toolApprovalContinuations =
        collectHarnessAgentToolApprovalContinuations({ messages });
      const toolResultContinuations =
        collectHarnessAgentToolResultContinuations({ messages });
      if (
        toolApprovalContinuations.length > 0 ||
        toolResultContinuations.length > 0
      ) {
        return {
          toolApprovalContinuations,
          toolResultContinuations,
        };
      }
    }
  }

  /*
   * Reduce AI SDK input to the single user message the harness should run
   * for this turn. The harness session owns prior-turn state (system
   * prompt, assistant turns, tool results) — we never replay it. A bare
   * string is forwarded as-is; a message array is collapsed to its last
   * `role: 'user'` entry. Inputs whose only messages are non-user (system,
   * assistant, tool) have no fresh user input and are rejected.
   */
  private _resolvePromptTurnInput(options: {
    prompt?: string | ModelMessage[];
    messages?: ModelMessage[];
  }): HarnessAgentPrompt {
    if (typeof options.prompt === 'string') {
      return options.prompt;
    }
    const messages = Array.isArray(options.prompt)
      ? options.prompt
      : options.messages;
    if (Array.isArray(messages)) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role === 'user') return message;
      }
      throw new Error(
        'HarnessAgent: messages must contain at least one `role: "user"` entry.',
      );
    }
    throw new Error('HarnessAgent: either `prompt` or `messages` is required.');
  }

  private async _preparePromptTurnInput(
    options: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensions,
  ): Promise<
    PreparedHarnessAgentPromptTurnInput<THarness, TUserTools, RUNTIME_CONTEXT>
  > {
    let callOptions = options;
    if (
      this.settings.callOptionsSchema != null &&
      options.options !== undefined
    ) {
      const validatedOptions = await validateTypes({
        value: options.options,
        schema: this.settings.callOptionsSchema,
        context: { field: 'options' },
      });
      callOptions = {
        ...options,
        options: validatedOptions,
      } as unknown as typeof options;
    }

    const {
      session: _session,
      abortSignal: _abortSignal,
      timeout: _timeout,
      onStart: _onStart,
      experimental_onStart: _experimentalOnStart,
      onStepStart: _onStepStart,
      experimental_onStepStart: _experimentalOnStepStart,
      onToolExecutionStart: _onToolExecutionStart,
      experimental_onToolCallStart: _experimentalOnToolCallStart,
      onToolExecutionEnd: _onToolExecutionEnd,
      experimental_onToolCallFinish: _experimentalOnToolCallFinish,
      onStepEnd: _onStepEnd,
      onStepFinish: _onStepFinish,
      onEnd: _onEnd,
      onFinish: _onFinish,
      experimental_sandbox: _experimentalSandbox,
      ...promptOptions
    } = callOptions;

    const baseCallArgs = {
      model: this.settings.model,
      skills: this.settings.skills,
      instructions: this.settings.instructions,
      tools: this.settings.tools,
      runtimeContext: this.settings.runtimeContext,
      toolsContext:
        this.settings.toolsContext ?? ({} as InferToolSetContext<TUserTools>),
      ...promptOptions,
    };
    const preparedCallArgs =
      (await this.settings.prepareCall?.(
        baseCallArgs as Parameters<
          NonNullable<
            HarnessAgentSettings<
              THarness,
              TUserTools,
              RUNTIME_CONTEXT,
              OUTPUT,
              CALL_OPTIONS
            >['prepareCall']
          >
        >[0],
      )) ?? baseCallArgs;
    if (this._resolveContinueTurnInput(preparedCallArgs) != null) {
      throw new Error(
        'HarnessAgent.prepareCall must return a fresh user prompt, not a tool continuation.',
      );
    }

    return {
      prompt: this._resolvePromptTurnInput(preparedCallArgs),
      runtimeContext:
        preparedCallArgs.runtimeContext ?? ({} as RUNTIME_CONTEXT),
      ...this._prepareTurnSettings({
        model: preparedCallArgs.model,
        skills: preparedCallArgs.skills,
        instructions: preparedCallArgs.instructions,
        tools: preparedCallArgs.tools,
        toolsContext: preparedCallArgs.toolsContext,
      }),
    };
  }

  private _prepareContinueTurnInput(options: {
    toolApprovalContinuations?: readonly ToolApprovalResponse[];
    toolResultContinuations?: readonly ToolResultPart[];
  }): PreparedHarnessAgentContinueTurnInput<THarness, TUserTools> {
    return {
      ...this._prepareTurnSettings({
        model: this.settings.model,
        skills: this.settings.skills,
        instructions: this.settings.instructions,
        tools: this.settings.tools,
        toolsContext: this.settings.toolsContext,
      }),
      toolApprovalContinuations: options.toolApprovalContinuations ?? [],
      toolResultContinuations: options.toolResultContinuations ?? [],
    };
  }

  private _prepareTurnSettings(options: {
    model?: string;
    skills?: ReadonlyArray<HarnessAgentSkill>;
    instructions?: string | SystemModelMessage;
    tools?: TUserTools;
    toolsContext?: InferToolSetContext<TUserTools>;
  }): PreparedHarnessAgentTurnSettings<THarness, TUserTools> {
    const userTools = options.tools ?? ({} as TUserTools);
    assertNoReservedQuestionTool({
      harness: this.settings.harness,
      userTools,
    });
    const tools = {
      ...this.settings.harness.builtinTools,
      ...userTools,
    } as HarnessAllTools<THarness, TUserTools>;
    const toolFiltering = resolveHarnessAgentToolFiltering({
      harness: this.settings.harness,
      userTools,
      allTools: tools,
      activeTools: this.settings.activeTools,
      inactiveTools: this.settings.inactiveTools,
    });
    return {
      model: options.model,
      skills: options.skills ?? [],
      instructions:
        typeof options.instructions === 'string'
          ? options.instructions
          : options.instructions?.content,
      tools,
      toolsContext: (options.toolsContext ?? {}) as InferToolSetContext<
        HarnessAllTools<THarness, TUserTools>
      >,
      activeTools: toolFiltering.activeUserTools,
      toolSpecs: this._toToolSpecs(toolFiltering.activeUserTools),
      builtinToolFiltering: toolFiltering.builtinToolFiltering,
    };
  }

  /*
   * Wire-format projection of user-defined tools only. Harness builtins are
   * executed by the runtime and the bridge already knows about them — we
   * never re-declare them over the wire.
   */
  private _toToolSpecs(activeUserTools: TUserTools): HarnessAgentToolSpec[] {
    const specs: HarnessAgentToolSpec[] = [];
    for (const [name, tool] of Object.entries(
      activeUserTools as Record<string, unknown>,
    )) {
      const t = tool as {
        description?: ToolSet[string]['description'];
        inputSchema?: unknown;
      };
      let inputSchema: HarnessAgentToolSpec['inputSchema'];
      if (t.inputSchema != null) {
        try {
          inputSchema = asSchema(
            t.inputSchema as Parameters<typeof asSchema>[0],
          ).jsonSchema as HarnessAgentToolSpec['inputSchema'];
        } catch {
          // tools without a usable schema are still forwarded by name
        }
      }
      specs.push({
        name,
        description:
          typeof t.description === 'string' ? t.description : undefined,
        inputSchema,
      });
    }
    return specs;
  }

  private async _toGenerateResult(
    streamResult: StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >,
  ): Promise<
    GenerateTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    // The stream is already drained by the time generate() calls this helper
    // (done has resolved). `steps` is the single source of truth the result
    // derives everything else from, mirroring core's `generateText` result.
    const [steps, usage, responseMessages, output] = await Promise.all([
      streamResult.steps,
      streamResult.usage,
      streamResult.responseMessages,
      this.settings.output == null
        ? Promise.resolve(undefined as never)
        : streamResult.output,
    ]);

    return new HarnessGenerateTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >({ steps, usage, responseMessages, output });
  }

  private async _resolveResponseFormat(): Promise<
    HarnessV1ResponseFormat | undefined
  > {
    const responseFormat = await this.settings.output?.responseFormat;
    if (responseFormat == null || responseFormat.type === 'text') {
      return responseFormat == null ? undefined : { type: 'text' };
    }
    return {
      type: 'json',
      ...(responseFormat.schema == null
        ? {}
        : { schema: responseFormat.schema as HarnessV1JSONSchema }),
      ...(responseFormat.name == null ? {} : { name: responseFormat.name }),
      ...(responseFormat.description == null
        ? {}
        : { description: responseFormat.description }),
    };
  }
}

function assertNoReservedQuestionTool(input: {
  harness: HarnessV1;
  userTools: ToolSet;
}): void {
  if (
    Object.prototype.hasOwnProperty.call(
      input.harness.builtinTools,
      'askUserQuestions',
    ) &&
    Object.prototype.hasOwnProperty.call(input.userTools, 'askUserQuestions')
  ) {
    throw new Error(
      "HarnessAgent tool name 'askUserQuestions' is reserved for harness question requests.",
    );
  }
}

/*
 * `GenerateTextResult` view over a drained `streamText` run. Non-deprecated
 * members derive from `steps` (the single source of truth), and the deprecated
 * members are exposed as getters that delegate to `finalStep` / `usage`.
 * Implementing the deprecated members as getters — rather than assigning them
 * in an object literal — keeps construction free of deprecated-property usage,
 * matching how core's `generateText` builds its result.
 */
class HarnessGenerateTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> implements GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  readonly steps: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['steps'];
  readonly usage: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['usage'];
  readonly responseMessages: GenerateTextResult<
    TOOLS,
    RUNTIME_CONTEXT,
    OUTPUT
  >['responseMessages'];
  readonly output: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['output'];

  constructor(options: {
    steps: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['steps'];
    usage: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['usage'];
    responseMessages: GenerateTextResult<
      TOOLS,
      RUNTIME_CONTEXT,
      OUTPUT
    >['responseMessages'];
    output: GenerateTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['output'];
  }) {
    this.steps = options.steps;
    this.usage = options.usage;
    this.responseMessages = options.responseMessages;
    this.output = options.output;
  }

  get finalStep() {
    return this.steps.at(-1)!;
  }

  get content() {
    return this.steps.flatMap(step => step.content);
  }

  get text() {
    return this.finalStep.text;
  }

  get files() {
    return this.steps.flatMap(step => step.files);
  }

  get sources() {
    return this.steps.flatMap(step => step.sources);
  }

  get toolCalls() {
    return this.steps.flatMap(step => step.toolCalls);
  }

  get staticToolCalls() {
    return this.steps.flatMap(step => step.staticToolCalls);
  }

  get dynamicToolCalls() {
    return this.steps.flatMap(step => step.dynamicToolCalls);
  }

  get toolResults() {
    return this.steps.flatMap(step => step.toolResults);
  }

  get staticToolResults() {
    return this.steps.flatMap(step => step.staticToolResults);
  }

  get dynamicToolResults() {
    return this.steps.flatMap(step => step.dynamicToolResults);
  }

  get finishReason() {
    return this.finalStep.finishReason;
  }

  get rawFinishReason() {
    return this.finalStep.rawFinishReason;
  }

  get warnings() {
    return this.steps.flatMap(step => step.warnings ?? []);
  }

  get reasoning() {
    return this.finalStep.content.filter(
      (part): part is ReasoningOutput | ReasoningFileOutput =>
        part.type === 'reasoning' || part.type === 'reasoning-file',
    );
  }

  get reasoningText() {
    return this.finalStep.reasoningText;
  }

  get totalUsage() {
    return this.usage;
  }

  get request() {
    return this.finalStep.request;
  }

  get response() {
    return this.finalStep.response;
  }

  get providerMetadata() {
    return this.finalStep.providerMetadata;
  }
}

function resolveSandboxConfig(
  settings: Pick<HarnessAgentSettings, 'sandboxConfig' | 'onSandboxSession'>,
): HarnessAgentSandboxConfig {
  if (settings.onSandboxSession != null) {
    console.warn(
      'HarnessAgent: `onSandboxSession` is deprecated. Use `sandboxConfig.onSession` instead.',
    );
  }

  return {
    ...settings.sandboxConfig,
    ...(settings.sandboxConfig?.onSession == null &&
    settings.onSandboxSession != null
      ? { onSession: settings.onSandboxSession }
      : {}),
  };
}

async function cleanupAfterStartFailure(input: {
  sandboxSession: HarnessV1NetworkSandboxSession | SandboxSession;
  ownsSandboxLifecycle: boolean;
}): Promise<void> {
  if (!input.ownsSandboxLifecycle) return;
  if ('stop' in input.sandboxSession) {
    await Promise.resolve(input.sandboxSession.stop()).catch(() => {});
  }
}
