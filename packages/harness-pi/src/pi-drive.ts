import {
  createEmptyHarnessV2Usage,
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  HarnessCancellationError,
  HarnessCapabilityUnsupportedError,
  HarnessEffectError,
  HARNESS_V2_QUESTIONS_TOOL,
  harnessV2QuestionsToolInputSchema,
  mergeHarnessV2Usage,
  type HarnessV2CallWarning,
  type HarnessV2DriveContext,
  type HarnessV2EffectContext,
  type HarnessV2EffectOutput,
  type HarnessV2FinishReason,
  type HarnessV2Reasoning,
  type HarnessV2ToolExecutionOutput,
  type HarnessV2ToolExecutionValue,
  type HarnessV2TurnSettings,
  type HarnessV2Usage,
} from '@ai-sdk/harness';
import {
  extractHarnessPromptContent,
  isCustomReasoningV2,
  mapReasoningToHarnessEffortV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
  type HarnessPromptContentPart,
  type HarnessReasoningLevelV2,
} from '@ai-sdk/harness/utils';
import type { JSONSchema7 } from '@ai-sdk/provider';
import type { UserModelMessage } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  createSyntheticSourceInfo,
  type ProviderConfig,
  type Skill,
} from '@earendil-works/pi-coding-agent';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Agent,
  type AgentEvent,
  type AgentToolResult,
  type StreamFn,
} from '@earendil-works/pi-agent-core';
import {
  clampThinkingLevel,
  createAssistantMessageEventStream,
  getSupportedThinkingLevels,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Message,
  type Model,
  type ModelThinkingLevel,
  type SimpleStreamOptions,
  type TranscriptContext,
  type UserMessage,
} from '@earendil-works/pi-ai';
import {
  PI_BUILTIN_TOOL_DEFINITIONS,
  createPiBuiltinToolExecutors,
  isPiBuiltinToolName,
  type PiBuiltinAgentTool,
  type PiBuiltinToolExecutors,
  type PiBuiltinToolInput,
  type PiBuiltinToolName,
  type PiToolSandbox,
} from './pi-builtin-tools';
import { createPiHostAgentTool, type PiHostAgentTool } from './pi-host-tools';
import {
  getPendingSteers,
  hasPendingCancel,
  readPiLogState,
  restorePiTranscript,
  type PiLogState,
  type PiModelEffectInput,
  type PiPromptSubmission,
  type PiRecorded,
  type PiRestoredTranscript,
} from './pi-log-state';
import {
  createPiModelRuntime,
  type PiCacheRetention,
  type PiModelRuntime,
} from './pi-model-runtime';
import {
  createPiMcpRuntime,
  toPiMcpToolValue,
  type PiMcpAgentTool,
  type PiMcpRuntime,
} from './pi-mcp';
import { buildPiSystemPrompt } from './pi-system-prompt';
import { createPiStreamPartTranslator } from './pi-stream-parts';
import {
  describeToolFailure,
  toAgentToolResult,
  toBuiltinToolValue,
} from './pi-tool-results';
import {
  extractLoadedPiToolNames,
  formatPiToolSearchResult,
  PI_TOOL_SEARCH_TOOL_NAME,
  searchPiDeferredTools,
  type PiDeferredToolEntry,
  type PiToolSearchInput,
} from './pi-tool-search';
import { hydratePiSandboxSkills } from './pi-skills';
import { toHarnessFinishReason, toHarnessUsage } from './pi-usage';
import { toJSONValue } from './to-json-value';

/**
 * Finish reason of a turn the user cancelled, and of the step whose model
 * call the cancel cut off.
 */
const CANCELLED_FINISH_REASON: HarnessV2FinishReason = {
  unified: 'cancelled',
  raw: undefined,
};

/**
 * Converts a normalized harness prompt content part into a Pi content block.
 */
function toPiContentPart(
  part: HarnessPromptContentPart,
):
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string } {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'image':
      return { type: 'image', data: part.data, mimeType: part.mediaType };
    case 'image-url':
      throw new HarnessCapabilityUnsupportedError({
        harnessId: 'pi',
        message:
          "Harness 'pi' does not support remote image URLs in user messages. Pass inline images as bytes, base64 strings, or data URLs.",
      });
  }
}

/**
 * Converts a prompt's user message into a Pi user message. Text parts become
 * Pi text content, and image parts and image file parts become Pi image
 * content, in their original order. Images must be inline (bytes, base64 or a
 * base64 data URL); other content throws a
 * `HarnessCapabilityUnsupportedError`.
 */
export function toPiUserMessage(options: {
  /**
   * User message of the prompt submission.
   */
  message: UserModelMessage;

  /**
   * Timestamp of the Pi message.
   */
  timestamp: number;
}): UserMessage {
  const { message, timestamp } = options;
  const content = extractHarnessPromptContent({ prompt: message });
  if (typeof content === 'string') {
    return { role: 'user', content, timestamp };
  }
  return {
    role: 'user',
    content: content.map(toPiContentPart),
    timestamp,
  };
}

/**
 * Merges one or more prompt user messages into a single Pi user message.
 * Text-only messages are concatenated with a blank line (`\n\n`); when any
 * message contains image parts, all parts are combined into one content array
 * with `\n\n` text separators between prompts.
 */
function toMergedPiUserMessage(options: {
  /**
   * User messages of the merged prompt submissions, in log order.
   */
  messages: readonly UserModelMessage[];

  /**
   * Timestamp of the Pi message.
   */
  timestamp: number;
}): UserMessage {
  const { messages, timestamp } = options;
  if (messages.length === 1) {
    return toPiUserMessage({ message: messages[0], timestamp });
  }
  const extracted = messages.map(message =>
    extractHarnessPromptContent({ prompt: message }),
  );
  if (extracted.every(content => typeof content === 'string')) {
    return { role: 'user', content: extracted.join('\n\n'), timestamp };
  }
  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  > = [];
  for (let index = 0; index < extracted.length; index++) {
    if (index > 0) parts.push({ type: 'text', text: '\n\n' });
    const content = extracted[index];
    if (typeof content === 'string') {
      parts.push({ type: 'text', text: content });
    } else {
      for (const part of content) {
        parts.push(toPiContentPart(part));
      }
    }
  }
  return { role: 'user', content: parts, timestamp };
}

/**
 * Resolves Pi's `ModelThinkingLevel` for a turn. Inherits Pi coding agent's
 * default (`clampThinkingLevel(model, 'medium')`) when `reasoning` is omitted
 * or `'provider-default'`, and otherwise maps through the shared helper against
 * the model's supported thinking levels.
 */
export function resolvePiThinkingLevel(options: {
  model: Model<Api>;
  reasoning?: HarnessV2Reasoning;
  warnings?: HarnessV2CallWarning[];
}): ModelThinkingLevel {
  const { model, reasoning, warnings } = options;
  if (!isCustomReasoningV2(reasoning)) {
    return clampThinkingLevel(model, 'medium');
  }
  const effortMap: Partial<
    Record<HarnessReasoningLevelV2 | 'none', ModelThinkingLevel>
  > = {};
  for (const level of getSupportedThinkingLevels(model)) {
    effortMap[level === 'off' ? 'none' : level] = level;
  }
  return (
    mapReasoningToHarnessEffortV2({
      reasoning,
      effortMap,
      warnings,
    }) ?? clampThinkingLevel(model, 'medium')
  );
}

/**
 * Returns the reason of a Pi `done` event for a successful model response.
 */
function toDoneReason(options: {
  /**
   * Model response.
   */
  message: AssistantMessage;
}): 'stop' | 'length' | 'toolUse' | 'deferred' {
  const { stopReason } = options.message;
  return stopReason === 'length' ||
    stopReason === 'toolUse' ||
    stopReason === 'deferred'
    ? stopReason
    : 'stop';
}

/**
 * Creates the failed model response Pi places in the transcript when a model
 * call failed or the drive stopped during it.
 */
function createErrorResponse(options: {
  /**
   * Model of the failed call.
   */
  model: Model<Api>;

  /**
   * Error message.
   */
  message: string;

  /**
   * Whether the call was aborted rather than failed.
   */
  aborted: boolean;
}): AssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: options.model.api,
    provider: options.model.provider,
    model: options.model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: options.aborted ? 'aborted' : 'error',
    errorMessage: options.message,
    timestamp: Date.now(),
  };
}

/**
 * Returns the message of an unknown thrown value.
 */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Normalizes a Pi built-in tool path string before policy evaluation.
 *
 * Strips all leading `@` mention prefixes and converts `file://` URLs with
 * POSIX `fileURLToPath`, so the path evaluated by policy matches the path
 * executed by Pi built-in tools without allowing repeated `@` prefixes to
 * bypass policy.
 */
export function normalizePiToolPath(path: string): string {
  let normalized = path
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .trim()
    .replace(/^@+/, '');
  if (normalized.startsWith('file://')) {
    try {
      normalized = fileURLToPath(normalized, { windows: false });
    } catch {
      /*
       * Keep the raw string when `file://` is malformed so the underlying tool
       * or policy can reject it.
       */
    }
  }
  return normalized;
}

/**
 * Returns a copy of a Pi built-in tool input with its `path` normalized.
 */
function normalizePiBuiltinInput<INPUT>(input: INPUT): INPUT {
  if (input != null && typeof input === 'object' && !Array.isArray(input)) {
    const rawPath = (input as { path?: unknown }).path;
    if (typeof rawPath === 'string') {
      const normalizedPath = normalizePiToolPath(rawPath);
      if (normalizedPath !== rawPath) {
        return {
          ...(input as Record<string, unknown>),
          path: normalizedPath,
        } as INPUT;
      }
    }
  }
  return input;
}

/**
 * Options for constructing a `PiDrive` instance.
 */
export type PiDriveOptions = {
  /**
   * ID of the driven session.
   */
  sessionId: string;

  /**
   * Host capabilities of this drive.
   */
  context: HarnessV2DriveContext;

  /**
   * Model access of this drive. When omitted, created from
   * `context.authentication()` at the start of `run()`.
   */
  runtime?: PiModelRuntime;

  /**
   * Custom Pi provider configurations keyed by provider ID.
   */
  providers?: Readonly<Record<string, ProviderConfig>>;

  /**
   * Default prompt cache retention for model requests.
   */
  cacheRetention?: PiCacheRetention;
};

/**
 * One drive of a Pi session: rebuilds Pi's agent from the log, runs what is
 * left of the current turn, then runs a turn for every pending prompt.
 *
 * The transcript is an exact fold of the log (see `PiModelEffectInput`). Pi
 * re-enters the last recorded model call of an unfinished turn, so the steps
 * of that turn replay against recorded effects and the rest runs for real.
 * Every model call is the effect `model:${ordinal}` with `replay: 'safe'`,
 * and every tool call goes through `executeBuiltinTool()` or
 * `executeHostTool()` or `executeMcpTool()`. A step ends at Pi's `turn_end` event, a turn when
 * Pi's run for its prompt settled.
 *
 * The drive halts, without finishing the current turn, when the drive must
 * stop, when an effect reports that the drive is yielding, or when a drive
 * context call rejects. A rejection is rethrown from `run()` once Pi
 * settled, because Pi itself turns errors thrown by tools and stream
 * functions into model-visible results.
 *
 * A cancel of the running turn, noticed through the log's `onAppend()`,
 * aborts Pi's run and the turn's built-in tools, while host tools finish.
 * Effects it cuts off throw `HarnessCancellationError`, so they are recorded
 * as interrupted. Once Pi settled, the turn finishes with finish reason
 * `cancelled` and Pi's agent is rebuilt from the log, so the next turn
 * starts from exactly what the log recorded. A cancel that is already
 * waiting when the drive starts finishes the resumed turn without running
 * it.
 *
 * A host tool call that waits for a user's approval suspends the turn: the
 * call gets a placeholder result, the step's other tool calls still run (so
 * each call that needs approval requests it in this drive), Pi's step end
 * finishes the step, and the next model call is refused, which ends Pi's
 * run without finishing the turn. A later drive re-enters the step's model
 * call, which replays, and runs its tool calls again with their approval
 * responses. The placeholder results never reach the log.
 */
export class PiDrive {
  /**
   * Host capabilities of this drive.
   */
  private readonly context: HarnessV2DriveContext;

  /**
   * ID of the driven session, forwarded to Pi for provider prompt caching.
   */
  private readonly sessionId: string;

  /**
   * Model access of this drive, lazily created from `context.authentication()`
   * when not injected.
   */
  private runtime: PiModelRuntime | undefined;

  /**
   * Custom Pi provider configurations keyed by provider ID.
   */
  private readonly providers:
    | Readonly<Record<string, ProviderConfig>>
    | undefined;

  /**
   * Default prompt cache retention for model requests.
   */
  private readonly cacheRetention: PiCacheRetention | undefined;

  /**
   * Pi's agent, created once the log was read.
   */
  private agent: Agent | undefined;

  /**
   * Unsubscribes from the events of the current Pi agent.
   */
  private unsubscribeAgent: (() => void) | undefined;

  /**
   * Session state read from the log, refreshed before each new prompt.
   */
  private state: PiLogState = {
    prompts: [],
    pendingPrompts: [],
    modelEffects: [],
    toolOutputs: new Map(),
    loadedDeferredToolNames: new Set(),
  };

  /**
   * Number of leading transcript messages already recorded by model effects.
   */
  private recorded = 0;

  /**
   * Ordinal of the next model call.
   */
  private nextModelOrdinal = 0;

  /**
   * Ordinal of the latest model call, i.e. of the step that is running.
   */
  private stepOrdinal = 0;

  /**
   * Ordinal of the current turn's first model call, from which step numbers
   * count.
   */
  private turnFirstOrdinal = 0;

  /**
   * Usage of the current turn's finished steps.
   */
  private turnUsage: HarnessV2Usage = createEmptyHarnessV2Usage();

  /**
   * Latest model response of the current turn.
   */
  private lastResponse: AssistantMessage | undefined;

  /**
   * Names of the current turn's host tools, which take precedence over
   * built-in tools of the same name.
   */
  private hostToolNames = new Set<string>();

  /**
   * Pending reasoning compatibility warnings emitted on the next model call.
   */
  private pendingReasoningWarnings: HarnessV2CallWarning[] = [];

  /**
   * Connections of the current turn, never shared with another session.
   */
  private mcpRuntime: PiMcpRuntime | undefined;
  /**
   * Executable tools reconstructed from the current turn's recorded catalog.
   */
  private mcpTools: PiMcpAgentTool[] = [];

  /**
   * Deferred tool names already loaded by `tool_search` in this session.
   */
  private loadedDeferredToolNames = new Set<string>();

  /**
   * Whether `agent.state.tools` changed during the current step and must be
   * pushed into Pi's running agent loop before the next step.
   */
  private toolsDirty = false;

  /**
   * Merged Pi messages handed to Pi whose delivery no model call recorded yet,
   * paired with the submission IDs each message delivers.
   */
  private readonly handed: Array<{ ids: string[]; message: Message }> = [];

  /**
   * IDs of every prompt handed to Pi in this drive. A handed prompt stays
   * pending in the log until a model call's start commits, so it must not be
   * handed again in the meantime.
   */
  private readonly given = new Set<string>();

  /**
   * Whether the drive halted and must start no more work.
   */
  private halted = false;

  /**
   * Whether the user cancelled the current turn.
   */
  private turnCancelled = false;

  /**
   * Whether a host tool call of the current turn waits for a user's
   * approval, so the turn's run ends after the current step.
   */
  private turnSuspended = false;

  /**
   * Aborted when the user cancels the current turn, to stop its built-in
   * tools.
   */
  private turnAbortController = new AbortController();

  /**
   * Whether the stream function refused the latest model call without
   * running it, so Pi's step end for it records no step.
   */
  private stepRefused = false;

  /**
   * First drive context rejection, rethrown from `run()`.
   */
  private driveError: { error: unknown } | undefined;

  /**
   * Sandbox session, workDir, and resolved home directory of this drive,
   * resolved once on first use.
   */
  private toolSandbox: Promise<PiToolSandbox> | undefined;

  /**
   * Pi's built-in tools operating on the sandbox of this drive, created on
   * the first built-in tool call.
   */
  private builtinToolExecutors: Promise<PiBuiltinToolExecutors> | undefined;

  /**
   * Creates the drive of a session.
   */
  constructor(options: PiDriveOptions) {
    this.sessionId = options.sessionId;
    this.context = options.context;
    this.runtime = options.runtime;
    this.providers =
      options.providers != null ? { ...options.providers } : undefined;
    this.cacheRetention = options.cacheRetention;
  }

  /**
   * Returns the drive's model runtime, throwing if accessed before `run()`
   * resolved authentication.
   */
  private getRuntime(): PiModelRuntime {
    if (this.runtime == null) {
      throw new Error('Pi harness: model runtime has not been initialized.');
    }
    return this.runtime;
  }

  /**
   * Runs the drive. Resolves when no work is left, or when the drive halted
   * for a stop or a yield; rejects when a drive context call rejected.
   */
  async run(): Promise<void> {
    const { context } = this;
    if (context.stopAbortSignal.aborted) return;

    if (this.runtime == null) {
      this.runtime = createPiModelRuntime({
        auth: await context.authentication(),
        headers: context.headers,
        providers: this.providers,
        cacheRetention: this.cacheRetention,
      });
    }

    const stopListening = context.log.onAppend(() => this.checkCancel());
    const onStop = () => this.halt();
    context.stopAbortSignal.addEventListener('abort', onStop);

    try {
      const restored = await this.restoreAgent();
      const { currentTurn } = this.state;
      if (currentTurn != null && !currentTurn.ended) {
        if (!restored.resume) {
          await this.runPrompts({ prompts: currentTurn.prompts });
          if (!(await this.finishRun())) return;
        } else {
          this.startTurn({ firstOrdinal: currentTurn.firstModelOrdinal });
          this.turnUsage = this.state.modelEffects
            .filter(
              record =>
                record.ordinal >= currentTurn.firstModelOrdinal &&
                record.ordinal < restored.nextModelOrdinal,
            )
            .reduce(
              (usage, record) =>
                record.output?.type === 'result'
                  ? mergeHarnessV2Usage([
                      usage,
                      toHarnessUsage({
                        usage: record.output.value.usage,
                      }),
                    ])
                  : usage,
              createEmptyHarnessV2Usage(),
            );
          if (
            !this.turnCancelled &&
            (await this.prepareMcp({ prompts: currentTurn.prompts }))
          ) {
            await this.agent!.continue();
          }
          if (!(await this.finishRun())) return;
        }
      }

      for (;;) {
        if (this.halted || context.yieldAbortSignal.aborted) return;
        this.state = this.readState();
        const prompts = this.state.pendingPrompts.filter(
          pending => !this.given.has(pending.id),
        );
        if (prompts.length === 0) return;
        await this.runPrompts({ prompts });
        if (!(await this.finishRun())) return;
      }
    } finally {
      context.stopAbortSignal.removeEventListener('abort', onStop);
      stopListening();
      this.unsubscribeAgent?.();
      await this.mcpRuntime?.close();
    }
  }

  /**
   * Rebuilds Pi's agent from the log: reads the session state, restores the
   * transcript and creates a new agent on it, replacing the previous one.
   * Returns the restored transcript.
   */
  private async restoreAgent(): Promise<PiRestoredTranscript> {
    this.state = this.readState();
    this.loadedDeferredToolNames = new Set(this.state.loadedDeferredToolNames);
    const { currentTurn } = this.state;
    const resumedSettings =
      currentTurn != null && !currentTurn.ended
        ? currentTurn.prompts.at(-1)?.settings
        : undefined;
    const initialSettings =
      resumedSettings ?? this.state.pendingPrompts.at(-1)?.settings;
    this.hostToolNames = new Set(
      initialSettings?.activeTools.map(spec => spec.name),
    );
    const restored = restorePiTranscript({
      state: this.state,
      isBuiltinTool: toolName => this.isBuiltinTool(toolName),
    });
    this.recorded = restored.recorded;
    this.nextModelOrdinal = restored.nextModelOrdinal;

    for (const entry of this.handed.splice(0)) {
      for (const id of entry.ids) {
        this.given.delete(id);
      }
    }

    const [initialSkills, workDirResources] = restored.resume
      ? await Promise.all([
          this.hydrateSkills({ settings: initialSettings }),
          this.loadWorkDirTrustResources(),
        ])
      : [[], { projectContextFiles: [], skills: [] }];
    const mergedInitialSkills = mergeSkillsV2({
      configured: initialSkills,
      workDir: workDirResources.skills,
    });
    this.unsubscribeAgent?.();
    const initialModel = this.resolveModel({ settings: initialSettings });
    const agent = new Agent({
      initialState: {
        systemPrompt: buildPiSystemPrompt({
          settings: initialSettings,
          projectContextFiles: workDirResources.projectContextFiles,
          skills: mergedInitialSkills,
          includeToolSearch: this.shouldExposeToolSearch({
            settings: initialSettings,
          }),
        }),
        model: initialModel,
        thinkingLevel: resolvePiThinkingLevel({
          model: initialModel,
          reasoning: initialSettings?.reasoning,
        }),
        tools: this.createAgentTools({ settings: initialSettings }),
        messages: restored.messages,
      },
      streamFn: this.stream,
      prepareNextTurn: () => {
        if (!this.toolsDirty || this.agent == null) return;
        this.toolsDirty = false;
        return {
          context: {
            messages: this.agent.state.messages.slice(),
            tools: this.agent.state.tools.slice(),
          },
        };
      },
      sessionId: this.sessionId,
      toolExecution: 'sequential',
      steeringMode: 'all',
      followUpMode: 'one-at-a-time',
    });
    this.agent = agent;
    this.unsubscribeAgent = agent.subscribe(event => this.onAgentEvent(event));
    return restored;
  }

  /**
   * Looks up the session state in the log.
   */
  private readState(): PiLogState {
    return readPiLogState({ log: this.context.log });
  }

  /**
   * Hands one or more pending prompts to Pi as a single turn, with the model,
   * instructions and tools of the latest prompt's settings, and resolves once
   * Pi's run for it settled.
   */
  private async runPrompts(options: {
    /**
     * Prompts that start the turn, in log order.
     */
    prompts: readonly PiPromptSubmission[];
  }): Promise<void> {
    const agent = this.agent!;
    const { prompts } = options;
    const settings = prompts.at(-1)!.settings;
    this.startTurn({ firstOrdinal: this.nextModelOrdinal });
    for (const prompt of prompts) {
      this.given.add(prompt.id);
    }
    const submissionIds = prompts.map(prompt => prompt.id);
    const delivery = await this.guard(
      this.context.effect({
        key: `turn:${prompts.at(-1)!.id}`,
        name: 'turn',
        replay: 'safe',
        input: {
          submissionIds,
          firstModelOrdinal: this.turnFirstOrdinal,
        },
        deliveredSubmissionIds: submissionIds,
        fn: async () => null,
      }),
    );
    if (delivery.type === 'error') throw new Error(delivery.error.message);
    if (delivery.type === 'interrupted') {
      if (!this.turnCancelled) this.halt();
      return;
    }
    if (!(await this.prepareMcp({ prompts }))) return;
    const message = toMergedPiUserMessage({
      messages: prompts.map(prompt => prompt.message),
      timestamp: Date.now(),
    });
    this.hostToolNames = new Set(settings.activeTools.map(spec => spec.name));
    const [hydratedSkills, workDirResources] = await Promise.all([
      this.hydrateSkills({ settings }),
      this.loadWorkDirTrustResources(),
    ]);
    if (this.halted || this.turnCancelled) return;
    const mergedSkills = mergeSkillsV2({
      configured: hydratedSkills,
      workDir: workDirResources.skills,
    });
    this.setSystemPrompt({
      systemPrompt: buildPiSystemPrompt({
        settings,
        projectContextFiles: workDirResources.projectContextFiles,
        skills: mergedSkills,
        includeToolSearch: this.shouldExposeToolSearch({ settings }),
      }),
    });
    const turnModel = this.resolveModel({ settings });
    const reasoningWarnings: HarnessV2CallWarning[] = [];
    agent.state.model = turnModel;
    agent.state.thinkingLevel = resolvePiThinkingLevel({
      model: turnModel,
      reasoning: settings.reasoning,
      warnings: reasoningWarnings,
    });
    this.pendingReasoningWarnings = reasoningWarnings;
    agent.state.tools = this.createAgentTools({ settings });
    await agent.prompt(message);
  }

  /**
   * Records or restores discovery before Pi sees tools. Discovery delivers
   * all prompts of the turn so failures and cancellation can finish a
   * zero-step turn.
   */
  private async prepareMcp(options: {
    prompts: readonly PiPromptSubmission[];
  }): Promise<boolean> {
    await this.mcpRuntime?.close();
    this.mcpRuntime = undefined;
    this.mcpTools = [];
    const { prompts } = options;
    const settings = prompts.at(-1)!.settings;
    const { mcpServers } = settings;
    if (mcpServers == null || Object.keys(mcpServers).length === 0) {
      this.setMcpInstructions({ instructions: '' });
      this.agent!.state.tools = this.createAgentTools({
        settings,
      });
      return true;
    }
    const runtime = createPiMcpRuntime({
      mcpServers,
      abortSignal: AbortSignal.any([
        this.context.stopAbortSignal,
        this.turnAbortController.signal,
      ]),
    });
    this.mcpRuntime = runtime;
    const submissionIds = prompts.map(prompt => prompt.id);
    const output = await this.guard(
      this.context.effect({
        key: `mcp-discovery:${prompts.at(-1)!.id}`,
        name: 'mcp.discovery',
        replay: 'safe',
        input: {
          submissionIds,
          firstModelOrdinal: this.turnFirstOrdinal,
        },
        fn: ({ abortSignal }) =>
          this.translateCancel(() =>
            runtime.discover({
              abortSignal: AbortSignal.any([
                abortSignal,
                this.turnAbortController.signal,
              ]),
            }),
          ),
      }),
    );
    if (output.type === 'error') throw new Error(output.error.message);
    if (output.type === 'interrupted') {
      if (!this.turnCancelled) this.halt();
      return false;
    }
    const hostNames = new Set(settings.activeTools.map(tool => tool.name));
    const names = new Set<string>();
    this.mcpTools = runtime
      .createTools({ catalog: output.value })
      .filter(entry => !hostNames.has(entry.tool.name))
      .map(entry => {
        const { tool } = entry;
        if (
          isPiBuiltinToolName(tool.name) ||
          tool.name === PI_TOOL_SEARCH_TOOL_NAME ||
          names.has(tool.name)
        )
          throw new Error('Pi MCP tool names collide with another tool.');
        names.add(tool.name);
        return {
          ...entry,
          tool: {
            ...tool,
            execute: async (toolCallId, input) => {
              this.throwIfHalted();
              const result = await this.guard(
                this.context.executeMcpTool({
                  toolCallId,
                  toolName: tool.name,
                  input: toJSONValue({ value: input }),
                  execute: ({ abortSignal }) =>
                    this.translateCancel(async () =>
                      toPiMcpToolValue({
                        result: await tool.execute(
                          toolCallId,
                          input,
                          AbortSignal.any([
                            abortSignal,
                            this.turnAbortController.signal,
                          ]),
                        ),
                      }),
                    ),
                }),
              );
              return this.toToolResult({
                output: result,
                toolName: tool.name,
                builtin: false,
              });
            },
          },
        };
      });
    const instructions = output.value.servers
      .map(server => server.instructions ?? '')
      .filter(Boolean)
      .join('\n\n');
    this.setMcpInstructions({ instructions });
    this.agent!.state.tools = this.createAgentTools({
      settings,
    });
    return true;
  }

  /**
   * Updates the agent's base system prompt if it changed from the current
   * system prompt in the transcript, avoiding duplicate system messages across
   * turns or replays.
   */
  private setSystemPrompt(options: { systemPrompt: string }): void {
    const agent = this.agent!;
    if (agent.state.systemPrompt === options.systemPrompt) return;
    if (
      agent.state.messages.length === 0 ||
      (agent.state.messages.length === 1 &&
        agent.state.messages[0].role === 'system')
    ) {
      agent.state.messages = [
        {
          role: 'system',
          content: options.systemPrompt,
          timestamp: Date.now(),
        },
      ];
      return;
    }
    agent.state.messages = [
      ...agent.state.messages,
      {
        role: 'system',
        content: options.systemPrompt,
        timestamp: Date.now(),
      },
    ];
  }

  /**
   * Replaces a named system section instead of appending duplicate server
   * instructions on every turn or when re-entering a recorded model call.
   */
  private setMcpInstructions(options: { instructions: string }): void {
    const messages = this.agent!.state.messages;
    const current = messages.findLast(
      message =>
        message.role === 'system' && message.sections?.mcp !== undefined,
    );
    const previous =
      current?.role === 'system' ? current.sections?.mcp : undefined;
    const next = options.instructions || null;
    if ((previous ?? null) === next) return;
    this.agent!.state.messages = [
      ...messages,
      {
        role: 'system',
        content: '',
        sections: { mcp: next },
        timestamp: Date.now(),
      },
    ];
  }

  /**
   * Resets the step and usage tracking for a turn whose first model call has
   * the given ordinal, and checks whether the turn is already cancelled.
   */
  private startTurn(options: {
    /**
     * Ordinal of the turn's first model call.
     */
    firstOrdinal: number;
  }): void {
    this.turnFirstOrdinal = options.firstOrdinal;
    this.turnUsage = createEmptyHarnessV2Usage();
    this.lastResponse = undefined;
    this.turnCancelled = false;
    this.turnSuspended = false;
    this.turnAbortController = new AbortController();
    this.checkCancel();
  }

  /**
   * Finishes the current turn after Pi's run settled. Rethrows a drive
   * context rejection, and returns `false` without finishing the turn when
   * the drive halted or a tool call waits for approval. A cancelled turn
   * finishes with finish reason `cancelled`, after which Pi's agent is
   * rebuilt from the log.
   */
  private async finishRun(): Promise<boolean> {
    if (this.driveError != null) throw this.driveError.error;
    if (this.halted) return false;
    if (this.turnSuspended && !this.turnCancelled) return false;
    await this.mcpRuntime?.close();
    this.mcpRuntime = undefined;
    this.mcpTools = [];
    if (this.turnCancelled) {
      await this.context.finishTurn({
        finishReason: CANCELLED_FINISH_REASON,
        totalUsage: this.turnUsage,
      });
      await this.restoreAgent();
      return true;
    }
    await this.context.finishTurn({
      finishReason:
        this.lastResponse == null
          ? { unified: 'other', raw: undefined }
          : toHarnessFinishReason({ message: this.lastResponse }),
      totalUsage: this.turnUsage,
    });
    return true;
  }

  /**
   * Stops the drive: Pi's run is aborted and no further work starts. The
   * first error passed is rethrown from `run()`.
   */
  private halt(options: { error?: unknown } = {}): void {
    if (options.error !== undefined && this.driveError == null) {
      this.driveError = { error: options.error };
    }
    this.halted = true;
    this.agent?.abort();
  }

  /**
   * Cancels the current turn if the log has a cancel waiting for it: Pi's
   * run and the turn's built-in tools are aborted, and the turn finishes
   * once Pi settled.
   */
  private checkCancel(): void {
    if (
      this.halted ||
      this.turnCancelled ||
      !hasPendingCancel({ log: this.context.log })
    ) {
      return;
    }
    this.turnCancelled = true;
    this.turnAbortController.abort();
    this.agent?.abort();
  }

  /**
   * Runs effect work, turning any failure while the turn is cancelled into a
   * `HarnessCancellationError`, so the effect records it as interrupted.
   */
  private async translateCancel<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (this.turnCancelled)
        throw new HarnessCancellationError({ cause: error });
      throw error;
    }
  }

  /**
   * Awaits a drive context call, halting the drive when it rejects.
   */
  private async guard<T>(promise: Promise<T>): Promise<T> {
    try {
      return await promise;
    } catch (error) {
      this.halt({ error });
      throw error;
    }
  }

  /**
   * Throws when the drive halted or the turn was cancelled, so Pi starts no
   * further tool call.
   */
  private throwIfHalted(): void {
    if (this.halted) {
      throw new Error('The drive stopped before this call ran.');
    }
    if (this.turnCancelled) {
      throw new Error('The turn was cancelled before this call ran.');
    }
  }

  /**
   * Resolves the model of a turn, the default model when its settings
   * request none.
   */
  private resolveModel(options: {
    /**
     * Settings of the turn, if there is one.
     */
    settings?: HarnessV2TurnSettings;
  }): Model<Api> {
    return this.getRuntime().resolveModel({
      modelId: options.settings?.model,
    });
  }

  /**
   * Returns whether a tool name refers to one of Pi's built-in tools in the
   * current turn, i.e. one that no host tool of the turn overrides.
   */
  private isBuiltinTool(toolName: string): boolean {
    return (
      (isPiBuiltinToolName(toolName) ||
        toolName === PI_TOOL_SEARCH_TOOL_NAME) &&
      !this.hostToolNames.has(toolName)
    );
  }

  /**
   * Returns all deferred tools (host and MCP) declared for `settings`.
   */
  private getDeferredToolEntries(options: {
    settings?: HarnessV2TurnSettings;
  }): PiDeferredToolEntry[] {
    const specs = options.settings?.activeTools ?? [];
    const deferredHostTools: PiDeferredToolEntry[] = specs
      .filter(spec => spec.deferLoading === true)
      .map(spec => ({
        name: spec.name,
        description: spec.description ?? '',
        inputSchema: spec.inputSchema,
      }));
    const deferredMcpTools: PiDeferredToolEntry[] = this.mcpTools
      .filter(entry => entry.deferLoading)
      .map(entry => ({
        name: entry.tool.name,
        description: entry.tool.description,
        inputSchema: entry.tool.parameters,
        serverName: entry.serverName,
      }));
    return [...deferredHostTools, ...deferredMcpTools];
  }

  /**
   * Whether Pi's built-in `tool_search` tool should be exposed for `settings`.
   */
  private shouldExposeToolSearch(options: {
    settings?: HarnessV2TurnSettings;
  }): boolean {
    const specs = options.settings?.activeTools ?? [];
    const hostNames = new Set(specs.map(spec => spec.name));
    if (hostNames.has(PI_TOOL_SEARCH_TOOL_NAME)) return false;
    const activeBuiltinSet =
      options.settings?.activeBuiltinToolNames != null
        ? new Set(options.settings.activeBuiltinToolNames)
        : undefined;
    if (
      activeBuiltinSet != null &&
      !activeBuiltinSet.has(PI_TOOL_SEARCH_TOOL_NAME)
    ) {
      return false;
    }
    return (
      this.getDeferredToolEntries({ settings: options.settings }).length > 0
    );
  }

  /**
   * Creates Pi's built-in `tool_search` tool, which searches deferred host and
   * MCP tools, records the matched tools through `executeBuiltinTool()`, and
   * immediately exposes them in `agent.state.tools` for subsequent steps.
   */
  private createToolSearchAgentTool(options: {
    settings?: HarnessV2TurnSettings;
  }): PiHostAgentTool {
    const { settings } = options;
    return createPiHostAgentTool({
      spec: {
        name: PI_TOOL_SEARCH_TOOL_NAME,
        description:
          'Search deferred tools by name, server, or description and load matching tools so they can be called on the next step.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query or tool name keywords.',
            },
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: 20,
              description:
                'Maximum number of matching tools to load (default: 8).',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
      execute: async ({ toolCallId, input }) => {
        this.throwIfHalted();
        const searchInput = input as PiToolSearchInput;
        const output = await this.guard(
          this.context.executeBuiltinTool({
            toolCallId,
            toolName: PI_TOOL_SEARCH_TOOL_NAME,
            input: toJSONValue({ value: input }),
            execute: async () => {
              const matched = searchPiDeferredTools({
                entries: this.getDeferredToolEntries({ settings }),
                query:
                  typeof searchInput?.query === 'string'
                    ? searchInput.query
                    : '',
                limit:
                  typeof searchInput?.limit === 'number'
                    ? searchInput.limit
                    : undefined,
              });
              const loaded = matched.map(({ name, description }) => ({
                name,
                description,
              }));
              return {
                raw: { loaded },
                modelOutput: {
                  type: 'text',
                  value: formatPiToolSearchResult({ loaded }),
                },
              };
            },
          }),
        );
        if (output.type === 'result') {
          let addedAny = false;
          for (const name of extractLoadedPiToolNames(output.value.raw)) {
            if (!this.loadedDeferredToolNames.has(name)) {
              this.loadedDeferredToolNames.add(name);
              addedAny = true;
            }
          }
          if (addedAny && this.agent != null) {
            this.agent.state.tools = this.createAgentTools({ settings });
            this.toolsDirty = true;
          }
        }
        return this.toToolResult({
          output,
          toolName: PI_TOOL_SEARCH_TOOL_NAME,
          builtin: true,
        });
      },
    });
  }

  /**
   * Creates Pi's tools for a turn: the built-in tools, then the turn's host
   * tools. A host tool replaces a built-in tool of the same name.
   */
  private createAgentTools(options: {
    /**
     * Settings of the turn, if there is one.
     */
    settings?: HarnessV2TurnSettings;
  }): Array<PiBuiltinAgentTool | PiHostAgentTool> {
    const specs = options.settings?.activeTools ?? [];
    const hostNames = new Set(specs.map(spec => spec.name));
    const activeBuiltinSet =
      options.settings?.activeBuiltinToolNames != null
        ? new Set(options.settings.activeBuiltinToolNames)
        : undefined;
    const builtinTools = Object.keys(PI_BUILTIN_TOOL_DEFINITIONS)
      .filter(isPiBuiltinToolName)
      .filter(
        name =>
          !hostNames.has(name) &&
          (activeBuiltinSet == null || activeBuiltinSet.has(name)),
      )
      .map(name => this.createBuiltinAgentTool({ toolName: name }));
    const questionTools: PiHostAgentTool[] =
      !hostNames.has(HARNESS_V2_QUESTIONS_TOOL_NAME) &&
      (activeBuiltinSet == null ||
        activeBuiltinSet.has(HARNESS_V2_QUESTIONS_TOOL_NAME))
        ? [
            createPiHostAgentTool({
              spec: {
                name: HARNESS_V2_QUESTIONS_TOOL_NAME,
                description:
                  typeof HARNESS_V2_QUESTIONS_TOOL.description === 'string'
                    ? HARNESS_V2_QUESTIONS_TOOL.description
                    : '',
                inputSchema: z.toJSONSchema(
                  harnessV2QuestionsToolInputSchema,
                ) as JSONSchema7,
              },
              execute: async ({ toolCallId, input }) => {
                this.throwIfHalted();
                const output = await this.guard(
                  this.context.executeBuiltinTool({
                    toolCallId,
                    toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
                    input: toJSONValue({ value: input }),
                  }),
                );
                return this.toToolResult({
                  output,
                  toolName: HARNESS_V2_QUESTIONS_TOOL_NAME,
                  builtin: false,
                });
              },
            }),
          ]
        : [];
    const toolSearchTools: PiHostAgentTool[] = this.shouldExposeToolSearch({
      settings: options.settings,
    })
      ? [this.createToolSearchAgentTool({ settings: options.settings })]
      : [];
    const hostTools = specs
      .filter(
        spec =>
          spec.deferLoading !== true ||
          this.loadedDeferredToolNames.has(spec.name),
      )
      .map(spec =>
        createPiHostAgentTool({
          spec,
          execute: async ({ toolCallId, input }) => {
            this.throwIfHalted();
            const output = await this.guard(
              this.context.executeHostTool({
                toolCallId,
                toolName: spec.name,
                input: toJSONValue({ value: input }),
              }),
            );
            return this.toToolResult({
              output,
              toolName: spec.name,
              builtin: false,
            });
          },
        }),
      );
    const activeMcpTools = this.mcpTools
      .filter(
        entry =>
          !entry.deferLoading ||
          this.loadedDeferredToolNames.has(entry.tool.name),
      )
      .map(entry => entry.tool);
    return [
      ...builtinTools,
      ...questionTools,
      ...toolSearchTools,
      ...hostTools,
      ...activeMcpTools,
    ];
  }

  /**
   * Creates the Pi tool of one built-in tool, with Pi's definition, whose
   * calls run through `executeBuiltinTool()`.
   */
  private createBuiltinAgentTool<NAME extends PiBuiltinToolName>(options: {
    /**
     * Name of the built-in tool.
     */
    toolName: NAME;
  }): PiBuiltinAgentTool<NAME> {
    const { toolName } = options;
    const definition = PI_BUILTIN_TOOL_DEFINITIONS[toolName];
    return {
      name: definition.name,
      label: definition.label,
      description: definition.description,
      parameters: definition.parameters,
      prepareArguments: definition.prepareArguments,
      execute: async (toolCallId, rawInput) => {
        this.throwIfHalted();
        const input = normalizePiBuiltinInput(rawInput);
        const turnSignal = this.turnAbortController.signal;
        const output = await this.guard(
          this.context.executeBuiltinTool({
            toolCallId,
            toolName,
            input: toJSONValue({ value: input }),
            execute: ({ abortSignal }) =>
              this.executeBuiltinTool({
                toolName,
                toolCallId,
                input,
                abortSignal: AbortSignal.any([abortSignal, turnSignal]),
              }),
          }),
        );
        return this.toToolResult({ output, toolName, builtin: true });
      },
    };
  }

  /**
   * Runs a built-in tool for a new attempt of its effect, yielding each
   * partial result as it arrives and the final result last. A failure while
   * the turn is cancelled throws `HarnessCancellationError`.
   *
   * @yields The tool's partial results, followed by its final result.
   */
  private async *executeBuiltinTool<NAME extends PiBuiltinToolName>(options: {
    /**
     * Name of the built-in tool.
     */
    toolName: NAME;

    /**
     * ID of the tool call.
     */
    toolCallId: string;

    /**
     * Tool input given by the model, validated by Pi.
     */
    input: PiBuiltinToolInput<NAME>;

    /**
     * Aborts the tool when its attempt is cancelled.
     */
    abortSignal: AbortSignal;
  }): AsyncIterable<HarnessV2ToolExecutionValue> {
    const executors = await this.getBuiltinToolExecutors();
    const MIN_PROGRESS_YIELD_INTERVAL_MS = 2000;
    let pendingPartial: HarnessV2ToolExecutionValue | undefined;
    let lastYieldedAt = 0;
    let notify: (() => void) | undefined;
    let settled = false;
    let outcome:
      | { type: 'result'; result: AgentToolResult<unknown> }
      | { type: 'error'; error: unknown }
      | undefined;

    void executors[options.toolName]
      .execute(
        options.toolCallId,
        options.input,
        options.abortSignal,
        partial => {
          pendingPartial = toBuiltinToolValue({ result: partial });
          notify?.();
        },
      )
      .then(
        result => {
          outcome = { type: 'result', result };
        },
        error => {
          outcome = { type: 'error', error };
        },
      )
      .finally(() => {
        settled = true;
        notify?.();
      });

    for (;;) {
      if (pendingPartial !== undefined) {
        const now = Date.now();
        if (
          lastYieldedAt === 0 ||
          now - lastYieldedAt >= MIN_PROGRESS_YIELD_INTERVAL_MS
        ) {
          const nextPartial = pendingPartial;
          pendingPartial = undefined;
          lastYieldedAt = now;
          yield nextPartial;
        }
      }
      if (settled) break;
      await new Promise<void>(resolve => {
        notify = resolve;
      });
      notify = undefined;
    }
    if (outcome?.type !== 'result') {
      const error =
        outcome?.type === 'error'
          ? outcome.error
          : new Error(`${options.toolName} returned no result`);
      throw this.turnCancelled
        ? new HarnessCancellationError({ cause: error })
        : error;
    }
    yield toBuiltinToolValue({ result: outcome.result });
  }

  /**
   * Resolves the drive's sandbox and the sandbox user's home directory once
   * per drive.
   */
  private getToolSandbox(): Promise<PiToolSandbox> {
    this.toolSandbox ??= (async () => {
      const { session, workDir } = await this.context.sandbox();
      const result = await session.run({ command: 'printf %s "$HOME"' });
      const home = result.stdout.trim();
      return {
        session,
        workDir,
        home: result.exitCode === 0 && home.length > 0 ? home : workDir,
      };
    })();
    return this.toolSandbox;
  }

  /**
   * Cached per-drive work-directory trust resources (`AGENTS.md` and
   * `.agents/skills/`), resolved at most once per drive.
   */
  private workDirTrustResources?: Promise<{
    projectContextFiles: Array<{
      readonly path: string;
      readonly content: string;
    }>;
    skills: Skill[];
  }>;

  /**
   * Discovers trusted project-level instructions (`AGENTS.md`) and skills
   * (`.agents/skills/`) from the session's `workDir` according to
   * `context.trustPolicy`, cached once per drive.
   *
   * `harness-pi` has no file-based harness settings and therefore ignores
   * `trustPolicy.workDirHarnessSettings`. When neither
   * `workDirAgentInstructions` nor `workDirAgentSkills` is enabled, returns
   * empty results without touching `context.sandbox()`.
   */
  private loadWorkDirTrustResources(): Promise<{
    projectContextFiles: Array<{
      readonly path: string;
      readonly content: string;
    }>;
    skills: Skill[];
  }> {
    this.workDirTrustResources ??= (async () => {
      const { workDirAgentInstructions, workDirAgentSkills } =
        this.context.trustPolicy;
      if (!workDirAgentInstructions && !workDirAgentSkills) {
        return { projectContextFiles: [], skills: [] };
      }
      const { session, workDir } = await this.context.sandbox();
      const projectContextFiles: Array<{
        readonly path: string;
        readonly content: string;
      }> = [];
      if (workDirAgentInstructions) {
        const files = await readWorkDirInstructionsV2({
          sandboxSession: session,
          filePaths: ['AGENTS.md'],
          abortSignal: this.context.stopAbortSignal,
        });
        for (const [filePath, content] of Object.entries(files)) {
          if (content.trim().length > 0) {
            projectContextFiles.push({ path: filePath, content });
          }
        }
      }
      const skills: Skill[] = [];
      if (workDirAgentSkills) {
        const skillsByDir = await readWorkDirSkillsV2({
          sandboxSession: session,
          directoryPaths: ['.agents/skills'],
          abortSignal: this.context.stopAbortSignal,
        });
        for (const [directoryPath, discoveredSkills] of Object.entries(
          skillsByDir,
        )) {
          for (const skill of discoveredSkills) {
            const baseDir = posix.join(workDir, directoryPath, skill.name);
            const filePath = posix.join(baseDir, 'SKILL.md');
            skills.push({
              name: skill.name,
              description: skill.description,
              filePath,
              baseDir,
              sourceInfo: createSyntheticSourceInfo(filePath, {
                source: 'local',
                scope: 'project',
                baseDir,
              }),
              disableModelInvocation: false,
            });
          }
        }
      }
      return { projectContextFiles, skills };
    })();
    return this.workDirTrustResources;
  }

  /**
   * Hydrates the turn's skills into the session's sandbox directory
   * (`<home>/.ai-sdk-harness/agent-runs/<encodedSessionId>/skills/`) and
   * returns Pi `Skill` descriptors pointing at each materialized `SKILL.md`.
   *
   * Returns an empty array without touching `context.sandbox()` when no skills
   * are configured.
   */
  private async hydrateSkills(options: {
    /**
     * Settings of the turn, if there is one.
     */
    settings?: HarnessV2TurnSettings;
  }): Promise<Skill[]> {
    return hydratePiSandboxSkills({
      sessionId: this.sessionId,
      skills: options.settings?.skills ?? [],
      getToolSandbox: () => this.getToolSandbox(),
      abortSignal: this.context.stopAbortSignal,
    });
  }

  /**
   * Creates Pi's built-in tools on the drive's sandbox, once per drive.
   */
  private getBuiltinToolExecutors(): Promise<PiBuiltinToolExecutors> {
    this.builtinToolExecutors ??= (async () =>
      createPiBuiltinToolExecutors({
        sandbox: await this.getToolSandbox(),
      }))();
    return this.builtinToolExecutors;
  }

  /**
   * Converts a tool call outcome into the result Pi places in the
   * transcript, or throws so Pi places an error result.
   *
   * An interrupted call halts the drive when the drive is stopping or
   * yielding. A call that waits for approval suspends the turn and is
   * answered with a placeholder result, which never reaches the model since
   * the next model call is refused. A client tool call is answered with an
   * error result.
   */
  private toToolResult(options: {
    /**
     * Outcome of the tool call.
     */
    output: HarnessV2ToolExecutionOutput;

    /**
     * Name of the called tool.
     */
    toolName: string;

    /**
     * Whether the call was one of the harness's built-in tools.
     */
    builtin: boolean;
  }): AgentToolResult<unknown> {
    const { output, toolName, builtin } = options;
    switch (output.type) {
      case 'result':
        return toAgentToolResult({ value: output.value, builtin });
      case 'interrupted':
        if (
          this.context.stopAbortSignal.aborted ||
          this.context.yieldAbortSignal.aborted
        ) {
          this.halt();
        }
        throw new Error(describeToolFailure({ output, toolName }));
      case 'error':
      case 'denied':
        throw new Error(describeToolFailure({ output, toolName }));
      case 'suspended':
        this.turnSuspended = true;
        return {
          content: [
            {
              type: 'text',
              text:
                output.reason === 'client-tool'
                  ? 'This call waits for a client tool result.'
                  : 'This call waits for approval.',
            },
          ],
          details: undefined,
          isError: true,
        };
    }
  }

  /**
   * Finishes a step at Pi's `turn_end` event: one model response plus the
   * tool calls resulting from it. Step numbers count from the turn's first
   * model call. Nothing is recorded once the drive halted, or for a model
   * call the stream function refused. A model call that a cancel cut off
   * finishes its step with finish reason `cancelled`. After the step ends,
   * any waiting steering submissions are enqueued on Pi before its next
   * steering poll.
   */
  private async onAgentEvent(event: AgentEvent): Promise<void> {
    if (event.type !== 'turn_end' || this.halted || this.stepRefused) return;
    const message = event.message;
    if (message.role !== 'assistant') return;
    this.lastResponse = message;
    const usage = toHarnessUsage({ usage: message.usage });
    this.turnUsage = mergeHarnessV2Usage([this.turnUsage, usage]);
    try {
      await this.context.finishStep({
        stepNumber: this.stepOrdinal - this.turnFirstOrdinal,
        finishReason:
          this.turnCancelled && message.stopReason === 'aborted'
            ? CANCELLED_FINISH_REASON
            : toHarnessFinishReason({ message }),
        usage,
      });
    } catch (error) {
      this.halt({ error });
      return;
    }
    if (
      !this.halted &&
      !this.turnCancelled &&
      !this.turnSuspended &&
      message.stopReason !== 'error' &&
      message.stopReason !== 'aborted'
    ) {
      this.enqueuePendingSteers();
    }
  }

  /**
   * Enqueues all waiting steering submissions not yet handed to Pi as a
   * single merged user message so Pi's next steering poll injects them before
   * the next model call.
   */
  private enqueuePendingSteers(): void {
    const steers = getPendingSteers({ log: this.context.log }).filter(
      steer => !this.given.has(steer.id),
    );
    if (steers.length === 0) return;
    const ids = steers.map(steer => steer.id);
    for (const id of ids) {
      this.given.add(id);
    }
    const message = toMergedPiUserMessage({
      messages: steers.map(steer => steer.message),
      timestamp: Date.now(),
    });
    this.handed.push({ ids, message });
    this.agent!.steer(message);
  }

  /**
   * Returns the IDs of the handed prompts that a model call delivers, i.e.
   * whose Pi messages are among the messages it appends.
   */
  private claimSubmissions(options: {
    /**
     * Messages the model call appends to the transcript.
     */
    appended: Message[];
  }): string[] {
    const ids: string[] = [];
    for (const message of options.appended) {
      if (message.role !== 'user') continue;
      const index = this.handed.findIndex(
        entry =>
          entry.message === message ||
          JSON.stringify(entry.message) === JSON.stringify(message),
      );
      if (index !== -1) {
        ids.push(...this.handed[index].ids);
        this.handed.splice(index, 1);
      }
    }
    return ids;
  }

  /**
   * Pi's stream function: runs one model call as a recorded effect.
   *
   * The effect records the messages appended since the previous model call.
   * Its output is pushed to Pi as the response's end only once it is
   * recorded, so Pi never sees a response finish that the log does not have.
   * A replayed call is checked against the recorded request size; a
   * different size means the transcript diverged, which fails the drive.
   * Once the drive halted, the turn was cancelled, or a tool call waits for
   * approval, a call is refused without running it, and a call that a
   * cancel cut off ends Pi's run without halting the drive.
   */
  private readonly stream: StreamFn = (model, context, options) => {
    const out = createAssistantMessageEventStream();
    const ordinal = this.nextModelOrdinal++;
    this.stepOrdinal = ordinal;
    this.stepRefused = false;
    const key = `model:${ordinal}`;
    const { messages } = context;

    if (this.halted || this.turnCancelled || this.turnSuspended) {
      this.stepRefused = true;
      out.push({
        type: 'error',
        reason: 'aborted',
        error: createErrorResponse({
          model,
          message: this.halted
            ? 'The drive stopped.'
            : this.turnCancelled
              ? 'The turn was cancelled.'
              : 'The turn waits for tool approval.',
          aborted: true,
        }),
      });
      return out;
    }

    const appended = messages.slice(this.recorded);
    const recordedEffect = this.state.modelEffects.find(
      record => record.ordinal === ordinal,
    );
    const deliveredSubmissionIds =
      recordedEffect != null && recordedEffect.deliveredSubmissionIds.length > 0
        ? [...recordedEffect.deliveredSubmissionIds]
        : this.claimSubmissions({ appended });
    const replayed = recordedEffect?.output?.type === 'result';
    const input = {
      appended,
      contextLength: messages.length,
      model: `${model.provider}/${model.id}`,
    } satisfies PiModelEffectInput;

    void (async () => {
      let output: HarnessV2EffectOutput<PiRecorded<AssistantMessage>>;
      let isFirstAttempt = true;
      try {
        output = await this.context.effect({
          key,
          name: 'model',
          replay: 'safe',
          input: toJSONValue({ value: input }),
          deliveredSubmissionIds,
          fn: effectContext => {
            const forwardToOut = isFirstAttempt;
            isFirstAttempt = false;
            return this.translateCancel(() =>
              this.callModel({
                model,
                context,
                options,
                effectContext,
                out,
                forwardToOut,
              }),
            );
          },
        });
      } catch (error) {
        this.halt({ error });
        out.push({
          type: 'error',
          reason: 'aborted',
          error: createErrorResponse({
            model,
            message: getErrorMessage(error),
            aborted: true,
          }),
        });
        return;
      }
      if (output.type === 'result') {
        const message: AssistantMessage = output.value;
        if (
          replayed &&
          recordedEffect.input.contextLength !== messages.length
        ) {
          const error = new Error(
            `Pi harness: the model call ${key} replayed with a different context than it recorded.`,
          );
          this.halt({ error });
          out.push({
            type: 'error',
            reason: 'aborted',
            error: createErrorResponse({
              model,
              message: error.message,
              aborted: true,
            }),
          });
          return;
        }
        this.recorded = messages.length + 1;
        out.push({
          type: 'done',
          reason: toDoneReason({ message }),
          message,
        });
        return;
      }
      if (output.type === 'error') {
        out.push({
          type: 'error',
          reason: 'error',
          error: createErrorResponse({
            model,
            message: output.error.message,
            aborted: false,
          }),
        });
        return;
      }
      if (this.turnCancelled) {
        out.push({
          type: 'error',
          reason: 'aborted',
          error: createErrorResponse({
            model,
            message: 'The turn was cancelled.',
            aborted: true,
          }),
        });
        return;
      }
      this.halt();
      out.push({
        type: 'error',
        reason: 'aborted',
        error: createErrorResponse({
          model,
          message: 'The drive stopped before the model call finished.',
          aborted: true,
        }),
      });
    })();
    return out;
  };

  /**
   * Runs a new attempt of a model call effect: up to three provider
   * requests, retrying failed ones after a growing delay.
   *
   * Each request's events are emitted as stream parts, with a `reset-step`
   * part before a retry's parts. Only the first request streams its events
   * to Pi, so a retry does not open a second partial response in Pi; the
   * terminal event is never forwarded (see `stream`). When every request
   * failed, an `error` part is emitted and the attempt fails with the last
   * error.
   */
  private async callModel(options: {
    /**
     * Model to call.
     */
    model: Model<Api>;

    /**
     * Request context passed by Pi.
     */
    context: TranscriptContext;

    /**
     * Request options passed by Pi.
     */
    options?: SimpleStreamOptions;

    /**
     * Context of the effect attempt.
     */
    effectContext: HarnessV2EffectContext;

    /**
     * Stream returned to Pi for this model call.
     */
    out: AssistantMessageEventStream;

    /**
     * Whether to forward intermediate events to Pi's stream (only on the first
     * attempt so retries do not open a second partial response).
     */
    forwardToOut: boolean;
  }): Promise<PiRecorded<AssistantMessage>> {
    const { model, context, effectContext, out, forwardToOut } = options;
    const signal =
      options.options?.signal == null
        ? effectContext.abortSignal
        : AbortSignal.any([options.options.signal, effectContext.abortSignal]);

    const translator = createPiStreamPartTranslator({
      isBuiltinTool: toolName => this.isBuiltinTool(toolName),
    });
    const response = await this.getRuntime().streamFn(model, context, {
      ...options.options,
      signal,
    });
    if (this.pendingReasoningWarnings.length > 0) {
      effectContext.emit({
        type: 'stream-start',
        warnings: this.pendingReasoningWarnings,
      });
      this.pendingReasoningWarnings = [];
    }
    for await (const event of response) {
      for (const part of translator.translate(event)) {
        effectContext.emit(part);
      }
      if (forwardToOut && event.type !== 'done' && event.type !== 'error') {
        out.push(event);
      }
    }
    const message = await response.result();
    if (signal.aborted || message.stopReason === 'aborted') {
      throw new Error(message.errorMessage ?? 'The model call was aborted.');
    }
    if (message.stopReason !== 'error') {
      return message;
    }
    throw new HarnessEffectError({
      message: message.errorMessage ?? 'The model call failed.',
      isRetryable: true,
    });
  }
}
