import {
  createEmptyHarnessV2Usage,
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  HarnessCapabilityUnsupportedError,
  mergeHarnessV2Usage,
  type HarnessV2CallWarning,
  type HarnessV2DriveContext,
  type HarnessV2EffectError,
  type HarnessV2FinishReason,
  type HarnessV2LogSubmissionEvent,
  type HarnessV2LogTurn,
  type HarnessV2QuestionsToolInput,
  type HarnessV2QuestionsToolOutput,
  type HarnessV2Reasoning,
  type HarnessV2ResponseFormat,
  type HarnessV2Skill,
  type HarnessV2StreamPart,
  type HarnessV2ToolExecutionOutput,
  type HarnessV2ToolSpec,
  type HarnessV2ToolGateOutput,
  type HarnessV2TrustPolicy,
  type HarnessV2TurnSettings,
  type HarnessV2Usage,
} from '@ai-sdk/harness';
import type { JSONSchema7, JSONValue } from '@ai-sdk/provider';
import {
  harnessSessionDataDirectoryPathV2,
  isCustomReasoningV2,
  mapReasoningToHarnessEffortV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
  resolveSandboxHomeDir,
  stopPreviousBridge,
  type HarnessReasoningLevelV2,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import {
  CodexAppServer,
  type CodexAppServerNotification,
  type CodexAppServerRequest,
} from './codex-app-server';
import { prepareCodexSandboxAuth, type CodexModelProvider } from './codex-auth';
import {
  BACKGROUND_WORK_TOOL_OUTPUT_NAME,
  BACKGROUND_WORK_WAKE_UP_MESSAGE,
  formatBackgroundWorkFollowUp,
  type CompletedBackgroundWork,
  type PendingBackgroundCommand,
} from './codex-background-work';
import { getCodexExecutablePath } from './codex-binary';
import {
  APP_SERVER_TYPE,
  getAppServerCommand,
  getCodexCommand,
} from './codex-command';
import {
  createCodexDynamicTools,
  getCodexDynamicToolKey,
  toCodexToolResponse,
  toCodexToolText,
  type CodexDynamicTool,
} from './codex-host-tools';
import { toCodexInput, toCodexText, type CodexUserInput } from './codex-input';
import {
  codexApprovalRequestSchema,
  codexItemNotificationSchema,
  codexModelListResponseSchema,
  codexReasoningDeltaSchema,
  codexRequestUserInputSchema,
  codexTextDeltaSchema,
  codexThreadResponseSchema,
  codexTokenUsageNotificationSchema,
  codexToolCallSchema,
  codexTurnNotificationSchema,
  codexTurnResponseSchema,
  type CodexItem,
} from './codex-protocol';
import {
  CODEX_NATIVE_QUESTION_TOOL_NAME,
  toCodexUserInputResponse,
  toHarnessQuestionsInput,
  type CodexUserInputResponse,
} from './codex-question-tool';
import {
  hydrateCodexSandboxSkills,
  resetCodexHome,
  type CodexHome,
} from './codex-skills';
import {
  createCodexMcpRuntime,
  getMcpToolSpecs,
  parseMcpToolName,
  type CodexMcpCatalog,
  type CodexMcpRuntime,
} from './codex-mcp';
import { CodexStreamParts } from './codex-stream-parts';
import {
  toHarnessFinishReason,
  toHarnessUsage,
  type CodexTokenUsage,
} from './codex-usage';
import { VERSION } from './version';

/**
 * Instruction files of the work directory, in the order Codex picks them:
 * `AGENTS.override.md` replaces `AGENTS.md`.
 */
const WORK_DIR_INSTRUCTION_FILES = ['AGENTS.override.md', 'AGENTS.md'];

/**
 * Skill directories of the work directory: the cross-harness one, then
 * Codex's own.
 */
const WORK_DIR_SKILL_DIRECTORIES = ['.agents/skills', '.codex/skills'];

/**
 * Files of the work directory that the trust policy lets Codex use.
 */
type CodexWorkDirResources = {
  /**
   * Instruction file, unless the work directory has none or the trust policy
   * does not allow it.
   */
  instructions?: {
    /**
     * Path of the file, relative to the work directory.
     */
    path: string;

    /**
     * Content of the file.
     */
    content: string;
  };

  /**
   * Skills, without later skills of the same name.
   */
  skills: HarnessV2Skill[];
};

/**
 * Type of the adapter log event that records the session's Codex thread.
 */
const THREAD_EVENT_TYPE = 'harness:codex-thread';

/**
 * Type of the adapter log event that records instructions that a turn added
 * to the history of the thread.
 */
const INSTRUCTIONS_EVENT_TYPE = 'harness:codex-instructions';

/**
 * Type of the adapter log event that records the Codex turn of a turn.
 */
const TURN_EVENT_TYPE = 'harness:codex-turn';

/**
 * Type of the adapter log event that records a finished step.
 */
const STEP_EVENT_TYPE = 'harness:codex-step';

/**
 * Type of the adapter log event that records a tool call before it runs.
 */
const TOOL_CALL_EVENT_TYPE = 'harness:codex-tool-call';

/**
 * Type of the adapter log event that records a tool call that waits for
 * approval.
 */
const PENDING_TOOL_EVENT_TYPE = 'harness:codex-pending-tool';

/**
 * Type of the adapter log event that records that the outcome of a tool call
 * reached Codex.
 */
const TOOL_DONE_EVENT_TYPE = 'harness:codex-tool-done';

/**
 * Denial of a built-in tool call that needs approval while another built-in
 * tool call of its step waits for approval: a drive can only pass the outcome
 * of one waiting built-in tool call on to Codex.
 */
const PARALLEL_APPROVAL_REASON =
  'This tool call requires user approval and cannot wait alongside another tool call that waits for approval. Retry this tool call on its own in the next step.';

/**
 * Reason of a decline for an approved built-in tool call that comes after a
 * call of its step that waits for approval: Codex runs the calls of a step
 * in order, so it would not run before the waiting call is answered.
 */
const BLOCKED_REASON =
  'Another tool call of this step waits for approval, so this tool call cannot run now. Repeat it exactly in the next step.';

/**
 * Denial of a tool call that Codex makes after the user cancelled the turn,
 * before it stopped: the call must not run.
 */
const CANCELLED_REASON = 'The user cancelled the turn.';

/**
 * Model of turns without a `model` setting. Not the latest Codex model:
 * GPT-5.6 models do not expose their code-mode tools through a custom model
 * provider (https://github.com/openai/codex/issues/31894).
 */
const DEFAULT_MODEL = 'gpt-5.5';

/**
 * How long to wait after the last known running tool call suspends for
 * approval before stopping Codex. Codex streams tool calls as the model emits
 * them and withholds `thread/tokenUsage/updated` until all in-flight tool
 * calls finish, so waiting briefly lets trailing parallel tool calls from the
 * same model response arrive before closing the app-server.
 */
const DEFAULT_SUSPEND_SETTLE_MS = 1_500;

/**
 * Maximum time to wait while Codex is idle without any background terminal or
 * sub-agent completing before ending the host turn.
 */
const DEFAULT_BACKGROUND_IDLE_TIMEOUT_MS = 30 * 60 * 1_000;

/**
 * Maximum cumulative time to wait for background terminals or sub-agents after
 * the initial Codex turn completed before ending the host turn.
 */
const DEFAULT_BACKGROUND_MAX_WAIT_MS = 2 * 60 * 60 * 1_000;

/**
 * Message that continues a turn that a stopped or crashed drive left behind.
 */
const CONTINUE_MESSAGE =
  'Your previous run of this task was interrupted. Continue where you stopped.';

/**
 * Introduction of instructions that replace those of the thread.
 */
const INSTRUCTIONS_CHANGE =
  'The instructions changed. Follow these instead of the earlier instructions:';

/**
 * Instruction that keeps Codex working until it addressed the whole request,
 * instead of ending its turn with a progress update.
 */
const FINAL_MESSAGE_INSTRUCTION =
  'Only respond with your `final` message once you have fully addressed the user request.';

/**
 * Value of the `User-Agent` and `x-client-app` headers of model requests.
 */
const CLIENT_APP = `ai-sdk-harness-codex/${VERSION}`;

/**
 * Reasoning levels that Codex passes on to the model as its reasoning effort.
 */
const CODEX_REASONING_LEVELS: ReadonlyArray<HarnessReasoningLevelV2 | 'none'> =
  ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Item types that belong to a model response.
 */
const MODEL_ITEM_TYPES = new Set<CodexItem['type']>([
  'agentMessage',
  'reasoning',
]);

/**
 * Collab agent tools that start or resume work on `receiverThreadIds`.
 */
const SUB_AGENT_START_TOOLS = new Set([
  'spawnAgent',
  'sendInput',
  'followupTask',
  'resumeAgent',
]);

const SUB_AGENT_LIFECYCLE_NOTIFICATIONS = new Set([
  'turn/started',
  'turn/completed',
  'item/started',
  'item/completed',
  'thread/tokenUsage/updated',
]);

const SUB_AGENT_TEXT_DELTA_NOTIFICATIONS = new Set([
  'item/agentMessage/delta',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/textDelta',
]);

/**
 * Item types of tool calls that the model makes.
 */
const TOOL_ITEM_TYPES = new Set<CodexItem['type']>([
  'commandExecution',
  'fileChange',
  'dynamicToolCall',
  'webSearch',
  'mcpToolCall',
]);

/**
 * Call of a built-in tool of Codex.
 */
type BuiltinCall = {
  /**
   * Name of the built-in tool.
   */
  toolName: 'shell' | 'apply_patch';

  /**
   * Input of the call.
   */
  input: JSONValue;
};

/**
 * Gate of a built-in tool call that may run.
 */
type ApprovedGate = Extract<
  HarnessV2ToolGateOutput,
  {
    /**
     * Outcome of a gate that lets the call run.
     */
    type: 'approved';
  }
>;

/**
 * Dynamic host or MCP tool call emitted from `item/started`, held until
 * `item/tool/call` executes it or `item/completed` closes it.
 */
type DynamicCall = {
  /**
   * Host or MCP tool name emitted in the `tool-call` stream part.
   */
  readonly toolName: string;

  /**
   * Normalized input emitted in the `tool-call` stream part.
   */
  readonly input: JSONValue;
};

/**
 * Built-in tool call that Codex runs after its gate approved it.
 */
type GatedCall = {
  /**
   * ID of the approved call.
   */
  toolCallId: string;

  /**
   * Gate of the call, which reports its outcome.
   */
  gate: ApprovedGate;
};

/**
 * Built-in tool call that the user approved while Codex was stopped, which
 * runs once the model repeats it.
 */
type Rerun = BuiltinCall & {
  /**
   * Key of the turn of the call.
   */
  turnKey: string;

  /**
   * ID of the approved call.
   */
  toolCallId: string;

  /**
   * Gate of the approved call.
   */
  gate: ApprovedGate;
};

/**
 * Step of a turn: one Codex model call plus the tool calls it made.
 */
type Step = {
  /**
   * Usage of the model call, once Codex reported it, which also marks the end
   * of the model response.
   */
  usage?: CodexTokenUsage;

  /**
   * Items of the step.
   */
  itemIds: Set<string>;

  /**
   * Tool call items that the model call started.
   */
  toolItemIds: Set<string>;

  /**
   * Tool call items that did not complete yet.
   */
  runningToolItemIds: Set<string>;
};

/**
 * How a Codex turn ended.
 */
type TurnOutcome =
  | {
      /**
       * Codex completed the turn, or the drive stopped.
       */
      type: 'finished';
    }
  | {
      /**
       * The connection to Codex failed.
       */
      type: 'error';

      /**
       * Failure of the connection.
       */
      error: unknown;
    };

/**
 * Codex turn that the drive runs.
 */
type ActiveTurn = {
  /**
   * Turn of the session that the Codex turn runs.
   */
  turn: HarnessV2LogTurn;

  /**
   * Stable key of the turn.
   */
  turnKey: string;

  /**
   * ID of the Codex thread.
   */
  threadId: string;

  /**
   * ID of the currently running Codex turn, once known, or `undefined` while
   * Codex is idle waiting for background terminals or sub-agents.
   */
  codexTurnId?: string;

  /**
   * All Codex turn IDs started during this host turn, used to match late
   * background-work completions emitted against earlier Codex turns.
   */
  codexTurnIds: Set<string>;

  /**
   * Cached `turn/start` parameters reused for follow-up Codex turns within the
   * same host turn.
   */
  turnStartParams: {
    /**
     * Model identifier passed to `turn/start`.
     */
    model: string;

    /**
     * Reasoning effort passed to `turn/start`, if configured.
     */
    effort?: string;

    /**
     * Strict JSON output schema passed to `turn/start`, if configured.
     */
    outputSchema?: JSONSchema7;
  };

  /**
   * Background commands started in this host turn whose `item/completed` has
   * not arrived yet.
   */
  pendingCommands: Map<string, PendingBackgroundCommand>;

  /**
   * Spawned sub-agent thread IDs whose terminal completion has not arrived yet.
   */
  pendingSubAgents: Set<string>;

  /**
   * All sub-agent thread IDs observed during this host turn, retained after
   * completion so trailing notifications from those threads are still forwarded.
   */
  knownSubAgentThreads: Set<string>;

  /**
   * Background completions waiting to be sent to Codex in the next follow-up
   * `turn/start`.
   */
  completedBackgroundWork: CompletedBackgroundWork[];

  /**
   * Pending timer that coalesces concurrent background completions into a
   * single follow-up `turn/start`.
   */
  followUpTimer?: ReturnType<typeof setTimeout>;

  /**
   * Whether the host turn is idle between Codex turns waiting for background
   * terminals or sub-agents to finish.
   */
  idleWaitingForBackground: boolean;

  /**
   * Timestamp when the host turn first entered idle wait for background work.
   */
  backgroundWaitStartedAt?: number;

  /**
   * Pending timer capping idle wait for background work.
   */
  backgroundWaitTimer?: ReturnType<typeof setTimeout>;

  /**
   * Translator of the turn's items into stream parts.
   */
  parts: CodexStreamParts;

  /**
   * Names of the app's tools, by their dynamic tool names.
   */
  toolNames: ReadonlyMap<string, string>;

  /**
   * Names of the app's tools that the turn allows.
   */
  activeToolNames: ReadonlySet<string>;

  /**
   * Tool call items that wait for approval, which Codex keeps waiting for.
   */
  suspendedItemIds: Set<string>;

  /**
   * Built-in tool calls of the started command and file change items, by
   * item ID.
   */
  builtinCalls: Map<string, BuiltinCall>;

  /**
   * Dynamic tool calls emitted from `item/started`, by item ID. Set to `null`
   * once consumed by `item/tool/call` or closed by `item/completed`, so an ID
   * cannot be reused within the turn.
   */
  dynamicCalls: Map<string, DynamicCall | null>;

  /**
   * Gates of the built-in tool calls that run, by item ID.
   */
  gates: Map<string, GatedCall>;

  /**
   * Whether a built-in tool call of the turn waits for approval.
   */
  builtinSuspended: boolean;

  /**
   * Whether Codex took a steering message that did not reach the model yet.
   */
  steered: boolean;

  /**
   * Step that is open.
   */
  step?: Step;

  /**
   * Pending timer waiting for trailing parallel tool calls before suspending.
   */
  suspendTimer?: ReturnType<typeof setTimeout>;

  /**
   * Ends the turn's wait.
   */
  settle: (outcome: TurnOutcome) => void;
};

/**
 * Options for constructing a `CodexDrive`.
 */
export type CodexDriveOptions = {
  /**
   * Context of the drive.
   */
  context: HarnessV2DriveContext;

  /**
   * ID of the session the drive runs.
   */
  sessionId: string;

  /**
   * How long to wait for trailing parallel tool calls before closing Codex on
   * approval suspension.
   */
  suspendSettleMs?: number;

  /**
   * Additional configuration passed through to Codex.
   */
  codexConfig?: Readonly<Record<string, unknown>>;

  /**
   * Whether Codex may use live web search.
   */
  webSearch?: boolean;

  /**
   * Whether Codex may use `unified_exec` background terminals.
   */
  backgroundTerminals?: boolean;

  /**
   * Whether Codex may spawn `multi_agent` sub-agents.
   */
  subAgents?: boolean;

  /**
   * Whether sub-agent text and reasoning delta notifications are forwarded as
   * `raw` stream parts when `subAgents` is enabled.
   */
  forwardSubagentText?: boolean;

  /**
   * Override for the idle wait timeout while waiting on background work.
   */
  backgroundIdleTimeoutMs?: number;

  /**
   * Override for the maximum cumulative wait time for background work.
   */
  backgroundMaxWaitMs?: number;
};

/**
 * Drives one Codex session. Codex runs its own agent loop in the sandbox as
 * an app-server process that the drive talks to over its stdio, so its model
 * calls and built-in tools happen inside its process: the drive streams its
 * output through `unsafeEmit()`, gates its built-in tools, runs the app's own
 * tools, and records turns and steps. Codex's own thread history stays in the
 * sandbox and is resumed by thread ID.
 */
export class CodexDrive {
  private readonly context: HarnessV2DriveContext;

  private readonly sessionId: string;

  private readonly suspendSettleMs: number;

  private readonly codexConfig: Readonly<Record<string, unknown>> | undefined;

  private readonly webSearch: boolean;

  private readonly backgroundTerminals: boolean;

  private readonly subAgents: boolean;

  private readonly forwardSubagentText: boolean;

  private readonly backgroundIdleTimeoutMs: number;

  private readonly backgroundMaxWaitMs: number;

  private halted = false;

  private cancelled = false;

  /**
   * Whether a call waits for approval, so the turn stays unfinished until a
   * later drive.
   */
  private suspended = false;

  private server: CodexAppServer | undefined;

  /**
   * Reasoning effort that the app-server keeps for the thread: Codex keeps
   * the effort of a turn for later turns that set none.
   */
  private effort: string | undefined;

  /**
   * Codex home directory of the session, once the app-server started.
   */
  private codexHome: CodexHome | undefined;
  private codexHomeJustReset = false;

  private loadedThread: CodexThread | undefined;

  /**
   * Files of the work directory that the trust policy allows, read once per
   * drive.
   */
  private workDirResources: Promise<CodexWorkDirResources> | undefined;

  private active: ActiveTurn | undefined;

  /**
   * MCP servers of the turn that runs, connected from the host.
   */
  private mcp: TurnMcp | undefined;

  /**
   * Notifications in processing, in the order the app-server sent them.
   */
  private notifications: Promise<void> = Promise.resolve();

  /**
   * Built-in tool calls in gating, one at a time, so that only one of them
   * can wait for approval.
   */
  private gating: Promise<unknown> = Promise.resolve();

  /**
   * Approved built-in tool calls that run once the model repeats them.
   */
  private reruns: Rerun[] = [];

  private readonly given = new Set<string>();

  /**
   * Creates the drive of one `drive()` call.
   */
  constructor(options: CodexDriveOptions) {
    this.context = options.context;
    this.sessionId = options.sessionId;
    this.suspendSettleMs = options.suspendSettleMs ?? DEFAULT_SUSPEND_SETTLE_MS;
    this.codexConfig =
      options.codexConfig != null ? { ...options.codexConfig } : undefined;
    this.webSearch = options.webSearch === true;
    this.backgroundTerminals = options.backgroundTerminals === true;
    this.subAgents = options.subAgents === true;
    this.forwardSubagentText = options.forwardSubagentText === true;
    this.backgroundIdleTimeoutMs =
      options.backgroundIdleTimeoutMs ?? DEFAULT_BACKGROUND_IDLE_TIMEOUT_MS;
    this.backgroundMaxWaitMs =
      options.backgroundMaxWaitMs ?? DEFAULT_BACKGROUND_MAX_WAIT_MS;
  }

  /**
   * Runs the session's unfinished turn, if any, and then the turns of the
   * waiting prompts, until none is left or the drive yields or stops.
   */
  async run(): Promise<void> {
    const { context } = this;
    assertSupportedTrustPolicy(context.trustPolicy);
    this.assertSupportedUngatedFeatures();
    if (context.stopAbortSignal.aborted) return;

    const unsubscribe = context.log.onAppend(() => this.onLogAppend());
    const halt = () => this.halt();
    context.stopAbortSignal.addEventListener('abort', halt, { once: true });
    context.yieldAbortSignal.addEventListener('abort', halt, { once: true });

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
      context.yieldAbortSignal.removeEventListener('abort', halt);
      await this.closeServer();
      await this.closeUnusedReruns({ markDone: !this.suspended });
      await this.closeMcp();
    }
  }

  /**
   * Stops all work: the drive must stop or yield, so the running turn stays
   * unfinished and a later drive resumes it.
   */
  private halt(): void {
    this.halted = true;
    this.active?.settle({ type: 'finished' });
    void this.closeServer();
  }

  /**
   * Ends the app-server process of the drive.
   */
  private async closeServer(): Promise<void> {
    const { server } = this;
    this.server = undefined;
    this.loadedThread = undefined;
    this.effort = undefined;
    await server?.close();
  }

  /**
   * Closes any approved rerun gates that Codex never repeated before the turn
   * or drive ended, so no open built-in tool effect attempt is leaked in the
   * log.
   */
  private async closeUnusedReruns(options?: {
    turnKey?: string;
    markDone?: boolean;
  }): Promise<void> {
    const remaining: Rerun[] = [];
    const toClose: Rerun[] = [];
    for (const rerun of this.reruns) {
      if (options?.turnKey == null || rerun.turnKey === options.turnKey) {
        toClose.push(rerun);
      } else {
        remaining.push(rerun);
      }
    }
    this.reruns = remaining;
    for (const rerun of toClose) {
      await rerun.gate.error({
        message:
          'The approved tool call was not repeated before the drive ended.',
      });
      if (options?.markDone ?? true) {
        await this.recordToolDone({ toolCallId: rerun.toolCallId });
      }
    }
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
      name: 'codex.turn',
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
    await this.runTurn({
      turn,
      input: toCodexInput({
        messages: submissions.map(submission => getMessage(submission)),
      }),
    });
  }

  /**
   * Continues an unfinished turn that a stopped or crashed drive left behind.
   * A turn that never reached Codex is sent again; otherwise Codex continues
   * its thread with a message to continue the interrupted run.
   */
  private async continueTurn(options: {
    turn: HarnessV2LogTurn;
  }): Promise<void> {
    const { turn } = options;
    for (const submission of turn.submissions) this.given.add(submission.id);

    if (this.hasPendingCancel()) {
      this.cancelled = true;
      await this.finishCancelledTurn({ turn });
      return;
    }

    if (!this.hasCodexTurn({ turn })) {
      await this.runTurn({
        turn,
        input: toCodexInput({
          messages: turn.submissions.map(submission => getMessage(submission)),
        }),
      });
      return;
    }

    const turnKey = getTurnKey({ turn });
    await this.prepareMcp({
      turnKey,
      settings: getTurnSettings({ turn, log: this.context.log }),
    });
    if (this.halted) return;
    const pendingTools = this.getPendingTools({ turnKey });
    const isWaitedGatedBuiltin = (tool: PendingTool) =>
      tool.builtin &&
      tool.toolName !== HARNESS_V2_QUESTIONS_TOOL_NAME &&
      tool.waited;
    const outcomes = new Map<string, string>();
    for (const pendingTool of [
      ...pendingTools.filter(tool => !isWaitedGatedBuiltin(tool)),
      ...pendingTools.filter(tool => isWaitedGatedBuiltin(tool)),
    ]) {
      if (this.cancelled) {
        await this.finishCancelledTurn({ turn });
        return;
      }
      const outcome = await this.resolvePendingTool({ turnKey, pendingTool });
      if (outcome == null) return;
      outcomes.set(pendingTool.toolCallId, outcome);
    }
    const pendingSteers = this.context.log
      .getUndeliveredSubmissions()
      .filter(
        submission =>
          submission.data.type === 'steer' && !this.given.has(submission.id),
      );
    await this.runTurn({
      turn,
      input: [
        toCodexText(
          outcomes.size === 0
            ? CONTINUE_MESSAGE
            : pendingTools
                .map(tool => outcomes.get(tool.toolCallId))
                .join('\n\n'),
        ),
        ...(pendingSteers.length > 0
          ? toCodexInput({
              messages: pendingSteers.map(submission => getMessage(submission)),
            })
          : []),
      ],
      onStart: async () => {
        for (const pendingTool of pendingTools) {
          if (
            this.reruns.some(
              rerun => rerun.toolCallId === pendingTool.toolCallId,
            )
          ) {
            continue;
          }
          await this.recordToolDone({ toolCallId: pendingTool.toolCallId });
        }
        if (pendingSteers.length > 0) {
          const submissionIds = pendingSteers.map(submission => submission.id);
          for (const id of submissionIds) this.given.add(id);
          await this.context.effect({
            key: `steer:${submissionIds.at(-1)}`,
            name: 'codex.steer',
            replay: 'safe',
            input: { submissionIds },
            deliveredSubmissionIds: submissionIds,
            fn: async () => ({ submissionIds }),
          });
        }
      },
    });
  }

  /**
   * Resolves the outcome of a tool call whose outcome did not reach Codex,
   * and describes it for the message that continues the Codex turn. An
   * approved built-in tool call runs once the model repeats it. Returns
   * nothing, and suspends the drive, while the call still waits for approval.
   */
  private async resolvePendingTool(options: {
    turnKey: string;
    pendingTool: PendingTool;
  }): Promise<string | undefined> {
    const { turnKey, pendingTool } = options;
    const { toolCallId, toolName, input } = pendingTool;
    const mcpTool = parseMcpToolName({ toolName, catalog: this.mcp?.catalog });
    if (!pendingTool.builtin && mcpTool != null && this.mcp != null) {
      const output = await this.callMcpTool({
        runtime: this.mcp.runtime,
        toolCallId,
        toolName,
        input,
        mcpTool,
      });
      return describePendingToolOutcome({ pendingTool, output });
    }
    if (!pendingTool.builtin) {
      const output = await this.context.executeHostTool({
        toolCallId,
        toolName,
        input,
      });
      if (output.type === 'suspended') {
        this.suspended = true;
        return undefined;
      }
      return describePendingToolOutcome({ pendingTool, output });
    }
    if (pendingTool.toolName === HARNESS_V2_QUESTIONS_TOOL_NAME) {
      const output = await this.context.executeBuiltinTool({
        toolCallId,
        toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
        input,
      });
      if (output.type === 'suspended') {
        this.suspended = true;
        return undefined;
      }
      return describePendingQuestionOutcome({ pendingTool, output });
    }
    const gate = await this.context.gateBuiltinTool({
      toolCallId,
      toolName,
      input,
    });
    if (gate.type === 'suspended') {
      this.suspended = true;
      return undefined;
    }
    if (gate.type === 'approved') {
      this.reruns.push({
        turnKey,
        toolCallId,
        toolName: toolName as BuiltinCall['toolName'],
        input,
        gate,
      });
    }
    return describePendingBuiltinOutcome({ pendingTool, gate });
  }

  /**
   * Runs a Codex turn until it finishes or the drive stops.
   */
  private async runTurn(options: {
    turn: HarnessV2LogTurn;
    input: CodexUserInput[];

    /**
     * Called once Codex started the turn.
     */
    onStart?: () => Promise<void>;
  }): Promise<void> {
    const { context } = this;
    const { turn, input } = options;
    const turnKey = getTurnKey({ turn });
    const settings = getTurnSettings({ turn, log: context.log });
    this.assertSupportedBuiltinToolFiltering({ settings });
    const outputSchema = getOutputSchema({
      responseFormat: settings.responseFormat,
    });

    const { session: sandboxSession, workDir } = await context.sandbox();
    if (this.halted) return;
    const authentication = await context.authentication();
    if (this.halted) return;
    const provider = await prepareCodexSandboxAuth({
      sandboxSession,
      log: context.log,
      authentication,
      headers: context.headers,
    });
    if (this.halted) return;
    let { server, codexHome } = await this.getServer({
      sandboxSession,
      workDir,
      provider,
    });
    if (this.halted) return;
    const warnings: HarnessV2CallWarning[] = [];
    const effort = await getEffort({
      server,
      model: getModel({ settings, provider }),
      reasoning: settings.reasoning,
      warnings,
    });
    if (this.halted) return;
    if (effort == null && this.effort != null) {
      await this.closeServer();
      ({ server, codexHome } = await this.getServer({
        sandboxSession,
        workDir,
        provider,
      }));
      if (this.halted) return;
    }

    const mcp = await this.prepareMcp({ turnKey, settings });
    if (this.halted) return;

    const tools = [
      ...settings.activeTools,
      ...getMcpToolSpecs({
        catalog: mcp?.catalog,
        mcpServers: settings.mcpServers,
      }),
    ];
    const thread = await this.prepareThread({
      server,
      codexHome,
      sandboxSession,
      settings,
      tools,
      catalog: mcp?.catalog,
      workDir,
      provider,
      turnKey,
    });
    if (thread == null) return;
    if (this.cancelled || this.hasPendingCancel()) {
      this.cancelled = true;
      await this.finishCancelledTurn({ turn });
      return;
    }
    const { threadId } = thread;
    const registered = new Set(thread.tools.map(tool => tool.toolName));
    for (const tool of tools) {
      if (registered.has(tool.name)) continue;
      warnings.push({
        type: 'unsupported-tool',
        tool: tool.name,
        details:
          'Codex only takes the tools of a session when its thread starts.',
      });
    }
    if (warnings.length > 0) {
      context.unsafeEmit({ type: 'stream-start', warnings });
    }

    const turnStartParams = {
      model: getModel({ settings, provider }),
      ...(effort != null && { effort }),
      ...(outputSchema != null && { outputSchema }),
    };

    const done = new Promise<TurnOutcome>(resolve => {
      this.active = {
        turn,
        turnKey,
        threadId,
        codexTurnIds: new Set(),
        turnStartParams,
        pendingCommands: new Map(),
        pendingSubAgents: new Set(),
        knownSubAgentThreads: new Set(),
        completedBackgroundWork: [],
        idleWaitingForBackground: false,
        toolNames: new Map(
          thread.tools.map(tool => [
            getCodexDynamicToolKey({
              namespace: tool.namespace,
              name: tool.name,
            }),
            tool.toolName,
          ]),
        ),
        activeToolNames: new Set(tools.map(tool => tool.name)),
        suspendedItemIds: new Set(),
        builtinCalls: new Map(),
        dynamicCalls: new Map(),
        gates: new Map(),
        builtinSuspended: false,
        steered: false,
        parts: new CodexStreamParts(),
        settle: resolve,
      };
    });
    const active = this.active!;
    const closed = server.closed.then(
      (error): TurnOutcome => ({ type: 'error', error }),
    );

    try {
      if (effort != null) this.effort = effort;
      const response = codexTurnResponseSchema.parse(
        await server.request({
          method: 'turn/start',
          params: {
            threadId,
            input,
            ...turnStartParams,
          },
        }),
      );
      if (!active.codexTurnIds.has(response.turn.id)) {
        active.codexTurnId ??= response.turn.id;
        active.codexTurnIds.add(response.turn.id);
      }
      await this.recordCodexTurn({ turnKey, codexTurnId: response.turn.id });
      await options.onStart?.();
      if (this.cancelled) this.interrupt();
      else this.enqueue(() => this.deliverSteers());

      const outcome = await Promise.race([done, closed]);
      await this.notifications;
      if (this.halted || this.suspended) return;
      if (outcome.type === 'error') throw outcome.error;
    } catch (error) {
      if (this.halted || this.suspended) return;
      throw error;
    } finally {
      this.clearSuspendTimer({ active });
      this.clearBackgroundWaitTimer({ active });
      for (const running of active.gates.values()) {
        await running.gate.error({
          message: 'The tool call did not complete before Codex stopped.',
        });
        await this.recordToolDone({ toolCallId: running.toolCallId });
      }
      active.gates.clear();
      if (this.active === active) this.active = undefined;
    }
  }

  /**
   * Returns the drive's app-server process, starting it on first use, and
   * the session's Codex home directory.
   */
  private async getServer(options: {
    sandboxSession: SandboxSession;
    workDir: string;
    provider: CodexModelProvider;
  }): Promise<{ server: CodexAppServer; codexHome: CodexHome }> {
    if (this.server != null && this.codexHome != null) {
      return { server: this.server, codexHome: this.codexHome };
    }
    const { sandboxSession, workDir, provider } = options;
    const sandboxHomeDir = await resolveSandboxHomeDir({
      sandbox: sandboxSession,
      abortSignal: this.context.stopAbortSignal,
    });
    const codexHomePath = harnessSessionDataDirectoryPathV2({
      homeDir: sandboxHomeDir,
      sessionId: this.sessionId,
      relativePath: 'codex-home',
    });
    const codexHome = await resetCodexHome({
      sandboxSession,
      path: codexHomePath,
      abortSignal: this.context.stopAbortSignal,
    });
    this.codexHome = codexHome;
    if (codexHome.previousBridgeRunning) {
      await stopPreviousBridge({
        sandbox: sandboxSession,
        bridgeStateDir: codexHome.path,
        bridgeType: APP_SERVER_TYPE,
        abortSignal: this.context.stopAbortSignal,
      });
      this.codexHomeJustReset = false;
    } else {
      this.codexHomeJustReset = true;
    }
    const server = await CodexAppServer.start({
      sandboxSession,
      command: getAppServerCommand({
        codexHome: codexHome.path,
        command: getCodexCommand({
          executablePath: getCodexExecutablePath({ sandboxHomeDir }),
          provider,
          clientApp: CLIENT_APP,
          codexHome: codexHome.path,
          workDir,
          backgroundTerminals: this.backgroundTerminals,
          subAgents: this.subAgents,
        }),
      }),
      workingDirectory: workDir,
      env: { ...provider.environment, CODEX_HOME: codexHome.path },
      clientInfo: { name: 'ai-sdk-harness-codex', version: VERSION },
      onNotification: notification => this.onNotification(notification),
      onRequest: request => this.onRequest(request),
    });
    if (this.halted) {
      await server.close();
      return { server, codexHome };
    }
    this.server = server;
    void server.closed.then(() => {
      if (this.server !== server) return;
      this.server = undefined;
      this.loadedThread = undefined;
      this.effort = undefined;
    });
    return { server, codexHome };
  }

  /**
   * Loads the session's thread with the instructions of the turn and gives
   * Codex the skills of the turn. Returns nothing if the drive halted
   * meanwhile.
   */
  private async prepareThread(options: {
    server: CodexAppServer;
    codexHome: CodexHome;
    sandboxSession: SandboxSession;
    settings: HarnessV2TurnSettings;

    /**
     * Tools of the turn: the app's active tools and those of its MCP servers.
     */
    tools: ReadonlyArray<HarnessV2ToolSpec>;

    /**
     * Tools and instructions of the turn's MCP servers.
     */
    catalog?: CodexMcpCatalog;
    workDir: string;
    provider: CodexModelProvider;
    turnKey: string;
  }): Promise<CodexThread | undefined> {
    const {
      server,
      codexHome,
      sandboxSession,
      settings,
      tools,
      catalog,
      workDir,
      provider,
      turnKey,
    } = options;
    try {
      const workDirResources = await this.getWorkDirResources({
        sandboxSession,
      });
      if (this.halted) return undefined;
      const instructions = getDeveloperInstructions({
        settings,
        workDir,
        workDirInstructions: workDirResources.instructions,
        catalog,
      });
      let thread = await this.getThread({
        server,
        settings,
        tools,
        catalog,
        workDir,
        provider,
        instructions,
      });
      if (this.halted) return undefined;
      if (thread.instructions !== instructions) {
        thread = await this.changeInstructions({
          server,
          thread,
          instructions,
          turnKey,
        });
        if (this.halted) return undefined;
      }
      const alreadyReset = this.codexHomeJustReset;
      this.codexHomeJustReset = false;
      await hydrateCodexSandboxSkills({
        server,
        sandboxSession,
        codexHome,
        workDir,
        skills: mergeSkillsV2({
          configured: settings.skills,
          workDir: workDirResources.skills,
        }),
        alreadyReset,
        abortSignal: this.context.stopAbortSignal,
      });
      return this.halted ? undefined : thread;
    } catch (error) {
      if (this.halted) return undefined;
      throw error;
    }
  }

  /**
   * Reads the files of the work directory that the trust policy allows, once
   * per drive.
   */
  private getWorkDirResources(options: {
    sandboxSession: SandboxSession;
  }): Promise<CodexWorkDirResources> {
    this.workDirResources ??= this.loadWorkDirResources({
      sandboxSession: options.sandboxSession,
    });
    return this.workDirResources;
  }

  /**
   * Reads the instruction file and skills of the work directory that the trust
   * policy allows. Codex itself reads neither from the work directory, so these
   * are the only work directory files it sees. The reads follow symlinks only
   * within the work directory.
   */
  private async loadWorkDirResources(options: {
    sandboxSession: SandboxSession;
  }): Promise<CodexWorkDirResources> {
    const { sandboxSession } = options;
    const { trustPolicy, stopAbortSignal: abortSignal } = this.context;
    const resources: CodexWorkDirResources = { skills: [] };

    if (trustPolicy.workDirAgentInstructions) {
      const files = await readWorkDirInstructionsV2({
        sandboxSession,
        filePaths: WORK_DIR_INSTRUCTION_FILES,
        abortSignal,
      });
      const path = WORK_DIR_INSTRUCTION_FILES.find(
        file => (files[file]?.trim().length ?? 0) > 0,
      );
      if (path != null) resources.instructions = { path, content: files[path] };
    }

    if (trustPolicy.workDirAgentSkills) {
      const skillsByDirectory = await readWorkDirSkillsV2({
        sandboxSession,
        directoryPaths: WORK_DIR_SKILL_DIRECTORIES,
        includeReferenceFiles: true,
        abortSignal,
      });
      const names = new Set<string>();
      for (const directory of WORK_DIR_SKILL_DIRECTORIES) {
        for (const skill of skillsByDirectory[directory] ?? []) {
          if (names.has(skill.name)) continue;
          names.add(skill.name);
          resources.skills.push(skill);
        }
      }
    }

    return resources;
  }

  /**
   * Returns the session's Codex thread, loaded in the app-server: the
   * recorded thread is resumed, or a new thread is started and recorded. The
   * app's tools and those of its MCP servers are fixed when the thread
   * starts, since Codex only takes dynamic tools then: those that the first
   * turn allows. So are the
   * instructions, which Codex ignores when it resumes a thread. Codex's web
   * search is off, since it runs on the model provider without an approval
   * request, so the engine could neither gate nor filter it.
   */
  private async getThread(options: {
    server: CodexAppServer;
    settings: HarnessV2TurnSettings;
    tools: ReadonlyArray<HarnessV2ToolSpec>;
    catalog?: CodexMcpCatalog;
    workDir: string;
    provider: CodexModelProvider;
    instructions: string;
  }): Promise<CodexThread> {
    if (this.loadedThread != null) return this.loadedThread;
    const { server, settings, workDir, provider, instructions } = options;
    const recorded = this.getRecordedThread();
    const webSearchAllowed =
      this.webSearch &&
      (settings.activeBuiltinToolNames == null ||
        settings.activeBuiltinToolNames.includes('webSearch'));
    const config: Record<string, unknown> = Object.assign(Object.create(null), {
      model_reasoning_summary: 'detailed',
      ...this.codexConfig,
      // Hosted web search runs on the model provider without an approval request.
      web_search: webSearchAllowed ? 'live' : 'disabled',
    });
    const params = {
      model: getModel({ settings, provider }),
      cwd: workDir,
      approvalPolicy: 'untrusted',
      sandbox: 'danger-full-access',
      config,
      developerInstructions: instructions,
    };
    if (recorded != null) {
      const response = codexThreadResponseSchema.parse(
        await server.request({
          method: 'thread/resume',
          params: {
            ...params,
            threadId: recorded.threadId,
            excludeTurns: true,
          },
        }),
      );
      this.loadedThread = { ...recorded, threadId: response.thread.id };
      return this.loadedThread;
    }

    const { tools, dynamicTools } = createCodexDynamicTools({
      tools: options.tools,
      catalog: options.catalog,
    });
    const response = codexThreadResponseSchema.parse(
      await server.request({
        method: 'thread/start',
        params: {
          ...params,
          dynamicTools,
        },
      }),
    );
    const thread = {
      threadId: response.thread.id,
      tools,
      instructions,
    };
    await this.context.log.append({
      type: THREAD_EVENT_TYPE,
      id: THREAD_EVENT_TYPE,
      data: thread,
    });
    this.loadedThread = thread;
    return thread;
  }

  /**
   * Adds the instructions of a turn that differ from those of the thread to
   * its history, since Codex keeps the instructions that the thread started
   * with, and records them.
   */
  private async changeInstructions(options: {
    server: CodexAppServer;
    thread: CodexThread;
    instructions: string;
    turnKey: string;
  }): Promise<CodexThread> {
    const { server, thread, instructions, turnKey } = options;
    await server.request({
      method: 'thread/inject_items',
      params: {
        threadId: thread.threadId,
        items: [
          {
            type: 'message',
            role: 'developer',
            content: [
              {
                type: 'input_text',
                text: `${INSTRUCTIONS_CHANGE}\n\n${instructions}`,
              },
            ],
          },
        ],
      },
    });
    await this.context.log.append({
      type: INSTRUCTIONS_EVENT_TYPE,
      id: `codex-instructions:${turnKey}`,
      data: { instructions },
    });
    this.loadedThread = { ...thread, instructions };
    return this.loadedThread;
  }

  /**
   * Answers a request of the app-server.
   */
  private async onRequest(request: CodexAppServerRequest): Promise<unknown> {
    if (
      request.method === 'item/commandExecution/requestApproval' ||
      request.method === 'item/fileChange/requestApproval'
    ) {
      const gated = this.gating.then(() =>
        this.gateBuiltinCall({ params: request.params }),
      );
      this.gating = gated.catch(() => {});
      const outcome = await gated;
      return 'wait' in outcome ? outcome.wait() : outcome;
    }
    if (request.method === 'item/tool/call') {
      return this.callHostTool({ params: request.params });
    }
    if (request.method === 'item/tool/requestUserInput') {
      return this.handleUserInputRequest({ params: request.params });
    }
    throw new Error(`Unsupported Codex app-server request: ${request.method}`);
  }

  /**
   * Handles a `request_user_input` call from Codex by translating it to the
   * shared `askUserQuestions` built-in tool. When the client supplies answers
   * in a later drive, the drive suspends and feeds the answers back on resume.
   */
  private async handleUserInputRequest(options: {
    params: unknown;
  }): Promise<CodexUserInputResponse> {
    const active = this.active;
    const server = this.server;
    const parsed = codexRequestUserInputSchema.safeParse(options.params);
    if (
      !parsed.success ||
      active == null ||
      server == null ||
      !isActiveTurn({ active, scope: parsed.data }) ||
      this.cancelled
    ) {
      return { answers: {} };
    }
    this.clearSuspendTimer({ active });
    await this.notifications;
    if (this.cancelled) return { answers: {} };

    const { itemId, questions } = parsed.data;
    const translatedInput = toHarnessQuestionsInput({ questions });
    const step = await this.getItemStep({ active, itemId });
    step.toolItemIds.add(itemId);
    step.runningToolItemIds.add(itemId);

    this.emit(active.parts.close());
    this.emit([
      {
        type: 'tool-call',
        toolCallId: itemId,
        toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
        input: JSON.stringify(translatedInput),
      },
    ]);
    await this.recordToolCall({
      turnKey: active.turnKey,
      toolCallId: itemId,
      toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
      input: translatedInput,
      builtin: true,
    });
    const output = await this.context.executeBuiltinTool({
      toolCallId: itemId,
      toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
      input: translatedInput,
    });
    if (this.cancelled) return { answers: {} };
    if (output.type === 'suspended') {
      return await this.waitForApproval({ active, server, toolCallId: itemId });
    }

    await this.recordToolDone({ toolCallId: itemId });
    step.runningToolItemIds.delete(itemId);
    await this.finishStepIfDone({ active });
    await this.suspendIfWaiting({ active });

    if (output.type === 'result') {
      const raw = output.value.raw as HarnessV2QuestionsToolOutput;
      if (raw.action === 'declined' || raw.action === 'cancelled') {
        await this.steerDenial({
          active,
          server,
          toolCallId: itemId,
          toolName: CODEX_NATIVE_QUESTION_TOOL_NAME,
          reason: `The user ${raw.action} the questions.`,
        });
        return { answers: {} };
      }
      return toCodexUserInputResponse({ input: translatedInput, output: raw });
    }
    if (output.type === 'denied') {
      await this.steerDenial({
        active,
        server,
        toolCallId: itemId,
        toolName: CODEX_NATIVE_QUESTION_TOOL_NAME,
        reason: output.reason,
      });
      return { answers: {} };
    }
    if (output.type === 'error') {
      await this.steerDenial({
        active,
        server,
        toolCallId: itemId,
        toolName: CODEX_NATIVE_QUESTION_TOOL_NAME,
        reason: output.error.message,
      });
      return { answers: {} };
    }
    return { answers: {} };
  }

  /**
   * Runs a call of one of the app's own tools that Codex made, and answers
   * it with the outcome. A call that waits for approval is not answered: the
   * drive stops Codex once the step's other tool calls completed, and a later
   * drive passes the outcome on.
   */
  private async callHostTool(options: { params: unknown }): Promise<unknown> {
    const active = this.active;
    const server = this.server;
    const parsed = codexToolCallSchema.safeParse(options.params);
    if (
      !parsed.success ||
      active == null ||
      server == null ||
      !isActiveTurn({ active, scope: parsed.data })
    ) {
      throw new Error('Codex called a tool outside of the running turn.');
    }
    const { callId, namespace, tool, arguments: input } = parsed.data;
    const toolName = active.toolNames.get(
      getCodexDynamicToolKey({
        namespace: namespace ?? undefined,
        name: tool,
      }),
    );
    if (toolName == null) throw new Error(`Unknown tool: ${tool}`);
    this.clearSuspendTimer({ active });
    if (!active.activeToolNames.has(toolName)) {
      return toCodexToolResponse({
        type: 'denied',
        reason: `Tool '${toolName}' is disabled by tool filtering.`,
      });
    }

    await this.notifications;
    const started = active.dynamicCalls.get(callId);
    if (started != null) {
      active.dynamicCalls.set(callId, null);
    }
    const normalizedInput = (input ?? {}) as JSONValue;
    /*
     * Require `item/tool/call` to match the `(toolName, input)` already
     * emitted from `item/started` for this `callId`, and consume the match
     * once. Otherwise a mismatched `callId` could attach an approval request
     * to a different tool call displayed in the UI stream.
     */
    if (
      started == null ||
      started.toolName !== toolName ||
      !isSameJSONValue({ left: started.input, right: normalizedInput })
    ) {
      return toCodexToolResponse({
        type: 'denied',
        reason: `Tool call '${callId}' does not match the started tool call.`,
      });
    }

    await this.recordToolCall({
      turnKey: active.turnKey,
      toolCallId: callId,
      toolName,
      input: started.input,
      builtin: false,
    });
    if (this.cancelled) {
      return toCodexToolResponse({ type: 'denied', reason: CANCELLED_REASON });
    }
    const mcpTool = parseMcpToolName({ toolName, catalog: this.mcp?.catalog });
    if (mcpTool != null && this.mcp != null) {
      return toCodexToolResponse(
        await this.callMcpTool({
          runtime: this.mcp.runtime,
          toolCallId: callId,
          toolName,
          input: started.input,
          mcpTool,
        }),
      );
    }
    const output = await this.context.executeHostTool({
      toolCallId: callId,
      toolName,
      input: started.input,
    });
    if (output.type === 'suspended') {
      return this.waitForApproval({ active, server, toolCallId: callId });
    }
    return toCodexToolResponse(output);
  }

  /**
   * Runs a call of a tool of one of the turn's MCP servers on the host. A
   * call that cannot run now is denied, since the turn does not wait for
   * it.
   */
  private async callMcpTool(options: {
    runtime: CodexMcpRuntime;
    toolCallId: string;
    toolName: string;
    input: JSONValue;
    mcpTool: { server: string; tool: string };
  }): Promise<Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>> {
    const { runtime, toolCallId, toolName, input, mcpTool } = options;
    const output = await this.context.executeMcpTool({
      toolCallId,
      toolName,
      input,
      execute: ({ abortSignal }) =>
        runtime.callTool({ ...mcpTool, input, abortSignal }),
    });
    return output.type === 'suspended'
      ? { type: 'denied', reason: 'The MCP tool call cannot run now.' }
      : output;
  }

  /**
   * Connects the MCP servers of a turn from the host and records their tools
   * once per turn. Returns nothing for a turn without MCP servers, or when
   * the drive halted.
   */
  private async prepareMcp(options: {
    turnKey: string;
    settings: HarnessV2TurnSettings;
  }): Promise<TurnMcp | undefined> {
    const { turnKey, settings } = options;
    if (this.mcp?.turnKey === turnKey) return this.mcp;
    await this.closeMcp();
    const { mcpServers } = settings;
    if (mcpServers == null || Object.keys(mcpServers).length === 0) {
      return undefined;
    }
    const runtime = createCodexMcpRuntime({
      mcpServers,
      abortSignal: this.context.stopAbortSignal,
    });
    try {
      const output = await this.context.effect({
        key: `mcp-discovery:${turnKey}`,
        name: 'mcp.discovery',
        replay: 'safe',
        input: { servers: Object.keys(mcpServers) },
        fn: () => runtime.discover() as Promise<never>,
      });
      if (output.type === 'result') {
        this.mcp = {
          turnKey,
          runtime,
          catalog: output.value,
        };
        return this.mcp;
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
   * Closes the host connections to the MCP servers of the turn.
   */
  private async closeMcp(): Promise<void> {
    const { mcp } = this;
    this.mcp = undefined;
    await mcp?.runtime.close();
  }

  /**
   * Gates a built-in tool call at Codex's approval request and returns the
   * decision. A repeat of a call that the user approved while Codex was
   * stopped runs without a new approval. A call that waits for approval
   * returns how to wait for it instead, since it is not answered, like a call
   * of one of the app's own tools.
   */
  private async gateBuiltinCall(options: {
    params: unknown;
  }): Promise<
    { decision: 'accept' | 'decline' } | { wait: () => Promise<never> }
  > {
    const active = this.active;
    const server = this.server;
    const parsed = codexApprovalRequestSchema.safeParse(options.params);
    if (
      !parsed.success ||
      active == null ||
      server == null ||
      !isActiveTurn({ active, scope: parsed.data }) ||
      (parsed.data.kind != null && parsed.data.kind !== 'command') ||
      parsed.data.approvalId != null
    ) {
      return { decision: 'decline' };
    }
    const { itemId, command, cwd } = parsed.data;
    this.clearSuspendTimer({ active });
    await this.notifications;
    if (this.cancelled) return { decision: 'decline' };
    const item = active.builtinCalls.get(itemId);
    const call: BuiltinCall | undefined =
      item?.toolName === 'shell' && command != null && cwd != null
        ? { toolName: 'shell', input: { command, cwd } }
        : item;
    if (call == null) return { decision: 'decline' };

    const key = JSON.stringify([call.toolName, call.input]);
    const rerun = this.reruns.findIndex(
      candidate =>
        candidate.turnKey === active.turnKey &&
        JSON.stringify([candidate.toolName, candidate.input]) === key,
    );
    if (rerun !== -1 && !active.builtinSuspended) {
      const [{ toolCallId, gate }] = this.reruns.splice(rerun, 1);
      active.gates.set(itemId, { toolCallId, gate });
      return { decision: 'accept' };
    }
    if (rerun !== -1) {
      await this.steerDenial({
        active,
        server,
        toolCallId: itemId,
        toolName: call.toolName,
        reason: BLOCKED_REASON,
      });
      return { decision: 'decline' };
    }

    this.emit([
      {
        type: 'tool-call',
        toolCallId: itemId,
        toolName: call.toolName,
        input: JSON.stringify(call.input),
      },
    ]);
    await this.recordToolCall({
      turnKey: active.turnKey,
      toolCallId: itemId,
      ...call,
      builtin: true,
    });
    const gate = await this.context.gateBuiltinTool({
      toolCallId: itemId,
      toolName: call.toolName,
      input: call.input,
      canSuspend: !active.builtinSuspended,
    });
    if (this.cancelled) {
      if (gate.type === 'approved') {
        await gate.error({ message: CANCELLED_REASON });
        await this.recordToolDone({ toolCallId: itemId });
      }
      return { decision: 'decline' };
    }
    if (gate.type === 'approved') {
      active.gates.set(itemId, { toolCallId: itemId, gate });
      if (!active.builtinSuspended) return { decision: 'accept' };
    }
    if (gate.type !== 'suspended' || active.builtinSuspended) {
      await this.steerDenial({
        active,
        server,
        toolCallId: itemId,
        toolName: call.toolName,
        reason:
          gate.type === 'denied'
            ? gate.reason
            : gate.type === 'approved'
              ? BLOCKED_REASON
              : PARALLEL_APPROVAL_REASON,
      });
      return { decision: 'decline' };
    }
    active.builtinSuspended = true;
    return {
      wait: () => this.waitForApproval({ active, server, toolCallId: itemId }),
    };
  }

  /**
   * Records that a tool call waits for approval and leaves Codex waiting for
   * its outcome: once the step's other tool calls completed, the drive stops
   * Codex, and a later drive passes the outcome on. Rejects once Codex stops.
   */
  private async waitForApproval(options: {
    active: ActiveTurn;
    server: CodexAppServer;
    toolCallId: string;
  }): Promise<never> {
    const { active, server, toolCallId } = options;
    await this.context.log.append({
      type: PENDING_TOOL_EVENT_TYPE,
      id: `pending-tool:${toolCallId}`,
      data: { toolCallId },
    });
    active.suspendedItemIds.add(toolCallId);
    this.enqueue(async () => {
      if (this.active === active && !this.halted && !this.suspended) {
        await this.suspendIfWaiting({ active });
      }
    });
    throw await server.closed;
  }

  /**
   * Tells the model why a built-in tool call was denied: Codex's decline
   * carries no reason, so the reason follows as a steering message of the
   * running Codex turn.
   */
  private async steerDenial(options: {
    active: ActiveTurn;
    server: CodexAppServer;
    toolCallId: string;
    toolName: string;
    reason: string;
  }): Promise<void> {
    const { active, server, toolCallId, toolName, reason } = options;
    if (active.codexTurnId == null) return;
    await server
      .request({
        method: 'turn/steer',
        params: {
          threadId: active.threadId,
          expectedTurnId: active.codexTurnId,
          input: [
            toCodexText(
              `Your ${toolName} call (ID ${toolCallId}) was not run. ${reason}`,
            ),
          ],
        },
      })
      .then(
        () => {
          active.steered = true;
        },
        () => {},
      );
  }

  /**
   * Queues a notification of the app-server for processing in order.
   */
  private onNotification(notification: CodexAppServerNotification): void {
    this.enqueue(() => this.handleNotification(notification));
  }

  /**
   * Runs a task after the queued notifications, so that the parts and steps
   * of the turn stay in order.
   */
  private enqueue(task: () => Promise<void>): void {
    this.notifications = this.notifications
      .then(task)
      .catch(error => this.active?.settle({ type: 'error', error }));
  }

  /**
   * Processes a notification of the active turn: streams its parts, tracks
   * its steps, and finishes the turn once Codex completes it.
   */
  private async handleNotification(
    notification: CodexAppServerNotification,
  ): Promise<void> {
    const active = this.active;
    if (active == null || this.halted || this.suspended) return;
    const { method, params } = notification;

    if (method === 'turn/started' || method === 'turn/completed') {
      const parsed = codexTurnNotificationSchema.safeParse(params);
      if (!parsed.success) return;
      const { turn } = parsed.data;
      if (parsed.data.threadId !== active.threadId) {
        if (
          this.subAgents &&
          active.knownSubAgentThreads.has(parsed.data.threadId)
        ) {
          this.emitSubAgentNotification(notification);
        }
        if (
          method === 'turn/completed' &&
          this.subAgents &&
          active.pendingSubAgents.has(parsed.data.threadId) &&
          (turn.status === 'completed' ||
            turn.status === 'failed' ||
            turn.status === 'interrupted')
        ) {
          active.pendingSubAgents.delete(parsed.data.threadId);
          active.completedBackgroundWork.push({
            type: 'subAgent',
            agentThreadId: parsed.data.threadId,
            status: turn.status,
            ...(turn.error?.message != null && { error: turn.error.message }),
          });
          this.onBackgroundWorkCompleted({ active });
        }
        return;
      }
      if (method === 'turn/started') {
        active.codexTurnId ??= turn.id;
        active.codexTurnIds.add(turn.id);
        return;
      }
      if (turn.id !== active.codexTurnId) return;
      this.clearSuspendTimer({ active });
      this.emit(active.parts.close());
      if (turn.status !== 'completed' || this.cancelled) {
        this.clearBackgroundWaitTimer({ active });
        await this.completeTurn({
          active,
          status: turn.status,
          error: turn.error?.message,
        });
        active.settle({ type: 'finished' });
        return;
      }
      active.codexTurnId = undefined;
      const hasBackgroundContinuation =
        active.completedBackgroundWork.length > 0 ||
        active.pendingCommands.size > 0 ||
        active.pendingSubAgents.size > 0;
      await this.finishOpenStep({
        active,
        finishReason: hasBackgroundContinuation
          ? { unified: 'tool-calls', raw: 'background-work' }
          : toHarnessFinishReason(turn.status),
      });
      if (this.halted || this.suspended) return;
      if (this.cancelled) {
        this.clearBackgroundWaitTimer({ active });
        await this.finishCancelledTurn({ turn: active.turn, active });
        active.settle({ type: 'finished' });
        await this.closeServer();
        return;
      }
      if (active.completedBackgroundWork.length > 0) {
        await this.startBackgroundFollowUpTurn({ active });
        return;
      }
      if (active.pendingCommands.size > 0 || active.pendingSubAgents.size > 0) {
        active.idleWaitingForBackground = true;
        active.backgroundWaitStartedAt ??= Date.now();
        this.scheduleBackgroundWaitTimeout({ active });
        return;
      }
      this.clearBackgroundWaitTimer({ active });
      await this.finishTurn({
        turn: active.turn,
        finishReason: toHarnessFinishReason(turn.status),
      });
      active.settle({ type: 'finished' });
      return;
    }

    if (
      this.subAgents &&
      params != null &&
      typeof params === 'object' &&
      'threadId' in params &&
      typeof params.threadId === 'string' &&
      params.threadId !== active.threadId &&
      active.knownSubAgentThreads.has(params.threadId)
    ) {
      if (
        SUB_AGENT_LIFECYCLE_NOTIFICATIONS.has(method) ||
        (this.forwardSubagentText &&
          SUB_AGENT_TEXT_DELTA_NOTIFICATIONS.has(method))
      ) {
        this.emitSubAgentNotification(notification);
      }
      return;
    }

    if (method === 'item/started' || method === 'item/completed') {
      const parsed = codexItemNotificationSchema.safeParse(params);
      if (!parsed.success || !isHostTurnScope({ active, scope: parsed.data })) {
        return;
      }
      const { item } = parsed.data;
      if (this.subAgents && item.type === 'collabAgentToolCall') {
        for (const receiverThreadId of item.receiverThreadIds) {
          active.knownSubAgentThreads.add(receiverThreadId);
        }
        this.emitSubAgentNotification(notification);
        if (SUB_AGENT_START_TOOLS.has(item.tool)) {
          if (
            method === 'item/completed' &&
            (item.status === 'failed' || item.status === 'interrupted')
          ) {
            for (const receiverThreadId of item.receiverThreadIds) {
              active.pendingSubAgents.delete(receiverThreadId);
            }
          } else {
            for (const receiverThreadId of item.receiverThreadIds) {
              active.pendingSubAgents.add(receiverThreadId);
            }
          }
        } else if (
          item.tool === 'closeAgent' &&
          method === 'item/completed' &&
          item.status === 'completed'
        ) {
          for (const receiverThreadId of item.receiverThreadIds) {
            active.pendingSubAgents.delete(receiverThreadId);
          }
        }
        return;
      }
      if (this.subAgents && item.type === 'subAgentActivity') {
        active.knownSubAgentThreads.add(item.agentThreadId);
        this.emitSubAgentNotification(notification);
        if (
          (item.kind === 'completed' || item.kind === 'interrupted') &&
          active.pendingSubAgents.has(item.agentThreadId)
        ) {
          active.pendingSubAgents.delete(item.agentThreadId);
          active.completedBackgroundWork.push({
            type: 'subAgent',
            agentThreadId: item.agentThreadId,
            agentPath: item.agentPath,
            status: item.kind,
          });
          this.onBackgroundWorkCompleted({ active });
        }
        return;
      }
      if (
        this.backgroundTerminals &&
        method === 'item/completed' &&
        item.type === 'commandExecution' &&
        parsed.data.turnId !== active.codexTurnId
      ) {
        active.pendingCommands.delete(item.id);
        const running = active.gates.get(item.id);
        active.gates.delete(item.id);
        active.builtinCalls.delete(item.id);
        if (running != null) {
          await reportBuiltinOutcome({ gate: running.gate, item });
        }
        await this.recordToolDone({
          toolCallId: running?.toolCallId ?? item.id,
        });
        active.completedBackgroundWork.push({
          type: 'command',
          id: item.id,
          command: item.command,
          status: item.status,
          ...(item.exitCode != null && { exitCode: item.exitCode }),
          output: item.aggregatedOutput ?? '',
        });
        this.onBackgroundWorkCompleted({ active });
        return;
      }
      if (!isActiveTurn({ active, scope: parsed.data })) {
        return;
      }
      if (method === 'item/started' && item.type === 'userMessage') {
        if (active.steered) {
          active.steered = false;
          await this.finishSteeredStep({ active });
        }
        return;
      }
      if (!MODEL_ITEM_TYPES.has(item.type) && !TOOL_ITEM_TYPES.has(item.type)) {
        return;
      }
      const step = await this.getItemStep({ active, itemId: item.id });
      if (method === 'item/started') {
        this.clearSuspendTimer({ active });
        if (TOOL_ITEM_TYPES.has(item.type)) {
          step.toolItemIds.add(item.id);
          step.runningToolItemIds.add(item.id);
        }
        if (item.type === 'commandExecution') {
          active.builtinCalls.set(item.id, {
            toolName: 'shell',
            input: { command: item.command, cwd: item.cwd },
          });
          if (this.backgroundTerminals) {
            active.pendingCommands.set(item.id, {
              id: item.id,
              command: item.command,
              cwd: item.cwd,
            });
          }
        }
        if (item.type === 'fileChange') {
          active.builtinCalls.set(item.id, {
            toolName: 'apply_patch',
            input: { changes: item.changes as JSONValue },
          });
        }
        const toolName =
          item.type === 'dynamicToolCall'
            ? active.toolNames.get(
                getCodexDynamicToolKey({
                  namespace: item.namespace ?? undefined,
                  name: item.tool,
                }),
              )
            : undefined;
        if (item.type === 'dynamicToolCall' && toolName != null) {
          if (active.dynamicCalls.has(item.id)) {
            return;
          }
          const input = (item.arguments ?? {}) as JSONValue;
          active.dynamicCalls.set(item.id, { toolName, input });
          this.emit([
            {
              type: 'tool-call',
              toolCallId: item.id,
              toolName,
              input: JSON.stringify(input),
            },
          ]);
        }
        return;
      }
      this.emit(active.parts.itemCompleted(item));
      step.runningToolItemIds.delete(item.id);
      if (item.type === 'dynamicToolCall') {
        active.dynamicCalls.set(item.id, null);
        await this.recordToolDone({ toolCallId: item.id });
      }
      if (item.type === 'commandExecution' || item.type === 'fileChange') {
        if (item.type === 'commandExecution') {
          active.pendingCommands.delete(item.id);
        }
        const running = active.gates.get(item.id);
        active.gates.delete(item.id);
        active.builtinCalls.delete(item.id);
        if (running != null) {
          await reportBuiltinOutcome({ gate: running.gate, item });
        }
        await this.recordToolDone({
          toolCallId: running?.toolCallId ?? item.id,
        });
      }
      if (await this.suspendIfWaiting({ active })) return;
      await this.finishStepIfDone({ active });
      return;
    }

    if (method === 'item/agentMessage/delta') {
      const parsed = codexTextDeltaSchema.safeParse(params);
      if (!parsed.success || !isActiveTurn({ active, scope: parsed.data })) {
        return;
      }
      await this.getItemStep({ active, itemId: parsed.data.itemId });
      this.emit(active.parts.textDelta(parsed.data));
      if (active.suspendTimer != null) await this.suspendIfWaiting({ active });
      return;
    }

    if (method === 'item/reasoning/summaryTextDelta') {
      const parsed = codexReasoningDeltaSchema.safeParse(params);
      if (!parsed.success || !isActiveTurn({ active, scope: parsed.data })) {
        return;
      }
      await this.getItemStep({ active, itemId: parsed.data.itemId });
      this.emit(active.parts.reasoningDelta(parsed.data));
      if (active.suspendTimer != null) await this.suspendIfWaiting({ active });
      return;
    }

    if (method === 'thread/tokenUsage/updated') {
      const parsed = codexTokenUsageNotificationSchema.safeParse(params);
      if (
        !parsed.success ||
        !isActiveTurn({ active, scope: parsed.data }) ||
        active.step == null ||
        active.step.usage != null
      ) {
        return;
      }
      active.step.usage = parsed.data.tokenUsage.last;
      if (await this.suspendIfWaiting({ active })) return;
      await this.finishStepIfDone({ active });
    }
  }

  /**
   * Cancels any pending background-work idle wait or follow-up timer of the
   * turn.
   */
  private clearBackgroundWaitTimer(options: { active: ActiveTurn }): void {
    const { active } = options;
    if (active.backgroundWaitTimer != null) {
      clearTimeout(active.backgroundWaitTimer);
      active.backgroundWaitTimer = undefined;
    }
    if (active.followUpTimer != null) {
      clearTimeout(active.followUpTimer);
      active.followUpTimer = undefined;
    }
  }

  /**
   * Schedules a safety timeout while Codex is idle waiting on background
   * terminals or sub-agents so a leaked process or missed completion cannot
   * keep the drive open indefinitely.
   */
  private scheduleBackgroundWaitTimeout(options: { active: ActiveTurn }): void {
    const { active } = options;
    this.clearBackgroundWaitTimer({ active });
    const elapsed = Date.now() - (active.backgroundWaitStartedAt ?? Date.now());
    const remainingMax = Math.max(0, this.backgroundMaxWaitMs - elapsed);
    const delay = Math.min(this.backgroundIdleTimeoutMs, remainingMax);
    active.backgroundWaitTimer = setTimeout(() => {
      active.backgroundWaitTimer = undefined;
      this.enqueue(async () => {
        if (
          this.active !== active ||
          this.halted ||
          this.suspended ||
          this.cancelled ||
          active.codexTurnId != null
        ) {
          return;
        }
        await this.finishTurn({
          turn: active.turn,
          finishReason: toHarnessFinishReason('completed'),
        });
        active.settle({ type: 'finished' });
        await this.closeServer();
      });
    }, delay);
  }

  /**
   * Reacts to a background terminal or sub-agent completion. When Codex is
   * idle, schedules a zero-delay timer so completions that arrive together
   * across consecutive stdout chunks share one follow-up `turn/start` on the
   * same thread.
   */
  private onBackgroundWorkCompleted(options: { active: ActiveTurn }): void {
    const { active } = options;
    if (active.codexTurnId != null) return;
    if (active.backgroundWaitTimer != null) {
      clearTimeout(active.backgroundWaitTimer);
      active.backgroundWaitTimer = undefined;
    }
    if (active.followUpTimer != null) return;
    active.followUpTimer = setTimeout(() => {
      active.followUpTimer = undefined;
      this.enqueue(async () => {
        await this.startBackgroundFollowUpTurn({ active });
      });
    }, 0);
  }

  /**
   * Starts a follow-up Codex turn on the same thread carrying any completed
   * background work (and optional steering messages) so the agent can read the
   * results and respond within the same host turn.
   */
  private async startBackgroundFollowUpTurn(options: {
    active: ActiveTurn;
    extraInput?: ReadonlyArray<CodexUserInput>;
    onStart?: () => Promise<void>;
  }): Promise<void> {
    const { active, extraInput, onStart } = options;
    if (active.followUpTimer != null) {
      clearTimeout(active.followUpTimer);
      active.followUpTimer = undefined;
    }
    const { server } = this;
    if (
      this.active !== active ||
      server == null ||
      this.halted ||
      this.suspended ||
      this.cancelled ||
      active.codexTurnId != null
    ) {
      return;
    }

    const hasExtraInput = extraInput != null && extraInput.length > 0;
    const completions = active.completedBackgroundWork.splice(0);
    if (!hasExtraInput && completions.length === 0) {
      if (active.pendingCommands.size > 0 || active.pendingSubAgents.size > 0) {
        this.scheduleBackgroundWaitTimeout({ active });
      } else {
        await this.finishTurn({
          turn: active.turn,
          finishReason: toHarnessFinishReason('completed'),
        });
        active.settle({ type: 'finished' });
      }
      return;
    }

    this.clearBackgroundWaitTimer({ active });
    active.idleWaitingForBackground = false;
    if (completions.length > 0) {
      const callId = `bg_${active.codexTurnIds.size}_${Date.now()}`;
      await server.request({
        method: 'thread/inject_items',
        params: {
          threadId: active.threadId,
          items: [
            {
              type: 'function_call',
              call_id: callId,
              name: BACKGROUND_WORK_TOOL_OUTPUT_NAME,
              arguments: '{}',
            },
            {
              type: 'function_call_output',
              call_id: callId,
              output: formatBackgroundWorkFollowUp({ completions }),
            },
          ],
        },
      });
    }
    const input: CodexUserInput[] = [
      ...(completions.length > 0
        ? [toCodexText(BACKGROUND_WORK_WAKE_UP_MESSAGE)]
        : []),
      ...(hasExtraInput ? extraInput : []),
    ];
    const response = codexTurnResponseSchema.parse(
      await server.request({
        method: 'turn/start',
        params: {
          threadId: active.threadId,
          input,
          ...active.turnStartParams,
        },
      }),
    );
    active.codexTurnId = response.turn.id;
    active.codexTurnIds.add(response.turn.id);
    await this.recordCodexTurn({
      turnKey: active.turnKey,
      codexTurnId: response.turn.id,
    });
    await onStart?.();
    if (this.cancelled) this.interrupt();
    else this.enqueue(() => this.deliverSteers());
  }

  /**
   * Rejects opt-in ungated Codex features (`backgroundTerminals`, `subAgents`)
   * unless the engine's built-in tool approval policy approves all built-in
   * tools unconditionally.
   */
  private assertSupportedUngatedFeatures(): void {
    const enabled = this.getEnabledUngatedFeatureNames();
    if (
      enabled.length === 0 ||
      this.context.allowUngatedBuiltinTools === true
    ) {
      return;
    }
    throw new HarnessCapabilityUnsupportedError({
      message: `Harness 'codex' cannot enable ${enabled.join(' or ')} unless \`builtinToolApprovalPolicy\` approves all built-in tools unconditionally.`,
      harnessId: 'codex',
    });
  }

  /**
   * Rejects opt-in ungated Codex features when built-in tool filtering
   * restricts `activeBuiltinToolNames`, since ungated tools would bypass the
   * filter.
   */
  private assertSupportedBuiltinToolFiltering(options: {
    settings: HarnessV2TurnSettings;
  }): void {
    const enabled = this.getEnabledUngatedFeatureNames();
    if (
      enabled.length === 0 ||
      options.settings.activeBuiltinToolNames == null
    ) {
      return;
    }
    throw new HarnessCapabilityUnsupportedError({
      message: `Harness 'codex' cannot enable ${enabled.join(' or ')} when built-in tool filtering restricts \`activeBuiltinToolNames\`.`,
      harnessId: 'codex',
    });
  }

  /**
   * Names of opt-in ungated Codex settings enabled on this drive.
   */
  private getEnabledUngatedFeatureNames(): string[] {
    const enabled: string[] = [];
    if (this.backgroundTerminals) enabled.push('`backgroundTerminals`');
    if (this.subAgents) enabled.push('`subAgents`');
    return enabled;
  }

  /**
   * Cancels any pending suspension settle timer of the turn.
   */
  private clearSuspendTimer(options: { active: ActiveTurn }): void {
    const { active } = options;
    if (active.suspendTimer == null) return;
    clearTimeout(active.suspendTimer);
    active.suspendTimer = undefined;
  }

  /**
   * Stops Codex once the only tool calls of the step that still run wait for
   * approval: the step finishes, and the turn stays unfinished until a later
   * drive passes the outcomes of the waiting calls on. When the model response
   * has not reported token usage yet, waits briefly so trailing parallel tool
   * calls from the same response can arrive before Codex is closed.
   */
  private async suspendIfWaiting(options: {
    active: ActiveTurn;
    settled?: boolean;
  }): Promise<boolean> {
    const { active, settled = false } = options;
    const { step } = active;
    if (
      active.suspendedItemIds.size === 0 ||
      step == null ||
      [...step.runningToolItemIds].some(id => !active.suspendedItemIds.has(id))
    ) {
      this.clearSuspendTimer({ active });
      return false;
    }
    if (!settled && step.usage == null && this.suspendSettleMs > 0) {
      this.clearSuspendTimer({ active });
      active.suspendTimer = setTimeout(() => {
        active.suspendTimer = undefined;
        this.enqueue(async () => {
          if (this.active === active && !this.halted && !this.suspended) {
            await this.suspendIfWaiting({ active, settled: true });
          }
        });
      }, this.suspendSettleMs);
      return false;
    }
    this.clearSuspendTimer({ active });
    this.suspended = true;
    this.emit(active.parts.close());
    await this.finishOpenStep({
      active,
      finishReason: { unified: 'tool-calls', raw: 'approval' },
    });
    active.settle({ type: 'finished' });
    await this.closeServer();
    return true;
  }

  /**
   * Returns the step of an item: the open step if the item belongs to it or
   * its model response did not end yet, otherwise a new step. A step whose
   * model response ended finishes when the next model response starts.
   */
  private async getItemStep(options: {
    active: ActiveTurn;
    itemId: string;
  }): Promise<Step> {
    const { active, itemId } = options;
    const open = active.step;
    if (open != null && (open.itemIds.has(itemId) || open.usage == null)) {
      open.itemIds.add(itemId);
      return open;
    }
    if (open != null) {
      await this.finishOpenStep({
        active,
        finishReason: stepFinishReason(open),
      });
    }
    const step: Step = {
      itemIds: new Set([itemId]),
      toolItemIds: new Set(),
      runningToolItemIds: new Set(),
    };
    active.step = step;
    return step;
  }

  /**
   * Finishes the open step once its model response ended and all its tool
   * calls completed. Steps without tool calls finish with the turn instead,
   * or when the next model response starts.
   */
  private async finishStepIfDone(options: {
    active: ActiveTurn;
  }): Promise<void> {
    const { step } = options.active;
    if (
      step?.usage == null ||
      step.toolItemIds.size === 0 ||
      step.runningToolItemIds.size > 0
    ) {
      return;
    }
    await this.finishOpenStep({
      active: options.active,
      finishReason: stepFinishReason(step),
    });
  }

  /**
   * Finishes the open step once a steering message reaches Codex before its
   * next model call, since Codex reports no usage for a model call that a
   * steering message follows. Codex drops a model response that still
   * streams when a steering message arrives and samples the model again, so
   * the dropped response's open text closes and its step finishes as
   * steered.
   */
  private async finishSteeredStep(options: {
    active: ActiveTurn;
  }): Promise<void> {
    const { active } = options;
    const { step } = active;
    if (step == null || step.runningToolItemIds.size > 0) return;
    const cut = active.parts.close();
    this.emit(cut);
    await this.finishOpenStep({
      active,
      finishReason:
        step.toolItemIds.size === 0 && (step.usage == null || cut.length > 0)
          ? { unified: 'other', raw: 'steer' }
          : stepFinishReason(step),
    });
  }

  /**
   * Finishes the open step of a turn, if any, closing the text and reasoning
   * of items that never completed.
   */
  private async finishOpenStep(options: {
    active: ActiveTurn;
    finishReason: HarnessV2FinishReason;
  }): Promise<void> {
    const { active, finishReason } = options;
    const { step } = active;
    if (step == null) return;
    active.step = undefined;
    this.emit(active.parts.close());
    await this.finishStep({
      turnKey: active.turnKey,
      finishReason,
      usage:
        step.usage == null
          ? createEmptyHarnessV2Usage()
          : toHarnessUsage(step.usage),
    });
  }

  /**
   * Finishes a turn that Codex completed, with the status it reported.
   */
  private async completeTurn(options: {
    active: ActiveTurn;
    status: 'completed' | 'interrupted' | 'failed' | 'inProgress';
    error?: string;
  }): Promise<void> {
    const { active, status, error } = options;
    if (status === 'interrupted' && this.cancelled) {
      await this.finishCancelledTurn({ turn: active.turn, active });
      return;
    }
    const finishReason = toHarnessFinishReason(status);
    if (status === 'completed') {
      await this.finishOpenStep({ active, finishReason });
      await this.finishTurn({ turn: active.turn, finishReason });
      return;
    }
    await this.finishOpenStep({ active, finishReason });
    await this.finishTurn({
      turn: active.turn,
      finishReason,
      error: { message: error ?? `Codex turn ended with status ${status}.` },
    });
  }

  /**
   * Reacts to submissions recorded while the drive runs: a cancel stops the
   * running Codex turn, and steering messages join it.
   */
  private onLogAppend(): void {
    if (this.halted || this.cancelled) return;
    if (this.hasPendingCancel()) {
      this.cancelled = true;
      const active = this.active;
      if (active != null && active.idleWaitingForBackground) {
        this.enqueue(async () => {
          if (this.active !== active || this.halted || this.suspended) return;
          active.idleWaitingForBackground = false;
          this.clearBackgroundWaitTimer({ active });
          await this.finishCancelledTurn({ turn: active.turn, active });
          active.settle({ type: 'finished' });
          await this.closeServer();
        });
        return;
      }
      this.interrupt();
      return;
    }
    this.enqueue(() => this.deliverSteers());
  }

  /**
   * Gives the steering messages that wait in the log to the running Codex
   * turn, in order with its notifications. They count as delivered once
   * Codex took them: Codex rejects them once its turn ended, so they stay
   * waiting and start the next turn. When Codex is idle waiting for
   * background work, steering messages start a follow-up Codex turn instead.
   */
  private async deliverSteers(): Promise<void> {
    const { active, server } = this;
    if (
      active == null ||
      server == null ||
      this.halted ||
      this.suspended ||
      this.cancelled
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

    if (active.idleWaitingForBackground) {
      const submissionIds = steers.map(submission => submission.id);
      await this.startBackgroundFollowUpTurn({
        active,
        extraInput: toCodexInput({
          messages: steers.map(submission => getMessage(submission)),
        }),
        onStart: async () => {
          for (const id of submissionIds) this.given.add(id);
          await this.context.effect({
            key: `steer:${submissionIds.at(-1)}`,
            name: 'codex.steer',
            replay: 'safe',
            input: { submissionIds },
            deliveredSubmissionIds: submissionIds,
            fn: async () => ({ submissionIds }),
          });
        },
      });
      return;
    }
    if (active.codexTurnId == null) return;

    const taken = await server
      .request({
        method: 'turn/steer',
        params: {
          threadId: active.threadId,
          expectedTurnId: active.codexTurnId,
          input: toCodexInput({
            messages: steers.map(submission => getMessage(submission)),
          }),
        },
      })
      .then(
        () => true,
        () => false,
      );
    if (!taken) return;
    active.steered = true;

    const submissionIds = steers.map(submission => submission.id);
    for (const id of submissionIds) this.given.add(id);
    await this.context.effect({
      key: `steer:${submissionIds.at(-1)}`,
      name: 'codex.steer',
      replay: 'safe',
      input: { submissionIds },
      deliveredSubmissionIds: submissionIds,
      fn: async () => ({ submissionIds }),
    });
  }

  /**
   * Asks Codex to interrupt the active turn.
   */
  private interrupt(): void {
    const { active, server } = this;
    if (active?.codexTurnId == null || server == null) return;
    void server
      .request({
        method: 'turn/interrupt',
        params: { threadId: active.threadId, turnId: active.codexTurnId },
      })
      .catch(() => {});
  }

  /**
   * Whether a cancel waits in the log.
   */
  private hasPendingCancel(): boolean {
    return this.context.log
      .getUndeliveredSubmissions()
      .some(submission => submission.data.type === 'cancel');
  }

  /**
   * Codex thread of the session and its dynamic tools, if Codex started one.
   */
  private getRecordedThread(): CodexThread | undefined {
    const [event] = this.context.log.getAdapterEvents({
      type: THREAD_EVENT_TYPE,
    });
    const data = event?.data as
      | { threadId?: unknown; tools?: unknown; instructions?: unknown }
      | undefined;
    if (typeof data?.threadId !== 'string') return undefined;
    const changed = this.context.log
      .getAdapterEvents({ type: INSTRUCTIONS_EVENT_TYPE })
      .at(-1)?.data as { instructions?: unknown } | undefined;
    const instructions = changed?.instructions ?? data.instructions;
    return {
      threadId: data.threadId,
      tools: Array.isArray(data.tools)
        ? (data.tools as CodexThread['tools'])
        : [],
      instructions: typeof instructions === 'string' ? instructions : undefined,
    };
  }

  /**
   * Records a tool call before it runs.
   */
  private async recordToolCall(
    call: Omit<PendingTool, 'waited'>,
  ): Promise<void> {
    await this.context.log.append({
      type: TOOL_CALL_EVENT_TYPE,
      id: `tool-call:${call.toolCallId}`,
      data: call,
    });
  }

  /**
   * Records that the outcome of a tool call reached Codex.
   */
  private async recordToolDone(options: { toolCallId: string }): Promise<void> {
    await this.context.log.append({
      type: TOOL_DONE_EVENT_TYPE,
      id: `tool-done:${options.toolCallId}`,
      data: { toolCallId: options.toolCallId },
    });
  }

  /**
   * Tool calls of a turn whose outcomes did not reach Codex: calls that wait
   * for approval, and calls that a stopped drive started, in call order.
   */
  private getPendingTools(options: { turnKey: string }): PendingTool[] {
    const { log } = this.context;
    const callIds = (type: `harness:${string}`) =>
      new Set(
        log
          .getAdapterEvents({ type })
          .map(event => (event.data as { toolCallId?: unknown }).toolCallId),
      );
    const done = callIds(TOOL_DONE_EVENT_TYPE);
    const waited = callIds(PENDING_TOOL_EVENT_TYPE);
    return log
      .getAdapterEvents({ type: TOOL_CALL_EVENT_TYPE })
      .map(event => event.data as Omit<PendingTool, 'waited'>)
      .filter(
        call => call.turnKey === options.turnKey && !done.has(call.toolCallId),
      )
      .map(call => ({ ...call, waited: waited.has(call.toolCallId) }));
  }

  /**
   * Records that a turn reached Codex.
   */
  private async recordCodexTurn(options: {
    turnKey: string;
    codexTurnId: string;
  }): Promise<void> {
    await this.context.log.append({
      type: TURN_EVENT_TYPE,
      id: `codex-turn:${options.turnKey}:${options.codexTurnId}`,
      data: { turnKey: options.turnKey, codexTurnId: options.codexTurnId },
    });
  }

  /**
   * Whether a turn reached Codex in an earlier drive.
   */
  private hasCodexTurn(options: { turn: HarnessV2LogTurn }): boolean {
    const turnKey = getTurnKey(options);
    return this.context.log
      .getAdapterEvents({ type: TURN_EVENT_TYPE })
      .some(event => (event.data as { turnKey?: unknown }).turnKey === turnKey);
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
   * turn that had not finished a step yet still finishes one.
   */
  private async finishCancelledTurn(options: {
    turn: HarnessV2LogTurn;
    active?: ActiveTurn;
  }): Promise<void> {
    const turnKey = getTurnKey(options);
    if (options.active?.step != null) {
      await this.finishOpenStep({
        active: options.active,
        finishReason: cancelledFinishReason(),
      });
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
    const turnKey = getTurnKey(options);
    await this.closeUnusedReruns({ turnKey });
    const totalUsage = mergeHarnessV2Usage(
      this.getSteps({ turnKey }).map(step => step.usage),
    );
    await this.context.finishTurn({
      finishReason: options.finishReason,
      totalUsage,
      ...(options.error != null && { error: options.error }),
    });
  }

  /**
   * Emits a JSON-RPC notification from a sub-agent or sub-agent activity item
   * as a `raw` stream part without touching the main turn's step state.
   */
  private emitSubAgentNotification(
    notification: CodexAppServerNotification,
  ): void {
    this.emit([
      {
        type: 'raw',
        rawValue: {
          method: notification.method,
          params: (notification.params ?? null) as JSONValue,
        },
      },
    ]);
  }

  /**
   * Emits stream parts of the running turn.
   */
  private emit(parts: ReadonlyArray<HarnessV2StreamPart>): void {
    for (const part of parts) this.context.unsafeEmit(part);
  }
}

/**
 * MCP servers of a turn: their host connections and the tools that the
 * discovery effect recorded.
 */
type TurnMcp = {
  /**
   * Key of the turn.
   */
  turnKey: string;

  /**
   * Host connections to the servers.
   */
  runtime: CodexMcpRuntime;

  /**
   * Tools and instructions of the servers.
   */
  catalog: CodexMcpCatalog;
};

/**
 * Codex thread of the session.
 */
type CodexThread = {
  /**
   * ID of the thread.
   */
  threadId: string;

  /**
   * Dynamic tool names of the app's tools and those of its MCP servers,
   * fixed when the thread started.
   */
  tools: ReadonlyArray<CodexDynamicTool>;

  /**
   * Developer instructions that the model has, if known.
   */
  instructions?: string;
};

/**
 * Tool call whose outcome did not reach Codex.
 */
type PendingTool = {
  /**
   * Key of the turn of the call.
   */
  turnKey: string;

  /**
   * Codex's ID of the call.
   */
  toolCallId: string;

  /**
   * Name of the tool.
   */
  toolName: string;

  /**
   * Input of the call.
   */
  input: JSONValue;

  /**
   * Whether the call is a call of one of Codex's built-in tools, rather than
   * of one of the app's own tools.
   */
  builtin: boolean;

  /**
   * Whether the call waited for approval, rather than being cut off by a
   * drive that stopped.
   */
  waited: boolean;
};

/**
 * Describes the outcome of a call that waited for approval or that a stopped
 * drive cut off, for the message that continues the Codex turn. A call that
 * is suspended again needs a client-side result, which is not supported.
 */
function describePendingToolOutcome(options: {
  pendingTool: PendingTool;
  output: HarnessV2ToolExecutionOutput;
}): string {
  const { pendingTool, output } = options;
  const call = pendingTool.waited
    ? `Your ${pendingTool.toolName} call (ID ${pendingTool.toolCallId}) was paused until the user responded.`
    : `Your ${pendingTool.toolName} call (ID ${pendingTool.toolCallId}) was interrupted before its result reached you.`;
  if (output.type === 'suspended') {
    return `${call} The ${pendingTool.toolName} tool must be executed by the client, which is not supported.\nDo not call it again; continue without it.`;
  }
  if (output.type === 'denied') {
    return `${call} The user denied it: ${output.reason}\nDo not call it again; continue without it.`;
  }
  if (output.type === 'interrupted') {
    if (output.partial == null) {
      return `${call} It was not run again, so it may or may not have taken effect. Check whether it did before you call the tool again.`;
    }
    const partialText = toCodexToolText({
      type: 'result',
      value: output.partial,
    });
    return `${call} It was not run again, so it may or may not have taken effect. Its last partial output before interruption was:\n${partialText}\nCheck whether it took effect before you call the tool again.`;
  }
  const ran = pendingTool.waited ? 'It then ran' : 'It then ran again';
  const text = toCodexToolText(output);
  return output.type === 'error' || !toCodexToolResponse(output).success
    ? `${call} ${ran} and failed:\n${text}\nThis is the outcome of that call, so do not call it again just to retry it.`
    : `${call} ${ran}. This is its result:\n${text}\nUse this result and continue; do not repeat this exact call.`;
}

/**
 * Describes the outcome of a `request_user_input` (`askUserQuestions`) call
 * whose response did not reach Codex before the drive stopped, for the message
 * that continues the Codex turn.
 */
function describePendingQuestionOutcome(options: {
  pendingTool: PendingTool;
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>;
}): string {
  const { pendingTool, output } = options;
  const call = pendingTool.waited
    ? `Your ${CODEX_NATIVE_QUESTION_TOOL_NAME} call (ID ${pendingTool.toolCallId}) was paused until the user responded.`
    : `Your ${CODEX_NATIVE_QUESTION_TOOL_NAME} call (ID ${pendingTool.toolCallId}) was interrupted before its result reached you.`;
  if (output.type === 'denied') {
    return `${call} It was not run. ${output.reason}\nDo not call it again; continue without it.`;
  }
  if (output.type === 'error') {
    return `${call} It failed:\n${output.error.message}\nThis is the outcome of that call, so do not call it again just to retry it.`;
  }
  if (output.type === 'interrupted') {
    return `${call} It was interrupted before the user responded. Ask the user again if you still need their input.`;
  }
  const raw = output.value.raw as HarnessV2QuestionsToolOutput;
  if (raw.action === 'declined' || raw.action === 'cancelled') {
    return `${call} The user ${raw.action} the questions.\nDo not call it again; continue without it.`;
  }
  const response = toCodexUserInputResponse({
    input: pendingTool.input as HarnessV2QuestionsToolInput,
    output: raw,
  });
  return `${call} The user responded. This is its result:\n${JSON.stringify(response)}\nUse this result and continue; do not repeat this exact call.`;
}

/**
 * Describes the outcome of a built-in tool call that waited for approval or
 * that a stopped drive cut off, for the message that continues the Codex
 * turn. An approved call runs once the model repeats it.
 */
function describePendingBuiltinOutcome(options: {
  pendingTool: PendingTool;
  gate: Exclude<HarnessV2ToolGateOutput, { type: 'suspended' }>;
}): string {
  const { pendingTool, gate } = options;
  const call = pendingTool.waited
    ? `Your ${pendingTool.toolName} call (ID ${pendingTool.toolCallId}) was paused until the user responded.`
    : `Your ${pendingTool.toolName} call (ID ${pendingTool.toolCallId}) was interrupted before its result reached you.`;
  if (gate.type === 'denied') {
    return `${call} It was not run. ${gate.reason}\nDo not run it again; continue without it.`;
  }
  return `${call} The user approved it. Run it again with exactly the same input to complete it.`;
}

/**
 * Reports the outcome of a built-in tool call that Codex ran.
 */
async function reportBuiltinOutcome(options: {
  gate: ApprovedGate;
  item: Extract<CodexItem, { type: 'commandExecution' | 'fileChange' }>;
}): Promise<void> {
  const { gate, item } = options;
  if (item.type === 'commandExecution') {
    if (item.status !== 'completed' && item.status !== 'failed') {
      await gate.error({
        message: `The command ended with status ${item.status}.`,
      });
      return;
    }
    await gate.result({
      raw: {
        exitCode: item.exitCode ?? null,
        output: item.aggregatedOutput ?? '',
      },
      isError: item.status === 'failed',
    });
    return;
  }
  if (item.status !== 'completed') {
    await gate.error({
      message: `The file change ended with status ${item.status}.`,
    });
    return;
  }
  await gate.result({
    raw: { paths: item.changes.map(change => change.path) },
  });
}

/**
 * Whether a notification belongs to the currently running Codex turn.
 * Notifications of other threads, e.g. those of subagents, and of other turns
 * are skipped.
 */
function isActiveTurn(options: {
  active: ActiveTurn;
  scope: { threadId: string; turnId: string };
}): boolean {
  const { active, scope } = options;
  return (
    active.codexTurnId != null &&
    scope.threadId === active.threadId &&
    scope.turnId === active.codexTurnId
  );
}

/**
 * Whether a notification belongs to any Codex turn started during the active
 * host turn, including earlier Codex turns whose background terminals or
 * sub-agents may complete after their spawning Codex turn ended.
 */
function isHostTurnScope(options: {
  active: ActiveTurn;
  scope: { threadId: string; turnId: string };
}): boolean {
  const { active, scope } = options;
  return (
    scope.threadId === active.threadId && active.codexTurnIds.has(scope.turnId)
  );
}

/**
 * Finish reason of a step whose model response ended: tool calls when it
 * made any, otherwise a stop.
 */
function stepFinishReason(step: Step): HarnessV2FinishReason {
  return step.toolItemIds.size > 0
    ? { unified: 'tool-calls', raw: undefined }
    : { unified: 'stop', raw: undefined };
}

/**
 * Developer instructions of a turn: its own, those of the trusted instruction
 * file of the work directory, those of its MCP servers, and the final message
 * instruction.
 */
function getDeveloperInstructions(options: {
  settings: HarnessV2TurnSettings;
  workDir: string;
  workDirInstructions: CodexWorkDirResources['instructions'];
  catalog?: CodexMcpCatalog;
}): string {
  const { settings, workDir, workDirInstructions, catalog } = options;
  return [
    settings.instructions,
    workDirInstructions == null
      ? undefined
      : `# AGENTS.md instructions for ${workDir}\n\n<INSTRUCTIONS>\n${workDirInstructions.content}\n</INSTRUCTIONS>`,
    ...(catalog?.servers ?? []).map(server => server.instructions),
    FINAL_MESSAGE_INSTRUCTION,
  ]
    .filter(instruction => instruction != null && instruction.length > 0)
    .join('\n\n');
}

/**
 * Model of a turn, with the provider prefix that AI Gateway expects.
 */
function getModel(options: {
  settings: HarnessV2TurnSettings;
  provider: CodexModelProvider;
}): string {
  const model = options.settings.model ?? DEFAULT_MODEL;
  return options.provider.gateway && !model.includes('/')
    ? `openai/${model}`
    : model;
}

/**
 * Reasoning effort of a turn, among those that Codex lists for the model, or
 * any reasoning level for a model that Codex does not know. Nothing for a
 * turn without a reasoning setting, so that the model's default applies.
 */
async function getEffort(options: {
  server: CodexAppServer;
  model: string;
  reasoning?: HarnessV2Reasoning;
  warnings: HarnessV2CallWarning[];
}): Promise<string | undefined> {
  const { server, model, reasoning, warnings } = options;
  if (!isCustomReasoningV2(reasoning)) return undefined;
  const response = codexModelListResponseSchema.parse(
    await server.request({
      method: 'model/list',
      params: { includeHidden: true },
    }),
  );
  const id = model.replace(/^openai\//, '');
  const listed = response.data.find(
    entry => entry.id === id || entry.model === id,
  );
  const supported = new Set(
    listed?.supportedReasoningEfforts.map(entry => entry.reasoningEffort) ??
      CODEX_REASONING_LEVELS,
  );
  const effortMap: Partial<Record<HarnessReasoningLevelV2 | 'none', string>> =
    {};
  for (const level of CODEX_REASONING_LEVELS) {
    if (supported.has(level)) effortMap[level] = level;
  }
  return mapReasoningToHarnessEffortV2({ reasoning, effortMap, warnings });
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
 * JSON Schema that Codex constrains the final message of a turn to. Codex
 * needs a schema for JSON output and uses OpenAI's strict mode, so every
 * object of the schema must list all its properties as required and disallow
 * additional properties.
 */
function getOutputSchema(options: {
  responseFormat?: HarnessV2ResponseFormat;
}): JSONSchema7 | undefined {
  const { responseFormat } = options;
  if (responseFormat?.type !== 'json') return undefined;
  if (responseFormat.schema == null) {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: 'codex',
      message: 'Codex needs a JSON schema for structured output.',
    });
  }
  return responseFormat.schema;
}

/**
 * Rejects a trust policy the adapter cannot follow. Codex's settings files
 * of the work directory, `.codex/config.toml` and `.codex/rules`, can change
 * the model provider and run commands without an approval request, which the
 * adapter must keep in its own hands.
 */
function assertSupportedTrustPolicy(trustPolicy: HarnessV2TrustPolicy): void {
  if (trustPolicy.workDirHarnessSettings) {
    throw new HarnessCapabilityUnsupportedError({
      message:
        "Harness 'codex' does not support `sandboxConfig.trustPolicy.workDirHarnessSettings`: Codex's `.codex/config.toml` and `.codex/rules` can change the model provider and run commands without an approval request.",
      harnessId: 'codex',
    });
  }
}

/**
 * Finish reason of a cancelled step or turn.
 */
function cancelledFinishReason(): HarnessV2FinishReason {
  return { unified: 'cancelled', raw: undefined };
}

/**
 * Returns whether two JSON values are structurally equal, regardless of object
 * key order.
 */
function isSameJSONValue(options: { left: unknown; right: unknown }): boolean {
  const { left, right } = options;
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) =>
        isSameJSONValue({ left: value, right: right[index] }),
      )
    );
  }
  if (
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    left == null ||
    right == null
  ) {
    return false;
  }
  const leftObject = left as Readonly<Record<string, unknown>>;
  const rightObject = right as Readonly<Record<string, unknown>>;
  const leftKeys = Object.keys(leftObject).filter(
    key => leftObject[key] !== undefined,
  );
  const rightKeys = Object.keys(rightObject).filter(
    key => rightObject[key] !== undefined,
  );
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      key =>
        Object.hasOwn(rightObject, key) &&
        isSameJSONValue({ left: leftObject[key], right: rightObject[key] }),
    )
  );
}
