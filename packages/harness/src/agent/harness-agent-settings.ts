import type {
  HarnessDebugConfig,
  HarnessDiagnostic,
} from './observability/types';
import type { HarnessV1NetworkSandboxSession } from '../v1';
import type { HarnessV2AuthenticationMode } from '../v2/harness-v2-authentication';
import type {
  HarnessV2ProviderOptions,
  HarnessV2Reasoning,
} from '../v2/harness-v2-turn-settings';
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
  ToolApprovalConfiguration,
  ToolApprovalStatus,
} from 'ai';
import type { ToolsContextSettings } from 'ai/internal';
import type { HarnessAllTools } from './harness-agent-tool-types';
import type { World } from '@workflow/world';
import type { InMemoryWorld } from './v2/in-memory-world';

/**
 * Approval statuses by custom tool name. This is the `toolApproval` form that
 * HarnessV1 adapters support.
 */
export type HarnessAgentToolApprovalStatuses = Readonly<
  Record<string, ToolApprovalStatus>
>;

/**
 * Approval configuration for custom tools. This mirrors AI SDK `toolApproval`:
 * statuses by tool name, functions per tool, or one function for every tool
 * call. Functions are only supported with HarnessV2.
 */
export type HarnessAgentToolApprovalConfiguration<
  TOOLS extends ToolSet = ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
> = ToolApprovalConfiguration<TOOLS, RUNTIME_CONTEXT>;

/**
 * Authentication mode accepted by `HarnessAgent` (`HarnessV2` adapters only).
 */
export type HarnessAgentAuthenticationMode =
  | 'auto'
  | HarnessV2AuthenticationMode;

/**
 * Authentication configuration for `HarnessAgent` (`HarnessV2` adapters only).
 */
export type HarnessAgentAuthenticationConfig = {
  /**
   * Authentication mode. Defaults to `'auto'`, which resolves to one of the
   * concrete modes depending on which credentials are present.
   */
  readonly mode?: HarnessAgentAuthenticationMode;

  /**
   * Optional provider selector for multi-provider harnesses when using
   * `'direct'` or `'login'` mode.
   */
  readonly provider?: string;

  /**
   * Explicit environment map replacing `process.env` completely for strict
   * multitenant isolation. When provided, ambient `process.env` is never read.
   */
  readonly env?: Readonly<Record<string, string | undefined>>;

  /**
   * Opt-in local development fallback to read the local OS user's credential
   * files (such as `$HOME/.claude`, `$HOME/.fx`) and OS keyring. Defaults to
   * `false`.
   */
  readonly readHostUserCredentials?: boolean;

  /**
   * Called after an OAuth token is refreshed so the host application can
   * persist updated env values for future sessions.
   */
  readonly onCredentialsRefresh?: (options: {
    readonly sessionId: string;
    readonly env: Readonly<Record<string, string>>;
  }) => PromiseLike<void> | void;
};

/**
 * Static or per-session authentication option for `HarnessAgent` (`HarnessV2`
 * adapters only).
 */
export type HarnessAgentAuthentication =
  | HarnessAgentAuthenticationMode
  | HarnessAgentAuthenticationConfig
  | ((options: {
      readonly sessionId: string;
      readonly abortSignal: AbortSignal;
    }) =>
      | PromiseLike<
          HarnessAgentAuthenticationMode | HarnessAgentAuthenticationConfig
        >
      | HarnessAgentAuthenticationMode
      | HarnessAgentAuthenticationConfig);

/**
 * Approval status for a built-in tool policy or rule.
 */
type BuiltinToolApprovalStatus = Exclude<ToolApprovalStatus, undefined>;

/**
 * Absolute POSIX file path glob pattern used in file read and edit rules.
 *
 * Supported prefixes:
 * - `/...`: absolute path from the filesystem root
 * - `$WORKDIR/...`: path relative to the session's work directory
 * - `$HOME/...`: path relative to the sandbox user's home directory
 *
 * Before matching, tool paths are expanded (`~` to `$HOME`), resolved against
 * `$WORKDIR` when relative, and POSIX-normalized. Glob matching includes
 * dotfiles (such as `.env` and `.claude/`).
 */
export type AbsoluteFilePathGlobPattern =
  | `/${string}`
  | `$WORKDIR/${string}`
  | `$HOME/${string}`;

/**
 * A single file path rule within a file read or edit category policy.
 */
export type FilePathRule = {
  /**
   * Absolute POSIX glob pattern matched against the normalized target path.
   */
  readonly path: AbsoluteFilePathGlobPattern;

  /**
   * Approval status applied when `path` matches.
   */
  readonly status: BuiltinToolApprovalStatus;
};

/**
 * A single argument-vector token matcher in a bash command rule.
 *
 * A string matches that exact token. A non-empty tuple matches any one of the
 * listed exact tokens at that argument position (for example,
 * `['diff', 'status']`).
 */
export type BashCommandToken = string | readonly [string, ...string[]];

/**
 * A single bash command rule within a `bashCommands` category policy,
 * evaluated against a parsed simple command's argument vector (`argv`).
 *
 * Compound shell commands (`&&`, `||`, `;`, `|`, newlines) are decomposed into
 * individual simple commands, each evaluated independently against `rules`,
 * and combined using most-restrictive-wins (`denied` > `user-approval` >
 * `approved` / `not-applicable`).
 *
 * Unanalyzable or side-effect-hiding shell constructs (such as redirections,
 * command substitution `$(...)` or backticks, process substitution, shell
 * reserved words or command-dispatch builtins in command position, dynamic
 * command names, or parse errors) fail closed to the most restrictive status
 * declared in the category (across `status` and `rules`), so they can neither
 * be auto-approved by a rule nor bypass restrictive rules.
 */
export type BashCommandRule = (
  | {
      /**
       * Matches when the parsed simple command starts with these tokens,
       * followed by zero or more additional arguments.
       */
      readonly prefix: readonly [BashCommandToken, ...BashCommandToken[]];

      /**
       * Mutually exclusive with `prefix`.
       */
      readonly exact?: never;
    }
  | {
      /**
       * Matches only when the parsed simple command equals these exact tokens
       * with no additional arguments.
       */
      readonly exact: readonly [BashCommandToken, ...BashCommandToken[]];

      /**
       * Mutually exclusive with `exact`.
       */
      readonly prefix?: never;
    }
) & {
  /**
   * Approval status applied when the command matcher matches.
   */
  readonly status: BuiltinToolApprovalStatus;
};

/**
 * Category-level approval policy with a default status and ordered rules.
 *
 * Rules in `rules` are evaluated top-to-bottom and the last matching rule
 * wins. When no rule matches, `status` is used.
 */
export type BuiltinToolCategoryPolicy<RULE> = {
  /**
   * Default approval status for this category when no entry in `rules` matches.
   */
  readonly status: BuiltinToolApprovalStatus;

  /**
   * Ordered rules evaluated top-to-bottom; the last matching rule wins.
   */
  readonly rules?: ReadonlyArray<RULE>;
};

/**
 * Intent-based approval policy for a harness's built-in tools.
 *
 * Built-in tools matching a configured override category (`bashCommands`,
 * `fileEdits`, or `fileReads`) are evaluated against that category's policy.
 * All other built-in tools (such as `glob`, `grep`, `listDirectory`,
 * `webSearch`, `webFetch`, and `skill`) fall back to the top-level `status`.
 *
 * Within each category, `rules` are evaluated top-to-bottom and the last
 * matching rule wins. If no rule matches, the category's `status` applies.
 *
 * Security caveat: if the top-level `status` is `'approved'` without a
 * `bashCommands` override that sets a more restrictive `status`, or if the
 * `bashCommands` override has `status: 'approved'`, the agent can technically
 * work around any other restrictions in this policy by running shell commands
 * that are auto-approved. Similarly, if the top-level `status` is `'approved'`,
 * `grep` tools may return matching lines from files restricted by `fileReads`.
 * In those configurations, other category restrictions only limit direct tool
 * access and are not security boundaries.
 */
export type BuiltinToolApprovalPolicy = {
  /**
   * Default approval status for all built-in tools not matched by a more
   * specific category in `overrides`.
   */
  readonly status: BuiltinToolApprovalStatus;

  /**
   * Optional per-category policies that override the top-level `status` for
   * matching built-in tools.
   */
  readonly overrides?: {
    /**
     * Approval policy for built-in shell command tools (kind `shell`).
     *
     * Shell commands are evaluated exclusively against `bashCommands` (never
     * against `fileReads` or `fileEdits`). Approving `bashCommands` broadly, or
     * approving shell commands that can read or write files, means `fileReads`
     * and `fileEdits` rules are no longer enforceable against shell access.
     */
    readonly bashCommands?: BuiltinToolCategoryPolicy<BashCommandRule>;

    /**
     * Approval policy for dedicated built-in file write, edit, patch, and
     * delete tools (kind `writeFile`, `editFile`, `patchFiles`, `deleteFile`).
     *
     * Applies exclusively to those file-edit tools, not to shell commands
     * (which are governed by `bashCommands`).
     */
    readonly fileEdits?: BuiltinToolCategoryPolicy<FilePathRule>;

    /**
     * Approval policy for dedicated built-in file read tools (kind `readFile`).
     *
     * Applies exclusively to file-read tools, not to shell commands (which are
     * governed by `bashCommands`) or search tools (`grep`, `glob`,
     * `listDirectory`). If the configured harness declares no built-in
     * file-read tool, construction logs a warning and invoking the agent throws
     * when the override is more restrictive than the top-level `status`.
     */
    readonly fileReads?: BuiltinToolCategoryPolicy<FilePathRule>;
  };
};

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
  /**
   * Whether the harness may defer exposing this server's tools to the model
   * until they are discovered via native tool search. Harnesses without native
   * tool search ignore this flag and expose the server's tools eagerly.
   */
  readonly deferLoading?: boolean;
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
   * Lazily resolves (resumes or creates) a sandbox session for a HarnessV2
   * session. Receives `getSandboxTemplate` so newly created sandboxes can use
   * this agent's bootstrap template.
   */
  readonly getSandboxSession?: HarnessAgentSandboxSessionResolver;

  /**
   * Model identifier used by the harness adapter. Supported values are
   * defined by the selected harness. `prepareCall` can replace it between
   * completed turns.
   */
  readonly model?: string;

  /**
   * Reasoning effort level for the harness (`HarnessV2` adapters only).
   * Mirrors AI SDK's top-level `reasoning` option. When omitted or set to
   * `'provider-default'`, the harness uses its own default reasoning behavior.
   * Rejected when using a `HarnessV1` adapter.
   */
  readonly reasoning?: HarnessV2Reasoning;

  /**
   * Additional AI SDK provider-specific options forwarded to underlying model
   * requests (`HarnessV2` adapters only). `prepareCall` can replace them
   * between completed turns. Rejected when using a `HarnessV1` adapter or a
   * `HarnessV2` adapter with `capabilities.providerOptions: false`.
   */
  readonly providerOptions?: HarnessV2ProviderOptions;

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
   *
   * With `HarnessV2`, overriding `tools` in `prepareCall` is not supported and
   * throws an error. `prepareCall` may also be invoked more than once for a
   * turn (at submission, when driving the turn, and when reading the stream),
   * so it should be safe to re-run. `reasoning`, `providerOptions`,
   * `mcpServers`, `activeTools`, and `inactiveTools` in `prepareCall` are only
   * supported with `HarnessV2`.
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
        | 'model'
        | 'reasoning'
        | 'providerOptions'
        | 'skills'
        | 'instructions'
        | 'mcpServers'
        | 'tools'
        | 'runtimeContext'
      > & {
        toolsContext: InferToolSetContext<TUserTools>;
        activeTools?: HarnessTools<HarnessAllTools<THarness, TUserTools>>;
        inactiveTools?: HarnessTools<HarnessAllTools<THarness, TUserTools>>;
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
      | 'model'
      | 'reasoning'
      | 'providerOptions'
      | 'skills'
      | 'instructions'
      | 'mcpServers'
      | 'tools'
      | 'runtimeContext'
    > & {
      toolsContext: InferToolSetContext<TUserTools>;
      activeTools?: HarnessTools<HarnessAllTools<THarness, TUserTools>>;
      inactiveTools?: HarnessTools<HarnessAllTools<THarness, TUserTools>>;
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
   * Built-in tool permission mode (HarnessV1; deprecated with HarnessV2).
   * Defaults to `'allow-all'` with HarnessV1. With `HarnessV2` adapters, emits
   * a runtime deprecation warning and is normalized to an equivalent
   * `builtinToolApprovalPolicy` when `builtinToolApprovalPolicy` is omitted, or
   * ignored when `builtinToolApprovalPolicy` is also provided. Use
   * `builtinToolApprovalPolicy` instead.
   */
  readonly permissionMode?: HarnessAgentPermissionMode;

  /**
   * Granular approval policy for the harness's built-in tools (HarnessV2
   * only). Replaces `permissionMode`.
   *
   * When omitted, defaults to `{ status: 'not-applicable' }`: every built-in
   * tool runs automatically without prompting for user approval and without
   * emitting `tool-approval-request` or `tool-approval-response` stream parts.
   * Passing `{ status: 'approved' }` explicitly also auto-approves every
   * built-in tool, while emitting automatic (`isAutomatic: true`) approval
   * request and response parts.
   */
  readonly builtinToolApprovalPolicy?: BuiltinToolApprovalPolicy;

  /**
   * Authentication configuration for `HarnessV2` adapters. Supports mode
   * selection (`'auto'`, `'ai-gateway'`, `'direct'`, `'login'`), isolated
   * per-tenant `env`, opt-in local host user credential stores, and a
   * per-session async resolver for durable multitenant agents.
   */
  readonly auth?: HarnessAgentAuthentication;

  /**
   * Per custom-tool approval statuses. This mirrors AI SDK `toolApproval`
   * configuration for host-executed tools. Functions, either per tool or one
   * for every tool call, are only supported with HarnessV2.
   *
   * `not-applicable` and `approved` run the tool, `user-approval` pauses the
   * turn for a user decision, and `denied` immediately submits an
   * `execution-denied` result.
   */
  readonly toolApproval?: HarnessAgentToolApprovalConfiguration<
    NoInfer<TUserTools>,
    RUNTIME_CONTEXT
  >;

  /**
   * Sandbox working-directory and lifecycle hook configuration.
   */
  readonly sandboxConfig?: HarnessAgentSandboxConfig;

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
   *
   * @deprecated Use `telemetry` instead.
   */
  readonly debug?: HarnessDebugConfig;

  /**
   * Programmatic sink for forwarded bridge diagnostics. Receives every
   * captured console line and structured event, normalized. Independent of the
   * stderr default — wire this to capture diagnostics in code.
   *
   * @deprecated Use `telemetry` instead.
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
         * World does not supply a key, they are stored unencrypted and a
         * warning is logged. If you use a World that does not encrypt by
         * default, configure encryption on it so persisted session data and
         * credentials are protected at rest. Key and encryption failures
         * reject instead of falling back to plaintext.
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
         *
         * `InMemoryWorld` derives per-run encryption keys from the
         * `WORKFLOW_ENCRYPTION_SECRET` environment variable (32 bytes of
         * base64). Setting `WORKFLOW_ENCRYPTION_SECRET` is strongly
         * recommended whenever exported checkpoints are persisted outside
         * process memory; share the same secret across processes that export
         * and resume checkpoints.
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
