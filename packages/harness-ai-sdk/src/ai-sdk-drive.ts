import path from 'node:path';
import {
  createEmptyHarnessV2Usage,
  HarnessCancellationError,
  HarnessCapabilityUnsupportedError,
  mergeHarnessV2Usage,
  type HarnessV2DriveContext,
  type HarnessV2EffectOutput,
  type HarnessV2FinishReason,
  type HarnessV2LogSubmissionEvent,
  type HarnessV2ProviderOptions,
  type HarnessV2Reasoning,
  type HarnessV2ResponseFormat,
  type HarnessV2Skill,
  type HarnessV2ToolExecutionOutput,
  type HarnessV2ToolExecutionValue,
  type HarnessV2TurnSettings,
  type HarnessV2UserMessage,
} from '@ai-sdk/harness';
import {
  isCustomReasoningV2,
  mergeSkillsV2,
  readWorkDirInstructionsV2,
  readWorkDirSkillsV2,
} from '@ai-sdk/harness/utils';
import type { JSONValue } from '@ai-sdk/provider';
import {
  jsonSchema,
  parseJSON,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type ModelMessage,
  type ProviderOptions,
  type Tool,
  type ToolResultPart,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import {
  createGateway,
  isLoopFinished,
  isStepCount,
  splitMessages,
  streamText,
  ToolLoopAgent,
  validateModelMessages,
  type OutputInterface,
  type StepResult,
  type StopCondition,
  type ToolLoopAgentSettings,
} from 'ai';
import {
  buildCompactionSummarizationPrompt,
  createCompactionSummaryMessage,
  DEFAULT_COMPACTION_KEEP_RECENT_TOKENS,
  DEFAULT_COMPACTION_RESERVE_TOKENS,
  estimateContextTokens,
  estimateInstructionsTokens,
  estimateMessagesTokens,
} from './ai-sdk-compaction';
import type {
  AiSdkBuiltinToolDefinitionEntry,
  AiSdkBuiltinToolDefinitions,
  AiSdkHarnessSettingsWithConfig,
} from './ai-sdk-harness';
import {
  executeLoadSkillTool,
  LOAD_SKILL_BUILTIN_TOOL,
  LOAD_SKILL_TOOL_NAME,
  type LoadSkillToolInput,
} from './ai-sdk-load-skill-tool';
import {
  executeAiSdkToolSearch,
  extractDiscoveredAiSdkToolNames,
  isAiSdkToolSearchTool,
  type AiSdkToolSearchCandidate,
  type ToolSearchToolInput,
} from './builtin-tools/tool-search-tool';
import {
  formatCompactEffectKey,
  formatModelEffectKey,
  isRejectedRecordedToolCall,
  mergeUserMessages,
  readAiSdkLogState,
  type RecordedAiSdkCompactEffectInput,
  type RecordedAiSdkCompactEffectOutput,
  type RecordedAiSdkModelEffectInput,
  type RecordedAiSdkModelEffectOutput,
  type RecordedAiSdkToolCall,
} from './ai-sdk-log-state';
import {
  createAiSdkMcpRuntime,
  formatAiSdkMcpInstructions,
  resolveAiSdkMcpTools,
  type AiSdkMcpCatalog,
  type AiSdkMcpRuntime,
  type ResolvedAiSdkMcpTool,
} from './ai-sdk-mcp';
import {
  formatAiSdkSkillsInstructions,
  formatWorkDirInstructions,
  hydrateAiSdkSandboxSkills,
  type ResolvedAiSdkSkill,
} from './ai-sdk-skills';
import { translateAiSdkStreamPart } from './ai-sdk-stream-parts';
import { toHarnessFinishReason, toHarnessUsage } from './ai-sdk-usage';

/**
 * Normalizes an AI Gateway base URL for `createGateway()`.
 */
function resolveGatewayBaseUrl(options: { readonly baseUrl: string }): string {
  const trimmed = options.baseUrl.replace(/\/+$/, '');
  if (/\/v\d+\/ai$/.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/v4/ai`;
}

const CANCELLED_FINISH_REASON: HarnessV2FinishReason = {
  unified: 'cancelled',
  raw: undefined,
};

/**
 * Extracts trimmed plain text from `createAiSdk` base instructions.
 */
function normalizeBaseInstructions(
  instructions: AiSdkHarnessSettingsWithConfig['instructions'],
): string | undefined {
  if (instructions == null) {
    return undefined;
  }
  if (typeof instructions === 'string') {
    const trimmed = instructions.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(instructions)) {
    const joined = instructions
      .map(message =>
        typeof message.content === 'string' ? message.content.trim() : '',
      )
      .filter(text => text.length > 0)
      .join('\n\n');
    return joined.length > 0 ? joined : undefined;
  }
  if (typeof instructions.content === 'string') {
    const trimmed = instructions.content.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

/**
 * Merges base harness instructions, skills instructions, MCP server
 * instructions, and consuming `HarnessAgent` instructions in order.
 */
function mergeInstructions(options: {
  /**
   * Base instructions configured on `createAiSdk(options)`.
   */
  baseInstructions?: AiSdkHarnessSettingsWithConfig['instructions'];

  /**
   * Formatted `<skills_instructions>` block, if skills are present.
   */
  skillsInstructions?: string;

  /**
   * Combined MCP server instructions, if any MCP server returned instructions.
   */
  mcpInstructions?: string;

  /**
   * Turn instructions from the consuming `HarnessAgent`.
   */
  turnInstructions?: string;

  /**
   * Project instructions read from the sandbox work directory under
   * `trustPolicy.workDirAgentInstructions`.
   */
  workDirInstructions?: string;
}): string | undefined {
  const parts = [
    normalizeBaseInstructions(options.baseInstructions),
    options.skillsInstructions,
    options.mcpInstructions,
    options.turnInstructions?.trim() || undefined,
    options.workDirInstructions,
  ].filter((part): part is string => part != null && part.length > 0);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

/**
 * Converts a `HarnessV2ToolExecutionOutput` into an AI SDK `ToolResultPart`
 * suitable for appending to the conversation history.
 */
function toToolResultPart(options: {
  /**
   * Recorded tool call metadata.
   */
  toolCall: RecordedAiSdkToolCall;

  /**
   * Execution outcome from `HarnessV2DriveContext`.
   */
  outcome: HarnessV2ToolExecutionOutput;
}): ToolResultPart {
  const { toolCall, outcome } = options;

  if (outcome.type === 'result') {
    const value = outcome.value;
    if (value.modelOutput !== undefined) {
      return {
        type: 'tool-result',
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        output: value.modelOutput,
      };
    }
    return {
      type: 'tool-result',
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      output: value.isError
        ? { type: 'error-json', value: value.raw }
        : { type: 'json', value: value.raw },
    };
  }

  if (outcome.type === 'denied') {
    return {
      type: 'tool-result',
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      output: {
        type: 'error-text',
        value: `Tool call denied: ${outcome.reason}`,
      },
    };
  }

  if (outcome.type === 'error') {
    return {
      type: 'tool-result',
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      output: {
        type: 'error-text',
        value: outcome.error.message,
      },
    };
  }

  return {
    type: 'tool-result',
    toolCallId: toolCall.toolCallId,
    toolName: toolCall.toolName,
    output: {
      type: 'error-text',
      value: 'Tool call was interrupted before producing a result.',
    },
  };
}

/**
 * Normalizes an arbitrary value into a JSON-serializable `JSONValue` for effect
 * recording and tool result persistence.
 */
async function toSerializableJson(value: unknown): Promise<JSONValue> {
  if (value === undefined) {
    return null;
  }
  return (await parseJSON({ text: JSON.stringify(value) })) as JSONValue;
}

/**
 * Extracts a stable message from an arbitrary error value so a rejected tool
 * call can record why the AI SDK refused to accept its input.
 */
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : String(error);
}

/**
 * Returns whether `messages` already contain a tool result for `toolCallId`,
 * which is how the AI SDK records the outcome of a call it rejected before
 * execution.
 */
function hasToolResultForCall(options: {
  /**
   * Messages to search, typically a step's recorded response messages.
   */
  messages: ReadonlyArray<ModelMessage>;

  /**
   * Tool call identifier to look for.
   */
  toolCallId: string;
}): boolean {
  for (const message of options.messages) {
    if (message.role !== 'tool' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      if (
        part.type === 'tool-result' &&
        part.toolCallId === options.toolCallId
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns whether an error represents cancellation or an AbortError.
 */
function isAbortError(error: unknown): boolean {
  return (
    error instanceof HarnessCancellationError ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

/**
 * Converts a built-in tool's execution return value into a
 * `HarnessV2ToolExecutionValue`, applying `toModelOutput` when declared.
 */
async function toToolExecutionValue(options: {
  /**
   * Built-in tool definition that produced the output.
   */
  definition: AiSdkBuiltinToolDefinitionEntry;

  /**
   * Tool call metadata.
   */
  toolCall: RecordedAiSdkToolCall;

  /**
   * Raw value returned by the tool's `execute` function.
   */
  output: unknown;
}): Promise<HarnessV2ToolExecutionValue> {
  const { definition, toolCall, output } = options;
  const raw = await toSerializableJson(output);
  if (definition.toModelOutput != null) {
    const modelOutput = await definition.toModelOutput({
      toolCallId: toolCall.toolCallId,
      input: toolCall.input as never,
      output: output as never,
    });
    return { raw, modelOutput };
  }
  return { raw };
}

/**
 * Merges base harness `providerOptions` with turn-scoped `providerOptions` per
 * provider namespace, letting turn values override colliding keys.
 */
function mergeProviderOptions(options: {
  base?: ProviderOptions;
  override?: HarnessV2ProviderOptions;
}): ProviderOptions | undefined {
  const { base, override } = options;
  if (base == null && override == null) return undefined;
  if (base == null) return { ...override };
  if (override == null) return { ...base };

  const merged: ProviderOptions = { ...base };
  for (const [namespace, overrideValue] of Object.entries(override)) {
    const baseValue = base[namespace];
    if (
      baseValue != null &&
      typeof baseValue === 'object' &&
      !Array.isArray(baseValue) &&
      overrideValue != null &&
      typeof overrideValue === 'object' &&
      !Array.isArray(overrideValue)
    ) {
      merged[namespace] = {
        ...baseValue,
        ...overrideValue,
      };
    } else {
      merged[namespace] = overrideValue;
    }
  }
  return merged;
}

/**
 * Merges base `providerOptions` while enforcing `openai.store = false` so
 * OpenAI Responses and Chat models never rely on server-side stored history
 * and always receive the complete log-reconstructed message history.
 */
function withStatelessProviderOptions(options: {
  /**
   * Base provider options configured on `createAiSdk(options)`.
   */
  providerOptions?: ProviderOptions;
}): ProviderOptions {
  const base = options.providerOptions;
  const baseOpenai =
    base?.openai != null && typeof base.openai === 'object' ? base.openai : {};
  return {
    ...base,
    openai: {
      ...baseOpenai,
      store: false,
    },
  };
}

/*
 * Adaptive thinking (`thinking: { type: 'adaptive', display: 'summarized' }`)
 * cannot be injected blindly for every `anthropic/` model because setting
 * `providerOptions.anthropic.thinking` overrides top-level `reasoning`, and
 * older budget-only Claude models reject `type: 'adaptive'` with a 400 error.
 *
 * The newest models per family that do NOT support adaptive thinking are:
 * - Opus: `claude-opus-4-5` (`claude-opus-4-5-20251101`)
 * - Sonnet: `claude-sonnet-4-5` (`claude-sonnet-4-5-20250929`)
 * - Haiku: `claude-haiku-4-5` (`claude-haiku-4-5-20251001`)
 *
 * TODO: Once those older models are no longer exposed in the APIs (or once AI
 * Gateway itself sets `display: 'summarized'` when translating top-level
 * `reasoning`), remove this pattern check entirely.
 */
const ADAPTIVE_ANTHROPIC_MODEL_PATTERN =
  /(?:^|\/)claude-(?:(?:sonnet|opus)-(?:4[.-][6-9]|[5-9])|(?:haiku|fable)-[5-9])/;

/**
 * Ensures displayed reasoning is requested when a non-disabled `reasoning`
 * level is set, so models that default to omitted/redacted thinking (such as
 * newer Claude models via AI Gateway) never think without displaying it.
 */
function withDisplayedReasoningProviderOptions(options: {
  providerOptions: ProviderOptions;
  modelId: string;
  reasoning?: HarnessV2Reasoning;
}): ProviderOptions {
  const { providerOptions, modelId, reasoning } = options;
  if (!isCustomReasoningV2(reasoning) || reasoning === 'none') {
    return providerOptions;
  }

  if (ADAPTIVE_ANTHROPIC_MODEL_PATTERN.test(modelId)) {
    const baseAnthropic =
      providerOptions.anthropic != null &&
      typeof providerOptions.anthropic === 'object'
        ? providerOptions.anthropic
        : {};
    if (baseAnthropic.thinking === undefined) {
      return {
        ...providerOptions,
        anthropic: {
          ...baseAnthropic,
          thinking: { type: 'adaptive', display: 'summarized' },
        },
      };
    }
  }

  if (modelId.startsWith('openai/')) {
    const baseOpenai =
      providerOptions.openai != null &&
      typeof providerOptions.openai === 'object'
        ? providerOptions.openai
        : {};
    if (baseOpenai.reasoningSummary === undefined) {
      return {
        ...providerOptions,
        openai: {
          ...baseOpenai,
          reasoningSummary: 'auto',
        },
      };
    }
  }

  if (modelId.startsWith('google/')) {
    const baseGoogle =
      providerOptions.google != null &&
      typeof providerOptions.google === 'object'
        ? providerOptions.google
        : {};
    if (baseGoogle.thinkingConfig === undefined) {
      return {
        ...providerOptions,
        google: {
          ...baseGoogle,
          thinkingConfig: { includeThoughts: true },
        },
      };
    }
  }

  return providerOptions;
}

/**
 * Options for constructing an `AiSdkDrive` instance.
 */
export type AiSdkDriveOptions<TOOLS extends AiSdkBuiltinToolDefinitions = {}> =
  {
    /**
     * Current session identifier.
     */
    sessionId: string;

    /**
     * Engine-provided drive context.
     */
    context: HarnessV2DriveContext;

    /**
     * Default AI Gateway model slug.
     */
    defaultModel: string;

    /**
     * Base options passed to `createAiSdk(options)`.
     */
    baseOptions: AiSdkHarnessSettingsWithConfig<TOOLS>;
  };

/**
 * Executes one `HarnessV2.drive()` pass for `@ai-sdk/harness-ai-sdk`, driving
 * lazily instantiated `ToolLoopAgent` steps through `HarnessV2DriveContext`
 * effects with full log-based history reconstruction.
 */
export class AiSdkDrive<TOOLS extends AiSdkBuiltinToolDefinitions = {}> {
  private readonly sessionId: string;
  private readonly context: HarnessV2DriveContext;
  private readonly defaultModel: string;
  private readonly baseOptions: AiSdkHarnessSettingsWithConfig<TOOLS>;
  private readonly builtinToolDefinitions: ReadonlyMap<
    string,
    AiSdkBuiltinToolDefinitionEntry
  >;
  private readonly builtinToolNames: ReadonlySet<string>;

  private halted = false;
  private driveError: unknown;
  private turnCancelled = false;
  private turnAbortController: AbortController | undefined;
  private workDirTrustResources?: Promise<{
    readonly instructions?: string;
    readonly skills: ReadonlyArray<ResolvedAiSdkSkill>;
  }>;

  /**
   * Initializes a per-drive `AiSdkDrive` instance.
   */
  constructor(options: AiSdkDriveOptions<TOOLS>) {
    this.sessionId = options.sessionId;
    this.context = options.context;
    this.defaultModel = options.defaultModel;
    this.baseOptions = options.baseOptions;

    const definitions = new Map<string, AiSdkBuiltinToolDefinitionEntry>();
    if (options.baseOptions.tools != null) {
      for (const [name, definition] of Object.entries(
        options.baseOptions.tools,
      )) {
        if (name === LOAD_SKILL_TOOL_NAME) {
          continue;
        }
        definitions.set(name, definition);
      }
    }
    this.builtinToolDefinitions = definitions;

    const names = new Set<string>(definitions.keys());
    names.add(LOAD_SKILL_TOOL_NAME);
    this.builtinToolNames = names;
  }

  /**
   * Runs the drive loop until no work remains, the drive yields, a tool call
   * suspends for approval/client result, or `stopAbortSignal` fires.
   */
  async run(): Promise<void> {
    if (this.context.stopAbortSignal.aborted) {
      return;
    }

    const onStop = () => {
      this.halt();
    };
    this.context.stopAbortSignal.addEventListener('abort', onStop, {
      once: true,
    });
    const unsubscribeLog = this.context.log.onAppend(() => {
      this.checkCancel();
    });

    try {
      while (!this.halted && !this.context.yieldAbortSignal.aborted) {
        const state = readAiSdkLogState({ log: this.context.log });

        if (state.hasUnfinishedTurn) {
          if (state.currentTurnSettings == null) {
            throw new Error(
              'Cannot resume unfinished turn without turn settings in log.',
            );
          }
          const completed = await this.runTurn({
            turnIndex: state.completedTurnCount,
            historyMessages: state.historyMessages,
            lastStepContextTokens: state.lastStepContextTokens,
            lastCompactionSummary: state.lastCompactionSummary,
            settings: state.currentTurnSettings,
            initialSubmissions: state.currentTurnSubmissions,
            isResume: true,
          });
          if (!completed) {
            break;
          }
          continue;
        }

        if (state.pendingPrompts.length > 0) {
          const latestPrompt = state.pendingPrompts.at(-1)!;
          if (latestPrompt.data.type !== 'prompt') {
            break;
          }
          const submissionsToDeliver: HarnessV2LogSubmissionEvent[] = [
            ...state.pendingPrompts,
            ...state.pendingSteers,
          ];
          const completed = await this.runTurn({
            turnIndex: state.completedTurnCount,
            historyMessages: state.historyMessages,
            lastStepContextTokens: state.lastStepContextTokens,
            lastCompactionSummary: state.lastCompactionSummary,
            settings: latestPrompt.data.settings,
            initialSubmissions: submissionsToDeliver,
            isResume: false,
          });
          if (!completed) {
            break;
          }
          continue;
        }

        if (state.pendingSteers.length > 0 && state.lastSettings != null) {
          const completed = await this.runTurn({
            turnIndex: state.completedTurnCount,
            historyMessages: state.historyMessages,
            lastStepContextTokens: state.lastStepContextTokens,
            lastCompactionSummary: state.lastCompactionSummary,
            settings: state.lastSettings,
            initialSubmissions: state.pendingSteers,
            isResume: false,
          });
          if (!completed) {
            break;
          }
          continue;
        }

        break;
      }
    } finally {
      unsubscribeLog();
      this.context.stopAbortSignal.removeEventListener('abort', onStop);
    }

    if (this.driveError !== undefined) {
      throw this.driveError;
    }
  }

  /**
   * Halts the drive immediately and aborts any active turn work.
   */
  private halt(options?: {
    /**
     * Fatal error that triggered the halt, if any.
     */
    error?: unknown;
  }): void {
    this.halted = true;
    if (options?.error !== undefined && this.driveError === undefined) {
      this.driveError = options.error;
    }
    this.turnAbortController?.abort();
  }

  /**
   * Checks for an undelivered `cancel` submission and aborts the active turn.
   */
  private checkCancel(): void {
    const undelivered = this.context.log.getUndeliveredSubmissions();
    if (undelivered.some(submission => submission.data.type === 'cancel')) {
      this.turnCancelled = true;
      this.turnAbortController?.abort(
        new HarnessCancellationError({ message: 'Turn cancelled.' }),
      );
    }
  }

  /**
   * Loads trusted work directory instructions (`AGENTS.md`) and skills
   * (`.agents/skills`) once per drive when permitted by `context.trustPolicy`.
   *
   * Skips acquiring a sandbox session when both flags are `false`.
   */
  private loadWorkDirTrustResources(): Promise<{
    readonly instructions?: string;
    readonly skills: ReadonlyArray<ResolvedAiSdkSkill>;
  }> {
    this.workDirTrustResources ??= (async () => {
      const { workDirAgentInstructions, workDirAgentSkills } =
        this.context.trustPolicy;
      if (!workDirAgentInstructions && !workDirAgentSkills) {
        return { skills: [] };
      }

      const { session: sandboxSession, workDir } = await this.context.sandbox();
      const [instructionFiles, skillGroups] = await Promise.all([
        workDirAgentInstructions
          ? readWorkDirInstructionsV2({
              sandboxSession,
              filePaths: ['AGENTS.md'],
              abortSignal: this.context.stopAbortSignal,
            })
          : Promise.resolve({} as Record<string, string>),
        workDirAgentSkills
          ? readWorkDirSkillsV2({
              sandboxSession,
              directoryPaths: ['.agents/skills'],
              abortSignal: this.context.stopAbortSignal,
            })
          : Promise.resolve({} as Record<string, HarnessV2Skill[]>),
      ]);

      const skills: ResolvedAiSdkSkill[] = [];
      for (const [directoryPath, entries] of Object.entries(skillGroups)) {
        for (const skill of entries) {
          skills.push({
            ...skill,
            filePath: path.posix
              .join(workDir, directoryPath, skill.name, 'SKILL.md')
              .replace(/\\/g, '/'),
          });
        }
      }

      const instructions = formatWorkDirInstructions({
        files: instructionFiles,
      });
      const result: {
        instructions?: string;
        skills: ReadonlyArray<ResolvedAiSdkSkill>;
      } = { skills };
      if (instructions !== undefined) {
        result.instructions = instructions;
      }
      return result;
    })();

    return this.workDirTrustResources;
  }

  /**
   * Executes or resumes one turn, returning `true` when the turn finished and
   * `false` when the drive should exit early (yield, stop, or suspension).
   */
  private async runTurn(options: {
    /**
     * Zero-based turn index.
     */
    turnIndex: number;

    /**
     * Messages reconstructed from completed earlier turns.
     */
    historyMessages: ModelMessage[];

    /**
     * Provider-reported context tokens from the most recent completed model
     * step since the latest compaction, if any.
     */
    lastStepContextTokens?: number;

    /**
     * Summary text produced by the most recent completed compaction, if any.
     */
    lastCompactionSummary?: string;

    /**
     * Turn settings for this turn.
     */
    settings: HarnessV2TurnSettings;

    /**
     * Submissions that start (or started) this turn.
     */
    initialSubmissions: ReadonlyArray<HarnessV2LogSubmissionEvent>;

    /**
     * Whether this call is resuming an already-open turn.
     */
    isResume: boolean;
  }): Promise<boolean> {
    const {
      turnIndex,
      historyMessages,
      settings,
      initialSubmissions,
      isResume,
    } = options;
    let lastStepContextTokens = options.lastStepContextTokens;
    let lastCompactionSummary = options.lastCompactionSummary;

    this.turnCancelled = false;
    this.turnAbortController = new AbortController();
    const turnAbortSignal = AbortSignal.any([
      this.context.stopAbortSignal,
      this.turnAbortController.signal,
    ]);

    this.checkCancel();

    const hostToolNames = new Set(settings.activeTools.map(spec => spec.name));
    let mcpRuntime: AiSdkMcpRuntime | undefined;
    let mcpCatalog: AiSdkMcpCatalog | undefined;
    let mcpTools: ReadonlyMap<string, ResolvedAiSdkMcpTool> = new Map();
    let initialDelivered = isResume;

    const initialSubmissionIds = initialSubmissions.map(s => s.id);
    const initialUserMessages: HarnessV2UserMessage[] = [];
    for (const submission of initialSubmissions) {
      if (
        submission.data.type === 'prompt' ||
        submission.data.type === 'steer'
      ) {
        initialUserMessages.push(submission.data.message);
      }
    }

    try {
      if (!initialDelivered && initialSubmissionIds.length > 0) {
        const turnOutcome = await this.context.effect<null>({
          key: `turn:${turnIndex}`,
          name: 'turn',
          replay: 'safe',
          input: { submissionIds: initialSubmissionIds },
          deliveredSubmissionIds: initialSubmissionIds,
          fn: async () => null,
        });
        if (turnOutcome.type === 'error') {
          throw new Error(turnOutcome.error.message);
        }
        if (turnOutcome.type === 'interrupted') {
          if (this.turnCancelled) {
            await this.context.finishTurn({
              finishReason: CANCELLED_FINISH_REASON,
              totalUsage: createEmptyHarnessV2Usage(),
            });
            return true;
          }
          this.halt();
          return false;
        }
        initialDelivered = true;
      }

      const hasMcpServers =
        settings.mcpServers != null &&
        Object.keys(settings.mcpServers).length > 0;

      if (hasMcpServers) {
        mcpRuntime = createAiSdkMcpRuntime({
          mcpServers: settings.mcpServers!,
          abortSignal: turnAbortSignal,
        });
        const anchorId = initialSubmissionIds.at(-1) ?? `turn-${turnIndex}`;
        const discoveryOutcome = await this.context.effect<JSONValue>({
          key: `mcp-discovery:${anchorId}`,
          name: 'mcp.discovery',
          replay: 'safe',
          input: { servers: Object.keys(settings.mcpServers!) },
          deliveredSubmissionIds: initialDelivered ? [] : initialSubmissionIds,
          fn: async ({ abortSignal }) =>
            toSerializableJson(
              await mcpRuntime!.discover({
                abortSignal: AbortSignal.any([abortSignal, turnAbortSignal]),
              }),
            ),
        });
        initialDelivered = true;

        if (discoveryOutcome.type === 'result') {
          mcpCatalog = discoveryOutcome.value as AiSdkMcpCatalog;
          mcpTools = resolveAiSdkMcpTools({
            catalog: mcpCatalog,
            hostToolNames,
            builtinToolNames: this.builtinToolNames,
            mcpServers: settings.mcpServers,
          });
        } else if (discoveryOutcome.type === 'error') {
          throw new Error(discoveryOutcome.error.message);
        } else {
          if (this.turnCancelled) {
            await this.context.finishTurn({
              finishReason: CANCELLED_FINISH_REASON,
              totalUsage: createEmptyHarnessV2Usage(),
            });
            return true;
          }
          return false;
        }
      }

      const [configuredSkills, workDirResources] = await Promise.all([
        hydrateAiSdkSandboxSkills({
          sessionId: this.sessionId,
          skills: settings.skills,
          context: this.context,
          abortSignal: turnAbortSignal,
        }),
        this.loadWorkDirTrustResources(),
      ]);

      const resolvedSkills = mergeSkillsV2({
        configured: configuredSkills,
        workDir: workDirResources.skills,
      });

      const mergedInstructions = mergeInstructions({
        baseInstructions: this.baseOptions.instructions,
        skillsInstructions: formatAiSdkSkillsInstructions({
          skills: resolvedSkills,
        }),
        mcpInstructions:
          mcpCatalog != null
            ? formatAiSdkMcpInstructions({ catalog: mcpCatalog })
            : undefined,
        turnInstructions: settings.instructions,
        workDirInstructions: workDirResources.instructions,
      });

      const modelId = settings.model ?? this.defaultModel;
      const reasoning = settings.reasoning ?? this.baseOptions.defaultReasoning;
      const activeToolSearchNames = this.getActiveToolSearchToolNames({
        settings,
      });
      const deferredCandidates: AiSdkToolSearchCandidate[] = [
        ...settings.activeTools
          .filter(hostTool => hostTool.deferLoading === true)
          .map(hostTool => ({
            name: hostTool.name,
            description: hostTool.description,
          })),
        ...[...mcpTools.values()]
          .filter(mcpTool => mcpTool.deferLoading === true)
          .map(mcpTool => ({
            name: mcpTool.name,
            description:
              typeof mcpTool.declaration.description === 'string'
                ? mcpTool.declaration.description
                : undefined,
          })),
      ];
      const deferLoadingEnabled =
        activeToolSearchNames.size > 0 && deferredCandidates.length > 0;
      const discoveredToolNames = deferLoadingEnabled
        ? this.readDiscoveredToolNames({
            toolSearchNames: activeToolSearchNames,
          })
        : new Set<string>();

      const messages: ModelMessage[] = [...historyMessages];
      let pendingAppended: ModelMessage[] =
        initialUserMessages.length > 0
          ? [mergeUserMessages({ messages: initialUserMessages })]
          : [];
      let pendingDeliveryIds: string[] = initialDelivered
        ? []
        : [...initialSubmissionIds];

      let stepOrdinal = 0;
      let totalUsage = createEmptyHarnessV2Usage();
      let lastFinishReason: HarnessV2FinishReason = {
        unified: 'stop',
        raw: undefined,
      };

      const rawStopWhen = this.baseOptions.stopWhen ?? isLoopFinished();
      const stopConditions: Array<StopCondition<ToolSet>> = (
        Array.isArray(rawStopWhen) ? rawStopWhen : [rawStopWhen]
      ) as Array<StopCondition<ToolSet>>;
      const completedSteps: Array<StepResult<ToolSet>> = [];

      while (true) {
        if (this.halted || this.context.stopAbortSignal.aborted) {
          return false;
        }

        if (this.turnCancelled) {
          await this.context.finishTurn({
            finishReason: CANCELLED_FINISH_REASON,
            totalUsage,
          });
          return true;
        }

        const compactEffectKey = formatCompactEffectKey({
          turnIndex,
          stepOrdinal,
        });
        const effectKey = formatModelEffectKey({ turnIndex, stepOrdinal });
        const recordedCompact = this.context.log.getEffect({
          key: compactEffectKey,
        });
        const recorded = this.context.log.getEffect({ key: effectKey });

        /*
         * Check whether auto-compaction should run before this model step.
         * Replay always honors recorded `compact:*` effects unconditionally
         * and never injects a new compaction ahead of an already-recorded
         * `model:*` step so message counts stay deterministic across drives.
         */
        const compactionConfig = this.baseOptions.compaction;
        const pendingToolMessages = pendingAppended.filter(
          message => message.role === 'tool',
        );
        const pendingUserMessages = pendingAppended.filter(
          message => message.role !== 'tool',
        );
        const compactableMessages: ModelMessage[] = [
          ...messages,
          ...pendingToolMessages,
        ];

        const estimatedTokensBefore =
          recordedCompact != null
            ? ((
                recordedCompact.start.data
                  .input as RecordedAiSdkCompactEffectInput
              )?.tokensBefore ?? 0)
            : compactionConfig != null && recorded == null
              ? estimateContextTokens({
                  instructions: mergedInstructions,
                  messages,
                  trailingMessages: pendingAppended,
                  lastStepContextTokens,
                })
              : 0;

        const compactionThreshold =
          compactionConfig != null
            ? compactionConfig.maxContextTokens -
              (compactionConfig.reserveTokens ??
                DEFAULT_COMPACTION_RESERVE_TOKENS)
            : Number.POSITIVE_INFINITY;

        const shouldRunCompact =
          recordedCompact != null ||
          (recorded == null &&
            compactionConfig != null &&
            estimatedTokensBefore > compactionThreshold);

        if (shouldRunCompact) {
          if (
            recordedCompact == null &&
            this.context.yieldAbortSignal.aborted
          ) {
            return false;
          }

          const keepRecentTokens =
            compactionConfig?.keepRecentTokens ??
            DEFAULT_COMPACTION_KEEP_RECENT_TOKENS;
          const split = splitMessages({
            messages: compactableMessages,
            maxRecentTokens: keepRecentTokens,
            countTokens: slice => estimateMessagesTokens({ messages: slice }),
            keepCurrentTurn: false,
          });

          if (recordedCompact != null || split.older.length > 0) {
            const compactModelId =
              recordedCompact != null
                ? ((
                    recordedCompact.start.data
                      .input as RecordedAiSdkCompactEffectInput
                  )?.model ??
                  compactionConfig?.model ??
                  modelId)
                : (compactionConfig?.model ?? modelId);

            const compactDeliveryIds =
              recordedCompact != null
                ? [...recordedCompact.start.data.deliveredSubmissionIds]
                : [...pendingDeliveryIds];

            const compactEffectInput: RecordedAiSdkCompactEffectInput = {
              model: compactModelId,
              messageCount: compactableMessages.length,
              tokensBefore: estimatedTokensBefore,
            };

            const compactOutcome = await this.executeCompactStep({
              effectKey: compactEffectKey,
              effectInput: compactEffectInput,
              deliveredSubmissionIds: compactDeliveryIds,
              modelId: compactModelId,
              providerOptions: settings.providerOptions,
              instructions: mergedInstructions,
              previousMessages: compactableMessages,
              leadingPrefix: [...split.system, ...split.custom],
              olderMessages: split.older,
              recentMessages: split.recent,
              previousSummary: lastCompactionSummary,
              customInstructions: compactionConfig?.instructions,
              tokensBefore: estimatedTokensBefore,
              turnAbortSignal,
            });

            if (compactOutcome.type === 'interrupted') {
              if (this.turnCancelled) {
                await this.context.finishTurn({
                  finishReason: CANCELLED_FINISH_REASON,
                  totalUsage,
                });
                return true;
              }
              return false;
            }

            if (compactOutcome.type === 'error') {
              await this.context.finishTurn({
                finishReason: { unified: 'error', raw: undefined },
                totalUsage,
              });
              return true;
            }

            const compactOutput = compactOutcome.value;
            messages.length = 0;
            messages.push(...compactOutput.compactedMessages);
            pendingAppended = pendingUserMessages;
            pendingDeliveryIds = [];
            lastCompactionSummary = compactOutput.summary;
            lastStepContextTokens = undefined;
            totalUsage = mergeHarnessV2Usage([totalUsage, compactOutput.usage]);
          }
        }

        /*
         * If yielding and this step has not started yet, stop cleanly before
         * issuing a new model request so a subsequent drive continues here.
         */
        if (recorded == null && this.context.yieldAbortSignal.aborted) {
          return false;
        }

        /*
         * When replaying an already-recorded step, use the exact appended
         * messages and delivered submission IDs recorded on that step so
         * steering messages stay aligned to their original step boundary.
         */
        if (recorded != null) {
          const recordedInput = recorded.start.data
            .input as RecordedAiSdkModelEffectInput;
          const expectedMessages = [...messages, ...pendingAppended];
          if (
            recordedInput.messageCount !== expectedMessages.length &&
            Array.isArray(recordedInput.appended)
          ) {
            pendingAppended = [...recordedInput.appended];
          }
          pendingDeliveryIds = [...recorded.start.data.deliveredSubmissionIds];
        }

        const stepMessages: ModelMessage[] = [...messages, ...pendingAppended];
        const stepEffectInput: RecordedAiSdkModelEffectInput = {
          model: modelId,
          messageCount: stepMessages.length,
          appended: pendingAppended,
        };

        if (recorded != null) {
          const recordedInput = recorded.start.data
            .input as RecordedAiSdkModelEffectInput;
          if (
            recordedInput.messageCount !== stepEffectInput.messageCount ||
            recordedInput.model !== stepEffectInput.model
          ) {
            throw new Error(
              `Replay divergence at ${effectKey}: expected model=${recordedInput.model} messages=${recordedInput.messageCount}, got model=${stepEffectInput.model} messages=${stepEffectInput.messageCount}.`,
            );
          }
        }

        const declarationTools = this.buildDeclarationTools({
          settings,
          mcpTools,
          discoveredToolNames,
          deferLoadingEnabled,
        });

        const modelOutcome = await this.executeModelStep({
          effectKey,
          effectInput: stepEffectInput,
          deliveredSubmissionIds: pendingDeliveryIds,
          modelId,
          reasoning,
          providerOptions: settings.providerOptions,
          instructions: mergedInstructions,
          declarationTools,
          messages: stepMessages,
          hostToolNames,
          mcpTools,
          responseFormat: settings.responseFormat,
          turnAbortSignal,
        });

        if (modelOutcome.type === 'interrupted') {
          if (this.turnCancelled) {
            await this.context.finishTurn({
              finishReason: CANCELLED_FINISH_REASON,
              totalUsage,
            });
            return true;
          }
          return false;
        }

        if (modelOutcome.type === 'error') {
          await this.context.finishTurn({
            finishReason: { unified: 'error', raw: undefined },
            totalUsage,
          });
          return true;
        }

        const stepOutput = modelOutcome.value;
        messages.push(...pendingAppended, ...stepOutput.responseMessages);
        pendingAppended = [];
        pendingDeliveryIds = [];

        if (stepOutput.usage.inputTokens.total !== undefined) {
          lastStepContextTokens =
            stepOutput.usage.inputTokens.total +
            (stepOutput.usage.outputTokens.total ?? 0);
        }

        totalUsage = mergeHarnessV2Usage([totalUsage, stepOutput.usage]);
        lastFinishReason = stepOutput.finishReason;

        if (stepOutput.toolCalls.length === 0) {
          await this.context.finishStep({
            stepNumber: stepOrdinal,
            finishReason: stepOutput.finishReason,
            usage: stepOutput.usage,
          });
          await this.context.finishTurn({
            finishReason: lastFinishReason,
            totalUsage,
          });
          return true;
        }

        /*
         * Tool results appended to the next model request, and the results the
         * step reports to stop conditions (which include rejected calls the AI
         * SDK already answered itself).
         */
        const modelToolResults: ToolResultPart[] = [];
        const toolResults: ToolResultPart[] = [];
        let turnSuspended = false;
        let toolInterrupted = false;

        for (const toolCall of stepOutput.toolCalls) {
          if (this.halted || this.context.stopAbortSignal.aborted) {
            return false;
          }

          /*
           * Never dispatch a call whose input the AI SDK rejected against the
           * tool's input schema. The AI SDK already recorded the validation
           * error as this call's only tool result in the step's response
           * messages, so executing it would run a tool with input that its
           * schema forbids (bypassing schema-level restrictions) and would add
           * a second tool result for the same tool call.
           *
           * The check is a property of the recorded call, so it applies to
           * every tool kind this drive dispatches (built-in, host, MCP, and
           * client-side) and holds when replaying a recorded step.
           */
          if (isRejectedRecordedToolCall(toolCall)) {
            const rejectedResult: ToolResultPart = {
              type: 'tool-result',
              toolCallId: toolCall.toolCallId,
              toolName: toolCall.toolName,
              output: {
                type: 'error-text',
                value:
                  toolCall.errorMessage ??
                  'Tool call input was rejected before execution.',
              },
            };
            toolResults.push(rejectedResult);

            /*
             * Keep exactly one result per call in the model input: only fall
             * back to the recorded error when the step carries no AI SDK result
             * for this call.
             */
            if (
              !hasToolResultForCall({
                messages: stepOutput.responseMessages,
                toolCallId: toolCall.toolCallId,
              })
            ) {
              modelToolResults.push(rejectedResult);
            }
            continue;
          }

          const outcome = await this.executeToolCall({
            toolCall,
            messages,
            hostToolNames,
            mcpTools,
            mcpRuntime,
            resolvedSkills,
            activeToolSearchNames,
            deferredCandidates,
            discoveredToolNames,
            turnAbortSignal,
          });

          if (outcome.type === 'suspended') {
            turnSuspended = true;
            continue;
          }

          if (outcome.type === 'interrupted') {
            toolInterrupted = true;
            if (this.turnCancelled) {
              break;
            }
            if (
              this.context.stopAbortSignal.aborted ||
              this.context.yieldAbortSignal.aborted
            ) {
              return false;
            }
          }

          const result = toToolResultPart({ toolCall, outcome });
          modelToolResults.push(result);
          toolResults.push(result);
        }

        if (this.turnCancelled && toolInterrupted) {
          await this.context.finishStep({
            stepNumber: stepOrdinal,
            finishReason: CANCELLED_FINISH_REASON,
            usage: stepOutput.usage,
          });
          await this.context.finishTurn({
            finishReason: CANCELLED_FINISH_REASON,
            totalUsage,
          });
          return true;
        }

        await this.context.finishStep({
          stepNumber: stepOrdinal,
          finishReason: stepOutput.finishReason,
          usage: stepOutput.usage,
        });

        if (turnSuspended) {
          return false;
        }

        const stepSummary: Partial<StepResult<ToolSet>> = {
          toolCalls: stepOutput.toolCalls as StepResult<ToolSet>['toolCalls'],
          toolResults: toolResults as StepResult<ToolSet>['toolResults'],
        };
        completedSteps.push(stepSummary as StepResult<ToolSet>);

        const stopChecks = await Promise.all(
          stopConditions.map(condition => condition({ steps: completedSteps })),
        );
        if (stopChecks.some(Boolean)) {
          await this.context.finishTurn({
            finishReason: lastFinishReason,
            totalUsage,
          });
          return true;
        }

        /*
         * Only add a tool message when this drive produced results for it: a
         * step whose calls were all rejected by the AI SDK already carries
         * their error results in the step's response messages, and an empty
         * tool message is not a valid model input.
         */
        const nextAppended: ModelMessage[] =
          modelToolResults.length > 0
            ? [{ role: 'tool', content: modelToolResults }]
            : [];

        const nextSteers = this.context.log
          .getUndeliveredSubmissions()
          .filter(submission => submission.data.type === 'steer');
        const nextSteerIds: string[] = [];
        if (nextSteers.length > 0) {
          const steerMessages: HarnessV2UserMessage[] = [];
          for (const steer of nextSteers) {
            if (steer.data.type === 'steer') {
              steerMessages.push(steer.data.message);
              nextSteerIds.push(steer.id);
            }
          }
          if (steerMessages.length > 0) {
            nextAppended.push(mergeUserMessages({ messages: steerMessages }));
          }
        }

        pendingAppended = nextAppended;
        pendingDeliveryIds = nextSteerIds;
        stepOrdinal += 1;
      }
    } finally {
      this.turnAbortController = undefined;
      await mcpRuntime?.close();
    }
  }

  /**
   * Returns active built-in tool names that implement tool search (not
   * shadowed by a host tool and not filtered out by `activeBuiltinToolNames`).
   */
  private getActiveToolSearchToolNames(options: {
    settings: HarnessV2TurnSettings;
  }): Set<string> {
    const hostToolNames = new Set(
      options.settings.activeTools.map(tool => tool.name),
    );
    const activeBuiltinSet =
      options.settings.activeBuiltinToolNames != null
        ? new Set(options.settings.activeBuiltinToolNames)
        : undefined;
    const names = new Set<string>();
    for (const [name, definition] of this.builtinToolDefinitions) {
      if (!isAiSdkToolSearchTool(definition)) continue;
      if (hostToolNames.has(name)) continue;
      if (activeBuiltinSet != null && !activeBuiltinSet.has(name)) continue;
      names.add(name);
    }
    return names;
  }

  /**
   * Reconstructs deferred tool names already discovered by completed tool
   * search effects in the session log.
   */
  private readDiscoveredToolNames(options: {
    toolSearchNames: ReadonlySet<string>;
  }): Set<string> {
    const discovered = new Set<string>();
    const effectNames = new Set(
      [...options.toolSearchNames].map(name => `tool.${name}`),
    );
    for (const { start, end } of this.context.log.getEffects({
      keyPrefix: 'tool:',
    })) {
      if (end == null || !effectNames.has(start.data.name)) continue;
      const output = end.data
        .output as HarnessV2EffectOutput<HarnessV2ToolExecutionValue>;
      if (output.type !== 'result') continue;
      for (const name of extractDiscoveredAiSdkToolNames(output.value.raw)) {
        discovered.add(name);
      }
    }
    return discovered;
  }

  /**
   * Builds the merged AI SDK `ToolSet` passed to `ToolLoopAgent` for a step,
   * with all `execute` functions stripped so tool calls route through
   * `HarnessV2DriveContext`.
   */
  private buildDeclarationTools(options: {
    /**
     * Turn settings containing host tool specifications.
     */
    settings: HarnessV2TurnSettings;

    /**
     * Resolved MCP tools for the turn.
     */
    mcpTools: ReadonlyMap<string, ResolvedAiSdkMcpTool>;

    /**
     * Deferred tool names already discovered by `toolSearch`.
     */
    discoveredToolNames: ReadonlySet<string>;

    /**
     * Whether deferred loading is active for this turn.
     */
    deferLoadingEnabled: boolean;
  }): ToolSet {
    const { settings, mcpTools, discoveredToolNames, deferLoadingEnabled } =
      options;
    const tools: ToolSet = {};

    const hostToolNames = new Set(settings.activeTools.map(tool => tool.name));
    const activeBuiltinSet =
      settings.activeBuiltinToolNames != null
        ? new Set(settings.activeBuiltinToolNames)
        : undefined;

    for (const [name, definition] of this.builtinToolDefinitions) {
      if (hostToolNames.has(name)) {
        continue;
      }
      if (activeBuiltinSet != null && !activeBuiltinSet.has(name)) {
        continue;
      }
      if (isAiSdkToolSearchTool(definition)) {
        if (!deferLoadingEnabled) {
          continue;
        }
        tools[name] = {
          type: 'function',
          description: definition.description,
          inputSchema: definition.inputSchema,
          outputSchema: definition.outputSchema,
        };
        continue;
      }
      const {
        execute: _execute,
        needsApproval: _needsApproval,
        canonicalTool: _canonicalTool,
        replay: _replay,
        ...declaration
      } = definition;
      tools[name] = declaration as Tool;
    }

    if (
      !hostToolNames.has(LOAD_SKILL_TOOL_NAME) &&
      (activeBuiltinSet == null || activeBuiltinSet.has(LOAD_SKILL_TOOL_NAME))
    ) {
      tools[LOAD_SKILL_TOOL_NAME] = {
        type: 'function',
        description: LOAD_SKILL_BUILTIN_TOOL.description,
        inputSchema: LOAD_SKILL_BUILTIN_TOOL.inputSchema,
        outputSchema: LOAD_SKILL_BUILTIN_TOOL.outputSchema,
      };
    }

    for (const [name, mcpTool] of mcpTools) {
      if (
        deferLoadingEnabled &&
        mcpTool.deferLoading === true &&
        !discoveredToolNames.has(name)
      ) {
        continue;
      }
      tools[name] = mcpTool.declaration;
    }

    for (const hostTool of settings.activeTools) {
      if (
        deferLoadingEnabled &&
        hostTool.deferLoading === true &&
        !discoveredToolNames.has(hostTool.name)
      ) {
        continue;
      }
      tools[hostTool.name] = {
        type: 'function',
        description: hostTool.description,
        inputSchema: jsonSchema(
          hostTool.inputSchema ?? { type: 'object', properties: {} },
        ),
      };
    }

    return tools;
  }

  /**
   * Resolve the model with the session's authentication. A raw slug would
   * let the process-wide default provider override the session's Gateway.
   */
  private async resolveModel(options: {
    modelId: string;
  }): Promise<
    ToolLoopAgentSettings<never, ToolSet, Context, OutputInterface>['model']
  > {
    const authentication = await this.context.authentication();
    if (authentication.mode !== 'ai-gateway') {
      throw new Error(
        `AI SDK harness only supports 'ai-gateway' authentication, received '${authentication.mode}'.`,
      );
    }
    const gatewayOptions: {
      apiKey?: string;
      baseURL: string;
      headers?: Readonly<Record<string, string>>;
    } = {
      baseURL: resolveGatewayBaseUrl({
        baseUrl: authentication.baseUrl,
      }),
    };
    if (this.context.headers != null) {
      gatewayOptions.headers = this.context.headers;
    }
    const hasAmbientGatewayApiKey =
      typeof process !== 'undefined' &&
      typeof process.env.AI_GATEWAY_API_KEY === 'string' &&
      process.env.AI_GATEWAY_API_KEY.length > 0;
    const useProcessEnvOidc =
      !hasAmbientGatewayApiKey &&
      authentication.oidcToken != null &&
      typeof process !== 'undefined' &&
      process.env.VERCEL_OIDC_TOKEN === authentication.oidcToken;
    if (!useProcessEnvOidc) {
      gatewayOptions.apiKey = authentication.apiKey ?? authentication.oidcToken;
    }
    const gateway = createGateway(gatewayOptions);
    return gateway(options.modelId);
  }

  /**
   * Executes one replay-safe auto-compaction summarization step inside
   * `context.effect()`, emitting a `compaction` stream part and returning the
   * compacted replacement transcript.
   */
  private async executeCompactStep(options: {
    effectKey: string;
    effectInput: RecordedAiSdkCompactEffectInput;
    deliveredSubmissionIds: ReadonlyArray<string>;
    modelId: string;
    providerOptions?: HarnessV2ProviderOptions;
    instructions?: string;
    previousMessages: ReadonlyArray<ModelMessage>;
    leadingPrefix: ReadonlyArray<ModelMessage>;
    olderMessages: ReadonlyArray<ModelMessage>;
    recentMessages: ReadonlyArray<ModelMessage>;
    previousSummary?: string;
    customInstructions?: string;
    tokensBefore: number;
    turnAbortSignal: AbortSignal;
  }): Promise<HarnessV2EffectOutput<RecordedAiSdkCompactEffectOutput>> {
    const {
      effectKey,
      effectInput,
      deliveredSubmissionIds,
      modelId,
      providerOptions: turnProviderOptions,
      instructions,
      previousMessages,
      leadingPrefix,
      olderMessages,
      recentMessages,
      previousSummary,
      customInstructions,
      tokensBefore,
      turnAbortSignal,
    } = options;

    const { providerOptions: baseProviderOptions, maxRetries } =
      this.baseOptions;
    const serializedInput = await toSerializableJson(effectInput);

    const outcome = await this.context.effect<JSONValue>({
      key: effectKey,
      name: 'compact',
      replay: 'safe',
      input: serializedInput,
      deliveredSubmissionIds,
      fn: async effectContext => {
        const signal = AbortSignal.any([
          effectContext.abortSignal,
          turnAbortSignal,
        ]);

        try {
          const resolvedModel = await this.resolveModel({ modelId });
          const { system, prompt } = buildCompactionSummarizationPrompt({
            olderMessages,
            previousSummary,
            customInstructions,
          });

          const streamOptions: Parameters<typeof streamText>[0] = {
            model: resolvedModel,
            system,
            prompt,
            providerOptions: withStatelessProviderOptions({
              providerOptions: mergeProviderOptions({
                base: baseProviderOptions,
                override: turnProviderOptions,
              }),
            }),
            telemetry: { isEnabled: false },
            abortSignal: signal,
          };
          if (maxRetries !== undefined) {
            streamOptions.maxRetries = maxRetries;
          }
          if (this.context.headers != null) {
            streamOptions.headers = this.context.headers;
          }
          const result = streamText(streamOptions);

          let streamError: unknown;
          for await (const part of result.fullStream) {
            if (part.type === 'error') {
              streamError = part.error;
            }
          }

          if (streamError !== undefined) {
            throw streamError;
          }

          const [rawText, usage, finishReason] = await Promise.all([
            result.text,
            result.usage,
            result.finishReason,
          ]);

          if (finishReason === 'error') {
            throw new Error('Compaction summarization finished with an error.');
          }

          const summary = rawText.trim();
          if (summary.length === 0) {
            throw new Error(
              'Compaction summarization returned an empty summary.',
            );
          }

          const rawCompactedMessages: ModelMessage[] = [
            ...leadingPrefix,
            createCompactionSummaryMessage({ summary }),
            ...recentMessages,
          ];
          const validated = validateModelMessages({
            messages: rawCompactedMessages,
            previousMessages,
          });
          if (!validated.valid) {
            throw new Error(
              `Compaction produced invalid message history: ${validated.issues
                .map(issue => `[${issue.code}] ${issue.message}`)
                .join('; ')}`,
            );
          }
          const compactedMessages = validated.messages;
          const tokensAfter =
            estimateInstructionsTokens({ instructions }) +
            estimateMessagesTokens({ messages: compactedMessages });

          effectContext.emit({
            type: 'compaction',
            trigger: 'auto',
            summary,
            tokensBefore,
            tokensAfter,
          });

          const compactOutput: RecordedAiSdkCompactEffectOutput = {
            summary,
            compactedMessages,
            tokensBefore,
            tokensAfter,
            usage: toHarnessUsage({ usage }),
          };
          return await toSerializableJson(compactOutput);
        } catch (error) {
          if (this.turnCancelled || isAbortError(error)) {
            throw new HarnessCancellationError({
              message: 'Compaction step cancelled.',
              cause: error,
            });
          }
          if (signal.aborted) {
            throw new HarnessCancellationError({
              message: 'Compaction step aborted.',
              cause: error,
            });
          }
          throw error;
        }
      },
    });

    return outcome as HarnessV2EffectOutput<RecordedAiSdkCompactEffectOutput>;
  }

  /**
   * Runs one `ToolLoopAgent` step inside a replay-safe `model:*` effect.
   */
  private async executeModelStep(options: {
    /**
     * Effect key (`model:<turnIndex>:<stepOrdinal>`).
     */
    effectKey: string;

    /**
     * Serializable effect input recorded in the log.
     */
    effectInput: RecordedAiSdkModelEffectInput;

    /**
     * Submission IDs delivered by this step.
     */
    deliveredSubmissionIds: ReadonlyArray<string>;

    /**
     * AI Gateway model slug for this step.
     */
    modelId: string;

    /**
     * Merged system instructions for this turn.
     */
    instructions?: string;

    /**
     * Tool declarations (without `execute`) exposed to `ToolLoopAgent`.
     */
    declarationTools: ToolSet;

    /**
     * Full message history sent to `ToolLoopAgent`.
     */
    messages: ModelMessage[];

    /**
     * Set of host tool names.
     */
    hostToolNames: ReadonlySet<string>;

    /**
     * Map of discovered MCP tools.
     */
    mcpTools: ReadonlyMap<string, ResolvedAiSdkMcpTool>;

    /**
     * Optional response format for this turn.
     */
    responseFormat?: HarnessV2ResponseFormat;

    /**
     * Optional reasoning effort level for this turn.
     */
    reasoning?: HarnessV2Reasoning;

    /**
     * Optional AI SDK provider-specific options for this turn.
     */
    providerOptions?: HarnessV2ProviderOptions;

    /**
     * Abort signal scoped to the current turn.
     */
    turnAbortSignal: AbortSignal;
  }): Promise<HarnessV2EffectOutput<RecordedAiSdkModelEffectOutput>> {
    const {
      effectKey,
      effectInput,
      deliveredSubmissionIds,
      modelId,
      reasoning,
      providerOptions: turnProviderOptions,
      instructions,
      declarationTools,
      messages,
      hostToolNames,
      mcpTools,
      responseFormat,
      turnAbortSignal,
    } = options;

    const isBuiltinTool = (toolName: string) =>
      this.builtinToolNames.has(toolName) &&
      !hostToolNames.has(toolName) &&
      (toolName === LOAD_SKILL_TOOL_NAME ||
        isAiSdkToolSearchTool(this.builtinToolDefinitions.get(toolName)) ||
        this.builtinToolDefinitions.get(toolName)?.execute != null);
    const isMcpTool = (toolName: string) =>
      mcpTools.has(toolName) && !hostToolNames.has(toolName);

    const {
      harnessId: _harnessId,
      defaultModel: _defaultModel,
      defaultReasoning: _defaultReasoning,
      tools: _tools,
      instructions: _instructions,
      providerOptions: baseProviderOptions,
      stopWhen: _stopWhen,
      compaction: _compaction,
      ...forwardedSettings
    } = this.baseOptions;

    const hasDynamicDescriptions = Object.values(declarationTools).some(
      tool => typeof tool.description === 'function',
    );
    let sandboxSession: SandboxSession | undefined;
    if (hasDynamicDescriptions) {
      const { session } = await this.context.sandbox();
      sandboxSession = session;
    }

    const serializedInput = await toSerializableJson(effectInput);

    const outcome = await this.context.effect<JSONValue>({
      key: effectKey,
      name: 'model',
      replay: 'safe',
      input: serializedInput,
      deliveredSubmissionIds,
      fn: async effectContext => {
        const signal = AbortSignal.any([
          effectContext.abortSignal,
          turnAbortSignal,
        ]);

        try {
          const resolvedModel = await this.resolveModel({ modelId });

          const agentSettings: ToolLoopAgentSettings<
            never,
            ToolSet,
            Context,
            OutputInterface
          > = {
            ...(forwardedSettings as Partial<
              ToolLoopAgentSettings<never, ToolSet, Context, OutputInterface>
            >),
            model: resolvedModel,
            tools: declarationTools,
            providerOptions: withDisplayedReasoningProviderOptions({
              providerOptions: withStatelessProviderOptions({
                providerOptions: mergeProviderOptions({
                  base: baseProviderOptions,
                  override: turnProviderOptions,
                }),
              }),
              modelId,
              reasoning,
            }),
            stopWhen: isStepCount(1),
            telemetry: { isEnabled: false },
            experimental_telemetry: undefined,
          };
          if (instructions !== undefined) {
            agentSettings.instructions = instructions;
          }
          if (reasoning !== undefined) {
            agentSettings.reasoning = reasoning;
          }
          if (responseFormat !== undefined) {
            agentSettings.output = toAiSdkOutput({ responseFormat });
          }
          if (this.context.headers != null) {
            agentSettings.headers = {
              ...agentSettings.headers,
              ...this.context.headers,
            };
          }
          const agent = new ToolLoopAgent(agentSettings);

          const streamParams: {
            messages: ModelMessage[];
            abortSignal: AbortSignal;
            experimental_sandbox?: SandboxSession;
          } = {
            messages,
            abortSignal: signal,
          };
          if (sandboxSession !== undefined) {
            streamParams.experimental_sandbox = sandboxSession;
          }
          const result = await agent.stream(streamParams);

          let streamError: unknown;
          for await (const part of result.fullStream) {
            if (part.type === 'error') {
              streamError = part.error;
              continue;
            }
            const translated = translateAiSdkStreamPart({
              part,
              isBuiltinTool,
              isMcpTool,
            });
            if (translated !== undefined) {
              effectContext.emit(translated);
            }
          }

          if (streamError !== undefined) {
            throw streamError;
          }

          const [response, finishReason, rawFinishReason, usage, toolCalls] =
            await Promise.all([
              result.response,
              result.finishReason,
              result.rawFinishReason,
              result.usage,
              result.toolCalls,
            ]);

          const recordedToolCalls: RecordedAiSdkToolCall[] = [];
          for (const call of toolCalls) {
            const input = await toSerializableJson(call.input);
            recordedToolCalls.push(
              call.invalid === true
                ? {
                    toolCallId: call.toolCallId,
                    toolName: call.toolName,
                    input,
                    invalid: true,
                    errorMessage: toErrorMessage(call.error),
                  }
                : {
                    toolCallId: call.toolCallId,
                    toolName: call.toolName,
                    input,
                  },
            );
          }

          const stepOutput: RecordedAiSdkModelEffectOutput = {
            responseMessages: response.messages as ModelMessage[],
            toolCalls: recordedToolCalls,
            finishReason: toHarnessFinishReason({
              finishReason,
              rawFinishReason,
            }),
            usage: toHarnessUsage({ usage }),
          };
          return await toSerializableJson(stepOutput);
        } catch (error) {
          if (this.turnCancelled || isAbortError(error)) {
            throw new HarnessCancellationError({
              message: 'Model step cancelled.',
              cause: error,
            });
          }
          if (signal.aborted) {
            throw new HarnessCancellationError({
              message: 'Model step aborted.',
              cause: error,
            });
          }
          throw error;
        }
      },
    });
    return outcome as HarnessV2EffectOutput<RecordedAiSdkModelEffectOutput>;
  }

  /**
   * Dispatches a single tool call to `executeHostTool`, `executeBuiltinTool`,
   * or `executeMcpTool` according to `HarnessV2` precedence rules.
   */
  private async executeToolCall(options: {
    /**
     * Tool call requested by the model.
     */
    toolCall: RecordedAiSdkToolCall;

    /**
     * Conversation history up to this step.
     */
    messages: ModelMessage[];

    /**
     * Set of host tool names.
     */
    hostToolNames: ReadonlySet<string>;

    /**
     * Map of discovered MCP tools.
     */
    mcpTools: ReadonlyMap<string, ResolvedAiSdkMcpTool>;

    /**
     * Active turn-local MCP runtime, if MCP servers are configured.
     */
    mcpRuntime?: AiSdkMcpRuntime;

    /**
     * Resolved skills available for `loadSkill`.
     */
    resolvedSkills: ReadonlyArray<ResolvedAiSdkSkill>;

    /**
     * Active built-in tool-search tool names for this turn.
     */
    activeToolSearchNames: ReadonlySet<string>;

    /**
     * Deferred host and MCP tool candidates searchable during this turn.
     */
    deferredCandidates: ReadonlyArray<AiSdkToolSearchCandidate>;

    /**
     * Mutable set of discovered deferred tool names updated after tool search.
     */
    discoveredToolNames: Set<string>;

    /**
     * Abort signal scoped to the current turn.
     */
    turnAbortSignal: AbortSignal;
  }): Promise<HarnessV2ToolExecutionOutput> {
    const {
      toolCall,
      messages,
      hostToolNames,
      mcpTools,
      mcpRuntime,
      resolvedSkills,
      activeToolSearchNames,
      deferredCandidates,
      discoveredToolNames,
      turnAbortSignal,
    } = options;

    if (hostToolNames.has(toolCall.toolName)) {
      return this.context.executeHostTool({
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
      });
    }

    if (toolCall.toolName === LOAD_SKILL_TOOL_NAME) {
      return this.context.executeBuiltinTool({
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
        execute: async () =>
          executeLoadSkillTool({
            input: toolCall.input as LoadSkillToolInput,
            skills: resolvedSkills,
          }),
      });
    }

    const builtinDefinition = this.builtinToolDefinitions.get(
      toolCall.toolName,
    );
    if (
      builtinDefinition != null &&
      activeToolSearchNames.has(toolCall.toolName)
    ) {
      const output = await this.context.executeBuiltinTool({
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
        execute: () =>
          executeAiSdkToolSearch({
            definition: builtinDefinition,
            input: toolCall.input as ToolSearchToolInput,
            candidates: deferredCandidates,
          }),
      });
      if (output.type === 'result') {
        for (const name of extractDiscoveredAiSdkToolNames(output.value.raw)) {
          discoveredToolNames.add(name);
        }
      }
      return output;
    }
    if (builtinDefinition != null) {
      if (
        builtinDefinition.needsApproval !== undefined &&
        builtinDefinition.needsApproval !== false
      ) {
        throw new HarnessCapabilityUnsupportedError({
          message: `Built-in tool "${toolCall.toolName}" cannot set \`needsApproval\`: \`needsApproval\` is not supported in HarnessV2.`,
          harnessId: this.baseOptions.harnessId ?? 'ai-sdk',
        });
      }
      if (builtinDefinition.execute == null) {
        return this.context.executeBuiltinTool({
          toolCallId: toolCall.toolCallId,
          toolName: toolCall.toolName,
          input: toolCall.input,
        });
      }
      const executeFn = builtinDefinition.execute;
      return this.context.executeBuiltinTool({
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
        execute: async ({ abortSignal }) => {
          const signal = AbortSignal.any([abortSignal, turnAbortSignal]);
          const { session: sandbox } = await this.context.sandbox();
          const output = await executeFn(toolCall.input as never, {
            toolCallId: toolCall.toolCallId,
            messages,
            abortSignal: signal,
            context: {},
            experimental_sandbox: sandbox,
          });

          if (
            output != null &&
            typeof output === 'object' &&
            Symbol.asyncIterator in output
          ) {
            let finalValue: unknown;
            for await (const chunk of output as AsyncIterable<unknown>) {
              finalValue = chunk;
            }
            return toToolExecutionValue({
              definition: builtinDefinition,
              toolCall,
              output: finalValue,
            });
          }

          return toToolExecutionValue({
            definition: builtinDefinition,
            toolCall,
            output,
          });
        },
      });
    }

    const mcpTool = mcpTools.get(toolCall.toolName);
    if (mcpTool != null && mcpRuntime != null) {
      return this.context.executeMcpTool({
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        input: toolCall.input,
        execute: async ({ abortSignal }) =>
          mcpRuntime.callTool({
            serverName: mcpTool.serverName,
            originalName: mcpTool.originalName,
            input: toolCall.input,
            abortSignal: AbortSignal.any([abortSignal, turnAbortSignal]),
          }),
      });
    }

    return {
      type: 'error',
      error: {
        message: `Unknown tool "${toolCall.toolName}".`,
      },
    };
  }
}

/**
 * Wraps a `HarnessV2ResponseFormat` as a minimal `OutputInterface` so
 * `ToolLoopAgent` forwards `responseFormat` directly to the language model
 * without re-wrapping schemas or parsing intermediate steps.
 */
function toAiSdkOutput(options: {
  responseFormat: HarnessV2ResponseFormat;
}): OutputInterface {
  const { responseFormat } = options;
  return {
    name:
      responseFormat.type === 'json' ? (responseFormat.name ?? 'json') : 'text',
    responseFormat: Promise.resolve(responseFormat),
    parseCompleteOutput: async ({ text }) => text,
    parsePartialOutput: async ({ text }) => ({ partial: text }),
    createElementStreamTransform: () => undefined,
  };
}
