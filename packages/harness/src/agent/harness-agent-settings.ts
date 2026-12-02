import type {
  HarnessDebugConfig,
  HarnessDiagnostic,
} from './observability/types';
import type {
  HarnessV1NetworkSandboxSession,
  HarnessV1SandboxProvider,
} from '../v1';
import type { HarnessAgentSandboxSessionResolver } from './v2/harness-agent-session';
import type {
  HarnessAgentAdapter,
  HarnessAgentPermissionMode,
  HarnessAgentSkill,
} from './harness-agent-types';
import type {
  Arrayable,
  Context,
  Experimental_SandboxSession as SandboxSession,
  FlexibleSchema,
  InferToolSetContext,
  MaybePromiseLike,
  SystemModelMessage,
  ToolSet,
} from '@ai-sdk/provider-utils';
import type {
  ActiveTools,
  AgentCallParameters,
  GenerateTextOnEndCallback,
  GenerateTextOnStartCallback,
  GenerateTextOnStepEndCallback,
  GenerateTextOnStepStartCallback,
  OnLanguageModelCallEndCallback,
  OnLanguageModelCallStartCallback,
  OnToolExecutionEndCallback,
  OnToolExecutionStartCallback,
  OutputInterface as Output,
  Prompt,
  StopCondition,
  TelemetryOptions,
  ToolApprovalStatus,
} from 'ai';
import type { ToolsContextSettings } from 'ai/internal';
import type { HarnessAllTools } from './harness-agent-tool-types';
import type { World } from '@workflow/world';
import type { InMemoryWorld } from './v2/in-memory-world';

export type HarnessAgentToolApprovalConfiguration = Readonly<
  Record<string, ToolApprovalStatus>
>;

/**
 * Remote MCP server connected through Streamable HTTP. Stdio servers are
 * currently unsupported. Headers may contain credentials and must not be logged.
 */
export type HarnessAgentMcpServerConfig = {
  /**
   * Streamable HTTP is the only supported transport and is the default.
   */
  readonly type?: 'http';
  /**
   * Endpoint used for the MCP initialization and subsequent requests.
   */
  readonly url: string;
  /**
   * Request headers, including any server-specific authentication credentials.
   */
  readonly headers?: Readonly<Record<string, string>>;
};

/**
 * Creates the sandbox session for `HarnessAgent.createSession()` when it is
 * needed instead of upfront.
 *
 * For a harness without a sandbox bootstrap recipe (such as Pi),
 * `createSandboxSession` runs on the first file, exec, or spawn operation, so
 * a session that never touches the sandbox never creates it. For any other
 * harness, it runs in `createSession()`.
 */
export type HarnessAgentSandboxCreator = {
  /**
   * Working directory of the sandbox that `createSandboxSession` returns. The
   * session work directory is derived from it before the sandbox exists.
   */
  readonly defaultWorkingDirectory: string;
  readonly createSandboxSession: (options: {
    abortSignal?: AbortSignal;
  }) => PromiseLike<HarnessV1NetworkSandboxSession | SandboxSession>;
};

/**
 * Configures which project-level files in the session's `workDir` the harness
 * adapter may trust and load.
 *
 * Only supported with `HarnessV2` adapters. Every flag defaults to `false`.
 */
export type HarnessAgentTrustPolicy = {
  /**
   * Whether to discover and incorporate agent instruction files (such as
   * `AGENTS.md`) from the session's `workDir`. Defaults to `false`.
   */
  readonly workDirAgentInstructions?: boolean;

  /**
   * Whether to discover and incorporate agent skills (such as
   * `.agents/skills/`) from the session's `workDir`. Defaults to `false`.
   */
  readonly workDirAgentSkills?: boolean;

  /**
   * Whether to discover and apply harness-specific settings files (such as
   * `.claude/settings.json`) from the session's `workDir`. Defaults to `false`.
   */
  readonly workDirHarnessSettings?: boolean;
};

export type HarnessAgentSandboxConfig = {
  /**
   * Optional fixed working directory for all sessions, relative to the
   * sandbox's default working directory. Use `'.'` to use the default
   * working directory itself. When omitted, sessions keep the existing
   * `<harnessId>-<sessionId>` work directory.
   */
  readonly workDir?: string;

  /**
   * Configures which project-level files in the session's `workDir` the
   * harness adapter may trust and load. Only supported with `HarnessV2`
   * adapters; every flag defaults to `false`.
   */
  readonly trustPolicy?: HarnessAgentTrustPolicy;

  /**
   * Caller-controlled identity for `onBootstrap`. Change this whenever the
   * bootstrap side effects should invalidate the reusable sandbox snapshot.
   */
  readonly bootstrapHash?: string;

  /**
   * Called during sandbox template creation after the harness adapter's own
   * bootstrap has run and before snapshot-capable providers publish a snapshot.
   *
   * `bootstrapHash` must be provided with this callback.
   */
  readonly onBootstrap?: (opts: {
    readonly session: SandboxSession;
    readonly workDir: string;
    readonly abortSignal?: AbortSignal;
  }) => Promise<void>;

  /**
   * Called after each sandbox session is acquired and the session work
   * directory exists. Runs for fresh and resumed sessions.
   *
   * For a harness adapter with a sandbox bootstrap recipe (such as Claude
   * Code or Codex), it runs before the adapter starts. For any other adapter,
   * it runs on the first file, exec, or spawn operation on the session's
   * sandbox, so a session that never touches the sandbox never calls it.
   *
   * Use this to write per-session config, install lightweight tools, activate
   * licenses, or prepare files in `sessionWorkDir`. Keep it idempotent if the
   * agent may resume sessions.
   */
  readonly onSession?: (opts: {
    readonly session: SandboxSession;
    readonly sessionWorkDir: string;
    readonly abortSignal?: AbortSignal;
  }) => Promise<void>;
};

type HarnessTools<TOOLS extends ToolSet> = ActiveTools<NoInfer<TOOLS>>;

/**
 * Construction-time settings for a `HarnessAgent`.
 *
 * Prompt, abortSignal, and custom call options belong on the
 * `AgentCallParameters` / `AgentStreamParameters` passed to `generate` /
 * `stream`. Lifecycle callbacks can be configured here for every call, while
 * the callbacks supported by `AgentCallParameters` can also be added per call.
 * `prepareCall` can derive turn-scoped model, skills, instructions, and tools
 * from custom call options.
 */
type HarnessAgentToolFilteringSettings<TOOLS extends ToolSet> =
  | {
      /**
       * Limits the tools that are available for the harness to call without
       * changing the tool call and result types in the result.
       */
      readonly activeTools?: HarnessTools<TOOLS>;
      readonly inactiveTools?: never;
    }
  | {
      readonly activeTools?: never;
      /**
       * Excludes tools from the set that is available for the harness to call
       * without changing the tool call and result types in the result.
       */
      readonly inactiveTools?: HarnessTools<TOOLS>;
    };

export type HarnessAgentSettings<
  THarness extends HarnessAgentAdapter<any> = HarnessAgentAdapter,
  TUserTools extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
  CALL_OPTIONS = never,
> = {
  /**
   * The harness adapter driving the underlying agent runtime. Its
   * `builtinTools` are merged with the user-defined `tools` and exposed to
   * AI SDK consumers in the typed `tool-call` stream.
   */
  readonly harness: THarness;

  /**
   * Resolves an existing sandbox session for a HarnessV2 session.
   */
  readonly getSandboxSession?: HarnessAgentSandboxSessionResolver;

  /**
   * Model identifier used by the harness adapter. Supported values are
   * defined by the selected harness. `prepareCall` can replace it between
   * completed turns.
   */
  readonly model?: string;

  /**
   * Tools available to the underlying runtime in addition to the harness's
   * own builtins. The agent forwards each tool to the harness as a
   * `HarnessAgentToolSpec`; when the runtime calls one, the agent executes
   * `tool.execute()` on the host and submits the result back to the harness.
   *
   * With HarnessV1, user tools take precedence over harness builtins on key
   * collision; declare a tool with the same name as a builtin to override.
   * HarnessV2 rejects a tool with the same name as a builtin.
   */
  readonly tools?: TUserTools;

  /**
   * Remote MCP servers available to HarnessV2. Configured once for the agent,
   * like tools, rather than through call options. Stdio servers are currently
   * unsupported. HarnessV1 rejects this setting; configure its MCP servers
   * on the individual harness instead.
   */
  readonly mcpServers?: Readonly<Record<string, HarnessAgentMcpServerConfig>>;

  /**
   * Per-tool context passed to host-executed tools. Each entry is validated
   * against the matching tool's `contextSchema` before execution.
   * `prepareCall` can replace it for each new turn.
   */
  readonly toolsContext?: InferToolSetContext<TUserTools>;

  /**
   * Runtime context passed to lifecycle callbacks and telemetry.
   * `prepareCall` can replace it for each new turn.
   */
  readonly runtimeContext?: RUNTIME_CONTEXT;

  /**
   * Skills made available to the underlying runtime. Each adapter decides how
   * to surface skills. `prepareCall` can replace them between completed turns.
   */
  readonly skills?: ReadonlyArray<HarnessAgentSkill>;

  /**
   * Instructions for the underlying agent runtime. Adapters append these to a
   * native system or developer prompt when supported. Otherwise, they prepend
   * them to the user message. `prepareCall` can replace them between completed
   * turns. When a `SystemModelMessage` is provided, only its `content` is
   * forwarded to the harness adapter.
   */
  readonly instructions?: string | SystemModelMessage;

  /**
   * Additional HTTP headers to be sent with every model request.
   *
   * `authorization`, `x-api-key`, `user-agent`, and `x-client-app` are
   * managed by the harness and are not allowed.
   */
  readonly headers?: Record<string, string | undefined>;

  /**
   * Schema for validating the custom options passed to each agent call.
   */
  readonly callOptionsSchema?: FlexibleSchema<CALL_OPTIONS>;

  /**
   * Prepares the prompt and the settings that may vary between completed
   * turns. The prepared values are frozen for the lifetime of the turn,
   * including any suspended-turn continuations.
   *
   * Preserve the remaining arguments with the rest-spread pattern when a
   * field should be removable by returning `undefined`:
   *
   * ```ts
   * prepareCall: ({ options, ...rest }) => ({
   *   ...rest,
   *   instructions: options.instructions,
   * })
   * ```
   */
  readonly prepareCall?: (
    options: Omit<
      AgentCallParameters<
        CALL_OPTIONS,
        HarnessAllTools<THarness, TUserTools>,
        RUNTIME_CONTEXT
      >,
      | 'abortSignal'
      | 'timeout'
      | 'onStart'
      | 'experimental_onStart'
      | 'onStepStart'
      | 'experimental_onStepStart'
      | 'onToolExecutionStart'
      | 'experimental_onToolCallStart'
      | 'onToolExecutionEnd'
      | 'experimental_onToolCallFinish'
      | 'onStepEnd'
      | 'onStepFinish'
      | 'onEnd'
      | 'onFinish'
      | 'experimental_sandbox'
    > &
      Pick<
        HarnessAgentSettings<
          THarness,
          TUserTools,
          RUNTIME_CONTEXT,
          NoInfer<OUTPUT>,
          CALL_OPTIONS
        >,
        'model' | 'skills' | 'instructions' | 'tools' | 'runtimeContext'
      > & {
        toolsContext: InferToolSetContext<TUserTools>;
      },
  ) => MaybePromiseLike<
    Pick<
      HarnessAgentSettings<
        THarness,
        TUserTools,
        RUNTIME_CONTEXT,
        NoInfer<OUTPUT>,
        CALL_OPTIONS
      >,
      'model' | 'skills' | 'instructions' | 'tools' | 'runtimeContext'
    > & {
      toolsContext: InferToolSetContext<TUserTools>;
    } & Omit<Prompt, 'system' | 'instructions' | 'allowSystemInMessages'>
  >;

  /**
   * Optional specification for generating typed output. The same output
   * requirement is active for every turn run by this agent.
   */
  readonly output?: OUTPUT;

  /**
   * Conditions that stop the current result after a completed harness tool
   * step that can continue into another model step. The underlying turn remains
   * unfinished and can be suspended and continued.
   *
   * A terminal text-only step finishes naturally and is not stopped early.
   *
   * When omitted, the harness runs until the turn naturally finishes or pauses.
   */
  readonly stopWhen?: Arrayable<
    StopCondition<
      NoInfer<HarnessAllTools<THarness, TUserTools>>,
      RUNTIME_CONTEXT
    >
  >;

  /**
   * Called when an agent call begins, before any model steps.
   */
  readonly onStart?: GenerateTextOnStartCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>,
    RUNTIME_CONTEXT,
    NoInfer<OUTPUT>
  >;

  /**
   * Called when a model step begins.
   */
  readonly onStepStart?: GenerateTextOnStepStartCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>,
    NoInfer<RUNTIME_CONTEXT>,
    NoInfer<OUTPUT>
  >;

  /**
   * Called immediately before the harness begins emitting a model response.
   */
  readonly onLanguageModelCallStart?: OnLanguageModelCallStartCallback;

  /**
   * Called after a model response is complete and before its tool execution
   * lifecycle callbacks are delivered.
   */
  readonly onLanguageModelCallEnd?: OnLanguageModelCallEndCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>
  >;

  /**
   * Called before each harness or host tool execution is reported.
   */
  readonly onToolExecutionStart?: OnToolExecutionStartCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>
  >;

  /**
   * Called after each harness or host tool execution is reported.
   */
  readonly onToolExecutionEnd?: OnToolExecutionEndCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>
  >;

  /**
   * Called after each completed model step.
   */
  readonly onStepEnd?: GenerateTextOnStepEndCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>,
    NoInfer<RUNTIME_CONTEXT>
  >;

  /**
   * Called when an agent call completes successfully.
   */
  readonly onEnd?: GenerateTextOnEndCallback<
    NoInfer<HarnessAllTools<THarness, TUserTools>>,
    NoInfer<RUNTIME_CONTEXT>
  >;

  /**
   * Built-in tool permission mode. Defaults to `'allow-all'`, preserving the
   * existing bypass-permissions behavior unless users opt in.
   */
  readonly permissionMode?: HarnessAgentPermissionMode;

  /**
   * Per custom-tool approval statuses. This mirrors AI SDK `toolApproval`
   * object configuration for host-executed tools, without callback support.
   *
   * `not-applicable` and `approved` run the tool, `user-approval` pauses the
   * turn for a user decision, and `denied` immediately submits an
   * `execution-denied` result.
   */
  readonly toolApproval?: HarnessAgentToolApprovalConfiguration;

  /**
   * Optional sandbox provider used to create or resume network sandbox
   * sessions. When omitted, every `createSession()` call must provide an
   * existing network sandbox session.
   */
  /** @deprecated Supply `sandboxSession` to `HarnessAgent.createSession()` instead. */
  readonly sandbox?: HarnessV1SandboxProvider;

  /**
   * Sandbox working-directory and lifecycle hook configuration.
   */
  readonly sandboxConfig?: HarnessAgentSandboxConfig;

  /** @deprecated Use `sandboxConfig.onSession` instead. */
  readonly onSandboxSession?: HarnessAgentSandboxConfig['onSession'];

  /**
   * Telemetry configuration. The harness drives AI SDK's pluggable
   * `Telemetry` integration contract from the turn lifecycle, so a harness turn
   * appears in a consumer's traces with the same span shape as `streamText`.
   * Register an integration here (e.g. `@ai-sdk/otel`) or globally via
   * `registerTelemetry`. The harness itself stays OpenTelemetry-agnostic.
   */
  readonly telemetry?: TelemetryOptions;

  /**
   * Diagnostics configuration. Enables bridge log forwarding (sandbox
   * console + structured `debug-event`s) and the `HARNESS_DEBUG` stderr default.
   * Set `{ enabled: true }` to turn it on in code; env vars fill unset fields.
   */
  readonly debug?: HarnessDebugConfig;

  /**
   * Programmatic sink for forwarded bridge diagnostics. Receives every
   * captured console line and structured event, normalized. Independent of the
   * stderr default — wire this to capture diagnostics in code.
   */
  readonly onLog?: (event: HarnessDiagnostic) => void;
} &
  /*
   * With a `world` other than an `InMemoryWorld`, the agent is durable and
   * needs an `id`, under which it registers in the durable agent registry so
   * that background drives find it. Keep `id` stable while sessions created
   * with it exist: their runs record it.
   *
   * `InMemoryWorld` has private fields, so a World of another kind is not
   * assignable to it and takes the first branch, which requires `id`.
   */
  (
    | {
        /**
         * Workflow World that persists the agent's sessions, which makes the
         * agent durable. Only supported when `harness` implements
         * `HarnessV2`.
         *
         * Run input, log payloads and output stream batches are encrypted
         * with the key returned by `world.getEncryptionKeyForRun()`. If the
         * World does not supply a key, they are stored unencrypted. Key and
         * encryption failures reject instead of falling back to plaintext.
         */
        readonly world: World;

        /**
         * Stable identifier of the agent, exposed via `agent.id`. Required
         * for a durable agent: its sessions' runs record it, and background
         * drives look the agent up by it. Only letters, digits, `_` and `-`
         * are allowed.
         */
        readonly id: string;
      }
    | {
        /**
         * In-memory World for the agent's sessions. The agent is not durable.
         * Without a `world`, the agent creates its own `InMemoryWorld`.
         */
        readonly world?: InMemoryWorld;

        /**
         * Stable identifier of the agent, exposed via `agent.id`. If
         * omitted, `agent.id` is `undefined`.
         */
        readonly id?: string;
      }
  ) &
  ToolsContextSettings<TUserTools> &
  HarnessAgentToolFilteringSettings<HarnessAllTools<THarness, TUserTools>>;
