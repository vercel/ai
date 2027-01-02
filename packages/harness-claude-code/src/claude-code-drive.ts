import {
  createEmptyHarnessV2Usage,
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  HarnessCapabilityUnsupportedError,
  mergeHarnessV2Usage,
  type HarnessV2AuthenticationMode,
  type HarnessV2CallWarning,
  type HarnessV2DriveContext,
  type HarnessV2EffectError,
  type HarnessV2FinishReason,
  type HarnessV2LogSubmissionEvent,
  type HarnessV2LogTurn,
  type HarnessV2Metadata,
  type HarnessV2QuestionsToolOutput,
  type HarnessV2Reasoning,
  type HarnessV2ResponseFormat,
  type HarnessV2Skill,
  type HarnessV2StreamPart,
  type HarnessV2ToolExecutionOutput,
  type HarnessV2ToolGateOutput,
  type HarnessV2TrustPolicy,
  type HarnessV2TurnSettings,
  type HarnessV2Usage,
  type HarnessV2UserMessage,
} from '@ai-sdk/harness';
import {
  mapReasoningToHarnessEffortV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
  resolveSandboxHomeDir,
  shellQuote,
  type HarnessReasoningLevelV2,
} from '@ai-sdk/harness/utils';
import type { JSONValue } from '@ai-sdk/provider';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import {
  query,
  type AgentDefinition,
  type EffortLevel,
  type HookCallback,
  type Options,
  type PermissionResult,
  type PostToolUseFailureHookInput,
  type PostToolUseHookInput,
  type PreToolUseHookInput,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type Settings,
} from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { prepareClaudeCodeSandboxAuth } from './claude-code-auth';
import { getClaudeCodeExecutablePath } from './claude-code-binary';
import type {
  ClaudeCodeAgentDefinition,
  ClaudeCodeBackgroundTasksConfig,
} from './claude-code-harness';
import {
  CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME,
  toClaudeCodeNativeBuiltinToolName,
  toClaudeCodeQuestionResult,
  toHarnessQuestionsInput,
  type ClaudeCodeQuestionResult,
} from './claude-code-question-tool';
import {
  CLAUDE_CODE_DISABLED_BUILTIN_TOOLS,
  isClaudeCodeBuiltinToolName,
} from './claude-code-builtin-tools';
import {
  createToolServer,
  fromClaudeCodeHostToolName,
  getEndTurnHostToolNames,
  HOST_TOOL_SERVER_NAME,
  HostToolResults,
  toCallToolResult,
} from './claude-code-host-tools';
import {
  createClaudeCodeMcpRuntime,
  getMcpToolSpecs,
  parseClaudeCodeMcpToolName,
  toMcpCallToolResult,
  type ClaudeCodeMcpCatalog,
  type ClaudeCodeMcpRuntime,
} from './claude-code-mcp';
import {
  ClaudeCodeInput,
  createClaudeCodeUserMessages,
} from './claude-code-messages';
import {
  createSandboxSpawn,
  type ClaudeCodeProcess,
  type RunningClaudeCodeProcess,
} from './claude-code-process';
import { hydrateClaudeCodeSandboxSkills } from './claude-code-skills';
import {
  CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME,
  ClaudeCodeStreamOutputLimitError,
  createClaudeCodeStreamPartTranslator,
  type ClaudeCodeStreamPartTranslator,
} from './claude-code-stream-parts';
import {
  toHarnessFinishReason,
  toHarnessUsage,
  type ClaudeCodeMessageUsage,
} from './claude-code-usage';
import { toJSONValue } from './to-json-value';

/**
 * Type of the adapter event that records the Claude Code session of a turn.
 */
const SESSION_EVENT_TYPE = 'harness:claude-code-session';

/**
 * Type of the adapter event that records a finished step of a turn.
 */
const STEP_EVENT_TYPE = 'harness:claude-code-step';

/**
 * Type of the adapter event that records a call of one of the app's own tools
 * that waits for approval or a client-side result.
 */
const PENDING_TOOL_EVENT_TYPE = 'harness:claude-code-pending-tool';

/**
 * Type of the adapter event that records that Claude Code received the
 * outcome of a pending tool call.
 */
const PENDING_TOOL_DONE_EVENT_TYPE = 'harness:claude-code-pending-tool-done';

/**
 * Type of the adapter event that records resolved host tool outcomes from a
 * turn that ended immediately on approval resume, so the next turn resuming
 * the same Claude Code session can deliver them.
 */
const UNDELIVERED_TOOL_OUTCOME_EVENT_TYPE =
  'harness:claude-code-undelivered-tool-outcome';

/**
 * Type of the adapter event that records that Claude Code received an
 * undelivered host tool outcome on a subsequent turn.
 */
const UNDELIVERED_TOOL_OUTCOME_DONE_EVENT_TYPE =
  'harness:claude-code-undelivered-tool-outcome-done';

/**
 * Type of the adapter event that records a call of one of the app's own tools
 * when it starts, so that a later drive runs it again under its replay policy
 * if the drive running it stopped before its result reached Claude Code.
 */
const HOST_TOOL_EVENT_TYPE = 'harness:claude-code-host-tool';

/**
 * Result Claude Code gets for a call of one of the app's own tools that waits
 * for approval or a client-side result. The outcome follows in the message
 * that resumes the session.
 */
const PENDING_TOOL_REASON =
  "This call waits for the user's response. Stop here; its outcome follows once the user responds.";

/**
 * Record of a deferred built-in tool call saved so the next drive can pre-gate
 * it before resuming Claude Code.
 */
type PendingDeferredTool = {
  /**
   * Key of the turn that deferred the tool call.
   */
  turnKey: string;

  /**
   * Tool use ID of the deferred built-in call.
   */
  toolUseId: string;

  /**
   * Name of the deferred built-in tool.
   */
  toolName: string;

  /**
   * Input payload of the deferred built-in tool call.
   */
  input: JSONValue;
};

/**
 * Result of pre-gating a deferred built-in tool call in `continueTurn()`.
 */
type PreGatedDeferredDecision =
  | {
      /**
       * Indicates the deferred built-in tool call was approved.
       */
      type: 'approved';
    }
  | {
      /**
       * Indicates the deferred built-in tool call was denied.
       */
      type: 'denied';

      /**
       * Tool use ID of the denied call.
       */
      toolUseId: string;

      /**
       * Denial reason passed back to Claude Code.
       */
      reason: string;
    }
  | {
      /**
       * Identifies a pre-resolved `AskUserQuestion` decision.
       */
      type: 'question-result';

      /**
       * Translated `AskUserQuestion` decision ready for `PreToolUse` /
       * `canUseTool`.
       */
      decision: ClaudeCodeQuestionResult;
    };

/**
 * Type of the adapter event that records a deferred built-in tool call waiting
 * for user approval, so the next drive resumes without sending a user prompt.
 */
const DEFERRED_TOOL_EVENT_TYPE = 'harness:claude-code-deferred-tool';

/**
 * Type of the adapter event that records that a deferred built-in tool call
 * resumed in a later drive.
 */
const DEFERRED_TOOL_DONE_EVENT_TYPE = 'harness:claude-code-deferred-tool-done';

/**
 * Type of the adapter event that records the commands that a yielding drive
 * left running, so that the next drive reconnects to their Claude Code process
 * instead of starting a new one.
 */
const RUNNING_COMMANDS_EVENT_TYPE = 'harness:claude-code-running-commands';

/**
 * Commands that a yielding drive left running, with the state of their step
 * that is only in the memory of the drive.
 */
type RunningCommands = {
  /**
   * Key of the turn that runs the commands.
   */
  turnKey: string;

  /**
   * Claude Code process that runs the commands.
   */
  process: RunningClaudeCodeProcess;

  /**
   * Calls of the `Bash` tool whose results are still to come.
   */
  toolCalls: Array<RunningCommand>;

  /**
   * The commands' step, unless it finished before the commands started because
   * they waited for approval.
   */
  step?: Step;

  /**
   * Tool use IDs of all calls of the step.
   */
  stepToolUseIds: string[];

  /**
   * Tool use IDs of the step's calls that have results.
   */
  stepToolResultIds: string[];

  /**
   * Whether a host tool with `endTurn: true` succeeded in the step.
   */
  endedTurnByHostTool: boolean;

  /**
   * UUIDs of the query's initial messages, if their result is still to come.
   */
  initialMessageUuids: string[];

  /**
   * UUIDs of the steering messages that Claude Code has not started yet.
   */
  steerUuids: string[];
};

/**
 * Call of Claude Code's `Bash` tool that runs in the sandbox.
 */
type RunningCommand = {
  /**
   * Tool use ID of the call.
   */
  toolUseId: string;

  /**
   * Input of the call.
   */
  input: JSONValue;
};

/**
 * Claude Code's tool for shell commands. Its calls can outlive a drive: the
 * command runs in the sandbox, and Claude Code makes no model call until the
 * drive's `PostToolUse` hook answered.
 */
const BASH_TOOL_NAME = 'Bash';

/**
 * Type of the adapter event that records live non-ambient background tasks
 * that were terminated when a Claude Code query closed.
 */
const BACKGROUND_TASKS_KILLED_EVENT_TYPE =
  'harness:claude-code-background-tasks-killed';

/**
 * Snapshot of a live non-ambient background task reported by Claude Code's
 * `background_tasks_changed` system message.
 */
type LiveBackgroundTask = {
  /**
   * Identifier of the background task.
   */
  taskId: string;

  /**
   * Kind of background task (e.g. `local_bash`, `local_agent`).
   */
  taskType: string;

  /**
   * Human-readable description of the background task.
   */
  description: string;

  /**
   * Subagent type when the task is a `local_agent`.
   */
  subagentType?: string;

  /**
   * Identifier of the parent task that launched this task, if any.
   */
  parentTaskId?: string;

  /**
   * Identifier of the specific run of this task, if provided.
   */
  runId?: string;
};

/**
 * Result Claude Code gets for a call of a subagent that waits for approval,
 * since Claude Code cannot defer calls of subagents.
 */
const SUBAGENT_APPROVAL_REASON =
  'This call needs approval, which calls of a subagent cannot wait for. Leave it to the main agent.';

/**
 * Result Claude Code gets when a built-in tool call needs user approval in a
 * multi-tool step, where Claude Code ignores `permissionDecision: 'defer'`.
 */
const PARALLEL_APPROVAL_REASON =
  'This tool call requires user approval and cannot be deferred alongside other tool calls. Retry this tool call on its own in the next step.';

/**
 * Default maximum time in milliseconds to wait for active non-ambient
 * background tasks to settle between model responses (10 minutes, matching
 * Claude Code's `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS`).
 */
const DEFAULT_BACKGROUND_TASKS_WAIT_MS = 600_000;

/**
 * Maximum delay accepted by Node.js `setTimeout` (signed 32-bit integer max).
 */
const MAX_BACKGROUND_WAIT_TIMEOUT_MS = 2_147_483_647;

/**
 * How long Claude Code gets to stop after an interrupt before its process is
 * killed, in milliseconds.
 */
const CANCEL_GRACE_MS = 1000;

/**
 * How long a drive that yields while it reconnects to running commands goes on
 * with that, in milliseconds. It cannot hand the commands over before. Must
 * leave enough of the time between the yield and the end of the host process.
 */
const RECONNECT_GRACE_MS = 5000;

/**
 * Message that resumes a turn that a stopped or crashed drive interrupted.
 */
const CONTINUE_MESSAGE =
  'Your previous run of this task was interrupted. Continue where you stopped.';

/**
 * How long Claude Code waits for a hook, in seconds. Hooks run the app's own
 * tools and wait for the host to gate built-in tools.
 */
const HOOK_TIMEOUT_SECONDS = 60 * 60;

/**
 * State of the model step that is being streamed.
 */
type Step = {
  /**
   * Usage of the step's model response so far.
   */
  usage: ClaudeCodeMessageUsage;

  /**
   * Stop reason of the step's model response, once known.
   */
  stopReason?: string;

  /**
   * Whether the step's model response calls the structured output tool, which
   * ends the turn with its output.
   */
  structuredOutput?: boolean;
};

/**
 * Options for constructing a `ClaudeCodeDrive` instance.
 */
export type ClaudeCodeDriveOptions = {
  /**
   * Context of the drive.
   */
  context: HarnessV2DriveContext;

  /**
   * ID of the session the drive runs.
   */
  sessionId: string;

  /**
   * Whether to request Claude Code's classifier-based `auto` permission mode,
   * optionally with extra directories scoped to the auto mode classifier.
   */
  autoMode?:
    | boolean
    | {
        /**
         * Whether Claude Code's classifier-based `auto` permission mode is
         * enabled.
         */
        readonly enabled: boolean;

        /**
         * Additional directories scoped to Claude Code's auto mode classifier.
         */
        readonly additionalDirectories?: readonly string[];
      };

  /**
   * Overrides how named skills are exposed to Claude Code.
   */
  skillOverrides?: Readonly<
    Record<string, 'on' | 'name-only' | 'user-invocable-only' | 'off'>
  >;

  /**
   * Maximum estimated spend in USD for each Claude query.
   */
  maxBudgetUsd?: number;

  /**
   * Fallback model(s) to use if the primary `model` is overloaded or
   * unavailable. Accepts a single model ID or a comma-separated list tried in
   * order, re-trying the primary model at the start of each user turn.
   */
  fallbackModel?: string;

  /**
   * Moves dynamic per-session sections out of the Claude Code system prompt.
   */
  excludeDynamicSections?: boolean;

  /**
   * Enables periodic AI-generated progress summaries for running subagents.
   */
  agentProgressSummaries?: boolean;

  /**
   * Forwards subagent text and reasoning messages as `raw` stream parts.
   */
  forwardSubagentText?: boolean;

  /**
   * Enables Claude Code background tasks and keeps the drive open while
   * non-ambient background tasks are running. Defaults to `false`.
   */
  backgroundTasks?: ClaudeCodeBackgroundTasksConfig;

  /**
   * Additional environment variables for the sandbox `claude` process.
   */
  env?: Readonly<Record<string, string>>;

  /**
   * Restrictive policy-tier settings forwarded to Claude Code's
   * `managedSettings` option.
   */
  managedSettings?: Settings;

  /**
   * Programmatic Claude Code subagent definitions keyed by agent name.
   */
  agents?: Readonly<Record<string, ClaudeCodeAgentDefinition>>;
};

/**
 * Normalized auto-mode configuration held by `ClaudeCodeDrive`.
 */
type NormalizedClaudeCodeAutoMode = {
  /**
   * Whether Claude Code's classifier-based `auto` permission mode is enabled.
   */
  readonly enabled: boolean;

  /**
   * Additional directories scoped to Claude Code's auto mode classifier.
   */
  readonly additionalDirectories?: readonly string[];
};

/**
 * Normalized background-tasks configuration held by `ClaudeCodeDrive`.
 */
export type NormalizedClaudeCodeBackgroundTasks = {
  /**
   * Whether Claude Code background tasks are enabled.
   */
  readonly enabled: boolean;

  /**
   * Maximum time in milliseconds to wait for active non-ambient background
   * tasks to settle between model responses.
   */
  readonly waitMs: number;
};

/**
 * Normalizes and validates `backgroundTasks` configuration.
 */
export function resolveBackgroundTasks(
  config?: ClaudeCodeBackgroundTasksConfig,
): NormalizedClaudeCodeBackgroundTasks {
  if (typeof config === 'boolean') {
    return {
      enabled: config,
      waitMs: DEFAULT_BACKGROUND_TASKS_WAIT_MS,
    };
  }
  if (config != null) {
    const waitMs = config.waitMs ?? DEFAULT_BACKGROUND_TASKS_WAIT_MS;
    if (typeof waitMs !== 'number' || Number.isNaN(waitMs) || waitMs <= 0) {
      throw new RangeError(
        `Invalid backgroundTasks.waitMs (${String(waitMs)}): expected a positive number or Infinity.`,
      );
    }
    return {
      enabled: config.enabled === true,
      waitMs,
    };
  }
  return {
    enabled: false,
    waitMs: DEFAULT_BACKGROUND_TASKS_WAIT_MS,
  };
}

/**
 * Drives one Claude Code session. Claude Code runs its own agent loop in the
 * sandbox, so its model calls and built-in tools happen inside its process:
 * the drive streams its output through `unsafeEmit()`, gates its built-in
 * tools, runs the app's own tools, and records turns and steps. Claude Code's
 * own session history stays in the sandbox and is resumed by session ID.
 */
export class ClaudeCodeDrive {
  private readonly context: HarnessV2DriveContext;

  private readonly sessionId: string;

  private readonly autoMode: NormalizedClaudeCodeAutoMode;

  private readonly skillOverrides:
    | Readonly<
        Record<string, 'on' | 'name-only' | 'user-invocable-only' | 'off'>
      >
    | undefined;

  private readonly maxBudgetUsd: number | undefined;

  private readonly fallbackModel: string | undefined;

  private readonly excludeDynamicSections: boolean | undefined;

  private readonly agentProgressSummaries: boolean | undefined;

  private readonly forwardSubagentText: boolean | undefined;

  private readonly backgroundTasks: NormalizedClaudeCodeBackgroundTasks;

  private readonly env: Readonly<Record<string, string>> | undefined;

  private readonly managedSettings: Settings | undefined;

  private readonly agents:
    | Readonly<Record<string, ClaudeCodeAgentDefinition>>
    | undefined;

  /**
   * Files of the work directory that the trust policy allows, read once per
   * drive.
   */
  private workDirResources: Promise<ClaudeCodeWorkDirResources> | undefined;

  private halted = false;

  private suspended = false;

  private cancelled = false;

  private query: Query | undefined;

  private process: ClaudeCodeProcess | undefined;

  private currentTurnKey: string | undefined;

  private liveBackgroundTasks: LiveBackgroundTask[] = [];

  private backgroundWaitTimedOut = false;

  private onSteerDelivered: (() => void) | undefined;

  /**
   * Takes the Claude Code process away from the running query without stopping
   * it. Returns `undefined` if it does anything but run commands, and resolves
   * to whether it worked otherwise.
   */
  private releaseRunningCommands:
    | (() => Promise<boolean> | undefined)
    | undefined;

  /**
   * Hook callbacks whose answers did not reach Claude Code yet.
   */
  private readonly pendingHooks = new Set<Promise<unknown>>();

  /**
   * Tool calls of the main agent that Claude Code started and that have no
   * result yet, by tool use ID, with the command of each `Bash` call.
   */
  private readonly runningToolCalls = new Map<
    string,
    RunningCommand | undefined
  >();

  private killedTasksReport: Promise<void> = Promise.resolve();

  /**
   * Whether a call of one of the app's own tools waits for approval, so that
   * the drive stops Claude Code once its step's tool results are in its
   * session.
   */
  private waitingForHostTools = false;

  /**
   * Steering messages pushed to Claude Code, by UUID, with whether Claude Code
   * started working on them.
   */
  private readonly pushedSteers = new Map<string, boolean>();

  /**
   * Whether the running query accepts steering messages: from its start until
   * Claude Code reports the end of its work.
   */
  private acceptingSteers = false;

  /**
   * Steering deliveries in progress.
   */
  private steerDeliveries: Promise<void> = Promise.resolve();

  private input: ClaudeCodeInput | undefined;

  private readonly queryAbortController = new AbortController();

  private readonly given = new Set<string>();

  /**
   * Calls of the app's own tools this drive started, until their results are
   * in Claude Code's session.
   */
  private readonly runningHostToolUseIds = new Set<string>();

  private readonly gates = new Map<
    string,
    Extract<HarnessV2ToolGateOutput, { type: 'approved' }>
  >();

  /*
   * Workaround for an upstream Claude Agent SDK startup race on `--resume`
   * (https://github.com/anthropics/claude-agent-sdk-typescript/issues/370,
   * https://github.com/anthropics/claude-agent-sdk-python/issues/993): maps a
   * deferred built-in `toolUseId` that `continueTurn()` already pre-gated so
   * `PreToolUse` does not call `gateBuiltinTool()` twice when it does fire.
   */
  private readonly preGatedDeferredDecisions = new Map<
    string,
    PreGatedDeferredDecision
  >();

  /**
   * Pre-computed `updatedInput` payloads for `AskUserQuestion` calls so
   * `canUseTool` (`answerPermissionPrompt`) can allow them with the user's
   * answers even if Claude Code invokes `canUseTool` after `PreToolUse`.
   */
  private readonly questionUpdatedInputs = new Map<
    string,
    Record<string, unknown>
  >();

  /**
   * Creates the drive of one `drive()` call.
   */
  constructor(options: ClaudeCodeDriveOptions) {
    this.context = options.context;
    this.sessionId = options.sessionId;
    if (typeof options.autoMode === 'boolean') {
      this.autoMode = { enabled: options.autoMode };
    } else if (options.autoMode != null) {
      this.autoMode = {
        enabled: options.autoMode.enabled === true,
        additionalDirectories:
          options.autoMode.additionalDirectories != null
            ? [...options.autoMode.additionalDirectories]
            : undefined,
      };
    } else {
      this.autoMode = { enabled: false };
    }
    this.skillOverrides =
      options.skillOverrides != null
        ? { ...options.skillOverrides }
        : undefined;
    this.maxBudgetUsd = options.maxBudgetUsd;
    this.fallbackModel = options.fallbackModel;
    this.excludeDynamicSections = options.excludeDynamicSections;
    this.agentProgressSummaries = options.agentProgressSummaries;
    this.forwardSubagentText = options.forwardSubagentText;
    this.backgroundTasks = resolveBackgroundTasks(options.backgroundTasks);
    this.env = options.env != null ? { ...options.env } : undefined;
    this.managedSettings =
      options.managedSettings != null
        ? structuredClone(options.managedSettings)
        : undefined;
    this.agents =
      options.agents != null
        ? cloneAgentDefinitions(options.agents)
        : undefined;
  }

  /**
   * Runs the session's unfinished turn, if any, and then the turns of the
   * waiting prompts, until none is left, the drive yields or stops, or a turn
   * waits for approval.
   */
  async run(): Promise<void> {
    const { context } = this;
    assertSupportedTrustPolicy(context.trustPolicy);
    if (context.stopAbortSignal.aborted) return;

    const unsubscribe = context.log.onAppend(() => this.onLogAppend());
    const halt = () => this.halt();
    const yieldDrive = () => this.yieldDrive();
    context.stopAbortSignal.addEventListener('abort', halt, { once: true });
    context.yieldAbortSignal.addEventListener('abort', yieldDrive, {
      once: true,
    });

    try {
      for (;;) {
        if (this.halted || this.suspended) return;
        this.cancelled = false;

        const turn = context.log.getCurrentTurn();
        if (turn != null) {
          await this.continueTurn({ turn });
          continue;
        }

        const pending = this.getPendingSubmissions();
        if (pending.length === 0) return;
        await this.startTurn({ submissions: pending });
      }
    } finally {
      unsubscribe();
      context.stopAbortSignal.removeEventListener('abort', halt);
      context.yieldAbortSignal.removeEventListener('abort', yieldDrive);
      this.closeQuery();
    }
  }

  /**
   * Stops all work: the drive must stop or yield, so the running turn stays
   * unfinished and a later drive resumes it.
   */
  private halt(): void {
    this.halted = true;
    this.closeQuery();
  }

  /**
   * Ends the drive because it runs out of time. Commands that run in the
   * sandbox go on, and the next drive picks up their results. Everything else
   * stops.
   */
  private yieldDrive(): void {
    const release = this.releaseRunningCommands?.();
    if (release == null) {
      this.halt();
      return;
    }
    void release.then(
      released => {
        if (!released) this.halt();
      },
      () => this.halt(),
    );
  }

  /**
   * Ends the running query and its input.
   */
  private closeQuery(): void {
    void this.reportKilledBackgroundTasks();
    this.input?.close();
    this.input = undefined;
    this.queryAbortController.abort();
    this.query?.close();
    this.query = undefined;
  }

  /**
   * Reason the current query closed before live background tasks drained.
   */
  private getTeardownReason():
    | 'yielded'
    | 'cancelled'
    | 'suspended'
    | 'background_wait_timeout'
    | 'closed' {
    if (this.context.yieldAbortSignal.aborted) return 'yielded';
    if (this.cancelled) return 'cancelled';
    if (this.suspended) return 'suspended';
    if (this.backgroundWaitTimedOut) return 'background_wait_timeout';
    return 'closed';
  }

  /**
   * Reports live non-ambient background tasks that are being terminated by
   * query teardown so callers and durable logs observe the loss instead of
   * silently dropping them. Clears the live set first so repeated teardown
   * calls emit at most once. Skips reporting when `stopAbortSignal` is already
   * aborted because the engine fences stream and log writes for a stopped
   * drive.
   */
  private reportKilledBackgroundTasks(): Promise<void> {
    if (this.liveBackgroundTasks.length === 0) {
      return this.killedTasksReport;
    }
    const killedTasks = this.liveBackgroundTasks;
    this.liveBackgroundTasks = [];
    if (this.context.stopAbortSignal.aborted) {
      return this.killedTasksReport;
    }
    const reason = this.getTeardownReason();
    const turnKey = this.currentTurnKey;

    try {
      this.context.unsafeEmit({
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'background_tasks_killed',
          reason,
          tasks: killedTasks.map(task => ({
            task_id: task.taskId,
            task_type: task.taskType,
            description: task.description,
            ...(task.subagentType != null
              ? { subagent_type: task.subagentType }
              : undefined),
            ...(task.parentTaskId != null
              ? { parent_task_id: task.parentTaskId }
              : undefined),
            ...(task.runId != null ? { run_id: task.runId } : undefined),
          })),
        },
      });
    } catch {
      /*
       * A failed stream writer must not abort teardown cleanup (such as closing
       * MCP connections or the Claude Code query) or skip the durable log
       * event below.
       */
    }

    const report = this.context.log
      .append({
        type: BACKGROUND_TASKS_KILLED_EVENT_TYPE,
        id: `background-tasks-killed:${turnKey ?? 'unknown'}:${randomUUID()}`,
        data: {
          ...(turnKey != null ? { turnKey } : undefined),
          reason,
          tasks: killedTasks.map(task => ({
            taskId: task.taskId,
            taskType: task.taskType,
            description: task.description,
            ...(task.subagentType != null
              ? { subagentType: task.subagentType }
              : undefined),
            ...(task.parentTaskId != null
              ? { parentTaskId: task.parentTaskId }
              : undefined),
            ...(task.runId != null ? { runId: task.runId } : undefined),
          })),
        },
      })
      .then(() => undefined)
      .catch(() => undefined);

    this.killedTasksReport = this.killedTasksReport.then(() => report);
    return this.killedTasksReport;
  }

  /**
   * Reads the files of the work directory that the trust policy allows, once
   * per drive.
   */
  private getWorkDirResources(options: {
    sandboxSession: Parameters<
      typeof loadClaudeCodeWorkDirResources
    >[0]['sandboxSession'];
  }): Promise<ClaudeCodeWorkDirResources> {
    this.workDirResources ??= loadClaudeCodeWorkDirResources({
      sandboxSession: options.sandboxSession,
      trustPolicy: this.context.trustPolicy,
      abortSignal: this.context.stopAbortSignal,
    });
    return this.workDirResources;
  }

  /**
   * Prompts waiting to start a turn. While no turn runs, steering messages
   * that were not delivered to their turn start the next turn too.
   */
  private getPendingSubmissions(): HarnessV2LogSubmissionEvent[] {
    return this.context.log
      .getUndeliveredSubmissions()
      .filter(
        submission =>
          (submission.data.type === 'prompt' ||
            submission.data.type === 'steer') &&
          !this.given.has(submission.id),
      );
  }

  /**
   * Starts a turn for the waiting prompts, merged into one message.
   */
  private async startTurn(options: {
    submissions: ReadonlyArray<HarnessV2LogSubmissionEvent>;
  }): Promise<void> {
    const { submissions } = options;
    const submissionIds = submissions.map(submission => submission.id);
    for (const id of submissionIds) this.given.add(id);

    const output = await this.context.effect({
      key: `turn:${submissionIds.at(-1)}`,
      name: 'claude-code.turn',
      replay: 'safe',
      input: { submissionIds },
      deliveredSubmissionIds: submissionIds,
      fn: async () => ({ submissionIds }),
    });
    if (output.type !== 'result') {
      this.halt();
      return;
    }

    const turn = this.context.log.getCurrentTurn();
    if (turn == null) return;
    await this.runNewTurn({
      turn,
      messages: submissions.map(submission => getMessage(submission)),
    });
  }

  /**
   * Starts a new Claude Code turn, prepending any unsent host tool outcomes
   * from a prior turn that ended immediately on approval resume in the same
   * session.
   */
  private async runNewTurn(options: {
    turn: HarnessV2LogTurn;
    messages: ReadonlyArray<HarnessV2UserMessage>;
  }): Promise<void> {
    const resume = this.getLatestSessionId();
    const undeliveredOutcomes =
      resume == null
        ? []
        : this.getUndeliveredToolOutcomes({ sessionId: resume });
    const deferredOutcomeMessages =
      undeliveredOutcomes.length === 0
        ? []
        : createClaudeCodeUserMessages({
            messages: [
              {
                content: undeliveredOutcomes
                  .map(entry => entry.outcome)
                  .join('\n\n'),
                harnessOptions: {
                  claudeCode: { isSynthetic: true, clientComposed: true },
                },
              },
            ],
            createUuid: randomUUID,
            shouldQuery: false,
          });
    await this.runTurn({
      turn: options.turn,
      initialMessages: [
        ...deferredOutcomeMessages,
        ...createClaudeCodeUserMessages({
          messages: options.messages,
          createUuid: randomUUID,
        }),
      ],
      resume,
      ...(undeliveredOutcomes.length > 0 && {
        onStart: async () => {
          for (const entry of undeliveredOutcomes) {
            await this.context.log.append({
              type: UNDELIVERED_TOOL_OUTCOME_DONE_EVENT_TYPE,
              id: `undelivered-tool-outcome-done:${entry.id}`,
              data: { id: entry.id },
            });
          }
        },
      }),
    });
  }

  /**
   * Continues an unfinished turn: one that waits for approval, or that a
   * stopped or crashed drive left behind. A turn that never reached Claude
   * Code is sent again. Otherwise Claude Code resumes its session with the
   * outcome of the call that waited for approval, or with a message to
   * continue an interrupted run.
   */
  private async continueTurn(options: {
    turn: HarnessV2LogTurn;
  }): Promise<void> {
    const { turn } = options;
    for (const submission of turn.submissions) this.given.add(submission.id);

    const runningCommands = this.getRunningCommands({
      turnKey: getTurnKey({ turn }),
    });
    if (this.hasPendingCancel()) {
      this.cancelled = true;
      const finishReason = cancelledFinishReason();
      if (runningCommands != null) {
        await this.endRunningCommands({ runningCommands, finishReason });
      }
      await this.finishTurn({ turn, finishReason });
      return;
    }

    const sessionId = this.getTurnSessionId({ turn });
    if (sessionId == null) {
      await this.runNewTurn({
        turn,
        messages: turn.submissions.map(submission => getMessage(submission)),
      });
      return;
    }

    if (
      runningCommands != null &&
      (await this.continueRunningCommands({ turn, sessionId, runningCommands }))
    ) {
      return;
    }

    const turnKey = getTurnKey({ turn });
    const pendingTools = this.getPendingTools({ turnKey });
    if (pendingTools.length === 0) {
      const deferredTool = this.getPendingDeferredTool({ turnKey });
      if (deferredTool != null) {
        /*
         * Workaround for an upstream Claude Agent SDK startup race on
         * `--resume` where the CLI can replay a deferred built-in tool call
         * before the SDK's `initialize` control request registers in-process
         * `PreToolUse` / `PostToolUse` hook callbacks
         * (https://github.com/anthropics/claude-agent-sdk-typescript/issues/370,
         * https://github.com/anthropics/claude-agent-sdk-python/issues/993).
         *
         * Pre-gating here guarantees:
         * 1. Still-pending approvals return immediately without spawning CLI.
         * 2. Approved calls hold an open gate so `runTurn()` can complete it
         *    from the `user` `tool_result` block if `PostToolUse` is skipped.
         * 3. Denied calls inject a startup `--settings` `PreToolUse` hook for
         *    that exact `tool_use_id`, which the CLI loads before `--resume`
         *    replays the deferred tool.
         */
        if (deferredTool.toolName === CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME) {
          const translatedInput = toHarnessQuestionsInput({
            nativeInput: deferredTool.input,
          });
          const output = await this.context.executeBuiltinTool({
            toolCallId: deferredTool.toolUseId,
            toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
            input: translatedInput ?? {},
          });
          if (output.type === 'suspended') {
            this.suspended = true;
            return;
          }
          const decision: ClaudeCodeQuestionResult =
            output.type === 'result'
              ? toClaudeCodeQuestionResult({
                  nativeInput: deferredTool.input,
                  output: output.value.raw as HarnessV2QuestionsToolOutput,
                })
              : output.type === 'denied'
                ? { behavior: 'deny', message: output.reason }
                : output.type === 'error'
                  ? { behavior: 'deny', message: output.error.message }
                  : {
                      behavior: 'deny',
                      message: 'The question call was interrupted.',
                    };
          let deniedDeferredTool:
            | { toolUseId: string; reason: string }
            | undefined;
          if (decision.behavior === 'allow') {
            this.questionUpdatedInputs.set(
              deferredTool.toolUseId,
              decision.updatedInput,
            );
          } else {
            deniedDeferredTool = {
              toolUseId: deferredTool.toolUseId,
              reason: decision.message,
            };
          }
          this.preGatedDeferredDecisions.set(deferredTool.toolUseId, {
            type: 'question-result',
            decision,
          });
          await this.runTurn({
            turn,
            resume: sessionId,
            deniedDeferredTool,
            onStart: async () => {
              await this.context.log.append({
                type: DEFERRED_TOOL_DONE_EVENT_TYPE,
                id: `deferred-tool-done:${deferredTool.toolUseId}`,
                data: { toolUseId: deferredTool.toolUseId },
              });
            },
          });
          return;
        }
        const gate = await this.context.gateBuiltinTool({
          toolCallId: deferredTool.toolUseId,
          toolName: deferredTool.toolName,
          input: deferredTool.input,
        });
        if (gate.type === 'suspended') {
          this.suspended = true;
          return;
        }
        let deniedDeferredTool:
          | { toolUseId: string; reason: string }
          | undefined;
        if (gate.type === 'approved') {
          this.gates.set(deferredTool.toolUseId, gate);
          this.preGatedDeferredDecisions.set(deferredTool.toolUseId, {
            type: 'approved',
          });
        } else {
          deniedDeferredTool = {
            toolUseId: deferredTool.toolUseId,
            reason: gate.reason,
          };
          this.preGatedDeferredDecisions.set(deferredTool.toolUseId, {
            type: 'denied',
            toolUseId: deferredTool.toolUseId,
            reason: gate.reason,
          });
        }
        await this.runTurn({
          turn,
          resume: sessionId,
          deniedDeferredTool,
          onStart: async () => {
            await this.context.log.append({
              type: DEFERRED_TOOL_DONE_EVENT_TYPE,
              id: `deferred-tool-done:${deferredTool.toolUseId}`,
              data: { toolUseId: deferredTool.toolUseId },
            });
          },
        });
        return;
      }
      await this.runTurn({
        turn,
        initialMessages: createClaudeCodeUserMessages({
          messages: [
            {
              content: CONTINUE_MESSAGE,
              harnessOptions: {
                claudeCode: { isSynthetic: true, clientComposed: true },
              },
            },
          ],
          createUuid: randomUUID,
        }),
        resume: sessionId,
      });
      return;
    }

    const settings = getTurnSettings({ turn, log: this.context.log });
    const endTurnHostToolNames = getEndTurnHostToolNames({
      tools: settings.activeTools,
    });
    const outcomes: string[] = [];
    let endedTurnByHostTool = false;
    for (const pendingTool of pendingTools) {
      const output = await this.context.executeHostTool({
        toolCallId: pendingTool.toolUseId,
        toolName: pendingTool.toolName,
        input: pendingTool.input,
        ...(pendingTool.harnessMetadata != null && {
          harnessMetadata: pendingTool.harnessMetadata,
        }),
      });
      if (output.type === 'suspended') {
        this.suspended = true;
        return;
      }
      if (
        endTurnHostToolNames.has(pendingTool.toolName) &&
        output.type === 'result' &&
        output.value.isError !== true
      ) {
        endedTurnByHostTool = true;
      }
      outcomes.push(describePendingToolOutcome({ pendingTool, output }));
    }
    if (endedTurnByHostTool) {
      await this.finishStep({
        turnKey,
        finishReason: { unified: 'stop', raw: undefined },
        usage: createEmptyHarnessV2Usage(),
      });
      const outcomeId = `${turnKey}:${pendingTools
        .map(tool => tool.toolUseId)
        .join(',')}`;
      await this.context.log.append({
        type: UNDELIVERED_TOOL_OUTCOME_EVENT_TYPE,
        id: `undelivered-tool-outcome:${outcomeId}`,
        data: {
          id: outcomeId,
          sessionId,
          outcome: outcomes.join('\n\n'),
        },
      });
      for (const pendingTool of pendingTools) {
        await this.context.log.append({
          type: PENDING_TOOL_DONE_EVENT_TYPE,
          id: `pending-tool-done:${pendingTool.toolUseId}`,
          data: { toolUseId: pendingTool.toolUseId },
        });
      }
      await this.finishTurn({
        turn,
        finishReason: { unified: 'stop', raw: undefined },
      });
      return;
    }
    if (this.hasUnfinishedStepForPendingTools({ turnKey, pendingTools })) {
      await this.finishStep({
        turnKey,
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage: createEmptyHarnessV2Usage(),
      });
    }
    await this.runTurn({
      turn,
      initialMessages: createClaudeCodeUserMessages({
        messages: [
          {
            content: outcomes.join('\n\n'),
            harnessOptions: {
              claudeCode: { isSynthetic: true, clientComposed: true },
            },
          },
        ],
        createUuid: randomUUID,
      }),
      resume: sessionId,
      onStart: async () => {
        for (const pendingTool of pendingTools) {
          await this.context.log.append({
            type: PENDING_TOOL_DONE_EVENT_TYPE,
            id: `pending-tool-done:${pendingTool.toolUseId}`,
            data: { toolUseId: pendingTool.toolUseId },
          });
        }
      },
    });
  }

  /**
   * Picks up the commands that the drive before this one left running: the
   * host approves their calls again, and the turn goes on with the same Claude
   * Code process. Returns `false` if that is not possible, e.g. because the
   * sandbox stopped in between. The calls then ended with an error, and Claude
   * Code must resume its session.
   */
  private async continueRunningCommands(options: {
    turn: HarnessV2LogTurn;
    sessionId: string;
    runningCommands: RunningCommands;
  }): Promise<boolean> {
    const { turn, sessionId, runningCommands } = options;
    const approved = await this.gateRunningCommands({ runningCommands });
    let reconnected = false;
    if (approved && !this.halted) {
      await this.runTurn({
        turn,
        resume: sessionId,
        runningCommands,
        onReconnect: () => {
          reconnected = true;
        },
      });
    }

    const openGates = runningCommands.toolCalls.flatMap(
      ({ toolUseId }) => this.gates.get(toolUseId) ?? [],
    );
    if (this.halted) {
      if (!reconnected && !this.context.stopAbortSignal.aborted) {
        for (const gate of openGates) await gate.handOver();
      }
      return true;
    }
    if (this.cancelled) {
      if (!reconnected) {
        const finishReason = cancelledFinishReason();
        await this.endRunningCommands({ runningCommands, finishReason });
        await this.finishTurn({ turn, finishReason });
      }
      return true;
    }
    if (approved && openGates.length === 0) return true;
    await this.endRunningCommands({ runningCommands });
    return false;
  }

  /**
   * Lets the host approve the calls of the commands that an earlier drive left
   * running. Returns whether it approved all of them. It denies them if the
   * drive that picked them up crashed.
   */
  private async gateRunningCommands(options: {
    runningCommands: RunningCommands;
  }): Promise<boolean> {
    let approved = true;
    for (const { toolUseId, input } of options.runningCommands.toolCalls) {
      if (this.gates.has(toolUseId)) continue;
      const gate = await this.context.gateBuiltinTool({
        toolCallId: toolUseId,
        toolName: BASH_TOOL_NAME,
        input,
        canSuspend: false,
      });
      if (gate.type === 'approved') this.gates.set(toolUseId, gate);
      else approved = false;
    }
    return approved;
  }

  /**
   * Kills the commands that an earlier drive left running, and ends their
   * calls and their step.
   */
  private async endRunningCommands(options: {
    runningCommands: RunningCommands;
    finishReason?: HarnessV2FinishReason;
  }): Promise<void> {
    const { turnKey, process, toolCalls, step } = options.runningCommands;
    await this.killRunningProcess({ process });
    const approved = await this.gateRunningCommands(options);
    for (const { toolUseId } of toolCalls) {
      const gate = this.gates.get(toolUseId);
      this.gates.delete(toolUseId);
      this.preGatedDeferredDecisions.delete(toolUseId);
      await gate?.error({
        message: `The ${BASH_TOOL_NAME} call was interrupted before it finished.`,
      });
    }
    if (!approved || step == null) return;
    await this.finishStep({
      turnKey,
      finishReason:
        options.finishReason ?? toHarnessFinishReason(step.stopReason),
      usage: toHarnessUsage(step.usage),
    });
  }

  /**
   * Commands of a turn that the last drive that yielded left running, if they
   * have no results yet.
   */
  private getRunningCommands(options: {
    turnKey: string;
  }): RunningCommands | undefined {
    const { log } = this.context;
    const runningCommands = log
      .getAdapterEvents({ type: RUNNING_COMMANDS_EVENT_TYPE })
      .map(event => event.data as RunningCommands)
      .filter(data => data.turnKey === options.turnKey)
      .at(-1);
    return runningCommands?.toolCalls.some(
      ({ toolUseId }) =>
        log.getEffect({ key: `tool:${toolUseId}` })?.end?.data.output.type ===
        'interrupted',
    )
      ? runningCommands
      : undefined;
  }

  /**
   * Kills a Claude Code process that an earlier drive left running, if it
   * still exists.
   */
  private async killRunningProcess(options: {
    process: RunningClaudeCodeProcess;
  }): Promise<void> {
    try {
      const { session } = await this.context.sandbox();
      const { processId } = options.process;
      const process = await session.attach?.({ processId });
      await process?.kill();
      await process?.detach?.();
    } catch {
      /*
       * The sandbox rejects the kill of a process that exited already.
       */
    }
  }

  /**
   * Runs Claude Code for a turn until it finishes, waits for approval, or the
   * drive stops.
   */
  private async runTurn(options: {
    turn: HarnessV2LogTurn;
    initialMessages?: ReadonlyArray<SDKUserMessage>;
    resume?: string;
    deniedDeferredTool?: { toolUseId: string; reason: string };

    /**
     * Commands that an earlier drive left running. Claude Code then goes on in
     * the process that runs them.
     */
    runningCommands?: RunningCommands;

    /**
     * Called before the drive reconnects to the process of `runningCommands`.
     */
    onReconnect?: () => void;

    /**
     * Called once Claude Code started working on the initial message, or once
     * the drive left a command running before that.
     */
    onStart?: () => Promise<void>;
  }): Promise<void> {
    const { context } = this;
    const { turn, runningCommands } = options;
    const turnKey = getTurnKey({ turn });
    const settings = getTurnSettings({ turn, log: context.log });

    const { session: sandboxSession, workDir } = await context.sandbox();
    if (this.halted) return;
    const authentication = await context.authentication();
    if (this.halted) return;
    const authEnvironment = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log: context.log,
      authentication,
      headers: context.headers,
    });
    /*
     * Disable Claude Code's native PowerShell tool regardless of platform
     * defaults (enabled by default on Windows) or caller-supplied `env`.
     * PowerShell syntax cannot be safely evaluated by `HarnessAgent`'s POSIX
     * `bashCommands` approval policy.
     */
    const environment: Record<string, string> = Object.assign(
      Object.create(null),
      !this.backgroundTasks.enabled
        ? { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' }
        : { CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' },
      this.env,
      authEnvironment,
      { CLAUDE_CODE_USE_POWERSHELL_TOOL: '0' },
    );
    const sandboxHomeDir = await resolveSandboxHomeDir({
      sandbox: sandboxSession,
      abortSignal: context.stopAbortSignal,
    });
    const workDirResources = await this.getWorkDirResources({ sandboxSession });
    const skills = await hydrateClaudeCodeSandboxSkills({
      sandboxSession,
      sandboxHomeDir,
      sessionId: this.sessionId,
      skills: mergeSkillsV2({
        configured: settings.skills,
        workDir: workDirResources.skills,
      }),
      abortSignal: context.stopAbortSignal,
    });
    if (this.halted) return;

    const mcp = await this.prepareMcp({ turnKey, settings });
    if (this.halted) {
      await mcp?.runtime.close();
      return;
    }
    if (this.cancelled || this.hasPendingCancel()) {
      this.cancelled = true;
      await mcp?.runtime.close();
      if (runningCommands != null) return;
      await this.finishCancelledTurn({
        turn,
        finishOpenStep: async () => {},
        hasOpenStep: false,
      });
      return;
    }

    const input = new ClaudeCodeInput();
    const initialMessageUuids = new Set(runningCommands?.initialMessageUuids);
    if (options.initialMessages != null) {
      for (const message of options.initialMessages) {
        if (typeof message.uuid === 'string') {
          initialMessageUuids.add(message.uuid);
        }
        input.push(message);
      }
    }
    let awaitingInitialResult = initialMessageUuids.size > 0;
    this.input = input;
    this.currentTurnKey = turnKey;
    this.liveBackgroundTasks = [];
    this.backgroundWaitTimedOut = false;

    const stepToolUseIds = new Set(runningCommands?.stepToolUseIds);
    const endTurnHostToolNames = getEndTurnHostToolNames({
      tools: settings.activeTools,
    });
    let endedTurnByHostTool = runningCommands?.endedTurnByHostTool ?? false;
    let pendingNoQueryResults = (options.initialMessages ?? []).filter(
      message => message.shouldQuery === false,
    ).length;

    const hostToolResults = new HostToolResults();
    const translator = createClaudeCodeStreamPartTranslator({
      toToolName: claudeToolName =>
        fromClaudeCodeHostToolName(claudeToolName) ?? claudeToolName,
      isBuiltinTool: isClaudeCodeBuiltinToolName,
      structuredOutput: settings.responseFormat?.type === 'json',
      forwardSubagentText: this.forwardSubagentText,
    });
    const executablePath = getClaudeCodeExecutablePath({ sandboxHomeDir });
    const reasoningWarnings: HarnessV2CallWarning[] = [];
    const reasoningOptions = getReasoningOptions({
      reasoning: settings.reasoning,
      warnings: reasoningWarnings,
    });
    const subagentParentToolUseIds = new Map<string, string>();
    const toolUseParentIds = new Map<string, string>();
    const queryOptions: Options = {
      cwd: workDir,
      env: environment,
      pathToClaudeCodeExecutable: executablePath,
      spawnClaudeCodeProcess: createSandboxSpawn({
        sandboxSession,
        executablePath,
        workDir,
        environment,
        running: runningCommands?.process,
        onSpawn: spawned => {
          this.process = spawned;
          if (this.cancelled) spawned.kill('SIGKILL');
        },
      }),
      abortController: this.queryAbortController,
      includePartialMessages: true,
      settingSources: [],
      settingsDelivery: 'initialize',
      strictMcpConfig: true,
      permissionMode: this.autoMode.enabled ? 'auto' : 'default',
      allowedTools: this.autoMode.enabled
        ? [`mcp__${HOST_TOOL_SERVER_NAME}__*`]
        : undefined,
      disallowedTools: [...CLAUDE_CODE_DISABLED_BUILTIN_TOOLS],
      additionalDirectories:
        this.autoMode.enabled &&
        this.autoMode.additionalDirectories != null &&
        this.autoMode.additionalDirectories.length > 0
          ? [...this.autoMode.additionalDirectories]
          : undefined,
      maxBudgetUsd: this.maxBudgetUsd,
      agentProgressSummaries: this.agentProgressSummaries,
      forwardSubagentText: this.forwardSubagentText,
      tools:
        settings.activeBuiltinToolNames != null
          ? settings.activeBuiltinToolNames.map(
              toClaudeCodeNativeBuiltinToolName,
            )
          : { type: 'preset', preset: 'claude_code' },
      outputFormat: getOutputFormat({
        responseFormat: settings.responseFormat,
      }),
      plugins:
        skills == null
          ? []
          : [
              {
                type: 'local',
                path: skills.pluginPath,
                skipMcpDiscovery: true,
              },
            ],
      mcpServers: getMcpServers({
        tools: settings.activeTools,
        mcpServers: settings.mcpServers,
        hostToolResults,
        mcp,
      }),
      hooks: {
        PreToolUse: [
          {
            hooks: [
              this.trackHook(
                this.createPreToolUseHook({
                  turnKey,
                  hostToolResults,
                  endTurnHostToolNames,
                  onEndTurnHostToolSucceeded: () => {
                    endedTurnByHostTool = true;
                  },
                  mcp,
                  translator,
                  getStepToolUseCount: () => stepToolUseIds.size,
                  resolveParentToolUseId: ({ agentId, toolUseId }) =>
                    subagentParentToolUseIds.get(agentId) ??
                    toolUseParentIds.get(toolUseId),
                }),
              ),
            ],
            timeout: HOOK_TIMEOUT_SECONDS,
          },
        ],
        PostToolUse: [
          {
            hooks: [this.trackHook(this.postToolUseHook)],
            timeout: HOOK_TIMEOUT_SECONDS,
          },
        ],
        PostToolUseFailure: [
          {
            hooks: [this.trackHook(this.postToolUseFailureHook)],
            timeout: HOOK_TIMEOUT_SECONDS,
          },
        ],
      },
      canUseTool: async (toolName, toolInput, { toolUseID }) =>
        this.answerPermissionPrompt({
          toolName,
          input: toolInput,
          toolUseId: toolUseID,
        }),
      systemPrompt: getSystemPrompt({
        instructions: settings.instructions,
        workDirInstructions: workDirResources.instructions,
        catalog: mcp?.catalog,
        excludeDynamicSections: this.excludeDynamicSections,
      }),
      ...getModelOptions({
        model: settings.model,
        fallbackModel: this.fallbackModel,
        agents: this.agents,
        authenticationMode: authentication.mode,
        deniedDeferredTool: options.deniedDeferredTool,
        skillOverrides: this.skillOverrides,
      }),
      ...reasoningOptions,
      resume: options.resume,
    };
    if (this.managedSettings !== undefined) {
      queryOptions.managedSettings = structuredClone(this.managedSettings);
    }
    this.runningToolCalls.clear();
    for (const command of runningCommands?.toolCalls ?? []) {
      this.runningToolCalls.set(command.toolUseId, command);
      /*
       * Claude Code asked for these calls before this drive existed. If it
       * also stopped waiting for the hook that reports their result, the
       * result comes from the `user` `tool_result` block.
       */
      this.preGatedDeferredDecisions.set(command.toolUseId, {
        type: 'approved',
      });
    }
    for (const uuid of runningCommands?.steerUuids ?? []) {
      this.pushedSteers.set(uuid, false);
    }
    if (runningCommands != null) options.onReconnect?.();
    const claudeQuery = query({
      prompt: input,
      options: queryOptions,
    });
    this.query = claudeQuery;
    /*
     * Whether Claude Code answered this drive, if it runs since an earlier one.
     * The SDK holds messages back until then, and the drive did not catch up
     * with the stdout yet.
     */
    const reconnection =
      runningCommands == null
        ? undefined
        : claudeQuery.initializationResult().then(
            () => true,
            () => false,
          );

    if (reasoningWarnings.length > 0) {
      context.unsafeEmit({
        type: 'stream-start',
        warnings: reasoningWarnings,
      });
    }

    let step: Step | undefined = runningCommands?.step;
    const finishOpenStep = async (finishReason?: HarnessV2FinishReason) => {
      if (step == null) return;
      const finished = step;
      step = undefined;
      await this.finishStep({
        turnKey,
        finishReason:
          finishReason ?? toHarnessFinishReason(finished.stopReason),
        usage: toHarnessUsage(finished.usage),
      });
    };

    const stepToolResultIds = new Set(runningCommands?.stepToolResultIds);
    let stepResponseEnded = runningCommands != null;
    const stopForHostTools = async () => {
      this.process?.kill('SIGKILL');
      await finishOpenStep();
    };

    let sessionState: 'idle' | 'running' | 'requires_action' | undefined;
    let waitingForBackgroundIdle = false;
    let pendingFinishReason: HarnessV2FinishReason | undefined;
    let backgroundWaitTimer: ReturnType<typeof setTimeout> | undefined;

    const clearBackgroundWaitTimer = () => {
      if (backgroundWaitTimer != null) {
        clearTimeout(backgroundWaitTimer);
        backgroundWaitTimer = undefined;
      }
    };

    const armBackgroundWaitTimer = () => {
      clearBackgroundWaitTimer();
      if (
        !this.backgroundTasks.enabled ||
        this.backgroundTasks.waitMs === Infinity ||
        this.halted ||
        this.cancelled ||
        this.suspended ||
        [...this.pushedSteers.values()].some(started => !started)
      ) {
        return;
      }
      backgroundWaitTimer = setTimeout(
        () => {
          backgroundWaitTimer = undefined;
          this.acceptingSteers = false;
          void this.steerDeliveries.then(() => {
            if (
              this.halted ||
              this.cancelled ||
              this.suspended ||
              !waitingForBackgroundIdle ||
              [...this.pushedSteers.values()].some(started => !started)
            ) {
              if (!this.halted && !this.cancelled && !this.suspended) {
                this.acceptingSteers = true;
              }
              return;
            }
            this.backgroundWaitTimedOut = true;
            claudeQuery.close();
          });
        },
        Math.min(this.backgroundTasks.waitMs, MAX_BACKGROUND_WAIT_TIMEOUT_MS),
      );
      backgroundWaitTimer.unref?.();
    };

    this.onSteerDelivered = () => {
      waitingForBackgroundIdle = false;
      clearBackgroundWaitTimer();
    };

    const tryFinishSettledTurn = async (options: {
      finishReason: HarnessV2FinishReason;
    }): Promise<boolean> => {
      this.acceptingSteers = false;
      await this.steerDeliveries;
      if ([...this.pushedSteers.values()].some(started => !started)) {
        this.acceptingSteers = true;
        return false;
      }
      await finishOpenStep(options.finishReason);
      await this.finishTurn({ turn, finishReason: options.finishReason });
      return true;
    };

    /*
     * Commands that are all that Claude Code waits for. It makes no model call
     * before the drive's `PostToolUse` hook answered, so its process can go on
     * without a drive until they end.
     */
    const getOnlyRunningCommands = (): RunningCommand[] | undefined => {
      if (
        this.halted ||
        this.cancelled ||
        this.suspended ||
        (step != null && !stepResponseEnded) ||
        this.pendingHooks.size > 0 ||
        this.liveBackgroundTasks.length > 0
      ) {
        return undefined;
      }
      const commands: RunningCommand[] = [];
      for (const [toolUseId, command] of this.runningToolCalls) {
        if (command == null || !this.gates.has(toolUseId)) return undefined;
        commands.push(command);
      }
      return commands.length > 0 ? commands : undefined;
    };

    this.releaseRunningCommands = () => {
      if (getOnlyRunningCommands() == null) return;
      return (async () => {
        if (reconnection != null) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const reconnected = await Promise.race([
            reconnection,
            new Promise<false>(resolve => {
              timer = setTimeout(() => resolve(false), RECONNECT_GRACE_MS);
            }),
          ]);
          clearTimeout(timer);
          if (!reconnected) return false;
        }
        /*
         * A steering message that is being delivered must reach Claude Code's
         * stdin before the SDK loses it.
         */
        this.acceptingSteers = false;
        await this.steerDeliveries;
        await new Promise(resolve => setImmediate(resolve));
        return (
          getOnlyRunningCommands() != null && this.process?.release() === true
        );
      })();
    };

    let onStart = options.onStart;
    let handOverStarted = false;
    let handedOver = false;
    /*
     * Hands the running commands over to the next drive once the SDK delivered
     * the last messages of the released process. Returns whether the drive
     * released the process. If Claude Code went on to something else in
     * between, the process is killed like in any other drive that yields.
     */
    const handOverRunningCommands = async (): Promise<boolean> => {
      const { process } = this;
      if (process?.released !== true || handOverStarted) return false;
      handOverStarted = true;
      await Promise.allSettled([...this.pendingHooks]);
      const toolCalls = getOnlyRunningCommands();
      if (toolCalls != null) {
        const running: RunningCommands = {
          turnKey,
          process: process.getRunningProcess(),
          toolCalls,
          ...(step != null && { step }),
          stepToolUseIds: [...stepToolUseIds],
          stepToolResultIds: [...stepToolResultIds],
          endedTurnByHostTool,
          initialMessageUuids: awaitingInitialResult
            ? [...initialMessageUuids]
            : [],
          steerUuids: [...this.pushedSteers]
            .filter(([, started]) => !started)
            .map(([uuid]) => uuid),
        };
        await context.log.append({
          type: RUNNING_COMMANDS_EVENT_TYPE,
          id: `running-commands:${randomUUID()}`,
          data: running as never,
        });
        await onStart?.();
        onStart = undefined;
        for (const { toolUseId } of toolCalls) {
          const gate = this.gates.get(toolUseId);
          this.gates.delete(toolUseId);
          await gate?.handOver();
        }
        handedOver = true;
        await process.leaveRunning();
      }
      this.halt();
      return true;
    };

    const acceptSteers = () => {
      this.acceptingSteers = true;
      this.steerDeliveries = this.steerDeliveries
        .then(() => this.deliverSteers())
        .catch(() => {});
    };
    if (reconnection == null) {
      acceptSteers();
    } else {
      void reconnection.then(reconnected => {
        /*
         * Steering messages stay in the log for the next query if Claude Code
         * would not get them from this one.
         */
        if (
          reconnected &&
          this.input === input &&
          !context.yieldAbortSignal.aborted
        ) {
          acceptSteers();
        }
      });
    }
    try {
      for await (const message of claudeQuery) {
        if (this.halted) return;
        this.trackSteer({ message });
        this.trackBackgroundTasks({ message });
        await this.recordSessionId({ turnKey, message });
        if (
          this.backgroundTasks.enabled &&
          message.type === 'system' &&
          message.subtype === 'session_state_changed'
        ) {
          sessionState = message.state;
          if (message.state === 'requires_action') {
            clearBackgroundWaitTimer();
          } else if (message.state === 'running' && waitingForBackgroundIdle) {
            armBackgroundWaitTimer();
          } else if (
            message.state === 'idle' &&
            waitingForBackgroundIdle &&
            this.liveBackgroundTasks.length === 0
          ) {
            clearBackgroundWaitTimer();
            waitingForBackgroundIdle = false;
            if (this.cancelled) {
              await this.finishCancelledTurn({
                turn,
                finishOpenStep,
                hasOpenStep: step != null,
              });
              return;
            }
            const finished = await tryFinishSettledTurn({
              finishReason: pendingFinishReason ?? {
                unified: 'stop',
                raw: undefined,
              },
            });
            if (finished) return;
          }
        }
        if (
          (message.type === 'assistant' || message.type === 'stream_event') &&
          message.parent_tool_use_id == null
        ) {
          waitingForBackgroundIdle = false;
          clearBackgroundWaitTimer();
        }
        if (
          message.type === 'system' &&
          message.subtype === 'task_started' &&
          message.tool_use_id != null
        ) {
          recordParentToolUseId({
            map: subagentParentToolUseIds,
            key: message.task_id,
            parentToolUseId: message.tool_use_id,
          });
        } else if (
          message.type === 'assistant' &&
          message.parent_tool_use_id != null
        ) {
          for (const block of message.message.content) {
            if (block.type === 'tool_use') {
              recordParentToolUseId({
                map: toolUseParentIds,
                key: block.id,
                parentToolUseId: message.parent_tool_use_id,
              });
            }
          }
        } else if (
          message.type === 'stream_event' &&
          message.parent_tool_use_id != null &&
          message.event.type === 'content_block_start' &&
          message.event.content_block.type === 'tool_use'
        ) {
          recordParentToolUseId({
            map: toolUseParentIds,
            key: message.event.content_block.id,
            parentToolUseId: message.parent_tool_use_id,
          });
        }
        if (
          message.type === 'assistant' &&
          message.parent_tool_use_id == null
        ) {
          endedTurnByHostTool = false;
          pendingNoQueryResults = 0;
        }
        if (onStart != null && message.type === 'assistant') {
          const started = onStart;
          onStart = undefined;
          await started();
        }

        if (
          message.type === 'stream_event' &&
          message.parent_tool_use_id == null
        ) {
          const event = message.event;
          if (event.type === 'message_start') {
            if (this.waitingForHostTools) {
              await stopForHostTools();
              return;
            }
            endedTurnByHostTool = false;
            pendingNoQueryResults = 0;
            stepToolUseIds.clear();
            stepToolResultIds.clear();
            stepResponseEnded = false;
            await finishOpenStep();
            step = { usage: { ...event.message.usage }, stopReason: undefined };
          } else if (
            event.type === 'content_block_start' &&
            event.content_block.type === 'tool_use'
          ) {
            if (
              event.content_block.name ===
              CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME
            ) {
              if (step != null) step.structuredOutput = true;
            } else {
              stepToolUseIds.add(event.content_block.id);
            }
          } else if (event.type === 'message_stop') {
            stepResponseEnded = true;
          } else if (event.type === 'message_delta' && step != null) {
            step.stopReason = event.delta.stop_reason ?? undefined;
            step.usage = mergeUsage({
              usage: step.usage,
              update: { ...event.usage },
            });
          }
        }

        let parts: HarnessV2StreamPart[];
        try {
          parts = translator.translate(message);
        } catch (error) {
          if (!(error instanceof ClaudeCodeStreamOutputLimitError)) {
            throw error;
          }
          await this.failTurnForExceededHeldBackText({
            turn,
            finishOpenStep,
            message: error.message,
          });
          return;
        }
        for (const part of parts) {
          context.unsafeEmit(part);
        }

        for (const id of getToolUseIds({ message })) stepToolUseIds.add(id);
        for (const toolResult of getToolResultBlocks({ message })) {
          const { toolUseId: id, content, isError } = toolResult;
          stepToolResultIds.add(id);
          this.runningToolCalls.delete(id);
          /*
           * Workaround for the upstream Claude Agent SDK `--resume` hook race
           * (https://github.com/anthropics/claude-agent-sdk-typescript/issues/370,
           * https://github.com/anthropics/claude-agent-sdk-python/issues/993):
           * if `PostToolUse` was skipped for a pre-gated deferred built-in
           * tool, complete its open gate from the `user` `tool_result` block
           * so the engine records and emits `tool-result`.
           */
          const openGate = this.gates.get(id);
          if (openGate != null) {
            if (this.preGatedDeferredDecisions.get(id)?.type === 'approved') {
              this.gates.delete(id);
              await openGate.result({
                raw: toJSONValue({ value: content }),
                ...(isError && { isError: true }),
              });
            } else if (isError) {
              this.gates.delete(id);
              await openGate.error({
                message: formatToolResultError(content),
              });
            }
          }
          if (this.runningHostToolUseIds.delete(id)) {
            await context.log.append({
              type: PENDING_TOOL_DONE_EVENT_TYPE,
              id: `pending-tool-done:${id}`,
              data: { toolUseId: id },
            });
          }
        }
        /*
         * A step ends once its response ended and all its tool calls have
         * results. Finishing it then, not when the next model call starts,
         * keeps it apart from the next step when the drive stops in between.
         * Steps without tool calls finish with the turn instead.
         */
        if (
          stepResponseEnded &&
          stepToolUseIds.size > 0 &&
          [...stepToolUseIds].every(id => stepToolResultIds.has(id))
        ) {
          if (this.waitingForHostTools) {
            await stopForHostTools();
            return;
          }
          await finishOpenStep();
        }

        if (message.type !== 'result') continue;

        if (message.terminal_reason === 'tool_deferred' || this.suspended) {
          this.suspended = true;
          await finishOpenStep();
          return;
        }

        if (this.cancelled) {
          await this.finishCancelledTurn({
            turn,
            finishOpenStep,
            hasOpenStep: step != null,
          });
          return;
        }

        if (message.subtype !== 'success' || message.is_error) {
          const errorMessage =
            message.subtype === 'success'
              ? message.result
              : message.errors.join('\n') || message.subtype;
          await finishOpenStep({ unified: 'error', raw: message.subtype });
          await this.finishTurn({
            turn,
            finishReason: { unified: 'error', raw: message.subtype },
            error: { message: errorMessage || 'Claude Code failed.' },
          });
          return;
        }

        if (awaitingInitialResult) {
          const echoed = resultEchoesMessage({
            message,
            uuids: initialMessageUuids,
          });
          if (!echoed && message.origin?.kind === 'task-notification') {
            continue;
          }
          awaitingInitialResult = false;
        }

        if (pendingNoQueryResults > 0) {
          pendingNoQueryResults -= 1;
          continue;
        }

        if ((message.queued_turn_count ?? 0) > 0) continue;

        /*
         * A turn that ends with a call of the structured output tool stops
         * with its output, though Claude Code reports a tool use. Likewise,
         * when a host tool with `endTurn: true` completes the turn on its
         * `tool_result`, the step has already closed and there is no trailing
         * assistant message, so the turn finishes with `stop`.
         */
        const finishReason: HarnessV2FinishReason =
          step?.structuredOutput === true
            ? { unified: 'stop', raw: step.stopReason }
            : endedTurnByHostTool
              ? { unified: 'stop', raw: step?.stopReason }
              : toHarnessFinishReason(step?.stopReason);

        if (
          this.backgroundTasks.enabled &&
          (this.liveBackgroundTasks.length > 0 || sessionState === 'running')
        ) {
          await finishOpenStep();
          pendingFinishReason = finishReason;
          waitingForBackgroundIdle = true;
          armBackgroundWaitTimer();
          continue;
        }

        clearBackgroundWaitTimer();
        const finished = await tryFinishSettledTurn({ finishReason });
        if (finished) return;
      }
      if (await handOverRunningCommands()) return;
      if (this.backgroundWaitTimedOut && !this.halted && !this.cancelled) {
        const finishReason = pendingFinishReason ?? {
          unified: 'stop',
          raw: undefined,
        };
        await finishOpenStep(finishReason);
        await this.finishTurn({ turn, finishReason });
        return;
      }
      if (this.cancelled) {
        await this.finishCancelledTurn({
          turn,
          finishOpenStep,
          hasOpenStep: step != null,
        });
      }
    } catch (error) {
      if (this.halted || (await handOverRunningCommands())) return;
      if (this.cancelled) {
        await this.finishCancelledTurn({
          turn,
          finishOpenStep,
          hasOpenStep: step != null,
        });
        return;
      }
      /*
       * The process ended before the commands that an earlier drive left
       * running did. `continueRunningCommands()` resumes the session instead.
       */
      if (
        runningCommands?.toolCalls.some(({ toolUseId }) =>
          this.gates.has(toolUseId),
        )
      ) {
        return;
      }
      if (this.backgroundWaitTimedOut) {
        const finishReason = pendingFinishReason ?? {
          unified: 'stop',
          raw: undefined,
        };
        await finishOpenStep(finishReason);
        await this.finishTurn({ turn, finishReason });
        return;
      }
      if (!this.suspended) throw error;
      await finishOpenStep();
    } finally {
      clearBackgroundWaitTimer();
      this.onSteerDelivered = undefined;
      this.releaseRunningCommands = undefined;
      if (!handedOver && this.process?.released) this.process.terminate();
      await this.reportKilledBackgroundTasks();
      this.backgroundWaitTimedOut = false;
      this.currentTurnKey = undefined;
      await mcp?.runtime.close();
      this.process = undefined;
      this.acceptingSteers = false;
      this.pushedSteers.clear();
      input.close();
      if (this.input === input) this.input = undefined;
      if (this.query === claudeQuery) this.query = undefined;
      claudeQuery.close();
    }
  }

  /**
   * Fails a turn whose Claude Code process streamed more structured-output
   * text than the host holds back, after killing the process so that it adds
   * none of its text to the turn.
   */
  private async failTurnForExceededHeldBackText(options: {
    turn: HarnessV2LogTurn;
    finishOpenStep: (finishReason?: HarnessV2FinishReason) => Promise<void>;
    message: string;
  }): Promise<void> {
    this.process?.kill('SIGKILL');
    const finishReason: HarnessV2FinishReason = {
      unified: 'error',
      raw: undefined,
    };
    await options.finishOpenStep(finishReason);
    await this.finishTurn({
      turn: options.turn,
      finishReason,
      error: { message: options.message },
    });
  }

  /**
   * Returns a hook callback that counts as pending until it answered. If the
   * process was released in between, it stays pending: the SDK no longer sends
   * the answer, and Claude Code would wait for it in vain.
   */
  private trackHook(hook: HookCallback): HookCallback {
    return async (...args) => {
      const answer = hook(...args);
      this.pendingHooks.add(answer);
      try {
        return await answer;
      } finally {
        if (!this.process?.released) this.pendingHooks.delete(answer);
      }
    };
  }

  /**
   * Gates each tool call at Claude Code's permission point: runs the app's
   * own tools and MCP tools, gates Claude Code's own tools, and defers calls
   * that wait for approval. The calls of subagents get their tool call part
   * here, since the stream skips the messages of subagents. The call of the
   * structured output tool is the turn's output, not a tool call, so it runs
   * ungated.
   */
  private createPreToolUseHook(options: {
    turnKey: string;
    hostToolResults: HostToolResults;
    endTurnHostToolNames: ReadonlySet<string>;
    onEndTurnHostToolSucceeded: () => void;
    mcp?: TurnMcp;
    translator: ClaudeCodeStreamPartTranslator;
    getStepToolUseCount: () => number;
    resolveParentToolUseId: (call: {
      agentId: string;
      toolUseId: string;
    }) => string | undefined;
  }): HookCallback {
    return async input => {
      const {
        tool_name: claudeToolName,
        tool_use_id: toolUseId,
        tool_input,
        agent_id: agentId,
      } = input as PreToolUseHookInput;
      if (claudeToolName === CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME) {
        return allow();
      }
      const toolInput = (tool_input ?? {}) as JSONValue;
      if (agentId == null) {
        this.runningToolCalls.set(
          toolUseId,
          claudeToolName === BASH_TOOL_NAME
            ? { toolUseId, input: toolInput }
            : undefined,
        );
      }
      const harnessMetadata =
        agentId == null
          ? undefined
          : toSubagentHarnessMetadata({
              parentToolUseId: options.resolveParentToolUseId({
                agentId,
                toolUseId,
              }),
            });
      if (agentId != null) {
        this.context.unsafeEmit(
          options.translator.toolCall({
            toolCallId: toolUseId,
            claudeToolName,
            input: tool_input,
            ...(harnessMetadata != null && { harnessMetadata }),
          }),
        );
      }

      const hostToolName = fromClaudeCodeHostToolName(claudeToolName);
      if (hostToolName != null) {
        await this.context.log.append({
          type: HOST_TOOL_EVENT_TYPE,
          id: `host-tool:${toolUseId}`,
          data: {
            turnKey: options.turnKey,
            toolUseId,
            toolName: hostToolName,
            input: toolInput,
            ...(harnessMetadata != null && { harnessMetadata }),
          },
        });
        this.runningHostToolUseIds.add(toolUseId);
        const output = await this.context.executeHostTool({
          toolCallId: toolUseId,
          toolName: hostToolName,
          input: toolInput,
          ...(harnessMetadata != null && { harnessMetadata }),
        });
        if (output.type === 'suspended') {
          await this.suspendForHostTool({
            turnKey: options.turnKey,
            toolUseId,
            toolName: hostToolName,
            input: toolInput,
            ...(harnessMetadata != null && { harnessMetadata }),
          });
          return deny(PENDING_TOOL_REASON);
        }
        const endTurn = options.endTurnHostToolNames.has(hostToolName);
        if (
          endTurn &&
          agentId == null &&
          output.type === 'result' &&
          output.value.isError !== true
        ) {
          options.onEndTurnHostToolSucceeded();
        }
        options.hostToolResults.set({
          toolUseId,
          toolName: hostToolName,
          result: toCallToolResult({ output, endTurn }),
        });
        return allow();
      }

      const mcpTool =
        options.mcp == null
          ? undefined
          : parseClaudeCodeMcpToolName({
              claudeToolName,
              catalog: options.mcp.catalog,
            });
      if (mcpTool != null && options.mcp != null) {
        const { runtime, results } = options.mcp;
        const output = await this.context.executeMcpTool({
          toolCallId: toolUseId,
          toolName: claudeToolName,
          input: toolInput,
          ...(harnessMetadata != null && { harnessMetadata }),
          execute: ({ abortSignal }) =>
            runtime.callTool({ ...mcpTool, input: toolInput, abortSignal }),
        });
        if (output.type === 'suspended') {
          return deny('The MCP tool call cannot run now.');
        }
        results.set({
          toolUseId,
          toolName: mcpTool.tool,
          result:
            output.type === 'result'
              ? toMcpCallToolResult(output.value)
              : toCallToolResult({ output }),
        });
        return allow();
      }

      const preGated = this.preGatedDeferredDecisions.get(toolUseId);
      if (preGated != null) {
        if (preGated.type === 'question-result') {
          return preGated.decision.behavior === 'allow'
            ? allow(preGated.decision.updatedInput)
            : deny(preGated.decision.message);
        }
        return preGated.type === 'approved' ? allow() : deny(preGated.reason);
      }

      if (claudeToolName === CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME) {
        if (agentId != null) return deny(SUBAGENT_APPROVAL_REASON);
        if (options.getStepToolUseCount() > 1) {
          return deny(PARALLEL_APPROVAL_REASON);
        }
        const translatedInput = toHarnessQuestionsInput({
          nativeInput: toolInput,
        });
        const output = await this.context.executeBuiltinTool({
          toolCallId: toolUseId,
          toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
          input: translatedInput ?? {},
        });
        if (output.type === 'suspended') {
          return await this.defer({
            turnKey: options.turnKey,
            toolUseId,
            toolName: claudeToolName,
            input: toolInput,
          });
        }
        if (output.type === 'result') {
          const decision = toClaudeCodeQuestionResult({
            nativeInput: toolInput,
            output: output.value.raw as HarnessV2QuestionsToolOutput,
          });
          if (decision.behavior === 'allow') {
            this.questionUpdatedInputs.set(toolUseId, decision.updatedInput);
            return allow(decision.updatedInput);
          }
          return deny(decision.message);
        }
        if (output.type === 'denied') return deny(output.reason);
        if (output.type === 'error') return deny(output.error.message);
        return deny('The question call was interrupted.');
      }

      const gate = await this.context.gateBuiltinTool({
        toolCallId: toolUseId,
        toolName: claudeToolName,
        input: toolInput,
        canSuspend: agentId == null && options.getStepToolUseCount() <= 1,
        ...(harnessMetadata != null && { harnessMetadata }),
      });
      switch (gate.type) {
        case 'approved':
          this.gates.set(toolUseId, gate);
          return this.autoMode.enabled ? {} : allow();
        case 'denied':
          return deny(gate.reason);
        case 'suspended':
          /*
           * Claude Code cannot defer a call of a subagent: the subagent ends
           * instead, and the query goes on.
           *
           * TODO: Let calls of subagents wait for approval once the drive
           * context can approve built-in tools while the runtime runs.
           */
          if (agentId != null) return deny(SUBAGENT_APPROVAL_REASON);
          /*
           * Claude Code ignores `permissionDecision: 'defer'` when multiple
           * tool calls appear in the same step and falls through to its normal
           * permission flow (which auto-approves Read/Glob/Grep in `default`
           * mode). Deny instead so nothing needing user approval ever runs
           * unapproved.
           */
          if (options.getStepToolUseCount() > 1) {
            return deny(PARALLEL_APPROVAL_REASON);
          }
          return await this.defer({
            turnKey: options.turnKey,
            toolUseId,
            toolName: claudeToolName,
            input: toolInput,
          });
      }
    };
  }

  /**
   * Answers Claude Code's permission prompt. The `PreToolUse` hook decides
   * every tool call, so Claude Code asks here only for calls that the hook
   * allowed but that still need the user: `AskUserQuestion` needs the user's
   * answers, `ExitPlanMode` the user's approval of the plan, and in plan mode
   * Claude Code asks before every call that changes something.
   *
   * The host approved an `ExitPlanMode` call through its gate, which is the
   * approval of the plan, so Claude Code leaves plan mode. The drive context
   * cannot ask the user, so every other call is denied. Claude Code reports
   * no failure for a denied call, so its gate ends here.
   *
   * TODO: Forward these calls to the user once the drive context can ask the
   * user.
   */
  private async answerPermissionPrompt(options: {
    toolName: string;
    input: Record<string, unknown>;
    toolUseId: string;
  }): Promise<PermissionResult> {
    const { toolName, input, toolUseId } = options;
    if (toolName === CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME) {
      const updatedInput = this.questionUpdatedInputs.get(toolUseId);
      if (updatedInput != null) {
        this.questionUpdatedInputs.delete(toolUseId);
        return { behavior: 'allow', updatedInput };
      }
    }
    const gate = this.gates.get(toolUseId);
    if (toolName === 'ExitPlanMode' && gate != null) {
      return { behavior: 'allow', updatedInput: input };
    }

    const message = `The ${toolName} call needs a response from the user, which this session cannot ask for. Ask the user in your reply instead.`;
    if (gate != null) {
      this.gates.delete(toolUseId);
      await gate.error({ message });
    }
    return { behavior: 'deny', message };
  }

  /**
   * Records the result Claude Code reports for a gated built-in tool call.
   */
  private readonly postToolUseHook: HookCallback = async input => {
    const { tool_use_id: toolUseId, tool_response } =
      input as PostToolUseHookInput;
    this.runningToolCalls.delete(toolUseId);
    const gate = this.gates.get(toolUseId);
    if (gate != null) {
      this.gates.delete(toolUseId);
      await gate.result({ raw: toJSONValue({ value: tool_response }) });
    }
    return {};
  };

  /**
   * Records the failure Claude Code reports for a gated built-in tool call.
   */
  private readonly postToolUseFailureHook: HookCallback = async input => {
    const { tool_use_id: toolUseId, error } =
      input as PostToolUseFailureHookInput;
    this.runningToolCalls.delete(toolUseId);
    const gate = this.gates.get(toolUseId);
    if (gate != null) {
      this.gates.delete(toolUseId);
      await gate.error({ message: error });
    }
    return {};
  };

  /**
   * Connects to the turn's MCP servers and lists their tools, recorded once
   * per turn so that every drive of the turn sees the same tools.
   */
  private async prepareMcp(options: {
    turnKey: string;
    settings: HarnessV2TurnSettings;
  }): Promise<TurnMcp | undefined> {
    const mcpServers = options.settings.mcpServers;
    if (mcpServers == null || Object.keys(mcpServers).length === 0) {
      return undefined;
    }
    const runtime = createClaudeCodeMcpRuntime({
      mcpServers,
      abortSignal: this.context.stopAbortSignal,
    });
    try {
      const output = await this.context.effect({
        key: `mcp-discovery:${options.turnKey}`,
        name: 'mcp.discovery',
        replay: 'safe',
        input: { servers: Object.keys(mcpServers) },
        fn: () => runtime.discover() as Promise<never>,
      });
      if (output.type === 'result') {
        return {
          runtime,
          catalog: output.value,
          results: new HostToolResults(),
        };
      }
      await runtime.close();
      if (output.type === 'interrupted') {
        this.halt();
        return undefined;
      }
      throw new Error(`MCP discovery failed: ${output.error.message}`);
    } catch (error) {
      await runtime.close();
      throw error;
    }
  }

  /**
   * Suspends the turn at a call of one of the app's own tools that waits for
   * approval or a client-side result. Claude Code cannot resume a deferred
   * call of an in-process MCP tool, so the call is recorded and Claude Code
   * gets a result that says it waits; the drive stops Claude Code once the
   * results of all calls of the step are in its session, before its next
   * model call. A later drive runs the calls through the host and resumes
   * Claude Code with their outcomes.
   */
  private async suspendForHostTool(options: {
    turnKey: string;
    toolUseId: string;
    toolName: string;
    input: JSONValue;
    harnessMetadata?: HarnessV2Metadata;
  }): Promise<void> {
    this.suspended = true;
    this.waitingForHostTools = true;
    this.runningHostToolUseIds.delete(options.toolUseId);
    await this.context.log.append({
      type: PENDING_TOOL_EVENT_TYPE,
      id: `pending-tool:${options.toolUseId}`,
      data: options,
    });
  }

  /**
   * Calls of one of the app's own tools of a turn whose outcomes did not reach
   * Claude Code: calls that wait for approval, and calls a stopped drive
   * started, in call order.
   */
  private getPendingTools(options: { turnKey: string }): PendingTool[] {
    const { log } = this.context;
    const done = new Set(
      log
        .getAdapterEvents({ type: PENDING_TOOL_DONE_EVENT_TYPE })
        .map(event => (event.data as { toolUseId?: unknown }).toolUseId),
    );
    const waited = new Set(
      log
        .getAdapterEvents({ type: PENDING_TOOL_EVENT_TYPE })
        .map(event => (event.data as { toolUseId?: unknown }).toolUseId),
    );
    const pending = new Map<string, PendingTool>();
    for (const type of [
      HOST_TOOL_EVENT_TYPE,
      PENDING_TOOL_EVENT_TYPE,
    ] as const) {
      for (const event of log.getAdapterEvents({ type })) {
        const call = event.data as Omit<PendingTool, 'waited'>;
        if (call.turnKey !== options.turnKey) continue;
        if (done.has(call.toolUseId) || pending.has(call.toolUseId)) continue;
        pending.set(call.toolUseId, {
          ...call,
          waited: waited.has(call.toolUseId),
        });
      }
    }
    return [...pending.values()];
  }

  /**
   * Returns unsent host tool outcome messages recorded when a prior turn ended
   * immediately on approval resume for `sessionId`.
   */
  private getUndeliveredToolOutcomes(options: {
    sessionId: string;
  }): Array<{ id: string; outcome: string }> {
    const { log } = this.context;
    const done = new Set(
      log
        .getAdapterEvents({ type: UNDELIVERED_TOOL_OUTCOME_DONE_EVENT_TYPE })
        .map(event => (event.data as { id?: unknown }).id),
    );
    const undelivered: Array<{ id: string; outcome: string }> = [];
    for (const event of log.getAdapterEvents({
      type: UNDELIVERED_TOOL_OUTCOME_EVENT_TYPE,
    })) {
      const data = event.data as {
        id?: unknown;
        sessionId?: unknown;
        outcome?: unknown;
      };
      if (
        typeof data.id !== 'string' ||
        typeof data.outcome !== 'string' ||
        data.sessionId !== options.sessionId ||
        done.has(data.id)
      ) {
        continue;
      }
      undelivered.push({ id: data.id, outcome: data.outcome });
    }
    return undelivered;
  }

  /**
   * Whether any pending host tool call of a turn has no subsequent finished
   * step event in the log, meaning the drive crashed before finishing its step.
   */
  private hasUnfinishedStepForPendingTools(options: {
    turnKey: string;
    pendingTools: ReadonlyArray<PendingTool>;
  }): boolean {
    const pendingIds = new Set(
      options.pendingTools.map(tool => tool.toolUseId),
    );
    const openIds = new Set<string>();
    for (const event of this.context.log.getAdapterEvents()) {
      const data = event.data as { turnKey?: unknown; toolUseId?: unknown };
      if (data.turnKey !== options.turnKey) continue;
      if (
        (event.type === HOST_TOOL_EVENT_TYPE ||
          event.type === PENDING_TOOL_EVENT_TYPE) &&
        typeof data.toolUseId === 'string' &&
        pendingIds.has(data.toolUseId)
      ) {
        openIds.add(data.toolUseId);
      } else if (event.type === STEP_EVENT_TYPE) {
        openIds.clear();
      }
    }
    return openIds.size > 0;
  }

  /**
   * Returns the latest deferred built-in tool call of a turn that has not yet
   * been resumed, if any.
   */
  private getPendingDeferredTool(options: {
    turnKey: string;
  }): PendingDeferredTool | undefined {
    const { turnKey } = options;
    const done = new Set<string>();
    for (const event of this.context.log.getAdapterEvents({
      type: DEFERRED_TOOL_DONE_EVENT_TYPE,
    })) {
      const toolUseId = (event.data as { toolUseId?: unknown })?.toolUseId;
      if (typeof toolUseId === 'string') done.add(toolUseId);
    }
    let pending: PendingDeferredTool | undefined;
    for (const event of this.context.log.getAdapterEvents({
      type: DEFERRED_TOOL_EVENT_TYPE,
    })) {
      const data = event.data as Partial<PendingDeferredTool> | undefined;
      if (
        data?.turnKey === turnKey &&
        typeof data.toolUseId === 'string' &&
        typeof data.toolName === 'string' &&
        !done.has(data.toolUseId)
      ) {
        pending = {
          turnKey: data.turnKey,
          toolUseId: data.toolUseId,
          toolName: data.toolName,
          input: (data.input ?? {}) as JSONValue,
        };
      }
    }
    return pending;
  }

  /**
   * Defers a built-in tool call that waits for approval: Claude Code ends the
   * query and runs the call again when a later drive resumes the session
   * without a new user message.
   */
  private async defer(options: PendingDeferredTool) {
    this.suspended = true;
    await this.context.log.append({
      type: DEFERRED_TOOL_EVENT_TYPE,
      id: `deferred-tool:${options.toolUseId}`,
      data: options,
    });
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'defer' as const,
      },
    };
  }

  /**
   * Reacts to submissions recorded while the drive runs: a cancel stops the
   * running turn, and steering messages join it.
   */
  private onLogAppend(): void {
    if (this.halted || this.cancelled) return;
    if (this.hasPendingCancel()) {
      this.cancelled = true;
      const { process } = this;
      void this.query?.interrupt().catch(() => {});
      setTimeout(() => process?.kill('SIGKILL'), CANCEL_GRACE_MS).unref?.();
      return;
    }
    this.steerDeliveries = this.steerDeliveries
      .then(() => this.deliverSteers())
      .catch(() => {});
  }

  /**
   * Marks a pushed steering message as started once Claude Code reports that
   * it started working on it.
   */
  private trackSteer(options: { message: SDKMessage }): void {
    const message = options.message as {
      type: string;
      command_uuid?: unknown;
      state?: unknown;
    };
    if (
      message.type === 'command_lifecycle' &&
      typeof message.command_uuid === 'string' &&
      this.pushedSteers.has(message.command_uuid) &&
      message.state !== 'queued'
    ) {
      this.pushedSteers.set(message.command_uuid, true);
    }
  }

  /**
   * Replaces the live set of non-ambient background tasks whenever Claude Code
   * emits a `background_tasks_changed` level snapshot.
   */
  private trackBackgroundTasks(options: { message: SDKMessage }): void {
    if (!this.backgroundTasks.enabled) return;
    const { message } = options;
    if (
      message.type !== 'system' ||
      message.subtype !== 'background_tasks_changed'
    ) {
      return;
    }
    this.liveBackgroundTasks = message.tasks
      .filter(task => task.ambient !== true)
      .map(task => ({
        taskId: task.task_id,
        taskType: task.task_type,
        description: task.description,
        ...(task.subagent_type != null
          ? { subagentType: task.subagent_type }
          : undefined),
        ...(task.parent_task_id != null
          ? { parentTaskId: task.parent_task_id }
          : undefined),
        ...(task.run_id != null ? { runId: task.run_id } : undefined),
      }));
  }

  /**
   * Delivers the waiting steering messages of the running turn to Claude Code.
   */
  private async deliverSteers(): Promise<void> {
    const input = this.input;
    const turn = this.context.log.getCurrentTurn();
    if (
      input == null ||
      !this.acceptingSteers ||
      turn == null ||
      turn.finish != null
    ) {
      return;
    }

    const steers = this.context.log
      .getUndeliveredSubmissions()
      .filter(
        submission =>
          submission.data.type === 'steer' && !this.given.has(submission.id),
      );
    if (steers.length === 0) return;

    const submissionIds = steers.map(steer => steer.id);
    for (const id of submissionIds) this.given.add(id);
    this.onSteerDelivered?.();
    const output = await this.context.effect({
      key: `steer:${submissionIds.at(-1)}`,
      name: 'claude-code.steer',
      replay: 'safe',
      input: { submissionIds },
      deliveredSubmissionIds: submissionIds,
      fn: async () => ({ submissionIds }),
    });
    if (output.type !== 'result' || this.input !== input) return;

    const messages = createClaudeCodeUserMessages({
      messages: steers.map(steer => getMessage(steer)),
      createUuid: randomUUID,
      steer: true,
    });
    for (const message of messages) {
      if (message.uuid != null) {
        this.pushedSteers.set(message.uuid, false);
      }
      input.push(message);
    }
    this.onSteerDelivered?.();
  }

  /**
   * Whether a cancel waits in the log.
   */
  private hasPendingCancel(): boolean {
    return this.context.log
      .getUndeliveredSubmissions()
      .some(submission => submission.data.type === 'cancel');
  }

  private recordedSessionKeys: Set<string> | undefined;

  private readonly recordedSessionCountByTurn = new Map<string, number>();

  /**
   * Records the Claude Code session of a turn when a message first reports it.
   */
  private async recordSessionId(options: {
    turnKey: string;
    message: SDKMessage;
  }): Promise<void> {
    const sessionId = (options.message as { session_id?: unknown }).session_id;
    if (typeof sessionId !== 'string' || sessionId.length === 0) return;
    if (this.recordedSessionKeys == null) {
      this.recordedSessionKeys = new Set();
      for (const event of this.context.log.getAdapterEvents({
        type: SESSION_EVENT_TYPE,
      })) {
        const data = event.data as { turnKey?: unknown; sessionId?: unknown };
        if (
          typeof data.turnKey === 'string' &&
          typeof data.sessionId === 'string'
        ) {
          this.recordedSessionKeys.add(`${data.turnKey}\0${data.sessionId}`);
          this.recordedSessionCountByTurn.set(
            data.turnKey,
            (this.recordedSessionCountByTurn.get(data.turnKey) ?? 0) + 1,
          );
        }
      }
    }
    const key = `${options.turnKey}\0${sessionId}`;
    if (this.recordedSessionKeys.has(key)) return;
    const turnCount = this.recordedSessionCountByTurn.get(options.turnKey) ?? 0;
    if (turnCount >= 8) return;
    this.recordedSessionKeys.add(key);
    this.recordedSessionCountByTurn.set(options.turnKey, turnCount + 1);
    await this.context.log.append({
      type: SESSION_EVENT_TYPE,
      id: `session:${options.turnKey}:${sessionId}`,
      data: { turnKey: options.turnKey, sessionId },
    });
  }

  /**
   * Claude Code session of a turn, if Claude Code started it.
   */
  private getTurnSessionId(options: {
    turn: HarnessV2LogTurn;
  }): string | undefined {
    const turnKey = getTurnKey(options);
    return this.context.log
      .getAdapterEvents({ type: SESSION_EVENT_TYPE })
      .map(event => event.data as { turnKey?: unknown; sessionId?: unknown })
      .filter(data => data.turnKey === turnKey)
      .map(data => data.sessionId)
      .filter((sessionId): sessionId is string => typeof sessionId === 'string')
      .at(-1);
  }

  /**
   * Claude Code session of the latest turn that reached Claude Code, which a
   * new turn continues.
   */
  private getLatestSessionId(): string | undefined {
    const sessionId = (
      this.context.log.getAdapterEvents({ type: SESSION_EVENT_TYPE }).at(-1)
        ?.data as { sessionId?: unknown } | undefined
    )?.sessionId;
    return typeof sessionId === 'string' ? sessionId : undefined;
  }

  /**
   * Finished steps of a turn, across drives.
   */
  private getSteps(options: {
    turnKey: string;
  }): Array<{ stepNumber: number; usage: HarnessV2Usage }> {
    return this.context.log
      .getAdapterEvents({ type: STEP_EVENT_TYPE })
      .map(
        event =>
          event.data as {
            turnKey?: unknown;
            stepNumber?: unknown;
            usage?: unknown;
          },
      )
      .filter(data => data.turnKey === options.turnKey)
      .map(data => ({
        stepNumber: data.stepNumber as number,
        usage: data.usage as HarnessV2Usage,
      }));
  }

  /**
   * Finishes the next step of a turn and records it for later drives.
   */
  private async finishStep(options: {
    turnKey: string;
    finishReason: HarnessV2FinishReason;
    usage: HarnessV2Usage;
  }): Promise<void> {
    const stepNumber = this.getSteps({ turnKey: options.turnKey }).length;
    await this.context.finishStep({
      stepNumber,
      finishReason: options.finishReason,
      usage: options.usage,
    });
    await this.context.log.append({
      type: STEP_EVENT_TYPE,
      id: `step:${options.turnKey}:${stepNumber}`,
      data: {
        turnKey: options.turnKey,
        stepNumber,
        usage: options.usage as never,
      },
    });
  }

  /**
   * Finishes a cancelled turn. Like a model call that a cancel cut off, a
   * query that had not streamed its first step yet still finishes one.
   */
  private async finishCancelledTurn(options: {
    turn: HarnessV2LogTurn;
    finishOpenStep: (finishReason?: HarnessV2FinishReason) => Promise<void>;
    hasOpenStep: boolean;
  }): Promise<void> {
    const turnKey = getTurnKey(options);
    if (options.hasOpenStep) {
      await options.finishOpenStep(cancelledFinishReason());
    } else if (this.getSteps({ turnKey }).length === 0) {
      await this.finishStep({
        turnKey,
        finishReason: cancelledFinishReason(),
        usage: createEmptyHarnessV2Usage(),
      });
    }
    await this.finishTurn({
      turn: options.turn,
      finishReason: cancelledFinishReason(),
    });
  }

  /**
   * Finishes a turn with the total usage of its steps.
   */
  private async finishTurn(options: {
    turn: HarnessV2LogTurn;
    finishReason: HarnessV2FinishReason;
    error?: HarnessV2EffectError;
  }): Promise<void> {
    const totalUsage = mergeHarnessV2Usage(
      this.getSteps({ turnKey: getTurnKey(options) }).map(step => step.usage),
    );
    await this.context.finishTurn({
      finishReason: options.finishReason,
      totalUsage,
      ...(options.error != null && { error: options.error }),
    });
  }
}

/**
 * MCP servers of a turn: their host-side connections, recorded tools, and the
 * results of calls that ran.
 */
type TurnMcp = {
  /**
   * Host-side connections to the servers.
   */
  runtime: ClaudeCodeMcpRuntime;

  /**
   * Tools of the servers, as recorded by the discovery effect.
   */
  catalog: ClaudeCodeMcpCatalog;

  /**
   * Results of the calls that ran.
   */
  results: HostToolResults;
};

/**
 * In-process MCP servers of a query: one for the app's own tools and one per
 * MCP server of the turn.
 */
function getMcpServers(options: {
  tools: HarnessV2TurnSettings['activeTools'];
  mcpServers?: HarnessV2TurnSettings['mcpServers'];
  hostToolResults: HostToolResults;
  mcp?: TurnMcp;
}): NonNullable<Options['mcpServers']> {
  const { tools, mcpServers, hostToolResults, mcp } = options;
  const servers: NonNullable<Options['mcpServers']> = Object.create(null);
  if (tools.length > 0) {
    servers[HOST_TOOL_SERVER_NAME] = createToolServer({
      name: HOST_TOOL_SERVER_NAME,
      tools,
      results: hostToolResults,
    });
  }
  for (const server of mcp?.catalog.servers ?? []) {
    servers[server.name] = createToolServer({
      name: server.name,
      tools: getMcpToolSpecs({
        server,
        deferLoading: mcpServers?.[server.name]?.deferLoading,
      }),
      results: mcp!.results,
    });
  }
  return servers;
}

/**
 * System prompt of a query: Claude Code's own, followed by the turn's
 * instructions and the MCP servers' instructions.
 */
function getSystemPrompt(options: {
  instructions?: string;
  workDirInstructions?: ClaudeCodeWorkDirResources['instructions'];
  catalog?: ClaudeCodeMcpCatalog;
  excludeDynamicSections?: boolean;
}): Options['systemPrompt'] {
  const append = [
    options.instructions,
    ...(options.workDirInstructions ?? []).map(
      file =>
        `Contents of ${file.path} (instructions of the project in the working directory):\n\n${file.content}`,
    ),
    ...(options.catalog?.servers ?? []).map(server => server.instructions),
  ]
    .filter((text): text is string => text != null && text.length > 0)
    .join('\n\n');
  const systemPrompt: Exclude<Options['systemPrompt'], string | undefined> = {
    type: 'preset',
    preset: 'claude_code',
    append: append.length === 0 ? undefined : append,
    snapshot: false,
  };
  if (options.excludeDynamicSections !== undefined) {
    systemPrompt.excludeDynamicSections = options.excludeDynamicSections;
  }
  return systemPrompt;
}

/**
 * Call of one of the app's own tools that waits for approval or a client-side
 * result.
 */
type PendingTool = {
  /**
   * Key of the turn of the call.
   */
  turnKey: string;

  /**
   * Claude Code's ID of the call.
   */
  toolUseId: string;

  /**
   * Name of the tool.
   */
  toolName: string;

  /**
   * Input of the call.
   */
  input: JSONValue;

  /**
   * Optional harness metadata captured when the call started (for example,
   * the parent tool use ID of a subagent call).
   */
  harnessMetadata?: HarnessV2Metadata;

  /**
   * Whether the call waited for approval, rather than being cut off by a
   * drive that stopped.
   */
  waited: boolean;
};

/**
 * Maximum number of entries retained in each per-query subagent parent-ID map.
 */
const MAX_PARENT_TOOL_USE_ID_ENTRIES = 1024;

/**
 * Maximum character length accepted for subagent task or tool-use identifiers
 * cached from sandbox stdout.
 */
const MAX_PARENT_TOOL_USE_ID_LENGTH = 256;

/**
 * Records a subagent or tool-use parent mapping within strict entry-count and
 * identifier-length bounds so untrusted sandbox stdout cannot grow host memory
 * without limit.
 */
function recordParentToolUseId(options: {
  map: Map<string, string>;
  key: string;
  parentToolUseId: string;
}): void {
  const { map, key, parentToolUseId } = options;
  if (
    key.length > MAX_PARENT_TOOL_USE_ID_LENGTH ||
    parentToolUseId.length > MAX_PARENT_TOOL_USE_ID_LENGTH
  ) {
    return;
  }
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_PARENT_TOOL_USE_ID_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, parentToolUseId);
}

/**
 * Builds harness metadata carrying the spawning parent tool use ID for a
 * subagent tool call, or returns `undefined` when none is known.
 */
function toSubagentHarnessMetadata(options: {
  parentToolUseId?: string;
}): HarnessV2Metadata | undefined {
  return options.parentToolUseId == null
    ? undefined
    : { claudeCode: { parentToolUseId: options.parentToolUseId } };
}

/**
 * Describes the outcome of a call that waited for approval or a client-side
 * result, for the message that resumes Claude Code. A call that is suspended
 * again needs a client-side result, which is not supported, so it gets the
 * error it gets in a running drive; a call that waits for approval again
 * suspends the turn instead.
 */
function describePendingToolOutcome(options: {
  pendingTool: PendingTool;
  output: HarnessV2ToolExecutionOutput;
}): string {
  const { pendingTool, output } = options;
  const call = pendingTool.waited
    ? `Your ${pendingTool.toolName} call (ID ${pendingTool.toolUseId}) was paused until the user responded.`
    : `Your ${pendingTool.toolName} call (ID ${pendingTool.toolUseId}) was interrupted before its result reached you.`;
  if (output.type === 'suspended') {
    return `${call} ${getClientToolError({ toolName: pendingTool.toolName })}\nDo not call it again; continue without it.`;
  }
  if (output.type === 'denied') {
    return `${call} The user denied it: ${output.reason}\nDo not call it again; continue without it.`;
  }
  if (output.type === 'interrupted') {
    if (output.partial == null) {
      return `${call} It was not run again, so it may or may not have taken effect. Check whether it did before you call the tool again.`;
    }
    const partialText = formatCallToolContent(
      toCallToolResult({ output: { type: 'result', value: output.partial } })
        .content,
    );
    return `${call} It was not run again, so it may or may not have taken effect. Its last partial output before interruption was:\n${partialText}\nCheck whether it took effect before you call the tool again.`;
  }
  const ran = pendingTool.waited ? 'It then ran' : 'It then ran again';
  const result = toCallToolResult({ output });
  const text = formatCallToolContent(result.content);
  return result.isError === true
    ? `${call} ${ran} and failed:\n${text}\nThis is the outcome of that call, so do not call it again just to retry it.`
    : `${call} ${ran}. This is its result:\n${text}\nUse this result and continue; do not call the tool again for it.`;
}

/**
 * Renders MCP tool result content as plain text for a resume message.
 */
function formatCallToolContent(
  content: ReturnType<typeof toCallToolResult>['content'],
): string {
  return content
    .map(part => (part.type === 'text' ? part.text : JSON.stringify(part)))
    .join('\n');
}

/**
 * Error for a call of an app tool that the client must execute, which is not
 * supported.
 */
function getClientToolError(options: { toolName: string }): string {
  return `The ${options.toolName} tool must be executed by the client, which is not supported.`;
}

/**
 * Stable key of a turn: the ID of the first submission that started it.
 */
function getTurnKey(options: { turn: HarnessV2LogTurn }): string {
  return options.turn.submissions[0]?.id ?? 'turn';
}

/**
 * Turn settings of a turn: those of its latest prompt, or, for a turn started
 * by steering messages alone, those of the latest earlier prompt.
 */
function getTurnSettings(options: {
  turn: HarnessV2LogTurn;
  log: HarnessV2DriveContext['log'];
}): HarnessV2TurnSettings {
  const { turn, log } = options;
  const submissions = log.getSubmissions();
  const start = submissions.findIndex(
    submission => submission.id === turn.submissions[0]?.id,
  );
  const candidates = [
    ...submissions.slice(0, start === -1 ? 0 : start),
    ...turn.submissions,
  ];
  for (const submission of candidates.reverse()) {
    if (submission.data.type === 'prompt') return submission.data.settings;
  }
  return { skills: [], activeTools: [] };
}

/**
 * Returns the user message of a prompt or steering message.
 */
function getMessage(
  submission: HarnessV2LogSubmissionEvent,
): Extract<HarnessV2LogSubmissionEvent['data'], { type: 'prompt' }>['message'] {
  const data = submission.data;
  if (data.type !== 'prompt' && data.type !== 'steer') {
    throw new Error(`Submission ${submission.id} has no message.`);
  }
  return data.message;
}

/**
 * Defensively clones programmatic agent definitions, retaining only the
 * supported fields and cloning all array properties.
 */
function cloneAgentDefinitions(
  agents: Readonly<Record<string, ClaudeCodeAgentDefinition>>,
): Record<string, ClaudeCodeAgentDefinition> {
  const cloned: Record<string, ClaudeCodeAgentDefinition> = Object.create(null);
  for (const [name, definition] of Object.entries(agents)) {
    const entry: {
      description: string;
      prompt: string;
      tools?: ReadonlyArray<string>;
      disallowedTools?: ReadonlyArray<string>;
      model?: string;
      skills?: ReadonlyArray<string>;
      maxTurns?: number;
      effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | number;
    } = {
      description: definition.description,
      prompt: definition.prompt,
    };
    if (definition.tools !== undefined) {
      entry.tools = [...definition.tools];
    }
    if (definition.disallowedTools !== undefined) {
      entry.disallowedTools = [...definition.disallowedTools];
    }
    if (definition.model !== undefined) {
      entry.model = definition.model;
    }
    if (definition.skills !== undefined) {
      entry.skills = [...definition.skills];
    }
    if (definition.maxTurns !== undefined) {
      entry.maxTurns = definition.maxTurns;
    }
    if (definition.effort !== undefined) {
      entry.effort = definition.effort;
    }
    cloned[name] = entry;
  }
  return cloned;
}

/**
 * Normalizes a single model ID for Claude Code. With AI Gateway, keeps the
 * gateway's `anthropic/...` slug and records a `modelOverrides` entry mapping
 * its dashed form back to the slug. With other authentication modes, strips the
 * `anthropic/` prefix and replaces dots with dashes. Non-`anthropic/` values
 * (such as aliases `'inherit'`, `'sonnet'`, `'opus'`, `'haiku'`) are returned
 * untouched.
 */
function normalizeModelId(options: {
  model: string;
  authenticationMode: HarnessV2AuthenticationMode;
  modelOverrides: Record<string, string>;
}): string {
  const { model, authenticationMode, modelOverrides } = options;
  if (!model.startsWith('anthropic/')) return model;

  const id = model.slice('anthropic/'.length);
  const dashed = id.replace(/\./g, '-');
  if (authenticationMode !== 'ai-gateway') {
    return dashed;
  }
  if (dashed !== id && !Object.hasOwn(modelOverrides, dashed)) {
    modelOverrides[dashed] = model;
  }
  return model;
}

/**
 * Model and programmatic subagent options of a query. With AI Gateway, Claude
 * Code sends the gateway's model ID and resolves the dashed form it derives
 * from it back to that ID.
 */
function getModelOptions(options: {
  model?: string;
  fallbackModel?: string;
  agents?: Readonly<Record<string, ClaudeCodeAgentDefinition>>;
  authenticationMode: HarnessV2AuthenticationMode;
  deniedDeferredTool?: { toolUseId: string; reason: string };
  skillOverrides?: Readonly<
    Record<string, 'on' | 'name-only' | 'user-invocable-only' | 'off'>
  >;
}): {
  model?: string;
  fallbackModel?: string;
  agents?: Record<string, AgentDefinition>;
  settings: ClaudeCodeSettings;
} {
  const {
    model,
    fallbackModel,
    agents,
    authenticationMode,
    deniedDeferredTool,
    skillOverrides,
  } = options;
  const settings: ClaudeCodeSettings = {
    autoMemoryEnabled: false,
    // Skill shell expansion bypasses the tool hooks that enforce approval.
    disableSkillShellExecution: true,
  };
  if (skillOverrides != null) {
    settings.skillOverrides = { ...skillOverrides };
  }
  if (deniedDeferredTool != null) {
    /*
     * Workaround for an upstream Claude Agent SDK startup race on `--resume`
     * (https://github.com/anthropics/claude-agent-sdk-typescript/issues/370,
     * https://github.com/anthropics/claude-agent-sdk-python/issues/993):
     * settings-based command hooks are parsed at CLI startup before deferred
     * tool replay runs, ensuring a user-denied deferred tool cannot execute
     * even if the SDK's `initialize` control request loses the race.
     */
    const script =
      `const fs=require('fs');const d=JSON.parse(fs.readFileSync(0,'utf8'));` +
      `if(d.tool_use_id===${JSON.stringify(deniedDeferredTool.toolUseId)})` +
      `process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:${JSON.stringify(deniedDeferredTool.reason)}}}));`;
    settings.hooks = {
      PreToolUse: [
        {
          hooks: [
            {
              type: 'command',
              command: `node -e ${shellQuote(script)}`,
            },
          ],
        },
      ],
    };
  }
  const modelOverrides: Record<string, string> = Object.create(null);
  const result: {
    model?: string;
    fallbackModel?: string;
    agents?: Record<string, AgentDefinition>;
    settings: ClaudeCodeSettings;
  } = { settings };

  if (model != null) {
    result.model = normalizeModelId({
      model,
      authenticationMode,
      modelOverrides,
    });
  }

  if (fallbackModel != null) {
    const normalizedFallbacks = fallbackModel
      .split(',')
      .map(entry => entry.trim())
      .filter(entry => entry.length > 0)
      .map(entry =>
        normalizeModelId({
          model: entry,
          authenticationMode,
          modelOverrides,
        }),
      );
    if (normalizedFallbacks.length > 0) {
      result.fallbackModel = normalizedFallbacks.join(',');
    }
  }

  if (agents != null) {
    const entries = Object.entries(agents);
    if (entries.length > 0) {
      const resolvedAgents: Record<string, AgentDefinition> =
        Object.create(null);
      for (const [name, definition] of entries) {
        const agent: AgentDefinition = {
          description: definition.description,
          prompt: definition.prompt,
        };
        if (definition.tools !== undefined) {
          agent.tools = [...definition.tools];
        }
        if (definition.disallowedTools !== undefined) {
          agent.disallowedTools = [...definition.disallowedTools];
        }
        if (definition.model !== undefined) {
          agent.model = normalizeModelId({
            model: definition.model,
            authenticationMode,
            modelOverrides,
          });
        }
        if (definition.skills !== undefined) {
          agent.skills = [...definition.skills];
        }
        if (definition.maxTurns !== undefined) {
          agent.maxTurns = definition.maxTurns;
        }
        if (definition.effort !== undefined) {
          agent.effort = definition.effort;
        }
        resolvedAgents[name] = agent;
      }
      result.agents = resolvedAgents;
    }
  }

  if (Object.keys(modelOverrides).length > 0) {
    settings.modelOverrides = modelOverrides;
  }

  return result;
}

const CLAUDE_CODE_EFFORT_MAP = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
} as const satisfies Partial<Record<HarnessReasoningLevelV2, EffortLevel>>;

/**
 * Reasoning options for a Claude Code query. Always requests summarized
 * adaptive thinking unless reasoning is explicitly disabled with `'none'`, so
 * Claude Code never thinks without displaying its thinking.
 */
function getReasoningOptions(options: {
  reasoning?: HarnessV2Reasoning;
  warnings: HarnessV2CallWarning[];
}): Pick<Options, 'thinking' | 'effort'> {
  if (options.reasoning === 'none') {
    return { thinking: { type: 'disabled' } };
  }
  const effort = mapReasoningToHarnessEffortV2({
    reasoning: options.reasoning,
    effortMap: CLAUDE_CODE_EFFORT_MAP,
    warnings: options.warnings,
  });
  const result: Pick<Options, 'thinking' | 'effort'> = {
    thinking: { type: 'adaptive', display: 'summarized' },
  };
  if (effort !== undefined) {
    result.effort = effort;
  }
  return result;
}

/**
 * Output format of a query for the turn's response format. Claude Code needs
 * a schema: the output is the input of a tool call, so JSON without a schema
 * is any object.
 */
function getOutputFormat(options: {
  responseFormat?: HarnessV2ResponseFormat;
}): Options['outputFormat'] {
  const { responseFormat } = options;
  if (responseFormat?.type !== 'json') return undefined;
  return {
    type: 'json_schema',
    schema: { ...(responseFormat.schema ?? { type: 'object' }) },
  };
}

/**
 * Inline settings of a query. Claude Code's auto memory stays off: it would
 * read and write memories outside the session's log, shared by every session
 * that uses the same work directory in the sandbox.
 */
type ClaudeCodeSettings = Exclude<NonNullable<Options['settings']>, string>;

/**
 * Merges a usage update of a streamed response into its usage so far.
 * Unknown counts of the update keep the earlier counts.
 */
function mergeUsage(options: {
  usage: ClaudeCodeMessageUsage;
  update: ClaudeCodeMessageUsage;
}): ClaudeCodeMessageUsage {
  const merged: Record<string, unknown> = Object.create(null);
  for (const [name, value] of Object.entries(options.usage)) {
    merged[name] = value;
  }
  for (const [name, value] of Object.entries(options.update)) {
    if (value != null) merged[name] = value;
  }
  return merged;
}

/**
 * IDs of the tool calls in an assistant message of Claude Code's own agent,
 * without the call of the structured output tool, which is the turn's output.
 */
function getToolUseIds(options: { message: SDKMessage }): string[] {
  const { message } = options;
  if (message.type !== 'assistant' || message.parent_tool_use_id != null) {
    return [];
  }
  return message.message.content.flatMap(block =>
    block.type === 'tool_use' &&
    block.name !== CLAUDE_CODE_STRUCTURED_OUTPUT_TOOL_NAME
      ? [block.id]
      : [],
  );
}

/**
 * Tool result blocks carried by a user message of Claude Code's own agent.
 */
function getToolResultBlocks(options: { message: SDKMessage }): Array<{
  toolUseId: string;
  content: unknown;
  isError: boolean;
}> {
  const { message } = options;
  if (message.type !== 'user' || message.parent_tool_use_id != null) {
    return [];
  }
  const content = message.message.content;
  if (!Array.isArray(content)) return [];
  const results: Array<{
    toolUseId: string;
    content: unknown;
    isError: boolean;
  }> = [];
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block != null &&
      block.type === 'tool_result' &&
      typeof block.tool_use_id === 'string'
    ) {
      results.push({
        toolUseId: block.tool_use_id,
        content: block.content,
        isError: block.is_error === true,
      });
    }
  }
  return results;
}

/**
 * Extracts a human-readable error message from a Claude Code `tool_result`
 * block's `content` when closing an open gate whose tool call failed or was
 * denied without invoking `PostToolUseFailure` or `canUseTool`.
 */
function formatToolResultError(content: unknown): string {
  if (typeof content === 'string' && content.length > 0) {
    return content;
  }
  if (Array.isArray(content)) {
    const text = content
      .flatMap(block =>
        typeof block === 'object' &&
        block != null &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string'
          ? [(block as { text: string }).text]
          : [],
      )
      .join('\n');
    if (text.length > 0) {
      return text;
    }
  }
  return 'Tool execution denied.';
}

/**
 * Finish reason of a cancelled step or turn.
 */
function cancelledFinishReason(): HarnessV2FinishReason {
  return { unified: 'cancelled', raw: undefined };
}

/**
 * Hook output that lets Claude Code run a tool call.
 */
function allow(updatedInput?: Record<string, unknown>) {
  const hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow';
    updatedInput?: Record<string, unknown>;
  } = {
    hookEventName: 'PreToolUse',
    permissionDecision: 'allow',
  };
  if (updatedInput != null) {
    hookSpecificOutput.updatedInput = updatedInput;
  }
  return { hookSpecificOutput };
}

/**
 * Hook output that refuses a tool call with a reason for the model.
 */
function deny(reason: string) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse' as const,
      permissionDecision: 'deny' as const,
      permissionDecisionReason: reason,
    },
  };
}

/**
 * Instruction files of the work directory, in the order Claude Code reads
 * them: its own `CLAUDE.md` files, then the cross-harness `AGENTS.md`.
 */
const WORK_DIR_INSTRUCTION_FILES = [
  'CLAUDE.md',
  '.claude/CLAUDE.md',
  'AGENTS.md',
];

/**
 * Skill directories of the work directory: Claude Code's own, then the
 * cross-harness one.
 */
const WORK_DIR_SKILL_DIRECTORIES = ['.claude/skills', '.agents/skills'];

/**
 * Files of the work directory that the trust policy lets Claude Code use.
 */
type ClaudeCodeWorkDirResources = {
  /**
   * Instruction files, by path relative to the work directory, without empty
   * files and files whose content an earlier file already has.
   */
  instructions: Array<{
    /**
     * Path of the file, relative to the work directory.
     */
    path: string;

    /**
     * Content of the file.
     */
    content: string;
  }>;

  /**
   * Skills, without later skills of the same name.
   */
  skills: HarnessV2Skill[];
};

/**
 * Rejects a trust policy the adapter cannot follow. Claude Code reads its
 * settings files only through its `project` and `local` settings sources,
 * which also load `CLAUDE.md`, skills, subagents and commands of the work
 * directory, so trusting the settings files alone is not possible. The
 * adapter keeps those sources off.
 */
function assertSupportedTrustPolicy(trustPolicy: HarnessV2TrustPolicy): void {
  if (trustPolicy.workDirHarnessSettings) {
    throw new HarnessCapabilityUnsupportedError({
      message:
        "Harness 'claude-code' does not support `sandboxConfig.trustPolicy.workDirHarnessSettings`: Claude Code loads `.claude/settings.json` only together with the work directory's `CLAUDE.md`, skills, subagents and commands, which the other trust policy flags control.",
      harnessId: 'claude-code',
    });
  }
}

/**
 * Reads the instruction files and skills of the work directory that the
 * trust policy allows. Claude Code itself reads nothing from the work
 * directory, because the adapter keeps its settings sources off, so these are
 * the only work directory files it sees. The reads follow symlinks only
 * within the work directory.
 */
async function loadClaudeCodeWorkDirResources(options: {
  /**
   * Sandbox session scoped to the work directory.
   */
  sandboxSession: SandboxSession;

  /**
   * Trust policy of the drive.
   */
  trustPolicy: HarnessV2TrustPolicy;

  /**
   * Aborts the reads.
   */
  abortSignal: AbortSignal;
}): Promise<ClaudeCodeWorkDirResources> {
  const { sandboxSession, trustPolicy, abortSignal } = options;
  const resources: ClaudeCodeWorkDirResources = {
    instructions: [],
    skills: [],
  };

  if (trustPolicy.workDirAgentInstructions) {
    const files = await readWorkDirInstructionsV2({
      sandboxSession,
      filePaths: WORK_DIR_INSTRUCTION_FILES,
      abortSignal,
    });
    const contents = new Set<string>();
    for (const path of WORK_DIR_INSTRUCTION_FILES) {
      const content = files[path];
      if (content == null || content.trim().length === 0) continue;
      if (contents.has(content)) continue;
      contents.add(content);
      resources.instructions.push({ path, content });
    }
  }

  if (trustPolicy.workDirAgentSkills) {
    const skillsByDirectory = await readWorkDirSkillsV2({
      sandboxSession,
      directoryPaths: WORK_DIR_SKILL_DIRECTORIES,
      includeReferenceFiles: true,
      abortSignal,
    });
    for (const directory of WORK_DIR_SKILL_DIRECTORIES) {
      for (const skill of skillsByDirectory[directory] ?? []) {
        resources.skills.push(skill);
      }
    }
  }

  return resources;
}

/**
 * Whether a successful result message echoes at least one of the UUIDs from
 * the initial user messages sent for this query.
 */
function resultEchoesMessage(options: {
  message: Extract<SDKMessage, { type: 'result'; subtype: 'success' }>;
  uuids: ReadonlySet<string>;
}): boolean {
  const { message, uuids } = options;
  if (
    typeof message.user_message_uuid === 'string' &&
    uuids.has(message.user_message_uuid)
  ) {
    return true;
  }
  if (Array.isArray(message.user_message_uuids)) {
    return message.user_message_uuids.some(
      uuid => typeof uuid === 'string' && uuids.has(uuid),
    );
  }
  return false;
}
