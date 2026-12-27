import { posix } from 'node:path';
import {
  isJSONObject,
  isSerializableValue,
  type JSONObject,
  type JSONSchema7,
  type JSONValue,
  type SerializableValue,
} from '@ai-sdk/provider';
import {
  asSchema,
  generateId,
  getErrorMessage,
  getTopLevelMediaType,
  normalizeHeaders,
  safeParseJSON,
  validateTypes,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type FlexibleSchema,
  type InferToolSetContext,
  type ModelMessage,
  type SystemModelMessage,
  type ToolResultPart,
  type ToolSet,
  type UserModelMessage,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import {
  NoOutputGeneratedError,
  type AgentCallParameters,
  type AgentStreamParameters,
  type GenerateTextResult,
  type OutputInterface as Output,
  type StopCondition,
  type StreamTextResult,
  type TelemetryOptions,
} from 'ai';
import { monotonicFactory } from 'ulid';
import {
  DefaultHarnessAgentSession,
  type HarnessAgentSession,
} from './harness-agent-session';
import { registerDurableHarnessAgent } from './durable-agent-registry';
import { InMemoryWorld, isInMemoryWorld } from './in-memory-world';
import {
  createDriveContext,
  resolveSessionWorkDir,
} from './internal/create-drive-context';
import { createEffectFunction } from './internal/create-effect-function';
import { createExecuteToolFunctions } from './internal/create-execute-tool-functions';
import { bootstrapSandbox } from './internal/bootstrap-sandbox';
import {
  createScopedSandboxSession,
  restrictSandboxSession,
} from './internal/create-scoped-sandbox-session';
import {
  resolveSandboxHomeDir,
  runSandboxOnBootstrap,
} from './internal/sandbox-lifecycle';
import {
  createLegacyDiagnosticReporter,
  reportLegacyStreamPartDiagnostic,
  type LegacyDiagnosticReporter,
} from './internal/legacy-debug-helpers';
import {
  createFinishFunctions,
  type HarnessAgentFinishTurnFunction,
} from './internal/create-finish-functions';
import { createGateBuiltinToolFunction } from './internal/create-gate-builtin-tool-function';
import {
  createLog,
  type HarnessAgentLog,
  type HarnessAgentLogSubmissionEvent,
  type HarnessAgentPromptCallInput,
  type HarnessAgentSubmission,
} from './internal/create-log';
import { createStore } from './internal/create-store';
import { resolveAuthentication } from './internal/resolve-authentication';
import {
  createStorageEncryption,
  type HarnessAgentStorageEncryption,
} from './internal/create-storage-encryption';
import {
  createDriveLifecycleObserver,
  hasLifecycleCallbacks,
  type HarnessV2DriveLifecycleObserver,
  type HarnessV2LifecycleCallbacks,
} from './internal/create-drive-lifecycle';
import {
  createStopWhenTracker,
  reconstructCurrentResponseSteps,
  type HarnessV2StopWhenTracker,
} from './internal/create-stop-when-tracker';
import {
  createStreamWriter,
  type HarnessAgentStreamWriter,
} from './internal/create-stream-writer';
import {
  createLocalDriveStreamTap,
  findLatestResponseStartTurnId,
  readResponseRecordStream,
  type LocalDriveStreamTap,
} from './internal/read-response-record-stream';
import {
  attachSessionDrive,
  claimSessionDrive,
  consumeSessionDriveQueuedWork,
  getActiveSessionDrive,
  markSessionDriveQueuedWork,
  releaseSessionDrive,
  type SessionDriveOutcome,
} from './internal/session-drives';
import {
  HarnessAfterFinishError,
  HarnessBeforeStartError,
  HarnessDriveSupersededError,
  HarnessStorageEncryptionError,
} from './internal/errors';
import { HarnessGenerateTextResult } from './internal/harness-generate-text-result';
import { HarnessStreamTextResult } from './internal/harness-stream-text-result';
import { getDriveProcess, trackRunningDrive } from './internal/drive-process';
import {
  toAiSdkBuiltinTools,
  type ToAiSdkBuiltinToolSet,
} from './internal/builtin-tools';
import { classifyDriveError } from './internal/classify-drive-error';
import {
  connectDurableHarnessAgentQueue,
  DURABLE_HARNESS_AGENT_QUEUE_NAMESPACE,
  sendDurableHarnessAgentBackstop,
  sendDurableHarnessAgentDriveRetry,
} from './internal/durable-agent-queue';
import {
  captureTurnTelemetryContext,
  hasActiveTelemetry,
  reportFinishedTurnTelemetry,
} from './internal/report-turn-telemetry';
import { createDriveStepPerformanceTracker } from './internal/step-performance';
import {
  appendClientToolResults,
  collectClientToolResults,
  selectClientToolResults,
} from './internal/client-tool';
import {
  hasWaitingPrompt,
  isAwaitingClientToolResult,
  isAwaitingToolApproval,
  isSessionIdle,
  isTurnPaused,
  resolveSessionIdleStoppedBy,
  startDrive,
} from './internal/start-drive';
import {
  getDurableHarnessAgentWorkflowName,
  getNonDurableHarnessAgentWorkflowName,
} from './internal/workflow-name';
import {
  allowsUngatedBuiltinTools,
  getUnsupportedRestrictiveBuiltinToolApprovalPolicyError,
  resolveBuiltinToolApprovalPolicy,
  type NormalizedBuiltinToolApprovalPolicy,
} from './internal/builtin-tool-approval-policy';
import { resolveHarnessV2ToolFiltering } from './internal/tool-filtering';
import {
  assertNoToolApprovalRequirements,
  collectToolApprovalResponses,
  normalizeToolApproval,
  selectToolApprovalResponses,
  type ToolApprovalPolicy,
  type ToolApprovalResponseInput,
} from './internal/tool-approval';
import {
  createHarnessSandboxTemplate,
  type HarnessSandboxTemplate,
} from '../create-harness-sandbox-template';
import type {
  HarnessAgentAuthentication,
  HarnessAgentSandboxConfig,
  HarnessAgentSettings,
} from '../harness-agent-settings';
import { HarnessCapabilityUnsupportedError } from '../../errors/harness-capability-unsupported-error';
import type { HarnessV2 } from '../../v2/harness-v2';
import type { HarnessV2NetworkSandboxSession } from '../../v2/harness-v2-network-sandbox-session';
import type { HarnessV2TrustPolicy } from '../../v2/harness-v2-trust-policy';
import type { HarnessV2Usage } from '../../v2/harness-v2-stream-part';
import type {
  HarnessV2ProviderOptions,
  HarnessV2Reasoning,
  HarnessV2ResponseFormat,
  HarnessV2Skill,
  HarnessV2ToolSpec,
  HarnessV2TurnSettings,
} from '../../v2/harness-v2-turn-settings';
import type {
  HarnessV2Options,
  HarnessV2UserMessage,
} from '../../v2/harness-v2-user-message';
import { toHarnessV2UserMessage } from './internal/user-message';
import type { World } from '@workflow/world';

/**
 * Call options supported by `generate()` and `stream()`. `options` is accepted
 * and ignored, since the settings that would use it are rejected.
 */
const supportedCallOptions = new Set<string | symbol>([
  'prompt',
  'messages',
  'session',
  'options',
  'abortSignal',
]);

/**
 * Characters allowed in an agent's `id`. A durable agent's queue name
 * contains its `id`, and world-vercel replaces every other character in a
 * queue name with `-`, so different ids could otherwise share a queue.
 */
const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * Additional call input required to associate work with an agent session.
 */
interface HarnessAgentCallExtensions {
  /**
   * Session whose sandbox and identity are used for the call.
   */
  session: HarnessAgentSession;
}

/**
 * Combines adapter built-ins with user tools. A user tool cannot have the
 * name of a built-in tool, see `HarnessUserTools`.
 */
type HarnessAllTools<
  THarness extends HarnessV2,
  TUserTools extends ToolSet,
> = ToAiSdkBuiltinToolSet<THarness['builtinTools']> & TUserTools;

/**
 * User tools of an agent, rejecting every tool that has the name of one of
 * the harness's built-in tools. Only applies to a harness type that declares
 * its built-in tool names, not to the generic `HarnessV2`.
 */
type HarnessUserTools<
  THarness extends HarnessV2,
  TUserTools extends ToolSet,
> = string extends keyof THarness['builtinTools']
  ? TUserTools
  : TUserTools & {
      readonly [NAME in keyof TUserTools &
        keyof THarness['builtinTools']]: never;
    };

/**
 * Outcome of attempting to withdraw a submission.
 *
 * - `'withdrawn'`: the withdrawal committed before delivery, so the submission
 *   will never be delivered.
 * - `'already-delivered'`: the submission was already delivered before the
 *   withdrawal committed.
 */
export type HarnessAgentWithdrawResult = 'withdrawn' | 'already-delivered';

/**
 * Outcome of a `drive()` call: `'ran'` when at least one pass executed the
 * harness, or `'skipped'` when another drive already owned the session or no
 * work was pending.
 */
export type HarnessAgentDriveOutcome = SessionDriveOutcome;

/**
 * Serializable checkpoint of a non-durable HarnessV2 session, returned by
 * `exportCheckpoint()` and accepted by `createSession({ resumeFrom })` to
 * restore the session in the same or another process.
 */
export type HarnessAgentNonDurableCheckpoint = {
  /**
   * ID of the in-memory World run that held the session's log and stream.
   */
  readonly runId: string;

  /**
   * JSON-encoded checkpoint payload exported from the in-memory World.
   */
  readonly data: JSONValue;
};

/**
 * Where `readStream()` starts reading a session's stream.
 *
 * - `'latest-api-response'`: starts at the first turn of the session's latest
 *   API response (the first turn since the session last became idle).
 * - `'submission'`: starts at the `start-turn` delivering `submissionId`, even
 *   if that turn has not started yet.
 * - `'local-drive'`: starts where the given in-process `drive()` promise began
 *   writing, with no `start-turn` anchor.
 */
export type HarnessAgentReadStreamStart =
  | {
      /**
       * Starts at the first turn of the session's latest API response.
       */
      readonly type: 'latest-api-response';
    }
  | {
      /**
       * Starts at the `start-turn` delivering `submissionId`.
       */
      readonly type: 'submission';

      /**
       * ID of the `prompt` submission whose turn starts the response.
       */
      readonly submissionId: string;
    }
  | {
      /**
       * Starts where the given in-process `drive()` promise began writing.
       */
      readonly type: 'local-drive';

      /**
       * Promise returned by an in-process `drive()` call on this agent.
       */
      readonly drive: Promise<HarnessAgentDriveOutcome>;
    };

/**
 * When `readStream()` stops reading a session's stream.
 *
 * - `'session-idle'`: follows the session across drives (dropping `yield`
 *   records) until the session becomes idle.
 * - `'local-drive'`: stops once the given in-process `drive()` promise ends
 *   and everything it wrote has been read, propagating any rejection. Falls
 *   back to `'session-idle'` if the drive resolves to `'skipped'`.
 */
export type HarnessAgentReadStreamEnd =
  | {
      /**
       * Follows the session across drives until it becomes idle.
       */
      readonly type: 'session-idle';
    }
  | {
      /**
       * Stops once the given in-process `drive()` promise ends.
       */
      readonly type: 'local-drive';

      /**
       * Promise returned by an in-process `drive()` call on this agent.
       */
      readonly drive: Promise<HarnessAgentDriveOutcome>;
    };

/**
 * Consumer-facing agent configured with a HarnessV2 adapter.
 *
 * A supplied `World` other than an `InMemoryWorld` makes the agent durable,
 * which requires an `id`; otherwise it uses an in-memory world. Every
 * session must include a sandbox session and a stable sandbox ID.
 *
 * ```ts
 * const agent = new HarnessAgent({
 *   id: 'support-agent',
 *   harness,
 *   world,
 *   getSandboxSession: async ({ sandboxId, abortSignal, getSandboxTemplate }) =>
 *     sandboxProvider.getOrCreateSession({
 *       sandboxId,
 *       abortSignal,
 *       template: await getSandboxTemplate(),
 *     }),
 * });
 * ```
 */
export class HarnessAgent<
  THarness extends HarnessV2 = HarnessV2,
  TUserTools extends ToolSet = {},
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = never,
  CALL_OPTIONS = never,
> {
  /**
   * Optional application-assigned agent identifier.
   */
  readonly id: string | undefined;

  /**
   * Built-in and user tools available to this agent.
   */
  readonly tools: HarnessAllTools<THarness, TUserTools>;

  /**
   * Identifier of the configured harness adapter.
   */
  readonly harnessId: string;

  /**
   * Whether this agent produces structured output.
   */
  readonly hasOutput: boolean;

  private readonly output: OUTPUT | undefined;

  private readonly harness: HarnessV2<THarness['builtinTools']>;
  private readonly world: World;
  private readonly storageEncryption = new WeakMap<
    HarnessAgentSession,
    Promise<HarnessAgentStorageEncryption>
  >();

  /**
   * Whether the agent is durable: given a World other than an
   * `InMemoryWorld`.
   */
  private readonly durable: boolean;

  private readonly getSandboxSession: NonNullable<
    HarnessAgentSettings['getSandboxSession']
  >;

  private sandboxTemplatePromise:
    | Promise<HarnessSandboxTemplate | undefined>
    | undefined;

  /**
   * The app's own tools from the `tools` setting, without the harness's
   * built-in tools.
   */
  private readonly userTools: ToolSet;

  /**
   * Construction-time `activeTools` allowlist, if configured.
   */
  private readonly activeTools: ReadonlyArray<string> | undefined;

  /**
   * Construction-time `inactiveTools` denylist, if configured.
   */
  private readonly inactiveTools: ReadonlyArray<string> | undefined;

  /**
   * Construction-time filtered host tools, used when `prepareCall` is not
   * configured.
   */
  private readonly activeUserTools: ToolSet;

  /**
   * Construction-time active built-in tool names when tool filtering disables
   * one or more built-in tools, used when `prepareCall` is not configured.
   */
  private readonly activeBuiltinToolNames: ReadonlyArray<string> | undefined;

  /**
   * Host-only per-tool context used for descriptions and tool execution.
   */
  private readonly toolsContext: InferToolSetContext<TUserTools>;

  /**
   * Host-only runtime context attached to `StepResult.runtimeContext`.
   */
  private readonly runtimeContext: RUNTIME_CONTEXT | undefined;

  /**
   * Optional schema validating per-call `options` before `prepareCall`.
   */
  private readonly callOptionsSchema: FlexibleSchema<CALL_OPTIONS> | undefined;

  /**
   * Optional callback preparing per-turn prompt and settings from call options.
   */
  private readonly prepareCall: HarnessAgentSettings<
    THarness,
    TUserTools,
    RUNTIME_CONTEXT,
    OUTPUT,
    CALL_OPTIONS
  >['prepareCall'];

  /**
   * Independent construction-time copy, persisted with each prompt's settings.
   */
  private readonly mcpServers: HarnessV2TurnSettings['mcpServers'];

  /**
   * Optional model identifier forwarded to the harness in each prompt's turn
   * settings.
   */
  private readonly model: string | undefined;

  /**
   * Optional reasoning effort level forwarded to the harness in each prompt's
   * turn settings.
   */
  private readonly reasoning: HarnessV2Reasoning | undefined;

  /**
   * Optional AI SDK provider-specific options forwarded to the harness in each
   * prompt's turn settings.
   */
  private readonly providerOptions: HarnessV2ProviderOptions | undefined;

  /**
   * Optional system-level instructions forwarded to the harness in each
   * prompt's turn settings.
   */
  private readonly instructions: string | undefined;

  /**
   * Independent construction-time copy of configured skills, persisted with
   * each prompt's turn settings.
   */
  private readonly skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * The `toolApproval` setting, validated and normalized to object statuses.
   */
  private readonly toolApproval: ToolApprovalPolicy;

  /**
   * The `builtinToolApprovalPolicy` setting, validated and normalized.
   */
  private readonly builtinToolApprovalPolicy: NormalizedBuiltinToolApprovalPolicy;

  /**
   * Error deferred until invocation when an explicit `builtinToolApprovalPolicy`
   * defines a restrictive override for a category this harness cannot enforce.
   * Throwing at invocation time rather than in the constructor prevents queue
   * routes that dynamically import all agents from crashing on unrelated agents.
   */
  private readonly unsupportedBuiltinToolApprovalPolicyError?: string;

  /**
   * Pre-drive World stream offsets (`tailIndex + 1`) captured for in-process
   * drives, keyed by their drive promise so `readStream()` can anchor on a
   * `local-drive` start without exposing raw chunk indices.
   */
  private readonly localDriveStartIndices = new WeakMap<
    Promise<HarnessAgentDriveOutcome>,
    Promise<number>
  >();

  /**
   * In-process stream taps for local drives started by `stream()` /
   * `generate()`, keyed by their drive promise so `openStream()` can consume
   * records synchronously without round-tripping through the World stream.
   */
  private readonly localDriveStreamTaps = new WeakMap<
    Promise<HarnessAgentDriveOutcome>,
    LocalDriveStreamTap
  >();

  /**
   * Turn settings for every `prompt` submission, built once on first use.
   */
  private turnSettings: Promise<HarnessV2TurnSettings> | undefined;

  /**
   * Normalized sandbox configuration (`workDir`, `bootstrapHash`,
   * `onBootstrap`, `onSession`, and `trustPolicy` with all flags defaulting to
   * `false`).
   */
  private readonly sandboxConfig: HarnessAgentSandboxConfig & {
    readonly trustPolicy: HarnessV2TrustPolicy;
  };

  /**
   * Authentication configuration or per-session resolver for `HarnessV2`
   * drives.
   */
  private readonly auth: HarnessAgentAuthentication | undefined;

  /**
   * Normalized additional HTTP headers sent with every model request.
   */
  private readonly headers: Readonly<Record<string, string>> | undefined;

  /**
   * Construction-time `stopWhen` conditions evaluated after each non-terminal step.
   */
  private readonly stopConditions:
    | ReadonlyArray<StopCondition<ToolSet>>
    | undefined;

  /**
   * Construction-time telemetry configuration, if provided.
   */
  private readonly telemetry: TelemetryOptions | undefined;

  /**
   * Minimal deprecated diagnostics sink for `debug` / `onLog`, if active.
   */
  private readonly reportDiagnostic: LegacyDiagnosticReporter | undefined;

  /**
   * Construction-time lifecycle callbacks invoked per drive.
   */
  private readonly lifecycleCallbacks:
    | HarnessV2LifecycleCallbacks<ToolSet, Context, Output>
    | undefined;

  /**
   * Creates the agent from its settings.
   */
  constructor(
    settings: HarnessAgentSettings<
      THarness,
      TUserTools,
      RUNTIME_CONTEXT,
      OUTPUT,
      CALL_OPTIONS
    > & {
      /**
       * Tools available to the harness in addition to its built-in tools.
       * A tool cannot have the name of a built-in tool.
       */
      readonly tools?: HarnessUserTools<THarness, TUserTools>;
    },
  ) {
    if (settings.harness.specificationVersion !== 'harness-v2') {
      throw new Error(
        `HarnessAgent: expected \`harness.specificationVersion\` to be \`harness-v2\`, received \`${settings.harness.specificationVersion}\`.`,
      );
    }

    if (typeof settings.getSandboxSession !== 'function') {
      throw new Error(
        'HarnessAgent: `getSandboxSession` is required with HarnessV2.',
      );
    }

    this.harness = settings.harness;
    this.auth = settings.auth;

    const conflictingToolNames = Object.keys(settings.tools ?? {}).filter(
      name => Object.hasOwn(settings.harness.builtinTools, name),
    );
    if (conflictingToolNames.length > 0) {
      throw new Error(
        `HarnessAgent: ${
          conflictingToolNames.length === 1
            ? `tool '${conflictingToolNames[0]}' has`
            : `tools ${conflictingToolNames.map(name => `'${name}'`).join(', ')} have`
        } the name of a built-in tool of harness '${settings.harness.harnessId}'; rename ${
          conflictingToolNames.length === 1 ? 'it' : 'them'
        }.`,
      );
    }

    const sandboxConfig = settings.sandboxConfig ?? {};
    const unsupportedSandboxSetting = Reflect.ownKeys(sandboxConfig).find(
      key =>
        key !== 'workDir' &&
        key !== 'trustPolicy' &&
        key !== 'bootstrapHash' &&
        key !== 'onBootstrap' &&
        key !== 'onSession',
    );
    if (unsupportedSandboxSetting !== undefined) {
      throw new Error(
        `HarnessAgent: setting \`sandboxConfig.${String(unsupportedSandboxSetting)}\` is not supported.`,
      );
    }
    if (
      (sandboxConfig.onBootstrap == null) !==
      (sandboxConfig.bootstrapHash == null)
    ) {
      throw new Error(
        'HarnessAgent: `sandboxConfig.onBootstrap` and `sandboxConfig.bootstrapHash` must be provided together.',
      );
    }
    if (
      sandboxConfig.bootstrapHash !== undefined &&
      (typeof sandboxConfig.bootstrapHash !== 'string' ||
        sandboxConfig.bootstrapHash.trim() === '')
    ) {
      throw new Error(
        'HarnessAgent: `sandboxConfig.bootstrapHash` must be a non-empty string.',
      );
    }
    if (
      sandboxConfig.onBootstrap !== undefined &&
      typeof sandboxConfig.onBootstrap !== 'function'
    ) {
      throw new Error(
        'HarnessAgent: `sandboxConfig.onBootstrap` must be a function.',
      );
    }
    if (
      sandboxConfig.onSession !== undefined &&
      typeof sandboxConfig.onSession !== 'function'
    ) {
      throw new Error(
        'HarnessAgent: `sandboxConfig.onSession` must be a function.',
      );
    }
    this.sandboxConfig = {
      ...(sandboxConfig.workDir != null && {
        workDir: normalizeWorkDir({ workDir: sandboxConfig.workDir }),
      }),
      ...(sandboxConfig.bootstrapHash !== undefined && {
        bootstrapHash: sandboxConfig.bootstrapHash,
      }),
      ...(sandboxConfig.onBootstrap !== undefined && {
        onBootstrap: sandboxConfig.onBootstrap,
      }),
      ...(sandboxConfig.onSession !== undefined && {
        onSession: sandboxConfig.onSession,
      }),
      trustPolicy: normalizeTrustPolicy({
        trustPolicy: sandboxConfig.trustPolicy,
      }),
    };

    const { id } = settings;
    if (id != null && !AGENT_ID_PATTERN.test(id)) {
      throw new Error(
        `HarnessAgent: \`id\` must only contain letters, digits, \`_\` and \`-\`, received \`${id}\`.`,
      );
    }
    this.durable = settings.world != null && !isInMemoryWorld(settings.world);
    if (this.durable && id == null) {
      throw new Error('HarnessAgent: `id` is required with a durable `world`.');
    }

    this.world = settings.world ?? new InMemoryWorld();
    this.getSandboxSession = settings.getSandboxSession;
    this.id = id;
    this.harnessId = this.harness.harnessId;
    this.output = settings.output;
    this.hasOutput = settings.output != null;
    assertNoToolApprovalRequirements({
      harnessId: this.harnessId,
      tools: settings.tools ?? {},
    });
    this.userTools = settings.tools ?? {};
    const initialToolFiltering = resolveHarnessV2ToolFiltering({
      builtinTools: this.harness.builtinTools,
      userTools: this.userTools,
      activeTools: settings.activeTools as ReadonlyArray<string> | undefined,
      inactiveTools: settings.inactiveTools as
        | ReadonlyArray<string>
        | undefined,
    });
    this.activeTools =
      settings.activeTools == null ? undefined : [...settings.activeTools];
    this.inactiveTools =
      settings.inactiveTools == null ? undefined : [...settings.inactiveTools];
    this.activeUserTools = initialToolFiltering.activeUserTools;
    this.activeBuiltinToolNames = initialToolFiltering.activeBuiltinToolNames;
    this.toolsContext = (settings.toolsContext ??
      {}) as InferToolSetContext<TUserTools>;
    this.runtimeContext = settings.runtimeContext;
    this.callOptionsSchema = settings.callOptionsSchema;
    this.prepareCall = settings.prepareCall as typeof this.prepareCall;
    this.toolApproval = normalizeToolApproval({
      toolApproval: settings.toolApproval,
      tools: this.userTools,
    });
    this.builtinToolApprovalPolicy = resolveBuiltinToolApprovalPolicy({
      builtinToolApprovalPolicy: settings.builtinToolApprovalPolicy,
      permissionMode: settings.permissionMode,
      harnessId: this.harnessId,
      builtinTools: this.harness.builtinTools,
    });
    this.unsupportedBuiltinToolApprovalPolicyError =
      settings.builtinToolApprovalPolicy !== undefined
        ? getUnsupportedRestrictiveBuiltinToolApprovalPolicyError({
            harnessId: this.harnessId,
            builtinTools: this.harness.builtinTools,
            policy: this.builtinToolApprovalPolicy,
          })
        : undefined;
    this.model = validateModel({ model: settings.model });
    this.reasoning = validateReasoning({ reasoning: settings.reasoning });
    this.providerOptions = validateAndCloneProviderOptions({
      providerOptions: settings.providerOptions,
      harness: this.harness,
    });
    this.instructions = normalizeInstructions({
      instructions: settings.instructions,
    });
    this.skills = validateAndCloneSkills({ skills: settings.skills });
    this.mcpServers = validateAndCloneMcpServers({
      mcpServers: settings.mcpServers,
    });
    const normalizedHeaders = normalizeHeaders(settings.headers);
    const forbiddenHeaders = new Set([
      'authorization',
      'x-api-key',
      'user-agent',
      'x-client-app',
    ]);
    const forbiddenHeader = Object.keys(normalizedHeaders).find(name =>
      forbiddenHeaders.has(name),
    );
    if (forbiddenHeader != null) {
      throw new Error(
        `HarnessAgent: \`headers\` must not include the managed header \`${forbiddenHeader}\`.`,
      );
    }
    this.headers =
      Object.keys(normalizedHeaders).length === 0
        ? undefined
        : normalizedHeaders;
    this.stopConditions =
      settings.stopWhen == null
        ? undefined
        : (Array.isArray(settings.stopWhen)
            ? settings.stopWhen
            : [settings.stopWhen]
          ).map(
            condition =>
              ({ steps }) =>
                condition({ steps: steps as never }),
          );
    this.telemetry = settings.telemetry;
    this.reportDiagnostic = createLegacyDiagnosticReporter({
      debug: settings.debug,
      onLog: settings.onLog,
      telemetry: settings.telemetry,
    });
    const lifecycleCallbacks = {
      onStart: settings.onStart,
      onStepStart: settings.onStepStart,
      onLanguageModelCallStart: settings.onLanguageModelCallStart,
      onLanguageModelCallEnd: settings.onLanguageModelCallEnd,
      onToolExecutionStart: settings.onToolExecutionStart,
      onToolExecutionEnd: settings.onToolExecutionEnd,
      onStepEnd: settings.onStepEnd,
      onEnd: settings.onEnd,
    } as HarnessV2LifecycleCallbacks<ToolSet, Context, Output>;
    this.lifecycleCallbacks = hasLifecycleCallbacks({
      callbacks: lifecycleCallbacks,
    })
      ? lifecycleCallbacks
      : undefined;
    this.tools = {
      ...toAiSdkBuiltinTools({ builtinTools: this.harness.builtinTools }),
      ...settings.tools,
    } as HarnessAllTools<THarness, TUserTools>;

    if (this.durable && id != null) {
      registerDurableHarnessAgent({
        id,
        world: this.world,
        createSession: options => this.createSession(options),
        drive: options => this.drive(options),
      });
    }
  }

  /**
   * Whether this agent runs durably: true if it was given a `world` other than
   * an `InMemoryWorld`. A durable agent's sessions survive process restarts and
   * crashes, and background drives continue their turns.
   */
  isDurable(): boolean {
    return this.durable;
  }

  /**
   * Returns a sandbox template describing how to pre-bootstrap a sandbox for
   * this agent's harness and `sandboxConfig.onBootstrap`, or `undefined` if
   * neither the harness nor `sandboxConfig` requires bootstrap preparation.
   */
  getSandboxTemplate(): Promise<HarnessSandboxTemplate | undefined> {
    if (this.sandboxTemplatePromise == null) {
      const {
        onSession: _onSession,
        onBootstrap,
        ...rest
      } = this.sandboxConfig;
      const promise = createHarnessSandboxTemplate({
        harnesses: [this.harness],
        sandboxConfig: {
          ...rest,
          ...(onBootstrap != null && {
            onBootstrap: async ({ session, workDir, abortSignal }) => {
              await onBootstrap({
                session: createScopedSandboxSession({
                  session: restrictSandboxSession({ session }),
                  workDir,
                }),
                workDir,
                abortSignal,
              });
            },
          }),
        },
      });
      this.sandboxTemplatePromise = promise;
      promise.catch(() => {
        if (this.sandboxTemplatePromise === promise) {
          this.sandboxTemplatePromise = undefined;
        }
      });
    }
    return this.sandboxTemplatePromise;
  }

  /**
   * Throws when an explicit `builtinToolApprovalPolicy` has an unsupported
   * restrictive category override for this harness.
   */
  private assertSupportedBuiltinToolApprovalPolicy(): void {
    if (this.unsupportedBuiltinToolApprovalPolicyError != null) {
      throw new Error(this.unsupportedBuiltinToolApprovalPolicyError);
    }
  }

  /**
   * Creates a session associated with a sandbox and a stable sandbox ID, and
   * the World run that holds the session's log and stream.
   *
   * Uses the sandbox session's ID when available, otherwise `options.sandboxId`.
   * A sandbox session object is optional; when omitted, it is resolved lazily
   * from the stable sandbox ID.
   *
   * Without `runId`, every call creates a new run. To continue an existing
   * session later, or in another process, pass its `runId`: the session is
   * then restored from that run instead, and nothing is written to the World.
   * Its `sessionId` and `sandboxId` are read from the run; the call rejects
   * if the run does not hold a session of this agent's harness, or if a
   * given `sessionId`, `sandboxId` or sandbox session ID does not match the
   * run's.
   */
  async createSession(options: {
    sessionId?: string;
    sandboxId?: string;
    sandboxSession?: SandboxSession | HarnessV2NetworkSandboxSession;
    runId?: string;
    resumeFrom?: HarnessAgentNonDurableCheckpoint;
  }): Promise<HarnessAgentSession> {
    this.assertSupportedBuiltinToolApprovalPolicy();
    if ((options as { toolsContext?: unknown }).toolsContext !== undefined) {
      throw new Error(
        'HarnessAgent.createSession: `toolsContext` is not supported with HarnessV2.',
      );
    }
    if (
      (options as { runtimeContext?: unknown }).runtimeContext !== undefined
    ) {
      throw new Error(
        'HarnessAgent.createSession: `runtimeContext` is not supported with HarnessV2.',
      );
    }
    this.connectQueue();
    const sandboxSession = options.sandboxSession;
    const sandboxSessionId =
      sandboxSession == null ? undefined : getSandboxId({ sandboxSession });
    if (
      options.sandboxId != null &&
      sandboxSessionId != null &&
      options.sandboxId !== sandboxSessionId
    ) {
      throw new Error(
        'HarnessAgent.createSession: `sandboxId` must match the sandbox session `id` when one is available.',
      );
    }

    let sessionId = options.sessionId;
    let sandboxId = sandboxSessionId ?? options.sandboxId;
    let runId = options.runId;
    let checkpointWorld: InMemoryWorld | undefined;
    if (options.resumeFrom != null) {
      if (this.durable || !isInMemoryWorld(this.world)) {
        throw new Error(
          'HarnessAgent.createSession: `resumeFrom` is only supported in non-durable mode.',
        );
      }
      if (runId != null && runId !== options.resumeFrom.runId) {
        throw new Error(
          'HarnessAgent.createSession: `runId` must match `resumeFrom.runId` when both are provided.',
        );
      }
      runId = options.resumeFrom.runId;
      checkpointWorld = new InMemoryWorld();
      await checkpointWorld.seedJson({
        runId,
        data: options.resumeFrom.data,
      });
    }
    let encryption: HarnessAgentStorageEncryption;
    if (runId != null) {
      const targetWorld = checkpointWorld ?? this.world;
      const run = await targetWorld.runs.get(runId);
      encryption = await createStorageEncryption({
        world: targetWorld,
        runId,
        deploymentId: run.deploymentId,
        warnIfUnencrypted: checkpointWorld == null,
      });
      const runInput = await parseRunInput({ input: run.input, encryption });
      if (
        runInput?.harnessId !== this.harnessId ||
        typeof runInput.sessionId !== 'string' ||
        typeof runInput.sandboxId !== 'string'
      ) {
        throw new Error(
          `HarnessAgent.createSession: run \`${runId}\` does not hold a session of harness \`${this.harnessId}\`.`,
        );
      }
      if (runInput.agentId != null && runInput.agentId !== this.id) {
        throw new Error(
          `HarnessAgent.createSession: run \`${runId}\` holds a session of the agent \`${String(runInput.agentId)}\`.`,
        );
      }
      if (sessionId != null && sessionId !== runInput.sessionId) {
        throw new Error(
          'HarnessAgent.createSession: `sessionId` does not match the session of the given `runId`.',
        );
      }
      if (sandboxId != null && sandboxId !== runInput.sandboxId) {
        throw new Error(
          'HarnessAgent.createSession: `sandboxId` does not match the session of the given `runId`.',
        );
      }
      if (options.resumeFrom != null && isInMemoryWorld(this.world)) {
        await this.world.seedJson({
          runId,
          data: options.resumeFrom.data,
        });
        encryption = await createStorageEncryption({
          world: this.world,
          runId,
          deploymentId: run.deploymentId,
        });
      }
      sessionId = runInput.sessionId;
      sandboxId = runInput.sandboxId;
    }

    if (sandboxId == null) {
      throw new Error(
        'HarnessAgent.createSession: a stable `sandboxId` is required when `sandboxSession` is omitted or has no `id`.',
      );
    }
    sessionId ??= generateId();
    if (runId == null) {
      ({ runId, encryption } = await this.createRun({ sessionId, sandboxId }));
    }

    const session = new DefaultHarnessAgentSession({
      sessionId,
      sandboxId,
      runId,
      sandboxSession,
    });
    this.bindSession({ session });
    this.storageEncryption.set(session, Promise.resolve(encryption!));
    return session;
  }

  /**
   * Exports a serializable checkpoint for a non-durable session so it can be
   * restored later or in another process via `createSession({ resumeFrom })`.
   *
   * Only supported in non-durable mode. Pass `evict: true` to remove the run
   * from the agent's in-memory World after exporting so long-lived processes
   * do not retain finished session state in memory.
   *
   * Exported checkpoints include session store state such as rotated OAuth
   * credentials. Setting `WORKFLOW_ENCRYPTION_SECRET` (32 bytes of base64,
   * shared across processes that export and resume checkpoints) is strongly
   * recommended so checkpoint payloads are encrypted at rest.
   */
  async exportCheckpoint(options: {
    session: HarnessAgentSession;
    evict?: boolean;
  }): Promise<HarnessAgentNonDurableCheckpoint> {
    if (this.durable || !isInMemoryWorld(this.world)) {
      throw new Error(
        'HarnessAgent.exportCheckpoint: `exportCheckpoint()` is only supported in non-durable mode.',
      );
    }
    const { runId } = options.session;
    const data = await this.world.exportJson({ runId });
    if (options.evict === true) {
      this.world.deleteRun({ runId });
      this.storageEncryption.delete(options.session);
    }
    return { runId, data };
  }

  /**
   * Session handles deserialized by Workflow can bypass createSession().
   * Resolve their key from stored deployment metadata on first use, sharing
   * the pending lookup without retaining a failed lookup indefinitely.
   */
  private getStorageEncryption(options: {
    session: HarnessAgentSession;
  }): Promise<HarnessAgentStorageEncryption> {
    const { session } = options;
    let pending = this.storageEncryption.get(session);
    if (pending == null) {
      pending = (async () => {
        const run = await this.world.runs.get(session.runId, {
          resolveData: 'none',
        });
        return createStorageEncryption({
          world: this.world,
          runId: session.runId,
          deploymentId: run.deploymentId,
        });
      })().catch(error => {
        this.storageEncryption.delete(session);
        throw error;
      });
      this.storageEncryption.set(session, pending);
    }
    return pending;
  }

  /**
   * Binds this agent's sandbox resolver before operating on a session.
   */
  private bindSession(options: { session: HarnessAgentSession }): void {
    options.session.setSandboxSessionResolver(({ sandboxId, abortSignal }) =>
      this.getSandboxSession({
        sandboxId,
        abortSignal,
        getSandboxTemplate: () => this.getSandboxTemplate(),
      }),
    );
  }

  /**
   * Runs a prompt as a turn of the session, or continues the session's turn
   * with tool approval responses, and resolves once the response ended.
   *
   * Works like `stream()`, then reads the response to its end. A turn that
   * waits for tool approval responses resolves too, with the approval
   * requests in its steps' content. Rejects with the abort reason if
   * `abortSignal` fired (the turn itself continues), with the response's
   * first error if it failed, did not settle, or its turn finished with
   * `finishReason: 'error'`, and with `NoOutputGeneratedError` if no step was
   * recorded.
   */
  async generate(
    options: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensions,
  ): Promise<
    GenerateTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    this.assertSupportedBuiltinToolApprovalPolicy();
    const result = await this.startResponse({
      call: options,
      functionName: 'generate',
    });
    await result.consumeStream();
    const end = await result.end;
    if (end.reason === 'aborted') {
      throw options.abortSignal?.reason ?? new Error('HarnessAgent: aborted.');
    }
    const unsuccessful = () =>
      end.error ??
      new NoOutputGeneratedError({
        message: 'HarnessAgent: the turn did not finish successfully.',
      });
    if (end.reason === 'failed' || end.reason === 'incomplete') {
      throw unsuccessful();
    }
    const [
      steps,
      finishReason,
      rawFinishReason,
      stoppedBy,
      totalUsage,
      output,
    ] = await Promise.all([
      result.steps,
      result.finishReason,
      result.rawFinishReason,
      result.stoppedBy,
      result.totalUsage,
      this.output != null ? result.output : Promise.resolve(undefined as never),
    ]).catch(error => {
      throw end.error ?? error;
    });
    if (finishReason === 'error') {
      throw unsuccessful();
    }
    return new HarnessGenerateTextResult({
      steps,
      totalUsage,
      finishReason,
      rawFinishReason,
      stoppedBy,
      output,
      hasOutput: this.output != null,
    });
  }

  /**
   * Runs a prompt as a turn of the session, or continues the session's turn
   * with tool approval responses, and streams the response.
   *
   * The prompt is appended to the session's log as a `prompt` submission. If
   * no drive of the session is running in this process, a drive starts; if a
   * turn is already running (including one that waits for tool approval
   * responses), the prompt is queued for after that turn. The result reads the
   * session's World stream from the turn that delivers this prompt until the
   * drive ends (or until the session settles when no local drive ran).
   *
   * If the input's last message is a `tool` message, its
   * `tool-approval-response` parts (as `convertToModelMessages()` creates
   * them for `useChat()`'s `addToolApprovalResponse()`) answer the approval
   * requests of the session's running turn instead: they are appended as
   * `tool-approval-response` submissions, a drive continues the turn, and
   * the result reads what the drive writes from then on. Every approval of
   * the turn that waits for a response must be answered, responses to
   * approvals that already have one are skipped, and the call rejects for
   * unknown approvals, approvals of a turn that is not running anymore, an
   * approval answered twice, a `tool` message without approval responses,
   * or when no response is new.
   *
   * `abortSignal` is a local control: it only ends this result (with an
   * `abort` part), while the turn continues. It is never stored or passed to a
   * drive.
   */
  async stream(
    options: AgentStreamParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensions,
  ): Promise<
    StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    this.assertSupportedBuiltinToolApprovalPolicy();
    return this.startResponse({ call: options, functionName: 'stream' });
  }

  /**
   * Records responses to tool approval requests of the session's running
   * turn, without starting a drive, in any process.
   *
   * Each new response is appended as a `tool-approval-response` submission,
   * and the call resolves once they are committed. The turn continues in a
   * later drive, e.g. from `drive()`, once every approval of the turn has a
   * response. Unlike `stream()`, approvals may be answered in several calls.
   * Responses to approvals that already have one are skipped, and the call
   * resolves without writing if no response is new. Rejects without writing
   * for unknown approvals, approvals of a turn that is not running anymore,
   * and an approval answered twice.
   */
  async sendToolApprovalResponses(options: {
    /**
     * Session whose running turn the approvals belong to.
     */
    session: HarnessAgentSession;

    /**
     * Responses to the approval requests, like the AI SDK's
     * `ToolApprovalResponse` without its `type`.
     */
    responses: ReadonlyArray<ToolApprovalResponseInput>;
  }): Promise<void> {
    const { session, responses } = options;
    if (!Array.isArray(responses)) {
      throw new Error(
        'HarnessAgent.sendToolApprovalResponses: `responses` must be an array.',
      );
    }
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const selected = selectToolApprovalResponses({
      log,
      responses,
      requireAll: false,
      functionName: 'sendToolApprovalResponses',
    });
    await appendToolApprovalResponses({ log, responses: selected });
  }

  /**
   * Records client-computed results for suspended client tool calls of the
   * session's open turn, without starting a drive, in any process.
   *
   * Each new result is appended as a `tool-result` submission, and the call
   * resolves once committed. The turn continues in a later drive, e.g. from
   * `drive()`, once every suspended client tool call of the turn has a result.
   * Results for calls that already have one are skipped, and the call resolves
   * without writing if no result is new. Rejects without writing for unknown
   * tool call IDs, calls of a turn that is not running anymore, and duplicate
   * tool call IDs.
   */
  async sendToolResults(options: {
    /**
     * Session whose open turn the client tool calls belong to.
     */
    session: HarnessAgentSession;

    /**
     * Client-computed results for suspended client tool calls, matching AI
     * SDK's `ToolResultPart`.
     */
    results: ReadonlyArray<ToolResultPart>;
  }): Promise<void> {
    const { session, results } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const selected = await selectClientToolResults({
      log,
      tools: this.tools,
      results,
      requireAll: false,
      functionName: 'sendToolResults',
    });
    if (selected.length === 0) return;

    await appendClientToolResults({ log, results: selected });
  }

  /**
   * Runs one drive of the session without submitting a prompt, and resolves
   * with `'ran'` if at least one pass executed the harness or `'skipped'`
   * otherwise.
   *
   * The drive first recovers what an earlier drive left behind: if a drive
   * that provably is gone left effect attempts unfinished, they are recorded
   * as interrupted and their output is retracted where a retry replaces it.
   * A drive is provably gone if it recorded a crash, its deadline passed,
   * its process is gone, or this call runs under a redelivery of the queue
   * job that started it. Without that proof, the call resolves without
   * changing the session. The harness then
   * continues the latest unfinished turn, or starts the turn of a prompt
   * that has not started one. Without either, the call resolves without
   * writing anything. A turn that waits for tool approval responses has
   * nothing to run either: the call only writes approval request parts and a
   * `session-idle` part that a crash lost from the stream, if any.
   *
   * Resolves with `'skipped'` if this process already runs a drive of
   * the session. Rejects like the drive of a `stream()` call. A durable agent
   * sends a backstop before the drive starts.
   */
  drive(options: {
    /**
     * Session to drive.
     */
    session: HarnessAgentSession;

    /**
     * ID of the queue job whose delivery runs this drive (the `messageId` a
     * queue handler receives), if a queue job started it. A later delivery
     * of the same queue job proves to recovery that this drive is gone.
     */
    queueJobId?: string;
  }): Promise<HarnessAgentDriveOutcome> {
    return this.driveInternal({
      session: options.session,
      queueJobId: options.queueJobId,
      trackStartIndex: true,
      createTap: false,
    });
  }

  /**
   * Claims and runs a session drive, optionally reusing a pre-refreshed log
   * and publishing stream records to an in-process tap for same-process
   * consumers.
   */
  private driveInternal(options: {
    session: HarnessAgentSession;
    queueJobId?: string;
    initialLog?: HarnessAgentLog;
    trackStartIndex: boolean;
    createTap: boolean;
  }): Promise<HarnessAgentDriveOutcome> {
    const { session, queueJobId, initialLog, trackStartIndex, createTap } =
      options;
    const { runId } = session;
    const streamName = session.getStreamName();
    this.connectQueue();
    this.bindSession({ session });

    if (!claimSessionDrive({ world: this.world, session })) {
      const skipped = Promise.resolve<HarnessAgentDriveOutcome>('skipped');
      if (trackStartIndex) {
        this.localDriveStartIndices.set(
          skipped,
          this.world.streams
            .getInfo(runId, streamName)
            .then(info => info.tailIndex + 1),
        );
      }
      return skipped;
    }
    const startIndexPromise = trackStartIndex
      ? this.world.streams
          .getInfo(runId, streamName)
          .then(info => info.tailIndex + 1)
      : undefined;
    const localTap = createTap ? createLocalDriveStreamTap() : undefined;
    const drivePromise = (async (): Promise<HarnessAgentDriveOutcome> => {
      try {
        if (startIndexPromise != null) {
          await startIndexPromise;
        }
        return await this.runDrive({
          session,
          queueJobId,
          initialLog,
          localTap,
        });
      } finally {
        localTap?.complete();
        releaseSessionDrive({ world: this.world, session });
      }
    })();
    if (startIndexPromise != null) {
      this.localDriveStartIndices.set(drivePromise, startIndexPromise);
    }
    if (localTap != null) {
      this.localDriveStreamTaps.set(drivePromise, localTap);
    }
    attachSessionDrive({ world: this.world, session, driveEnd: drivePromise });
    return drivePromise;
  }

  /**
   * Appends a `prompt` submission to the session's log and resolves once it
   * is committed, without starting a drive, in any process.
   *
   * Always allows appending even while a turn is running or awaiting tool
   * approval responses. The returned `submissionId` can be passed to
   * `readStream()` to read the response once delivered, or to `withdraw()` to
   * withdraw the prompt before delivery.
   */
  async prompt(
    options: {
      /**
       * Session the prompt is submitted to.
       */
      session: HarnessAgentSession;

      /**
       * Prompt text or message array whose trailing user message is submitted.
       */
      prompt: string | Array<ModelMessage>;
    } & ([CALL_OPTIONS] extends [never]
      ? { options?: never }
      : { options: CALL_OPTIONS }),
  ): Promise<{ readonly submissionId: string }> {
    assertCallOptionsSerializable({ callOptions: options });
    const { submissionId } = await this.submitPrompt({
      session: options.session,
      prompt: options.prompt,
      callOptions: options.options,
    });
    return { submissionId };
  }

  /**
   * Prepares and appends a `prompt` submission to the session's log.
   */
  private async submitPrompt(options: {
    session: HarnessAgentSession;
    prompt?: string | Array<ModelMessage>;
    messages?: Array<ModelMessage>;
    callOptions?: unknown;
  }): Promise<{
    readonly submissionId: string;
    readonly runtimeContext: RUNTIME_CONTEXT;
    readonly toolsContext: InferToolSetContext<TUserTools>;
    readonly log: HarnessAgentLog;
  }> {
    const { session, prompt, messages, callOptions } = options;
    const prepared = await this.preparePromptCall({
      prompt,
      messages,
      callOptions,
    });
    this.connectQueue();
    const settings = await this.getTurnSettings({ session, prepared });
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    const submissionId = generateId();
    const callInput: HarnessAgentPromptCallInput | undefined =
      this.prepareCall != null
        ? {
            ...(prompt !== undefined && { prompt }),
            ...(messages !== undefined && { messages }),
            ...(callOptions !== undefined && {
              options: callOptions as SerializableValue,
            }),
          }
        : undefined;
    await log.appendFresh({
      type: 'submission',
      id: submissionId,
      data: {
        type: 'prompt',
        message: prepared.message,
        settings,
        ...(callInput != null && { callInput }),
      },
    });
    markSessionDriveQueuedWork({ world: this.world, session });
    return {
      submissionId,
      runtimeContext: prepared.runtimeContext,
      toolsContext: prepared.toolsContext,
      log,
    };
  }

  /**
   * Reads a session's stream and returns it as a stream result, without
   * driving the session.
   *
   * By default (`start: { type: 'latest-api-response' }`,
   * `end: { type: 'session-idle' }`), reading starts at the `start-turn` part
   * of the latest API response's first turn (rejecting if the session has no
   * turn) and follows the session across drives until it becomes idle.
   *
   * Output that recovery withdrew after a crash is removed from the result's
   * steps and from its UI message stream. `abortSignal` only ends the result
   * (with an `abort` part).
   */
  async readStream(options: {
    /**
     * Session whose stream is read.
     */
    session: HarnessAgentSession;

    /**
     * Where reading starts. Defaults to `{ type: 'latest-api-response' }`.
     */
    start?: HarnessAgentReadStreamStart;

    /**
     * When reading ends. Defaults to `{ type: 'session-idle' }`.
     */
    end?: HarnessAgentReadStreamEnd;

    /**
     * Ends reading early.
     */
    abortSignal?: AbortSignal;
  }): Promise<
    StreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    return this.openStream(options);
  }

  /**
   * Opens a `HarnessStreamTextResult` over the session's stream according to
   * the requested `start` and `end` boundaries. Shared by `readStream()` and
   * `startResponse()`.
   */
  private async openStream(options: {
    session: HarnessAgentSession;
    start?: HarnessAgentReadStreamStart;
    end?: HarnessAgentReadStreamEnd;
    abortSignal?: AbortSignal;
    initialContext?: {
      runtimeContext: RUNTIME_CONTEXT;
      toolsContext: InferToolSetContext<TUserTools>;
    };
  }): Promise<
    HarnessStreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    const {
      session,
      start = { type: 'latest-api-response' },
      end = { type: 'session-idle' },
      abortSignal,
      initialContext,
    } = options;
    this.connectQueue();
    const driveEnd = end.type === 'local-drive' ? end.drive : undefined;
    const localTap =
      driveEnd != null ? this.localDriveStreamTaps.get(driveEnd) : undefined;

    try {
      const encryption = await this.getStorageEncryption({ session });

      let startTurnId: string | undefined;
      let startSubmissionId: string | undefined;
      let startIndex = 0;
      let sharedLog: HarnessAgentLog | undefined;

      const getLog = async (): Promise<HarnessAgentLog> => {
        if (sharedLog == null) {
          sharedLog = createLog({
            world: this.world,
            runId: session.runId,
            encryption,
          });
          await sharedLog.refresh();
        }
        return sharedLog;
      };

      let resolveStartIndex: (() => Promise<number>) | undefined;

      switch (start.type) {
        case 'latest-api-response': {
          const log = await getLog();
          const latestTurnId = log.getLatestTurn()?.start.data.turnId;
          if (latestTurnId == null) {
            throw new Error(
              'HarnessAgent.readStream: the session has no turn.',
            );
          }
          startTurnId = await findLatestResponseStartTurnId({
            encryption,
            world: this.world,
            session,
            latestTurnId,
          });
          break;
        }
        case 'submission': {
          startSubmissionId = start.submissionId;
          if (end.type === 'local-drive') {
            const driveStartIndex = this.localDriveStartIndices.get(end.drive);
            if (driveStartIndex != null) {
              if (localTap != null) {
                resolveStartIndex = () => driveStartIndex;
              } else {
                startIndex = await driveStartIndex;
              }
            }
          }
          break;
        }
        case 'local-drive': {
          const driveStartIndex = this.localDriveStartIndices.get(start.drive);
          if (driveStartIndex == null) {
            throw new Error(
              'HarnessAgent.readStream: unknown local drive promise.',
            );
          }
          if (localTap != null) {
            resolveStartIndex = () => driveStartIndex;
          } else {
            startIndex = await driveStartIndex;
          }
          break;
        }
      }

      let initialRuntimeContext =
        initialContext?.runtimeContext ??
        this.runtimeContext ??
        ({} as RUNTIME_CONTEXT);
      let initialToolsContext = (initialContext?.toolsContext ??
        this.toolsContext) as InferToolSetContext<
        HarnessAllTools<THarness, TUserTools>
      >;
      let resolveTurnContext:
        | ((options: { submissionIds?: readonly string[] }) => Promise<{
            runtimeContext: RUNTIME_CONTEXT;
            toolsContext: InferToolSetContext<
              HarnessAllTools<THarness, TUserTools>
            >;
          }>)
        | undefined;

      if (this.prepareCall != null) {
        const turnContextCache = new Map<
          string,
          Promise<{
            runtimeContext: RUNTIME_CONTEXT;
            toolsContext: InferToolSetContext<
              HarnessAllTools<THarness, TUserTools>
            >;
          }>
        >();
        if (initialContext != null && start.type === 'submission') {
          turnContextCache.set(
            start.submissionId,
            Promise.resolve({
              runtimeContext: initialRuntimeContext,
              toolsContext: initialToolsContext,
            }),
          );
        }

        resolveTurnContext = async ({ submissionIds }) => {
          const log = await getLog();
          let promptSubmission = findLatestPromptSubmission({
            log,
            submissionIds,
          });
          if (
            promptSubmission == null &&
            submissionIds != null &&
            submissionIds.length > 0
          ) {
            await log.refresh();
            promptSubmission = findLatestPromptSubmission({
              log,
              submissionIds,
            });
          }
          if (promptSubmission == null) {
            return {
              runtimeContext: this.runtimeContext ?? ({} as RUNTIME_CONTEXT),
              toolsContext: this.toolsContext as InferToolSetContext<
                HarnessAllTools<THarness, TUserTools>
              >,
            };
          }
          let cached = turnContextCache.get(promptSubmission.id);
          if (cached == null) {
            cached = this.resolvePromptSubmissionContext({
              submission: promptSubmission,
            }).then(context => ({
              runtimeContext: context.runtimeContext,
              toolsContext: context.toolsContext as InferToolSetContext<
                HarnessAllTools<THarness, TUserTools>
              >,
            }));
            turnContextCache.set(promptSubmission.id, cached);
          }
          return cached;
        };

        if (initialContext == null && start.type === 'local-drive') {
          const resolved = await resolveTurnContext({});
          initialRuntimeContext = resolved.runtimeContext;
          initialToolsContext = resolved.toolsContext;
        }
      }

      return new HarnessStreamTextResult({
        records: readResponseRecordStream({
          encryption,
          world: this.world,
          session,
          startTurnId,
          startSubmissionId,
          startIndex,
          abortSignal,
          driveEnd,
          localTap,
          resolveStartIndex,
        }),
        abortSignal,
        tools: this.tools,
        builtinTools: this.harness.builtinTools,
        harnessId: this.harnessId,
        callId: generateId(),
        excludeInitialTurnPrompts: start.type !== 'local-drive',
        output: this.output,
        runtimeContext: initialRuntimeContext,
        toolsContext: initialToolsContext,
        resolveTurnContext,
      });
    } catch (error) {
      localTap?.discardReplayBuffer();
      throw error;
    }
  }

  /**
   * Appends a `steer` submission to the session's log without starting a
   * drive, in any process, and returns its submission ID.
   *
   * Rejects without writing when the session has no open turn (no turn has
   * started yet, or the latest turn has already finished). Accepts steering
   * messages while an open turn is running, interrupted between drives, or
   * idle awaiting host tool approval (delivered once the turn continues). If
   * the open turn finishes before any effect delivers the steering message, it
   * remains undelivered and becomes eligible to start the next turn.
   */
  async steer(options: {
    /**
     * Session whose open turn is steered.
     */
    session: HarnessAgentSession;

    /**
     * Steering message content: a text string or model messages whose last
     * user message is appended as the steering message.
     */
    prompt: string | Array<ModelMessage>;
  }): Promise<{ readonly submissionId: string }> {
    if (!this.harness.capabilities.steering) {
      throw new HarnessCapabilityUnsupportedError({
        harnessId: this.harness.harnessId,
        message: `Harness '${this.harness.harnessId}' does not support mid-turn steering.`,
      });
    }
    const { session, prompt } = options;
    const userMessage = resolvePromptMessage({ prompt });
    assertUserMessageSupported({ harness: this.harness, message: userMessage });
    const message = toHarnessV2UserMessage({
      message: userMessage,
      harnessId: this.harness.harnessId,
    });
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const turn = log.getCurrentTurn();
    if (turn == null) {
      throw new Error('HarnessAgent.steer: the session has no running turn.');
    }
    const submissionId = generateId();
    await log.append({
      type: 'submission',
      id: submissionId,
      data: { type: 'steer', message },
    });
    markSessionDriveQueuedWork({ world: this.world, session });
    return { submissionId };
  }

  /**
   * Cancels the session's running turn, in any process.
   *
   * Appends a `cancel` submission to the session's log and resolves once it
   * is committed, without waiting for the turn to end and without starting a
   * drive. The harness adapter of the drive running the turn, in any process,
   * stops the turn's work and finishes the turn with finish reason
   * `cancelled`, which results report as `other` with the raw finish reason
   * `cancelled`. If no drive runs the turn right now, the next drive of the
   * session does so. A drive in another process notices the cancel through
   * the log's hint stream, or at the latest through the log's periodic
   * refresh. An adapter that does not handle cancels lets the turn finish
   * normally, and the cancel is withdrawn. Prompts waiting for a later turn
   * are not affected.
   *
   * Rejects without writing if the session has no running turn. If a cancel
   * of the running turn is already waiting, resolves without writing and
   * returns that waiting cancel's submission ID.
   */
  async cancel(options: {
    /**
     * Session whose running turn is cancelled.
     */
    session: HarnessAgentSession;
  }): Promise<{ readonly submissionId: string }> {
    const { session } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const turn = log.getCurrentTurn();
    if (turn == null) {
      throw new Error('HarnessAgent.cancel: the session has no running turn.');
    }
    const waitingCancel = log
      .getUndeliveredSubmissions()
      .find(submission => submission.data.type === 'cancel');
    if (waitingCancel != null) {
      return { submissionId: waitingCancel.id };
    }

    const submissionId = generateId();
    await log.append({
      type: 'submission',
      id: submissionId,
      data: { type: 'cancel' },
    });
    return { submissionId };
  }

  /**
   * Requests pausing the session's open turn at the next safe effect/step
   * boundary, without waiting for the drive to stop and without starting a
   * drive, in any process.
   *
   * Rejects without writing if the session has no open turn. Idempotent:
   * resolves without writing if the current turn is already paused.
   */
  async pause(options: {
    /**
     * Session whose open turn is paused.
     */
    session: HarnessAgentSession;
  }): Promise<void> {
    const { session } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const turn = log.getCurrentTurn();
    if (turn == null) {
      throw new Error('HarnessAgent.pause: the session has no open turn.');
    }
    const { turnId } = turn.start.data;
    if (log.isTurnPauseRequested({ turnId })) {
      return;
    }
    await log.append({
      type: 'pause-request',
      id: generateId(),
      data: { turnId },
    });
  }

  /**
   * Clears an active pause on the session's open turn so a subsequent `drive()`
   * resumes it from where it stopped, without starting a drive, in any process.
   *
   * Rejects without writing if the session has no open turn. Idempotent:
   * resolves without writing if the current turn is not paused.
   */
  async continue(options: {
    /**
     * Session whose paused turn is continued.
     */
    session: HarnessAgentSession;
  }): Promise<void> {
    const { session } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const turn = log.getCurrentTurn();
    if (turn == null) {
      throw new Error('HarnessAgent.continue: the session has no open turn.');
    }
    const { turnId } = turn.start.data;
    if (!log.isTurnPauseRequested({ turnId })) {
      return;
    }
    await log.append({
      type: 'continue-request',
      id: generateId(),
      data: { turnId },
    });
  }

  /**
   * Withdraws a previously submitted prompt, steering message, or cancel
   * before it is delivered, in any process, without starting a drive.
   *
   * Rejects without writing if `submissionId` does not match an existing
   * prompt, steering message, or cancel submission in the session's log.
   * Returns `'withdrawn'` if the withdrawal committed before delivery, or
   * `'already-delivered'` if the submission was already delivered.
   */
  async withdraw(options: {
    /**
     * Session containing the submission.
     */
    session: HarnessAgentSession;

    /**
     * ID of the submission to withdraw.
     */
    submissionId: string;
  }): Promise<HarnessAgentWithdrawResult> {
    const { session, submissionId } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const target = log
      .getSubmissions()
      .find(submission => submission.id === submissionId);
    if (
      target == null ||
      (target.data.type !== 'prompt' &&
        target.data.type !== 'steer' &&
        target.data.type !== 'cancel')
    ) {
      throw new Error(
        `HarnessAgent.withdraw: unknown submission ID "${submissionId}".`,
      );
    }
    if (log.isSubmissionWithdrawn({ submissionId })) {
      return 'withdrawn';
    }
    if (log.isSubmissionDelivered({ submissionId })) {
      return 'already-delivered';
    }

    await log.append({
      type: 'submission',
      id: generateId(),
      data: { type: 'withdraw', submissionId },
    });
    return log.isSubmissionWithdrawn({ submissionId })
      ? 'withdrawn'
      : 'already-delivered';
  }

  /**
   * Crashes the process of the drive that runs the session's current turn,
   * for testing crash recovery. Experimental.
   *
   * Appends a `crash-request` to the session's log and resolves once it is
   * committed. The drive of the latest `drive-start`, in any process,
   * observes it and kills its process with `SIGKILL`, including any other
   * work in that process, like a real crash would: nothing is recorded or
   * flushed, so a later drive recovers the session once it can prove the
   * drive gone, e.g. because its process is gone. With `recordCrash`, the
   * drive first records a `drive-crash` and flushes its stream writer,
   * which proves to a later drive at once that it is gone. Rejects without
   * writing if the session has no turn, its latest turn finished, or its
   * latest drive recorded a crash.
   */
  async experimental_crash(options: {
    /**
     * Session whose current drive crashes.
     */
    session: HarnessAgentSession;

    /**
     * Whether the drive records a `drive-crash` before it crashes, so that
     * recovery does not need to prove it gone otherwise. Defaults to
     * `false`.
     */
    recordCrash?: boolean;
  }): Promise<void> {
    const { session, recordCrash } = options;
    this.connectQueue();
    const encryption = await this.getStorageEncryption({ session });
    const log = createLog({
      world: this.world,
      runId: session.runId,
      encryption,
    });
    await log.refresh();
    const turn = log.getCurrentTurn();
    const drive = log.getLatestDrive();
    if (turn == null || drive == null || drive.crash != null) {
      throw new Error(
        'HarnessAgent.experimental_crash: there is no current drive to crash.',
      );
    }

    await log.append({
      type: 'crash-request',
      id: generateId(),
      data: recordCrash ? { recordCrash: true } : {},
    });
  }

  /**
   * Creates and starts the World run of a new session and returns its ID.
   *
   * The run ID is minted before `run_created` is written, since some Worlds
   * (e.g. world-vercel) require a client-generated run ID. The World's
   * `createRunId()` is used when it implements one, which returns the bare
   * ULID; otherwise a ULID is generated locally.
   * The result also retains the run's process-local encryption object so
   * subsequent storage operations do not resolve or import its key again.
   */
  private async createRun(options: {
    /**
     * Identifier of the new session.
     */
    sessionId: string;

    /**
     * Stable sandbox identifier of the new session.
     */
    sandboxId: string;
  }): Promise<{ runId: string; encryption: HarnessAgentStorageEncryption }> {
    const { sessionId, sandboxId } = options;
    const runId = `wrun_${this.world.createRunId?.({}) ?? createUlid()}`;
    const agentId = this.durable ? this.id : undefined;
    const deploymentId = await this.world.getDeploymentId();
    const encryption = await createStorageEncryption({
      world: this.world,
      runId,
      deploymentId,
    });
    const input = await encryption.encrypt({
      data: new TextEncoder().encode(
        JSON.stringify({
          version: 1,
          harnessId: this.harnessId,
          ...(agentId != null && { agentId }),
          sessionId,
          sandboxId,
        }),
      ),
    });
    await this.world.events.create(runId, {
      eventType: 'run_created',
      specVersion: this.world.specVersion,
      eventData: {
        deploymentId,
        workflowName:
          agentId != null
            ? getDurableHarnessAgentWorkflowName({ agentId })
            : getNonDurableHarnessAgentWorkflowName({
                harnessId: this.harnessId,
              }),
        input,
        /*
         * The World's recovery of active runs sends a durable agent's runs
         * back on the queue namespace they record, which reaches the queue
         * handler of every durable agent.
         */
        ...(agentId != null && {
          executionContext: {
            queueNamespace: DURABLE_HARNESS_AGENT_QUEUE_NAMESPACE,
          },
        }),
      },
    });
    await this.world.events.create(
      runId,
      {
        eventType: 'run_started',
        specVersion: this.world.specVersion,
      },
      { inBand: false },
    );
    return { runId, encryption };
  }

  /**
   * Validates the call, appends its prompt as a `prompt` submission (or its
   * tool approval responses as `tool-approval-response` submissions), starts
   * a drive of the session, and returns the result reading the drive's
   * output.
   *
   * Appends either a `prompt` submission or `tool-approval-response`
   * submissions, ensures the session is driven, and returns the result stream.
   *
   * Prompts submitted while a turn is running (including while waiting for tool
   * approval responses) are queued in the log for after that turn. When a drive
   * is already running in this process, the queued prompt attaches to that
   * drive's completion promise and marks queued work so the drive re-checks
   * before releasing its claim. When no local drive runs (e.g. another process
   * owns the session or the current turn awaits tool approval responses), the
   * result follows the World stream from the turn that delivers this prompt
   * until the session settles.
   *
   * Tool approval responses continue the running turn, which waits for them,
   * so the result reads everything written after the stream position taken
   * before they were appended.
   */
  private async startResponse(options: {
    /**
     * Options of the `generate()` or `stream()` call.
     */
    call: AgentCallParameters<
      CALL_OPTIONS,
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT
    > &
      HarnessAgentCallExtensions;

    /**
     * Name of the called method, for error messages.
     */
    functionName: 'generate' | 'stream';
  }): Promise<
    HarnessStreamTextResult<
      HarnessAllTools<THarness, TUserTools>,
      RUNTIME_CONTEXT,
      OUTPUT
    >
  > {
    const { call, functionName } = options;
    assertCallOptionsSerializable({ callOptions: call });
    assertCallOptionsSupported({ callOptions: call });
    const { session, abortSignal } = call;
    const { runId } = session;
    this.connectQueue();
    this.bindSession({ session });

    const approvalResponses = collectToolApprovalResponses({
      prompt: call.prompt,
      messages: call.messages,
    });
    const clientToolResults = collectClientToolResults({
      prompt: call.prompt,
      messages: call.messages,
    });

    if (approvalResponses != null) {
      const encryption = await this.getStorageEncryption({ session });
      const log = createLog({ world: this.world, runId, encryption });
      await log.refresh();
      await waitForSettlingDrive({ world: this.world, session, log });

      const awaitingApprovals = isAwaitingToolApproval({ log });
      const awaitingClientTools = isAwaitingClientToolResult({ log });
      const hasApprovals = approvalResponses.length > 0;
      const hasClientResults =
        clientToolResults != null && clientToolResults.length > 0;

      if (
        !hasApprovals &&
        (!hasClientResults || !awaitingClientTools) &&
        call.session != null &&
        isTurnPaused({ log })
      ) {
        await this.continue({ session });
        const drive = this.driveInternal({
          session,
          trackStartIndex: true,
          createTap: true,
        });
        void drive.catch(() => {});

        return this.openStream({
          session,
          start: { type: 'local-drive', drive },
          end: { type: 'local-drive', drive },
          abortSignal,
        });
      }

      if (!hasApprovals && !hasClientResults) {
        throw new Error(
          `HarnessAgent.${functionName}: a trailing \`tool\` message must contain tool approval responses or client tool results.`,
        );
      }

      const selectedApprovals =
        hasApprovals || awaitingApprovals
          ? selectToolApprovalResponses({
              log,
              responses: approvalResponses,
              requireAll: true,
              functionName,
            })
          : [];
      const matchingClientResults = (clientToolResults ?? []).filter(
        result =>
          log.getClientToolCall({ toolCallId: result.toolCallId }) != null,
      );
      const selectedClientResults =
        awaitingClientTools || matchingClientResults.length > 0
          ? await selectClientToolResults({
              log,
              tools: this.tools,
              results:
                matchingClientResults.length > 0
                  ? matchingClientResults
                  : (clientToolResults ?? []),
              requireAll: true,
              functionName,
            })
          : hasClientResults && !hasApprovals
            ? await selectClientToolResults({
                log,
                tools: this.tools,
                results: clientToolResults ?? [],
                requireAll: true,
                functionName,
              })
            : [];

      if (
        selectedApprovals.length === 0 &&
        selectedClientResults.length === 0
      ) {
        throw new Error(
          hasClientResults && !hasApprovals
            ? `HarnessAgent.${functionName}: every client tool result was already recorded.`
            : `HarnessAgent.${functionName}: every tool approval response was already recorded.`,
        );
      }

      if (selectedApprovals.length > 0) {
        await appendToolApprovalResponses({
          log,
          responses: selectedApprovals,
        });
      }
      if (selectedClientResults.length > 0) {
        await appendClientToolResults({ log, results: selectedClientResults });
      }
      const drive = this.driveInternal({
        session,
        initialLog: log,
        trackStartIndex: true,
        createTap: true,
      });
      void drive.catch(() => {});

      return this.openStream({
        session,
        start: { type: 'local-drive', drive },
        end: { type: 'local-drive', drive },
        abortSignal,
      });
    }

    if (
      call.session != null &&
      isPausedTurnContinuationInput({
        prompt: call.prompt,
        messages: call.messages,
      })
    ) {
      const encryption = await this.getStorageEncryption({ session });
      const log = createLog({ world: this.world, runId, encryption });
      await log.refresh();
      if (isTurnPaused({ log })) {
        await waitForSettlingDrive({ world: this.world, session, log });
        if (isTurnPaused({ log })) {
          await this.continue({ session });
          const drive = this.driveInternal({
            session,
            trackStartIndex: true,
            createTap: true,
          });
          void drive.catch(() => {});

          return this.openStream({
            session,
            start: { type: 'local-drive', drive },
            end: { type: 'local-drive', drive },
            abortSignal,
          });
        }
      }
    }

    const { submissionId, runtimeContext, toolsContext, log } =
      await this.submitPrompt({
        session,
        prompt: call.prompt,
        messages: call.messages,
        callOptions: call.options,
      });
    const drive =
      isAwaitingToolApproval({ log }) ||
      isAwaitingClientToolResult({ log }) ||
      isTurnPaused({ log })
        ? undefined
        : (getActiveSessionDrive({ world: this.world, session }) ??
          this.driveInternal({
            session,
            initialLog: log,
            trackStartIndex: false,
            createTap: true,
          }));
    void drive?.catch(() => {});

    return this.openStream({
      session,
      start: { type: 'submission', submissionId },
      end:
        drive != null
          ? { type: 'local-drive', drive }
          : { type: 'session-idle' },
      abortSignal,
      initialContext: { runtimeContext, toolsContext },
    });
  }

  /**
   * Validates `callOptions` against `callOptionsSchema` and runs `prepareCall`
   * when configured, returning normalized turn settings and host-only context.
   */
  private async preparePromptCall(options: {
    prompt?: string | Array<ModelMessage>;
    messages?: Array<ModelMessage>;
    callOptions?: unknown;
  }): Promise<{
    message: HarnessV2UserMessage;
    model?: string;
    reasoning?: HarnessV2Reasoning;
    providerOptions?: HarnessV2ProviderOptions;
    instructions?: string;
    skills: ReadonlyArray<HarnessV2Skill>;
    mcpServers?: HarnessV2TurnSettings['mcpServers'];
    activeUserTools: ToolSet;
    activeBuiltinToolNames?: ReadonlyArray<string>;
    toolsContext: InferToolSetContext<TUserTools>;
    runtimeContext: RUNTIME_CONTEXT;
  }> {
    let validatedOptions = options.callOptions;
    if (this.callOptionsSchema != null && options.callOptions !== undefined) {
      validatedOptions = await validateTypes({
        value: options.callOptions,
        schema: this.callOptionsSchema,
        context: { field: 'options' },
      });
    }

    if (this.prepareCall == null) {
      const userMessage = resolvePromptMessage({
        prompt: options.prompt,
        messages: options.messages,
      });
      assertUserMessageSupported({
        harness: this.harness,
        message: userMessage,
      });
      const message = toHarnessV2UserMessage({
        message: userMessage,
        harnessId: this.harness.harnessId,
      });
      return {
        message,
        model: this.model,
        reasoning: this.reasoning,
        providerOptions: this.providerOptions,
        instructions: this.instructions,
        skills: this.skills,
        mcpServers: this.mcpServers,
        activeUserTools: this.activeUserTools,
        activeBuiltinToolNames: this.activeBuiltinToolNames,
        toolsContext: this.toolsContext,
        runtimeContext: this.runtimeContext ?? ({} as RUNTIME_CONTEXT),
      };
    }

    const baseCallArgs: {
      model?: string;
      reasoning?: HarnessV2Reasoning;
      providerOptions?: HarnessV2ProviderOptions;
      skills: ReadonlyArray<HarnessV2Skill>;
      instructions?: string;
      mcpServers?: HarnessV2TurnSettings['mcpServers'];
      tools: ToolSet;
      activeTools?: ReadonlyArray<string>;
      inactiveTools?: ReadonlyArray<string>;
      runtimeContext?: RUNTIME_CONTEXT;
      toolsContext: InferToolSetContext<TUserTools>;
      prompt?: string | Array<ModelMessage>;
      messages?: Array<ModelMessage>;
      options?: unknown;
    } = {
      model: this.model,
      reasoning: this.reasoning,
      providerOptions:
        this.providerOptions !== undefined
          ? structuredClone(this.providerOptions)
          : undefined,
      skills: this.skills,
      instructions: this.instructions,
      mcpServers: this.mcpServers,
      tools: this.userTools,
      runtimeContext: this.runtimeContext,
      toolsContext: this.toolsContext,
    };
    if (this.activeTools !== undefined) {
      baseCallArgs.activeTools = [...this.activeTools];
    }
    if (this.inactiveTools !== undefined) {
      baseCallArgs.inactiveTools = [...this.inactiveTools];
    }
    if (options.prompt !== undefined) {
      baseCallArgs.prompt = options.prompt;
    }
    if (options.messages !== undefined) {
      baseCallArgs.messages = options.messages;
    }
    if (validatedOptions !== undefined) {
      baseCallArgs.options = validatedOptions;
    }

    const preparedCallArgs = await this.prepareCall(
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
    );

    if (preparedCallArgs.tools !== this.userTools) {
      throw new Error(
        'HarnessAgent: `prepareCall` cannot override `tools` with HarnessV2.',
      );
    }

    if (
      collectToolApprovalResponses({
        prompt: preparedCallArgs.prompt,
        messages: preparedCallArgs.messages,
      }) != null
    ) {
      throw new Error(
        'HarnessAgent.prepareCall must return a fresh user prompt, not a tool continuation.',
      );
    }

    const model = validateModel({ model: preparedCallArgs.model });
    const reasoning = validateReasoning({
      reasoning: preparedCallArgs.reasoning,
    });
    const providerOptions = validateAndCloneProviderOptions({
      providerOptions: preparedCallArgs.providerOptions,
      harness: this.harness,
    });
    const instructions = normalizeInstructions({
      instructions: preparedCallArgs.instructions,
    });
    const skills = validateAndCloneSkills({ skills: preparedCallArgs.skills });
    const mcpServers = validateAndCloneMcpServers({
      mcpServers: preparedCallArgs.mcpServers,
    });
    const toolFiltering = resolveHarnessV2ToolFiltering({
      builtinTools: this.harness.builtinTools,
      userTools: this.userTools,
      activeTools: preparedCallArgs.activeTools as
        | ReadonlyArray<string>
        | undefined,
      inactiveTools: preparedCallArgs.inactiveTools as
        | ReadonlyArray<string>
        | undefined,
    });
    const userMessage = resolvePromptMessage({
      prompt: preparedCallArgs.prompt,
      messages: preparedCallArgs.messages,
    });
    assertUserMessageSupported({
      harness: this.harness,
      message: userMessage,
    });
    const message = toHarnessV2UserMessage({
      message: userMessage,
      harnessId: this.harness.harnessId,
    });

    return {
      message,
      model,
      reasoning,
      providerOptions,
      instructions,
      skills,
      mcpServers,
      activeUserTools: toolFiltering.activeUserTools,
      activeBuiltinToolNames: toolFiltering.activeBuiltinToolNames,
      toolsContext: preparedCallArgs.toolsContext,
      runtimeContext:
        preparedCallArgs.runtimeContext ?? ({} as RUNTIME_CONTEXT),
    };
  }

  /**
   * Re-derives host-only `toolsContext` and `runtimeContext` for a persisted
   * `prompt` submission by re-running `callOptionsSchema` and `prepareCall`.
   */
  private async resolvePromptSubmissionContext(options: {
    submission: HarnessAgentPromptSubmissionEvent;
  }): Promise<{
    runtimeContext: RUNTIME_CONTEXT;
    toolsContext: InferToolSetContext<TUserTools>;
  }> {
    const { callInput } = options.submission.data;
    if (this.prepareCall == null || callInput == null) {
      return {
        runtimeContext: this.runtimeContext ?? ({} as RUNTIME_CONTEXT),
        toolsContext: this.toolsContext,
      };
    }
    const prepared = await this.preparePromptCall({
      prompt: callInput.prompt,
      messages: callInput.messages,
      callOptions: callInput.options,
    });
    return {
      runtimeContext: prepared.runtimeContext,
      toolsContext: prepared.toolsContext,
    };
  }

  /**
   * Returns the turn settings for a prompt submission. Static settings and tool
   * schemas are built once when `prepareCall` is not configured; dynamic
   * descriptions are resolved for each prompt.
   */
  private async getTurnSettings(options: {
    session: HarnessAgentSession;
    prepared: {
      model?: string;
      reasoning?: HarnessV2Reasoning;
      providerOptions?: HarnessV2ProviderOptions;
      instructions?: string;
      skills: ReadonlyArray<HarnessV2Skill>;
      mcpServers?: HarnessV2TurnSettings['mcpServers'];
      activeUserTools: ToolSet;
      activeBuiltinToolNames?: ReadonlyArray<string>;
      toolsContext: InferToolSetContext<TUserTools>;
    };
  }): Promise<HarnessV2TurnSettings> {
    let settings: HarnessV2TurnSettings;
    if (this.prepareCall == null) {
      if (this.turnSettings == null) {
        this.turnSettings = createTurnSettings({
          harness: this.harness,
          tools: this.activeUserTools,
          activeBuiltinToolNames: this.activeBuiltinToolNames,
          skills: this.skills,
          model: this.model,
          reasoning: this.reasoning,
          providerOptions: this.providerOptions,
          instructions: this.instructions,
          mcpServers: this.mcpServers,
          output: this.output,
        });
      }
      try {
        settings = await this.turnSettings;
      } catch (error) {
        this.turnSettings = undefined;
        throw error;
      }
    } else {
      settings = await createTurnSettings({
        harness: this.harness,
        tools: options.prepared.activeUserTools,
        activeBuiltinToolNames: options.prepared.activeBuiltinToolNames,
        skills: options.prepared.skills,
        model: options.prepared.model,
        reasoning: options.prepared.reasoning,
        providerOptions: options.prepared.providerOptions,
        instructions: options.prepared.instructions,
        mcpServers: options.prepared.mcpServers,
        output: this.output,
      });
    }
    const hasDynamicDescriptions = settings.activeTools.some(
      spec => typeof this.userTools[spec.name]?.description === 'function',
    );
    if (!hasDynamicDescriptions) {
      return settings;
    }

    const sandboxSession = await options.session.getSandboxSession();
    const sessionWorkDir = await resolveSessionWorkDir({
      sandboxSession,
      harnessId: this.harness.harnessId,
      sessionId: options.session.sessionId,
      workDir: this.sandboxConfig.workDir,
      abortSignal: new AbortController().signal,
    });
    const restrictedSandboxSession = restrictSandboxSession({
      session: createScopedSandboxSession({
        session: sandboxSession,
        workDir: sessionWorkDir,
      }),
    });

    const activeToolsContext = options.prepared.toolsContext as Record<
      string,
      unknown
    >;
    return {
      ...settings,
      activeTools: settings.activeTools.map(spec => {
        const description = this.userTools[spec.name]?.description;
        if (typeof description !== 'function') {
          return spec;
        }

        const context = Object.hasOwn(activeToolsContext, spec.name)
          ? activeToolsContext[spec.name]
          : undefined;
        return {
          ...spec,
          description: description({
            context,
            experimental_sandbox: restrictedSandboxSession,
          }),
        };
      }),
    };
  }

  /**
   * Runs one drive of the session (re-checking before returning if another
   * call in this process queued a prompt while the pass was finishing) and
   * resolves with `'ran'` if at least one pass executed the harness or
   * `'skipped'` if `startDrive()` found nothing to run. Rejects with what the
   * harness or the engine threw if the drive failed without an unfinished turn
   * to report the error in.
   */
  private async runDrive(options: {
    /**
     * Session to drive.
     */
    session: HarnessAgentSession;

    /**
     * ID of the queue job whose delivery runs the drive.
     */
    queueJobId?: string;

    /**
     * Pre-refreshed log from the caller (`startResponse()`), reused on the
     * first pass to avoid a redundant `world.events.list()` round-trip.
     */
    initialLog?: HarnessAgentLog;

    /**
     * Optional in-process stream tap for same-process consumers.
     */
    localTap?: LocalDriveStreamTap;
  }): Promise<SessionDriveOutcome> {
    this.assertSupportedBuiltinToolApprovalPolicy();
    const agentId = this.durable ? this.id : undefined;
    const scheduleRetry =
      agentId != null && options.queueJobId == null
        ? () =>
            sendDurableHarnessAgentDriveRetry({
              world: this.world,
              queueJob: { runId: options.session.runId, agentId },
            })
        : undefined;
    const encryption = await this.getStorageEncryption({
      session: options.session,
    });
    let backstopScheduled = false;
    const onBeforeStart = async (beforeStartOptions?: {
      deadline?: Date;
    }): Promise<void> => {
      if (backstopScheduled) return;
      backstopScheduled = true;
      await this.sendBackstop({
        runId: options.session.runId,
        deadline: beforeStartOptions?.deadline,
      });
    };
    let initialLog = options.initialLog;
    let ran = false;
    for (;;) {
      const passInitialLog = initialLog;
      initialLog = undefined;
      const pass = await runDrivePass({
        encryption,
        world: this.world,
        session: options.session,
        queueJobId: options.queueJobId,
        initialLog: passInitialLog,
        localTap: options.localTap,
        scheduleRetry,
        onBeforeStart,
        harness: this.harness,
        userTools: this.userTools,
        toolsContext: this.toolsContext,
        toolApproval: this.toolApproval,
        builtinToolApprovalPolicy: this.builtinToolApprovalPolicy,
        workDir: this.sandboxConfig.workDir,
        bootstrapHash: this.sandboxConfig.bootstrapHash,
        onBootstrap: this.sandboxConfig.onBootstrap,
        onSession: this.sandboxConfig.onSession,
        trustPolicy: this.sandboxConfig.trustPolicy,
        auth: this.auth,
        headers: this.headers,
        allTools: this.tools,
        output: this.output,
        runtimeContext: this.runtimeContext,
        stopConditions: this.stopConditions,
        telemetry: this.telemetry,
        reportDiagnostic: this.reportDiagnostic,
        lifecycleCallbacks: this.lifecycleCallbacks,
        resolveSubmissionContext:
          this.prepareCall != null
            ? async ({ submission }) => {
                const resolved = await this.resolvePromptSubmissionContext({
                  submission,
                });
                return {
                  runtimeContext: resolved.runtimeContext,
                  toolsContext: resolved.toolsContext,
                };
              }
            : undefined,
      });
      if (pass.outcome === 'ran') ran = true;
      if (pass.yielded) {
        return ran ? 'ran' : 'skipped';
      }
      const hasQueuedWork = consumeSessionDriveQueuedWork({
        world: this.world,
        session: options.session,
      });
      if (pass.outcome === 'skipped') {
        if (!hasQueuedWork) {
          return ran ? 'ran' : 'skipped';
        }
        continue;
      }
      if (!pass.hasWaitingPrompt && !hasQueuedWork) {
        return ran ? 'ran' : 'skipped';
      }
    }
  }

  /**
   * Connects the World's queue to this process on a durable agent's first
   * use, so that queue jobs reach the durable agent registry and the World's
   * recovery of active runs starts.
   */
  private connectQueue(): void {
    if (!this.durable) return;
    connectDurableHarnessAgentQueue({ world: this.world });
  }

  /**
   * Sends a backstop for a drive of the session that is about to start, if
   * the agent is durable.
   */
  private async sendBackstop(options: {
    runId: string;
    deadline?: Date;
  }): Promise<void> {
    if (!this.durable || this.id == null) return;
    await sendDurableHarnessAgentBackstop({
      world: this.world,
      queueJob: { runId: options.runId, agentId: this.id },
      deadline: options.deadline,
    });
  }
}

/**
 * Time before the World's runtime deadline at which a drive yields, so that
 * running work can finish and the log is complete before the hosting
 * platform terminates the process.
 */
const DEADLINE_MARGIN_MS = 15_000;

/**
 * Maximum number of consecutive transient drive errors allowed for an
 * unfinished turn before the engine finishes the turn with
 * `finishReason: 'error'`.
 */
const MAX_CONSECUTIVE_DRIVE_ERRORS = 8;

/**
 * Decodes the JSON input recorded on a session's run. Returns `undefined`
 * if the input is not encoded JSON. The decoded value is not validated, so
 * callers must check the properties they read.
 * Encrypted input is decrypted before parsing; crypto failures propagate.
 */
async function parseRunInput(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * Input of the run, as returned by the World.
   */
  input: unknown;
}): Promise<Record<string, unknown> | null | undefined> {
  if (!(options.input instanceof Uint8Array)) return undefined;
  const parsed = await safeParseJSON({
    text: new TextDecoder().decode(
      await options.encryption.decrypt({ data: options.input }),
    ),
  });
  return parsed.success
    ? (parsed.value as Record<string, unknown> | null)
    : undefined;
}

const createUlid = monotonicFactory();

/**
 * Usage reported for a turn the engine finishes itself, when nothing is known.
 */
const unknownUsage: HarnessV2Usage = {
  inputTokens: {
    total: undefined,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined },
};

/**
 * Runs one drive of a session: creates the engine pieces for the drive, passes
 * the resulting drive context to the harness's `drive()`, and ends the drive.
 *
 * Before the harness runs, `startDrive()` recovers what an earlier drive left
 * behind and appends this drive's `drive-start`. If it decides that the drive
 * must not run (nothing to do, or unfinished attempts of a drive that is not
 * provably gone), the drive ends without running the harness.
 *
 * While the drive runs, it listens for `crash-request` events committed after
 * its own `drive-start` and before any later one. On the first, it kills its
 * process with `SIGKILL`, like a real crash would. If the request asks to
 * record the crash, it first records a `drive-crash` and flushes its stream
 * writer; if the `drive-crash` cannot be recorded, the process stays alive.
 * The drive is registered as running in this process from before its
 * `drive-start` until it ended, so that recovery in this process can tell
 * an ended drive from a running one.
 *
 * Signals:
 * - `stopAbortSignal` aborts once the drive ended, after the stream writer was
 *   flushed. That releases the pieces' log subscriptions and records every
 *   approved built-in tool call that never ended as `interrupted`.
 * - `yieldAbortSignal` aborts `DEADLINE_MARGIN_MS` before the World's runtime
 *   deadline, if the World reports one. It is independent of
 *   `stopAbortSignal`. Once it fired, effects start no new attempt and the
 *   built-in tool gate denies new calls.
 *
 * Once the harness returned, the log is refreshed and the drive's end is
 * written to the stream: a `settle` part if the session has nothing left to
 * drive (see `isSessionSettled()`), so readers know that no more output
 * follows for now, or else a `yield` part if the yield signal fired, so
 * readers know the current turn continues in a later drive. When the
 * harness or the engine throws:
 * - Without an unfinished turn, it rejects with what was thrown, wrapped in a
 *   `HarnessBeforeStartError` (no turn started, including when the drive
 *   failed before its log, writer and finish functions existed) or a
 *   `HarnessAfterFinishError` (the latest turn already finished).
 * - For a permanent error (classified by `classifyDriveError()`), the
 *   unfinished turn gets an `error` part and is finished with
 *   `finishReason: 'error'`, followed by `writeDriveEnd()`.
 * - For a transient error, the turn is left unfinished so a later drive
 *   continues it from the log. The drive records a `drive-error` event; once
 *   `MAX_CONSECUTIVE_DRIVE_ERRORS` occur in a row without turn progress, the
 *   turn is finished with `finishReason: 'error'`. Otherwise a durable direct
 *   drive schedules a short-delay retry queue job and the drive rejects with
 *   the error.
 */
async function runDrivePass(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * World that stores the session.
   */
  world: World;

  /**
   * Session to drive.
   */
  session: HarnessAgentSession;

  /**
   * ID of the queue job whose delivery runs the drive.
   */
  queueJobId?: string;

  /**
   * Pre-refreshed log to reuse on the first pass of a local drive.
   */
  initialLog?: HarnessAgentLog;

  /**
   * Optional in-process stream tap for same-process consumers.
   */
  localTap?: LocalDriveStreamTap;

  /**
   * Schedules a retry queue job when a durable direct drive fails with a
   * non-permanent error and leaves the turn unfinished.
   */
  scheduleRetry?: () => Promise<void>;

  /**
   * Called right before `startDrive` appends `drive-start` when open work is
   * confirmed, so backstops are never scheduled for idle sessions.
   */
  onBeforeStart?: (options?: { deadline?: Date }) => Promise<void>;

  /**
   * Harness adapter that drives the session.
   */
  harness: HarnessV2;

  /**
   * The app's own tools, executed through `executeHostTool()`.
   */
  userTools: ToolSet;

  /**
   * Host-only context for the app's own tools.
   */
  toolsContext: Readonly<Record<string, unknown>>;

  /**
   * The agent's normalized `toolApproval` setting.
   */
  toolApproval: ToolApprovalPolicy;

  /**
   * The agent's normalized `builtinToolApprovalPolicy` setting.
   */
  builtinToolApprovalPolicy: NormalizedBuiltinToolApprovalPolicy;

  /**
   * Normalized `sandboxConfig.workDir`, if configured.
   */
  workDir?: string;

  /**
   * Caller-controlled identity for `sandboxConfig.onBootstrap`, if configured.
   */
  bootstrapHash?: string;

  /**
   * Caller-supplied `sandboxConfig.onBootstrap` callback, if configured.
   */
  onBootstrap?: HarnessAgentSandboxConfig['onBootstrap'];

  /**
   * Caller-supplied `sandboxConfig.onSession` callback, if configured.
   */
  onSession?: HarnessAgentSandboxConfig['onSession'];

  /**
   * Normalized `sandboxConfig.trustPolicy`.
   */
  trustPolicy: HarnessV2TrustPolicy;

  /**
   * Authentication option from `HarnessAgentSettings`.
   */
  auth?: HarnessAgentAuthentication;

  /**
   * Normalized additional HTTP headers from `HarnessAgentSettings`.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Combined built-in and host tools exposed by the agent.
   */
  allTools: ToolSet;

  /**
   * Optional structured output specification.
   */
  output?: Output;

  /**
   * Construction-time runtime context, if configured.
   */
  runtimeContext?: Context;

  /**
   * Construction-time `stopWhen` conditions, if configured.
   */
  stopConditions?: ReadonlyArray<StopCondition<ToolSet>>;

  /**
   * Construction-time telemetry configuration, if provided.
   */
  telemetry?: TelemetryOptions;

  /**
   * Minimal deprecated diagnostics sink for `debug` / `onLog`, if active.
   */
  reportDiagnostic?: LegacyDiagnosticReporter;

  /**
   * Construction-time lifecycle callbacks, if any are configured.
   */
  lifecycleCallbacks?: HarnessV2LifecycleCallbacks<ToolSet, Context, Output>;

  /**
   * Resolves per-turn host-only `runtimeContext` and `toolsContext` when
   * `prepareCall` is configured.
   */
  resolveSubmissionContext?: (options: {
    submission: HarnessAgentPromptSubmissionEvent;
  }) => Promise<{
    runtimeContext: Context;
    toolsContext: InferToolSetContext<ToolSet>;
  }>;
}): Promise<{
  outcome: SessionDriveOutcome;
  yielded: boolean;
  hasWaitingPrompt: boolean;
}> {
  const {
    world,
    session,
    queueJobId,
    scheduleRetry,
    harness,
    userTools,
    toolsContext,
    toolApproval,
    builtinToolApprovalPolicy,
    workDir,
    encryption,
  } = options;
  const { runId } = session;

  const stopController = new AbortController();
  const yieldController = new AbortController();
  const stopAbortSignal = stopController.signal;
  const yieldAbortSignal = yieldController.signal;

  let yieldTimer: ReturnType<typeof setTimeout> | undefined;
  let log: HarnessAgentLog | undefined;
  let writer: HarnessAgentStreamWriter | undefined;
  let lifecycleObserver: HarnessV2DriveLifecycleObserver | undefined;
  let finishTurn: HarnessAgentFinishTurnFunction | undefined;
  let driveId: string | undefined;
  let stopCrashListener: (() => void) | undefined;
  let stopPauseListener: (() => void) | undefined;
  let untrackDrive: (() => void) | undefined;

  try {
    const runtimeDeadline = await world.getRuntimeDeadline?.();
    if (runtimeDeadline != null) {
      const yieldAt = runtimeDeadline.getTime() - DEADLINE_MARGIN_MS;
      yieldTimer = setTimeout(
        () =>
          yieldController.abort(
            new Error('HarnessAgent: the drive reached its deadline.'),
          ),
        Math.max(0, yieldAt - Date.now()),
      );
      (yieldTimer as { unref?: () => void }).unref?.();
    }

    const onFenceRefused = () => {
      stopController.abort(new HarnessDriveSupersededError());
    };
    if (options.initialLog != null) {
      log = options.initialLog;
      log.setOnFenceRefused(onFenceRefused);
    } else {
      log = createLog({
        world,
        runId,
        encryption,
        onFenceRefused,
      });
    }
    const driveLogForObservers = log;
    const observerContextCache = new Map<
      string,
      Promise<{
        runtimeContext: Context;
        toolsContext: InferToolSetContext<ToolSet>;
      }>
    >();
    const resolveObserverTurnContext = async ({
      submissionIds,
    }: {
      submissionIds?: readonly string[];
    }) => {
      const promptSubmission = findLatestPromptSubmission({
        log: driveLogForObservers,
        submissionIds,
      });
      if (
        promptSubmission == null ||
        options.resolveSubmissionContext == null
      ) {
        return {
          runtimeContext: options.runtimeContext ?? {},
          toolsContext,
        };
      }
      let cached = observerContextCache.get(promptSubmission.id);
      if (cached == null) {
        cached = options.resolveSubmissionContext({
          submission: promptSubmission,
        });
        observerContextCache.set(promptSubmission.id, cached);
      }
      return cached;
    };

    if (hasLifecycleCallbacks({ callbacks: options.lifecycleCallbacks })) {
      lifecycleObserver = createDriveLifecycleObserver({
        log: driveLogForObservers,
        harnessId: harness.harnessId,
        tools: options.allTools,
        builtinTools: harness.builtinTools,
        output: options.output,
        headers: options.headers,
        callbacks: options.lifecycleCallbacks!,
        resolveTurnContext: resolveObserverTurnContext,
      });
    }
    let stopWhenTracker: HarnessV2StopWhenTracker | undefined;
    const hasStopWhen =
      options.stopConditions != null && options.stopConditions.length > 0;
    const telemetryActive = hasActiveTelemetry({
      telemetry: options.telemetry,
    });
    let pendingTelemetryCapture: Promise<void> = Promise.resolve();
    const reportDiagnostic = options.reportDiagnostic;
    const stepPerformanceTracker = createDriveStepPerformanceTracker({
      world,
      session,
      encryption,
      tools: options.allTools,
      builtinTools: harness.builtinTools,
    });
    const streamObserver = {
      observe(entry: {
        part: Parameters<HarnessV2DriveLifecycleObserver['observe']>[0]['part'];
        startId?: string;
        key?: string;
        timestamp?: number;
        pid?: string;
      }) {
        stepPerformanceTracker.observe(entry);
        lifecycleObserver?.observe(entry);
        stopWhenTracker?.observe(entry);
        if (reportDiagnostic != null) {
          reportLegacyStreamPartDiagnostic({
            reportDiagnostic,
            part: entry.part,
            sessionId: session.sessionId,
            harnessId: harness.harnessId,
          });
        }
        if (telemetryActive && entry.part.type === 'start-turn') {
          const activeTurn = driveLogForObservers.getCurrentTurn();
          const turnId = activeTurn?.start.data.turnId;
          if (turnId != null) {
            const submissionIds = entry.part.submissionIds;
            pendingTelemetryCapture = pendingTelemetryCapture.then(async () => {
              const resolved = await resolveObserverTurnContext({
                submissionIds,
              });
              await captureTurnTelemetryContext({
                log: driveLogForObservers,
                turnId,
                harnessId: harness.harnessId,
                telemetry: options.telemetry,
                tools: options.allTools,
                output: options.output,
                headers: options.headers,
                runtimeContext: resolved.runtimeContext,
                toolsContext: resolved.toolsContext,
              });
            });
          }
        }
      },
      retract(entry: { startIds: readonly string[] }) {
        lifecycleObserver?.retract(entry);
        stopWhenTracker?.retract(entry);
      },
    };
    writer = createStreamWriter({
      encryption,
      world,
      session,
      abortSignal: stopAbortSignal,
      observer: streamObserver,
      onEmit:
        options.localTap != null
          ? ({ record, bytes }) => options.localTap!.publish({ record, bytes })
          : undefined,
      recordTimestamps: true,
    });

    const currentDriveId = generateId();
    driveId = currentDriveId;
    untrackDrive = trackRunningDrive({ driveId: currentDriveId });
    const driveLog = log;
    const driveWriter = writer;
    let targeted = false;
    let crashing = false;
    stopCrashListener = driveLog.onAppend({
      config: { types: ['drive-start', 'crash-request'] },
      listener: event => {
        if (event.type === 'drive-start') {
          targeted = event.data.driveId === currentDriveId;
          return;
        }
        if (event.type !== 'crash-request' || !targeted || crashing) return;
        crashing = true;
        if (!event.data.recordCrash) {
          process.kill(process.pid, 'SIGKILL');
          return;
        }
        void (async () => {
          await driveLog.append({
            type: 'drive-crash',
            id: `drive-crash:${currentDriveId}`,
            data: { driveId: currentDriveId, requestId: event.id },
          });
          await driveWriter.flush();
          process.kill(process.pid, 'SIGKILL');
        })().catch(() => {
          crashing = false;
        });
      },
    });

    const driveProcess = getDriveProcess();
    if (
      !(await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: userTools,
        builtinTools: harness.builtinTools,
        onBeforeStart:
          options.onBeforeStart != null
            ? () => options.onBeforeStart!({ deadline: runtimeDeadline })
            : undefined,
        skipInitialRefresh: options.initialLog != null,
        driveIdentity: {
          driveId,
          ...(runtimeDeadline != null && {
            deadline: runtimeDeadline.getTime(),
          }),
          ...(queueJobId != null && { queueJobId }),
          ...(driveProcess != null && { process: driveProcess }),
        },
      }))
    ) {
      return { outcome: 'skipped', yielded: false, hasWaitingPrompt: false };
    }

    reportDiagnostic?.({
      level: 'debug',
      subsystem: 'harness.drive',
      message: 'drive started',
      sessionId: session.sessionId,
      attrs: {
        driveId,
        harnessId: harness.harnessId,
      },
    });

    stopPauseListener = driveLog.onAppend({
      config: { types: ['pause-request'] },
      listener: event => {
        if (event.type !== 'pause-request') return;
        const activeTurn = driveLog.getCurrentTurn();
        if (
          activeTurn == null ||
          activeTurn.start.data.turnId !== event.data.turnId ||
          !driveLog.isTurnPauseRequested({ turnId: event.data.turnId })
        ) {
          return;
        }
        if (!yieldController.signal.aborted) {
          yieldController.abort(
            new Error('HarnessAgent: the turn was paused.'),
          );
        }
      },
    });

    if (hasStopWhen) {
      const activeTurn = driveLog.getCurrentTurn();
      const initialSteps =
        activeTurn != null && activeTurn.steps.length > 0
          ? await reconstructCurrentResponseSteps({
              encryption,
              world,
              session,
              harnessId: harness.harnessId,
              tools: options.allTools,
              builtinTools: harness.builtinTools,
              resolveTurnContext: resolveObserverTurnContext,
            })
          : [];
      stopWhenTracker = createStopWhenTracker({
        stopConditions: options.stopConditions!,
        harnessId: harness.harnessId,
        tools: options.allTools,
        builtinTools: harness.builtinTools,
        initialSteps,
        resolveTurnContext: resolveObserverTurnContext,
      });
    }

    const effect = createEffectFunction({
      log,
      stopAbortSignal,
      yieldAbortSignal,
      writer,
    });
    const activeStopWhenTracker = stopWhenTracker;
    const finishFunctions = createFinishFunctions({
      log,
      writer,
      abortSignal: stopAbortSignal,
      resolveStepPerformance: ({
        turnId,
        stepNumber,
        usage,
        stepEndTimestamp,
        stepEndPid,
      }) =>
        stepPerformanceTracker.resolveStepPerformance({
          turnId,
          stepNumber,
          usage,
          stepEndTimestamp,
          stepEndPid,
          flushStream: () => driveWriter.flush(),
        }),
      onStepRecorded:
        activeStopWhenTracker != null
          ? async ({ turnId, finishReason, usage }) => {
              const shouldStop =
                await activeStopWhenTracker.evaluateAfterFinishStep({
                  finishReason,
                  usage,
                });
              if (!shouldStop) return;
              await driveLog.append({
                type: 'pause-request',
                id: generateId(),
                data: { turnId },
              });
              if (!yieldController.signal.aborted) {
                yieldController.abort(
                  new Error('HarnessAgent: stopped by stopWhen condition.'),
                );
              }
            }
          : undefined,
      onTurnRecorded: telemetryActive
        ? async ({ turnId, finishReason, error }) => {
            await pendingTelemetryCapture;
            await driveWriter.flush();
            await reportFinishedTurnTelemetry({
              world,
              session,
              encryption,
              log: driveLog,
              turnId,
              finishReason,
              error,
              harnessId: harness.harnessId,
              telemetry: options.telemetry,
              tools: options.allTools,
              builtinTools: harness.builtinTools,
              output: options.output,
              headers: options.headers,
              resolveTurnContext: resolveObserverTurnContext,
            });
          }
        : undefined,
    });
    finishTurn = finishFunctions.finishTurn;
    let sessionWorkDirPromise: Promise<string> | undefined;
    const getWorkDir = (): Promise<string> => {
      if (sessionWorkDirPromise == null) {
        const resolution = (async () => {
          const sandboxSession = await session.getSandboxSession();
          return resolveSessionWorkDir({
            sandboxSession,
            harnessId: harness.harnessId,
            sessionId: session.sessionId,
            workDir,
            abortSignal: stopAbortSignal,
          });
        })();
        sessionWorkDirPromise = resolution;
        resolution.catch(() => {
          if (sessionWorkDirPromise === resolution) {
            sessionWorkDirPromise = undefined;
          }
        });
      }
      return sessionWorkDirPromise;
    };
    let scopedSandboxSession:
      | Promise<SandboxSession | HarnessV2NetworkSandboxSession>
      | undefined;
    const getSandboxSession = (): Promise<
      SandboxSession | HarnessV2NetworkSandboxSession
    > => {
      if (scopedSandboxSession == null) {
        const resolution = (async () => {
          const sandboxSession = await session.getSandboxSession();
          let sessionWorkDir: string;
          if (options.onBootstrap != null && options.bootstrapHash != null) {
            await bootstrapSandbox({
              sandboxSession,
              bootstrap: harness.bootstrap,
              abortSignal: stopAbortSignal,
            });
            await runSandboxOnBootstrap({
              session: sandboxSession,
              /*
               * TODO: Improve naming and documentation to clarify that this is
               * the optional sandbox-wide `sandboxConfig.workDir` (not the
               * per-session `sessionWorkDir`) and under which circumstances it
               * is passed.
               */
              workDir,
              bootstrapHash: options.bootstrapHash,
              onBootstrap: options.onBootstrap,
              abortSignal: stopAbortSignal,
            });
            sessionWorkDir = await getWorkDir();
          } else {
            [, sessionWorkDir] = await Promise.all([
              bootstrapSandbox({
                sandboxSession,
                bootstrap: harness.bootstrap,
                abortSignal: stopAbortSignal,
              }),
              getWorkDir(),
            ]);
          }
          const scoped = createScopedSandboxSession({
            session: sandboxSession,
            workDir: sessionWorkDir,
          });
          if (options.onSession != null) {
            await options.onSession({
              session: restrictSandboxSession({ session: scoped }),
              sessionWorkDir,
              abortSignal: stopAbortSignal,
            });
          }
          return scoped;
        })();
        scopedSandboxSession = resolution;
        resolution.catch(() => {
          if (scopedSandboxSession === resolution) {
            scopedSandboxSession = undefined;
          }
        });
      }
      return scopedSandboxSession;
    };
    let resolvedHomeDir: Promise<string | undefined> | undefined;
    const getHomeDir = (): Promise<string | undefined> => {
      if (resolvedHomeDir == null) {
        const resolution = getSandboxSession().then(session =>
          resolveSandboxHomeDir({
            session,
            abortSignal: stopAbortSignal,
          }),
        );
        resolvedHomeDir = resolution;
        resolution.catch(() => {
          if (resolvedHomeDir === resolution) {
            resolvedHomeDir = undefined;
          }
        });
      }
      return resolvedHomeDir;
    };
    const getActiveBuiltinToolNames = (): ReadonlyArray<string> | undefined =>
      findLatestPromptSubmission({ log: driveLog })?.data.settings
        .activeBuiltinToolNames;
    /*
     * The host tools of the turn, as recorded in its `activeTools` settings.
     * They are the only host tools that may run, so the executor can deny a
     * call an adapter forwards for a tool that `activeTools`, `inactiveTools`
     * or `prepareCall` filtered out. The settings cover both the static and
     * the per-turn filtering path.
     */
    const getActiveHostToolNames = (): ReadonlyArray<string> | undefined =>
      findLatestPromptSubmission({
        log: driveLog,
      })?.data.settings.activeTools.map(spec => spec.name);
    const { executeHostTool, executeBuiltinTool, executeMcpTool } =
      createExecuteToolFunctions({
        log,
        tools: userTools,
        toolsContext,
        getTurnContext: () => resolveObserverTurnContext({}),
        builtinTools: harness.builtinTools,
        effect,
        writer,
        toolApproval,
        builtinToolApprovalPolicy,
        getActiveBuiltinToolNames,
        getActiveHostToolNames,
        getWorkDir,
        getHomeDir,
        stopAbortSignal,
        getSandboxSession,
      });
    const gateBuiltinTool = createGateBuiltinToolFunction({
      log,
      tools: userTools,
      builtinTools: harness.builtinTools,
      effect,
      writer,
      builtinToolApprovalPolicy,
      getActiveBuiltinToolNames,
      getWorkDir,
      getHomeDir,
      getSandboxSession,
      abortSignal: AbortSignal.any([stopAbortSignal, yieldAbortSignal]),
    });

    const engineStore = createStore({
      log,
      namespace: 'engine',
      abortSignal: stopAbortSignal,
    });
    const adapterStore = createStore({
      log,
      namespace: 'harness',
      abortSignal: stopAbortSignal,
    });
    let resolvedAuthenticationPromise:
      | ReturnType<typeof resolveAuthentication>
      | undefined;
    const getAuthentication = (): ReturnType<typeof resolveAuthentication> => {
      if (resolvedAuthenticationPromise == null) {
        resolvedAuthenticationPromise = resolveAuthentication({
          auth: options.auth,
          spec: harness.authentication,
          harnessId: harness.harnessId,
          sessionId: session.sessionId,
          store: engineStore,
          abortSignal: stopAbortSignal,
        }).catch(error => {
          resolvedAuthenticationPromise = undefined;
          throw error;
        });
      }
      return resolvedAuthenticationPromise;
    };

    const context = createDriveContext({
      log,
      store: adapterStore,
      authentication: getAuthentication,
      effect,
      writer,
      finishStep: finishFunctions.finishStep,
      finishTurn,
      executeHostTool,
      executeBuiltinTool,
      executeMcpTool,
      gateBuiltinTool,
      sandbox: async () => {
        const [scopedSession, sessionWorkDir] = await Promise.all([
          getSandboxSession(),
          getWorkDir(),
        ]);
        return { session: scopedSession, workDir: sessionWorkDir };
      },
      trustPolicy: options.trustPolicy,
      allowUngatedBuiltinTools: allowsUngatedBuiltinTools({
        policy: builtinToolApprovalPolicy,
      }),
      headers: options.headers,
      stopAbortSignal,
      yieldAbortSignal,
    });

    const previousFinishedTurns = log
      .getTurns()
      .filter(turn => turn.finish != null).length;
    await harness.drive({ sessionId: session.sessionId, context });
    if (log.isFenceRefused()) {
      return { outcome: 'skipped', yielded: false, hasWaitingPrompt: false };
    }
    const { hasWaitingPrompt: waitingPrompt } = await writeDriveEnd({
      log,
      writer,
      yielded: yieldAbortSignal.aborted,
      previousFinishedTurns,
    });
    return {
      outcome: 'ran',
      yielded: yieldAbortSignal.aborted,
      hasWaitingPrompt: waitingPrompt,
    };
  } catch (error) {
    if (HarnessStorageEncryptionError.isInstance(error)) throw error;
    if (
      HarnessDriveSupersededError.isInstance(error) ||
      log?.isFenceRefused()
    ) {
      return { outcome: 'skipped', yielded: false, hasWaitingPrompt: false };
    }
    /*
     * The log, the stream writer and the turn finish function are created
     * at the start of the drive, e.g. after asking the World for its runtime
     * deadline. If the drive failed before all of them existed, no turn can
     * have started in this drive and there is no way to write the error into
     * the stream, so the drive rejects with the original error, wrapped to
     * mark that it was thrown before the turn started.
     */
    if (
      log == null ||
      writer == null ||
      finishTurn == null ||
      driveId == null
    ) {
      throw new HarnessBeforeStartError({ cause: error });
    }
    const turn = log.getLatestTurn();
    if (turn == null) {
      throw new HarnessBeforeStartError({ cause: error });
    }
    if (turn.finish != null) {
      throw new HarnessAfterFinishError({ cause: error });
    }

    if (classifyDriveError({ error }) === 'permanent') {
      const previousFinishedTurns = log
        .getTurns()
        .filter(item => item.finish != null).length;
      await failCurrentTurn({ log, writer, finishTurn, error });
      const { hasWaitingPrompt: waitingPrompt } = await writeDriveEnd({
        log,
        writer,
        yielded: false,
        previousFinishedTurns,
      });
      return {
        outcome: 'ran',
        yielded: false,
        hasWaitingPrompt: waitingPrompt,
      };
    }

    const turnId = turn.start.data.turnId;
    let recorded = false;
    try {
      await log.append({
        type: 'drive-error',
        id: `drive-error:${driveId}`,
        data: { driveId, turnId, message: getErrorMessage(error) },
      });
      recorded = true;
    } catch {
      /*
       * Storage or World write failed; propagate the original error without
       * incrementing the consecutive error count.
       */
    }
    if (recorded) {
      const consecutive = log.getConsecutiveDriveErrorCount({ turnId });
      if (consecutive >= MAX_CONSECUTIVE_DRIVE_ERRORS) {
        const previousFinishedTurns = log
          .getTurns()
          .filter(item => item.finish != null).length;
        await failCurrentTurn({
          log,
          writer,
          finishTurn,
          error: new Error(
            `HarnessAgent: the turn failed after ${consecutive} consecutive drive errors: ${getErrorMessage(error)}`,
            { cause: error },
          ),
        });
        const { hasWaitingPrompt: waitingPrompt } = await writeDriveEnd({
          log,
          writer,
          yielded: false,
          previousFinishedTurns,
        });
        return {
          outcome: 'ran',
          yielded: false,
          hasWaitingPrompt: waitingPrompt,
        };
      }
    }

    if (scheduleRetry != null) {
      await scheduleRetry().catch(() => {});
    }
    throw error;
  } finally {
    try {
      stopCrashListener?.();
      stopPauseListener?.();
      clearTimeout(yieldTimer);
      if (options.initialLog != null) {
        log?.setOnFenceRefused(undefined);
      }
      try {
        await Promise.all([writer?.flush(), lifecycleObserver?.flush()]);
      } finally {
        stopController.abort(new Error('HarnessAgent: the drive ended.'));
      }
    } finally {
      untrackDrive?.();
    }
  }
}

/**
 * Writes the end of a drive to the stream, after refreshing the log: a
 * `settle` part if the session has nothing left to drive, otherwise a
 * `yield` part if the drive yielded, otherwise nothing. Returns whether a
 * waiting prompt can start a new turn once this pass ends (only when this pass
 * finished at least one turn, so a no-op adapter does not loop indefinitely).
 */
async function writeDriveEnd(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Writer for the session's stream, owned by the ending drive.
   */
  writer: HarnessAgentStreamWriter;

  /**
   * Whether the drive yielded at its deadline.
   */
  yielded: boolean;

  /**
   * Number of finished turns recorded before this pass ran.
   */
  previousFinishedTurns: number;
}): Promise<{ hasWaitingPrompt: boolean }> {
  const { log, writer, yielded, previousFinishedTurns } = options;
  await log.refresh();
  if (isSessionIdle({ log })) {
    writer.unsafeEmit({
      type: 'session-idle',
      stoppedBy: resolveSessionIdleStoppedBy({ log }),
    });
    return { hasWaitingPrompt: false };
  }
  if (yielded) {
    writer.unsafeEmit({ type: 'yield' });
    return { hasWaitingPrompt: false };
  }
  const finishedTurns = log
    .getTurns()
    .filter(turn => turn.finish != null).length;
  return {
    hasWaitingPrompt:
      finishedTurns > previousFinishedTurns &&
      log.getCurrentTurn() == null &&
      hasWaitingPrompt({ log }),
  };
}

/**
 * Ends the session's current turn after a failed drive, if it is unfinished:
 * emits an `error` part with the failure's message, then finishes the turn
 * with `finishReason: 'error'` and unknown usage. When there is no turn to
 * report `error` in, rethrows it wrapped in a `HarnessBeforeStartError` if no
 * turn started, or in a `HarnessAfterFinishError` if the latest turn already
 * finished.
 */
async function failCurrentTurn(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Writer for the session's stream, owned by the failed drive.
   */
  writer: HarnessAgentStreamWriter;

  /**
   * Turn finish function of the failed drive.
   */
  finishTurn: HarnessAgentFinishTurnFunction;

  /**
   * What the harness or the engine threw.
   */
  error: unknown;
}): Promise<void> {
  const { log, writer, finishTurn, error } = options;
  const turn = log.getLatestTurn();
  if (turn == null) {
    throw new HarnessBeforeStartError({ cause: error });
  }
  if (turn.finish != null) {
    throw new HarnessAfterFinishError({ cause: error });
  }

  writer.unsafeEmit({
    type: 'error',
    error: { message: getErrorMessage(error) },
  });
  await finishTurn({
    finishReason: { unified: 'error', raw: undefined },
    totalUsage: unknownUsage,
  });
}

/**
 * Returns the error for a tool approval response or paused-turn continuation
 * call made while a drive of its session is still running in this process.
 */
function createTurnRunningError(): Error {
  return new Error(
    'HarnessAgent: a turn of this session is still running. Wait for it to finish before continuing.',
  );
}

/**
 * Waits for an in-process drive to release its claim when the session is
 * already idle with no open effects (e.g. a post-restart recovery background
 * drive about to return `'skipped'`, or a previous drive finishing cleanup).
 * Throws `createTurnRunningError()` immediately when a drive is actively
 * running work.
 */
async function waitForSettlingDrive(options: {
  world: World;
  session: HarnessAgentSession;
  log: HarnessAgentLog;
}): Promise<void> {
  const { world, session, log } = options;
  for (;;) {
    const activeDrive = getActiveSessionDrive({ world, session });
    if (activeDrive == null) return;
    const hasOpenEffects = log
      .getEffects()
      .some(attempt => attempt.end == null);
    if (hasOpenEffects || !isSessionIdle({ log })) {
      throw createTurnRunningError();
    }
    await activeDrive.catch(() => {});
    await log.refresh();
  }
}

/**
 * Appends tool approval responses to the session's log as
 * `tool-approval-response` submissions, one at a time, in their given order.
 */
async function appendToolApprovalResponses(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Validated responses to append.
   */
  responses: readonly ToolApprovalResponseInput[];
}): Promise<void> {
  const { log, responses } = options;
  for (const { approvalId, approved, reason } of responses) {
    await log.append({
      type: 'submission',
      id: generateId(),
      data:
        reason === undefined
          ? { type: 'tool-approval-response', approvalId, approved }
          : { type: 'tool-approval-response', approvalId, approved, reason },
    });
  }
}

/**
 * Builds the turn settings of `prompt` submissions from the user tools. A
 * tool's input schema is converted to JSON Schema and left out if that fails.
 *
 * The converted schema is copied with `structuredClone`, which keeps only own
 * enumerable properties: schemas produced by `asSchema` can carry
 * non-enumerable metadata (e.g. a `~standard` property) that cannot be
 * recorded in the session's log.
 */
async function createTurnSettings(options: {
  /**
   * Harness adapter used to validate declared capabilities.
   */
  harness: HarnessV2;

  /**
   * The app's active host tools for this turn.
   */
  tools: ToolSet;

  /**
   * Active built-in tool names when tool filtering disables one or more
   * built-in tools.
   */
  activeBuiltinToolNames?: ReadonlyArray<string>;

  /**
   * Skills available to the harness for the turn.
   */
  skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Optional model identifier requested for the turn.
   */
  model?: string;

  /**
   * Optional reasoning effort level requested for the turn.
   */
  reasoning?: HarnessV2Reasoning;

  /**
   * Optional AI SDK provider-specific options for the turn.
   */
  providerOptions?: HarnessV2ProviderOptions;

  /**
   * Optional system-level instructions for the turn.
   */
  instructions?: string;

  /**
   * Optional top-level MCP server configurations.
   */
  mcpServers?: HarnessV2TurnSettings['mcpServers'];

  /**
   * Optional structured output specification.
   */
  output?: Output;
}): Promise<HarnessV2TurnSettings> {
  const responseFormat = await resolveResponseFormat({
    harness: options.harness,
    output: options.output,
  });
  const activeTools: HarnessV2ToolSpec[] = [];
  for (const [name, tool] of Object.entries(options.tools)) {
    const spec: {
      name: string;
      description?: string;
      inputSchema?: JSONSchema7;
      deferLoading?: boolean;
      harnessOptions?: HarnessV2Options;
    } = { name };
    if (typeof tool.description === 'string') {
      spec.description = tool.description;
    }
    if (tool.inputSchema != null) {
      try {
        spec.inputSchema = structuredClone(
          await asSchema(tool.inputSchema).jsonSchema,
        );
      } catch {}
    }
    if (tool.deferLoading === true) {
      spec.deferLoading = true;
    }
    const toolHarnessOptions = validateAndCloneToolProviderOptions({
      toolName: name,
      providerOptions: tool.providerOptions,
    });
    if (toolHarnessOptions !== undefined) {
      spec.harnessOptions = toolHarnessOptions;
    }
    activeTools.push(spec);
  }
  return {
    skills: options.skills,
    activeTools,
    ...(options.activeBuiltinToolNames !== undefined && {
      activeBuiltinToolNames: options.activeBuiltinToolNames,
    }),
    ...(options.model !== undefined && { model: options.model }),
    ...(options.reasoning !== undefined && { reasoning: options.reasoning }),
    ...(options.providerOptions !== undefined && {
      providerOptions: options.providerOptions,
    }),
    ...(options.instructions !== undefined && {
      instructions: options.instructions,
    }),
    ...(options.mcpServers !== undefined && { mcpServers: options.mcpServers }),
    ...(responseFormat !== undefined && { responseFormat }),
  };
}

/**
 * Resolves the agent's `output` specification into a log-serializable
 * `HarnessV2ResponseFormat`, checking `harness.capabilities.structuredOutput`
 * for JSON response formats.
 */
async function resolveResponseFormat(options: {
  harness: HarnessV2;
  output?: Output;
}): Promise<HarnessV2ResponseFormat | undefined> {
  const raw = await options.output?.responseFormat;
  if (raw == null) return undefined;
  if (raw.type === 'text') return { type: 'text' };
  if (!options.harness.capabilities.structuredOutput) {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: options.harness.harnessId,
      message: `Harness '${options.harness.harnessId}' does not support structured output.`,
    });
  }
  return {
    type: 'json',
    ...(raw.schema != null && {
      schema: structuredClone<JSONSchema7>(raw.schema),
    }),
    ...(raw.name != null && { name: raw.name }),
    ...(raw.description != null && { description: raw.description }),
  };
}

/**
 * Returns whether the call's `prompt`/`messages` array has no trailing
 * `role: "user"` message (either an empty array or ending in a non-user
 * message such as `assistant` or `tool`), which can continue a paused turn.
 */
function isPausedTurnContinuationInput(options: {
  prompt?: string | ModelMessage[];
  messages?: ModelMessage[];
}): boolean {
  const messages = Array.isArray(options.prompt)
    ? options.prompt
    : options.messages;
  if (!Array.isArray(messages)) return false;
  return messages.length === 0 || messages.at(-1)?.role !== 'user';
}

/**
 * Reduces the call's input to the user message that starts the turn: a string
 * prompt becomes a user message, and a message array resolves to its trailing
 * user message. The session already holds every earlier message, so nothing
 * else is replayed.
 */
function resolvePromptMessage(options: {
  /**
   * The call's `prompt` option.
   */
  prompt?: string | ModelMessage[];

  /**
   * The call's `messages` option.
   */
  messages?: ModelMessage[];
}): UserModelMessage {
  if (typeof options.prompt === 'string') {
    return { role: 'user', content: options.prompt };
  }
  const messages = Array.isArray(options.prompt)
    ? options.prompt
    : options.messages;
  if (Array.isArray(messages)) {
    const lastMessage = messages.at(-1);
    if (lastMessage?.role === 'user') return lastMessage;
    throw new Error(
      'HarnessAgent: messages must end with a `role: "user"` entry.',
    );
  }
  throw new Error('HarnessAgent: either `prompt` or `messages` is required.');
}

/**
 * Validates that a user message only contains parts supported by `HarnessAgent`
 * and the harness's declared capabilities: non-image files are always rejected,
 * and image parts require `harness.capabilities.vision`.
 */
function assertUserMessageSupported(options: {
  harness: HarnessV2;
  message: UserModelMessage;
}): void {
  const { harness, message } = options;
  if (typeof message.content === 'string') return;
  for (const part of message.content) {
    switch (part.type) {
      case 'text':
        break;
      case 'image':
        if (!harness.capabilities.vision) {
          throw new HarnessCapabilityUnsupportedError({
            harnessId: harness.harnessId,
            message: `Harness '${harness.harnessId}' does not support image inputs.`,
          });
        }
        break;
      case 'file':
        if (getTopLevelMediaType(part.mediaType) !== 'image') {
          throw new HarnessCapabilityUnsupportedError({
            harnessId: harness.harnessId,
            message: `HarnessAgent does not support non-image file inputs (media type '${part.mediaType}').`,
          });
        }
        if (!harness.capabilities.vision) {
          throw new HarnessCapabilityUnsupportedError({
            harnessId: harness.harnessId,
            message: `Harness '${harness.harnessId}' does not support image inputs.`,
          });
        }
        break;
      default:
        throw new HarnessCapabilityUnsupportedError({
          harnessId: harness.harnessId,
          message: `HarnessAgent does not support content parts of type '${String((part as { type?: unknown }).type)}' in user messages.`,
        });
    }
  }
}

/**
 * Rejects call options other than `prompt`, `messages`, `session`, `options`
 * and `abortSignal` when set to a defined value. Own keys explicitly set to
 * `undefined` (such as optional `AgentCallParameters` properties forwarded by
 * wrappers like `@ai-sdk/tui`) are ignored.
 */
function assertCallOptionsSupported(options: { callOptions: object }): void {
  const unsupported = Reflect.ownKeys(options.callOptions).find(
    key =>
      !supportedCallOptions.has(key) &&
      Reflect.get(options.callOptions, key) !== undefined,
  );
  if (unsupported !== undefined) {
    throw new Error(
      `HarnessAgent: call option \`${String(unsupported)}\` is not supported.`,
    );
  }
}

/**
 * Returns a sandbox session's string ID when it exposes one.
 */
function getSandboxId(options: {
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;
}): string | undefined {
  if (!('id' in options.sandboxSession)) return undefined;
  return typeof options.sandboxSession.id === 'string'
    ? options.sandboxSession.id
    : undefined;
}

/**
 * Validates the `sandboxConfig.workDir` setting and returns it normalized.
 *
 * The value must be a non-empty POSIX path relative to the sandbox's default
 * working directory that stays inside it. `'.'` selects the default working
 * directory itself; any other spelling that normalizes to it (e.g. `'./'`) is
 * rejected, as are absolute paths, backslashes, NUL bytes and paths that leave
 * the default working directory.
 */
function normalizeWorkDir(options: {
  /**
   * Configured work directory, relative to the sandbox's default working
   * directory.
   */
  workDir: string;
}): string {
  const { workDir } = options;
  if (workDir.length === 0) {
    throw new Error('HarnessAgent: `sandboxConfig.workDir` must not be empty.');
  }
  if (workDir.includes('\0')) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must not contain NUL.',
    );
  }
  if (workDir.includes('\\')) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must use POSIX path separators.',
    );
  }
  if (posix.isAbsolute(workDir)) {
    throw new Error('HarnessAgent: `sandboxConfig.workDir` must be relative.');
  }

  const normalized = posix.normalize(workDir);
  if (
    ((normalized === '.' || normalized === './') && workDir !== '.') ||
    normalized === '..' ||
    normalized.startsWith('../')
  ) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must stay inside the sandbox default working directory.',
    );
  }
  return normalized;
}

/**
 * Validates and normalizes `sandboxConfig.trustPolicy`, defaulting every flag
 * to `false`.
 */
function normalizeTrustPolicy(options: {
  /**
   * User-supplied trust policy, if configured.
   */
  trustPolicy?: HarnessAgentSandboxConfig['trustPolicy'];
}): HarnessV2TrustPolicy {
  const { trustPolicy } = options;
  if (trustPolicy === undefined) {
    return {
      workDirAgentInstructions: false,
      workDirAgentSkills: false,
      workDirHarnessSettings: false,
    };
  }
  if (
    trustPolicy == null ||
    typeof trustPolicy !== 'object' ||
    Array.isArray(trustPolicy)
  ) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.trustPolicy` must be an object.',
    );
  }
  const unsupportedKey = Reflect.ownKeys(trustPolicy).find(
    key =>
      key !== 'workDirAgentInstructions' &&
      key !== 'workDirAgentSkills' &&
      key !== 'workDirHarnessSettings',
  );
  if (unsupportedKey !== undefined) {
    throw new Error(
      `HarnessAgent: setting \`sandboxConfig.trustPolicy.${String(unsupportedKey)}\` is not supported.`,
    );
  }
  const validateFlag = (name: keyof HarnessV2TrustPolicy): boolean => {
    const value = trustPolicy[name];
    if (value === undefined) return false;
    if (typeof value !== 'boolean') {
      throw new Error(
        `HarnessAgent: \`sandboxConfig.trustPolicy.${name}\` must be a boolean.`,
      );
    }
    return value;
  };
  return {
    workDirAgentInstructions: validateFlag('workDirAgentInstructions'),
    workDirAgentSkills: validateFlag('workDirAgentSkills'),
    workDirHarnessSettings: validateFlag('workDirHarnessSettings'),
  };
}

/**
 * Validates that call options are plain data objects with serializable values.
 *
 * The options object must have a plain or null prototype, and each own property
 * must be a data property whose value passes `isHarnessSerializableValue`.
 * Accessors, custom prototypes, and unsupported nested values cause an error.
 * `abortSignal` is exempt when it holds an `AbortSignal`, since it is a local
 * control of the call that is never stored.
 */
function assertCallOptionsSerializable(options: { callOptions: object }): void {
  const prototype = Object.getPrototypeOf(options.callOptions);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error('HarnessAgent: call options must be serializable.');
  }

  for (const key of Reflect.ownKeys(options.callOptions)) {
    const descriptor = Object.getOwnPropertyDescriptor(
      options.callOptions,
      key,
    );
    if (descriptor == null || !Object.hasOwn(descriptor, 'value')) {
      throw new Error(
        `HarnessAgent: call option \`${String(key)}\` must be serializable.`,
      );
    }
    if (
      key === 'abortSignal' &&
      (descriptor.value === undefined ||
        descriptor.value instanceof AbortSignal)
    ) {
      continue;
    }
    if (
      !isHarnessSerializableValue({
        value: descriptor.value,
        ancestors: new WeakSet(),
      })
    ) {
      throw new Error(
        `HarnessAgent: call option \`${String(key)}\` must be serializable.`,
      );
    }
  }
}

/**
 * Prompt submission event stored in the engine log.
 */
type HarnessAgentPromptSubmissionEvent = Omit<
  HarnessAgentLogSubmissionEvent,
  'data'
> & {
  /**
   * Prompt submission payload.
   */
  readonly data: Extract<
    HarnessAgentSubmission,
    {
      /**
       * Prompt submission discriminant.
       */
      type: 'prompt';
    }
  >;
};

/**
 * Finds the latest `prompt` submission among `submissionIds` (or in the
 * current turn when `submissionIds` is omitted).
 */
function findLatestPromptSubmission(options: {
  log: HarnessAgentLog;
  submissionIds?: readonly string[];
}): HarnessAgentPromptSubmissionEvent | undefined {
  const { log, submissionIds } = options;
  if (submissionIds != null && submissionIds.length > 0) {
    const submissionsById = new Map(
      log.getSubmissions().map(submission => [submission.id, submission]),
    );
    for (let index = submissionIds.length - 1; index >= 0; index--) {
      const candidate = submissionsById.get(submissionIds[index]);
      if (candidate?.data.type === 'prompt') {
        return candidate as HarnessAgentPromptSubmissionEvent;
      }
    }
    return undefined;
  }

  const latestTurn = log.getLatestTurn();
  if (latestTurn == null) return undefined;
  for (let index = latestTurn.submissions.length - 1; index >= 0; index--) {
    const candidate = latestTurn.submissions[index];
    if (candidate?.data.type === 'prompt') {
      return candidate as HarnessAgentPromptSubmissionEvent;
    }
  }
  return undefined;
}

/**
 * Validates that `model`, when provided, is a non-empty string.
 */
function validateModel(options: { model?: unknown }): string | undefined {
  const { model } = options;
  if (model === undefined) return undefined;
  if (typeof model !== 'string' || model.trim() === '') {
    throw new Error('HarnessAgent: `model` must be a non-empty string.');
  }
  return model;
}

/**
 * Validates that `reasoning`, when provided, is a supported `HarnessV2Reasoning` level.
 */
function validateReasoning(options: {
  reasoning?: unknown;
}): HarnessV2Reasoning | undefined {
  const { reasoning } = options;
  if (reasoning === undefined) return undefined;
  if (
    reasoning !== 'provider-default' &&
    reasoning !== 'none' &&
    reasoning !== 'minimal' &&
    reasoning !== 'low' &&
    reasoning !== 'medium' &&
    reasoning !== 'high' &&
    reasoning !== 'xhigh' &&
    reasoning !== 'max'
  ) {
    throw new Error(
      `HarnessAgent: invalid \`reasoning\` value '${String(reasoning)}'.`,
    );
  }
  return reasoning;
}

/**
 * Validates, checks capability support for, and deep-clones `providerOptions`.
 */
function validateAndCloneProviderOptions(options: {
  providerOptions?: unknown;
  harness: HarnessV2;
}): HarnessV2ProviderOptions | undefined {
  const { providerOptions, harness } = options;
  if (providerOptions === undefined) return undefined;
  if (Array.isArray(providerOptions) || !isJSONObject(providerOptions)) {
    throw new Error('HarnessAgent: `providerOptions` must be an object.');
  }
  const definedEntries = Object.entries(providerOptions).filter(
    ([, value]) => value !== undefined,
  );
  if (definedEntries.length === 0) {
    return undefined;
  }
  if (!harness.capabilities.providerOptions) {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: harness.harnessId,
      message: `Harness '${harness.harnessId}' does not support \`providerOptions\`.`,
    });
  }
  const normalized = Object.create(null) as Record<string, JSONObject>;
  for (const [namespace, value] of definedEntries) {
    if (Array.isArray(value) || !isJSONObject(value)) {
      throw new Error(
        `HarnessAgent: \`providerOptions.${namespace}\` must be an object.`,
      );
    }
    normalized[namespace] = structuredClone(value);
  }
  return normalized;
}

/**
 * Validates and deep-clones tool-level `providerOptions` without gating on
 * `harness.capabilities.providerOptions`, which governs turn-level model
 * request options.
 */
function validateAndCloneToolProviderOptions(options: {
  toolName: string;
  providerOptions?: unknown;
}): HarnessV2Options | undefined {
  const { toolName, providerOptions } = options;
  if (providerOptions === undefined) return undefined;
  if (Array.isArray(providerOptions) || !isJSONObject(providerOptions)) {
    throw new Error(
      `HarnessAgent: tool '${toolName}' \`providerOptions\` must be an object.`,
    );
  }
  const definedEntries = Object.entries(providerOptions).filter(
    ([, value]) => value !== undefined,
  );
  if (definedEntries.length === 0) {
    return undefined;
  }
  const normalized = Object.create(null) as Record<string, JSONObject>;
  for (const [namespace, value] of definedEntries) {
    if (Array.isArray(value) || !isJSONObject(value)) {
      throw new Error(
        `HarnessAgent: tool '${toolName}' \`providerOptions.${namespace}\` must be an object.`,
      );
    }
    normalized[namespace] = structuredClone(value);
  }
  return normalized;
}

/**
 * Validates and normalizes `instructions` from a string or `SystemModelMessage`.
 */
function normalizeInstructions(options: {
  instructions?: string | SystemModelMessage;
}): string | undefined {
  const { instructions } = options;
  if (instructions === undefined) return undefined;
  if (typeof instructions === 'string') {
    return instructions;
  }
  if (
    instructions != null &&
    typeof instructions === 'object' &&
    instructions.role === 'system' &&
    typeof instructions.content === 'string'
  ) {
    return instructions.content;
  }
  throw new Error(
    'HarnessAgent: `instructions` must be a string or a SystemModelMessage.',
  );
}

/**
 * Validates and deep-clones configured `skills`.
 */
function validateAndCloneSkills(options: {
  skills?: ReadonlyArray<HarnessV2Skill>;
}): ReadonlyArray<HarnessV2Skill> {
  const { skills } = options;
  if (skills === undefined) return [];
  if (!Array.isArray(skills)) {
    throw new Error('HarnessAgent: `skills` must be an array.');
  }
  for (const skill of skills) {
    if (
      skill == null ||
      typeof skill !== 'object' ||
      typeof skill.name !== 'string' ||
      skill.name.trim() === '' ||
      typeof skill.description !== 'string' ||
      typeof skill.content !== 'string' ||
      (skill.files !== undefined &&
        (!Array.isArray(skill.files) ||
          skill.files.some(
            (file: { path?: unknown; content?: unknown } | null) =>
              file == null ||
              typeof file !== 'object' ||
              typeof file.path !== 'string' ||
              typeof file.content !== 'string',
          )))
    ) {
      throw new Error(
        'HarnessAgent: each entry in `skills` must have non-empty `name`, string `description` and `content`, and optional `files` with string `path` and `content`.',
      );
    }
  }
  return structuredClone(skills);
}

/**
 * Validates and deep-clones configured `mcpServers`.
 */
function validateAndCloneMcpServers(options: {
  mcpServers?: HarnessV2TurnSettings['mcpServers'];
}): HarnessV2TurnSettings['mcpServers'] {
  const { mcpServers } = options;
  if (mcpServers === undefined) return undefined;
  for (const server of Object.values(mcpServers)) {
    if (
      server == null ||
      typeof server.url !== 'string' ||
      server.url.length === 0 ||
      (server.type !== undefined && server.type !== 'http')
    ) {
      throw new Error(
        'HarnessAgent: `mcpServers` must contain Streamable HTTP servers with a URL. Stdio servers are currently unsupported.',
      );
    }
    if (
      server.deferLoading !== undefined &&
      typeof server.deferLoading !== 'boolean'
    ) {
      throw new Error(
        'HarnessAgent: `mcpServers` `deferLoading` must be a boolean when provided.',
      );
    }
  }
  return structuredClone(mcpServers);
}

/**
 * Checks recursively whether a value belongs to the supported serializable
 * subset.
 *
 * Primitive values, supported built-ins, arrays, maps, sets, and plain objects
 * with string-keyed data properties are accepted. Class instances are accepted
 * when their constructor defines `WORKFLOW_SERIALIZE`; other class instances,
 * cycles, accessors, and symbol keys on nested objects are rejected.
 * Container recursion stays local so Workflow hooks are honored at every depth;
 * non-container values are checked by the shared `isSerializableValue` guard.
 */
function isHarnessSerializableValue(options: {
  value: unknown;
  ancestors: WeakSet<object>;
}): boolean {
  const { value, ancestors } = options;

  if (value === null || typeof value !== 'object') {
    return isSerializableValue(value);
  }

  if (ancestors.has(value)) return false;
  ancestors.add(value);

  try {
    const constructor = Object.getPrototypeOf(value)?.constructor;
    const workflowSerialize =
      typeof constructor === 'function'
        ? Reflect.get(constructor, WORKFLOW_SERIALIZE)
        : undefined;

    if (typeof workflowSerialize === 'function') {
      return isHarnessSerializableValue({
        value: workflowSerialize.call(constructor, value),
        ancestors,
      });
    }

    if (Array.isArray(value)) {
      return value.every(item =>
        isHarnessSerializableValue({ value: item, ancestors }),
      );
    }

    if (value instanceof Map) {
      return Array.from(value.entries()).every(
        ([key, item]) =>
          isHarnessSerializableValue({ value: key, ancestors }) &&
          isHarnessSerializableValue({ value: item, ancestors }),
      );
    }

    if (value instanceof Set) {
      return Array.from(value.values()).every(item =>
        isHarnessSerializableValue({ value: item, ancestors }),
      );
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      return Reflect.ownKeys(value).every(key => {
        if (typeof key !== 'string') return false;

        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor != null &&
          Object.hasOwn(descriptor, 'value') &&
          isHarnessSerializableValue({ value: descriptor.value, ancestors })
        );
      });
    }

    return isSerializableValue(value);
  } finally {
    ancestors.delete(value);
  }
}
