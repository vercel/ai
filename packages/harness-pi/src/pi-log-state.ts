import type {
  HarnessV2EffectOutput,
  HarnessV2ToolExecutionValue,
  HarnessV2Log,
  HarnessV2LogSubmissionEvent,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import type { UserModelMessage } from '@ai-sdk/provider-utils';
import type {
  AssistantMessage,
  JsonValue,
  Message,
  ToolCall,
  ToolResultMessage,
} from '@earendil-works/pi-ai';
import {
  extractLoadedPiToolNames,
  PI_TOOL_SEARCH_TOOL_NAME,
} from './pi-tool-search';
import { toRecordedAgentToolResult } from './pi-tool-results';
import { toPiJsonValue } from './to-json-value';

/**
 * A Pi type as recorded in the log. It is structurally the same type, but
 * with Pi's interfaces turned into anonymous object types: TypeScript never
 * gives an interface an implicit index signature, so Pi's types are never
 * assignable to `SerializableValue` although their values are serializable.
 * Pi's `JsonValue` types already are, and are kept as they are.
 */
export type PiRecorded<T> = T extends JsonValue | bigint | undefined
  ? T
  : T extends (infer ITEM)[]
    ? PiRecorded<ITEM>[]
    : { [KEY in keyof T]: PiRecorded<T[KEY]> };

/**
 * Input recorded for each model effect. The transcript is an exact fold of
 * the log: each model effect records the messages appended to the transcript
 * since the previous model call (user prompts, tool results and system
 * messages), and its output is the assistant message, so the transcript is
 * the concatenation of every effect's `appended` messages and output.
 */
export type PiModelEffectInput = {
  /**
   * Messages appended to the transcript since the previous model call.
   */
  appended: Message[];

  /**
   * Number of messages in the request, checked when the effect is replayed
   * to detect a transcript that diverged from the recorded one.
   */
  contextLength: number;

  /**
   * Model of the request, as `provider/id`.
   */
  model: string;
};

/**
 * A prompt submission read from the log, or a steering submission promoted to
 * start a turn with resolved turn settings.
 */
export type PiPromptSubmission = {
  /**
   * ID of the submission event.
   */
  id: string;

  /**
   * User message of the prompt.
   */
  message: UserModelMessage;

  /**
   * Settings of the turn the prompt starts.
   */
  settings: HarnessV2TurnSettings;
};

/**
 * A steering submission read from the log.
 */
export type PiSteerSubmission = {
  /**
   * ID of the submission event.
   */
  readonly id: string;

  /**
   * User message of the steering submission.
   */
  readonly message: UserModelMessage;
};

/**
 * The latest attempt of one model effect, read from the log.
 */
export type PiModelEffectRecord = {
  /**
   * Position of the effect among all model effects (`model:${ordinal}`).
   */
  ordinal: number;

  /**
   * Input of the latest attempt.
   */
  input: PiModelEffectInput;

  /**
   * Submissions delivered by the latest attempt.
   */
  deliveredSubmissionIds: readonly string[];

  /**
   * Output of the latest attempt, if it ended.
   */
  output?: HarnessV2EffectOutput<AssistantMessage>;
};

/**
 * The turn started by the latest delivered prompt submissions.
 */
export type PiCurrentTurn = {
  /**
   * Prompt submissions whose delivery started the turn, in log order.
   */
  prompts: PiPromptSubmission[];

  /**
   * Ordinal reserved for the turn's first model call. MCP discovery can
   * deliver the prompts before that call exists.
   */
  firstModelOrdinal: number;

  /**
   * Whether the turn finished.
   */
  ended: boolean;
};

/**
 * Session state the adapter derives from its log.
 */
export type PiLogState = {
  /**
   * All prompt submissions, in log order.
   */
  prompts: PiPromptSubmission[];

  /**
   * Prompt submissions that no effect delivered yet, in log order.
   */
  pendingPrompts: PiPromptSubmission[];

  /**
   * The latest attempt of every model effect, ordered by ordinal.
   */
  modelEffects: PiModelEffectRecord[];

  /**
   * Output of the latest ended attempt of every tool effect, by tool call ID.
   */
  toolOutputs: Map<string, HarnessV2EffectOutput<HarnessV2ToolExecutionValue>>;

  /**
   * Names of deferred tools already loaded by completed `tool_search` calls in
   * the session log.
   */
  loadedDeferredToolNames: Set<string>;

  /**
   * The turn started by the latest delivered prompt, if any prompt was
   * delivered.
   */
  currentTurn?: PiCurrentTurn;
};

const MODEL_KEY_PATTERN = /^model:(\d+)$/;
const TOOL_KEY_PREFIX = 'tool:';
const EMPTY_TURN_SETTINGS: HarnessV2TurnSettings = {
  skills: [],
  activeTools: [],
};

/**
 * Returns the prompt of a submission, or `undefined` for other submissions.
 */
function toPromptSubmission(
  submission: HarnessV2LogSubmissionEvent,
): PiPromptSubmission | undefined {
  if (submission.data.type !== 'prompt') return undefined;
  return {
    id: submission.id,
    message: submission.data.message,
    settings: submission.data.settings,
  };
}

/**
 * Returns the prompts among submissions, in their order.
 */
function toPromptSubmissions(
  submissions: readonly HarnessV2LogSubmissionEvent[],
): PiPromptSubmission[] {
  return submissions.flatMap(submission => {
    const prompt = toPromptSubmission(submission);
    return prompt == null ? [] : [prompt];
  });
}

/**
 * Resolves the turn settings for a batch of prompt and steering submissions:
 * the settings of the latest prompt in the batch, falling back to the latest
 * prior prompt's settings or empty settings.
 */
function resolveTurnSettings(options: {
  /**
   * Submissions in the batch, in log order.
   */
  submissions: readonly HarnessV2LogSubmissionEvent[];

  /**
   * Fallback settings from the latest prior prompt, if any.
   */
  fallbackSettings?: HarnessV2TurnSettings;
}): HarnessV2TurnSettings {
  for (let index = options.submissions.length - 1; index >= 0; index--) {
    const submission = options.submissions[index];
    if (submission.data.type === 'prompt') {
      return submission.data.settings;
    }
  }
  return options.fallbackSettings ?? EMPTY_TURN_SETTINGS;
}

/**
 * Converts prompt and steering submissions in a turn batch into
 * `PiPromptSubmission` entries, preserving log order and applying the resolved
 * batch settings to steering submissions.
 */
function toTurnPromptSubmissions(options: {
  /**
   * Submissions in the batch, in log order.
   */
  submissions: readonly HarnessV2LogSubmissionEvent[];

  /**
   * Fallback settings from the latest prior prompt, if any.
   */
  fallbackSettings?: HarnessV2TurnSettings;
}): PiPromptSubmission[] {
  const resolvedSettings = resolveTurnSettings(options);
  return options.submissions.flatMap(submission => {
    if (submission.data.type === 'prompt') {
      return [
        {
          id: submission.id,
          message: submission.data.message,
          settings: submission.data.settings,
        },
      ];
    }
    if (submission.data.type === 'steer') {
      return [
        {
          id: submission.id,
          message: submission.data.message,
          settings: resolvedSettings,
        },
      ];
    }
    return [];
  });
}

/**
 * Returns the settings of the latest prompt submission recorded before the
 * given turn's submissions, or `undefined` when no prior prompt exists.
 */
function findPriorPromptSettings(options: {
  /**
   * All session submissions, in log order.
   */
  allSubmissions: readonly HarnessV2LogSubmissionEvent[];

  /**
   * Submissions that started the turn, in log order.
   */
  turnSubmissions: readonly HarnessV2LogSubmissionEvent[];
}): HarnessV2TurnSettings | undefined {
  const lastSubmission = options.turnSubmissions.at(-1);
  const cutoff =
    lastSubmission == null
      ? options.allSubmissions.length
      : options.allSubmissions.findIndex(item => item.id === lastSubmission.id);
  const end = cutoff === -1 ? options.allSubmissions.length : cutoff;
  for (let index = end - 1; index >= 0; index--) {
    const submission = options.allSubmissions[index];
    if (submission.data.type === 'prompt') {
      return submission.data.settings;
    }
  }
  return undefined;
}

/**
 * Looks up the session state in the log.
 *
 * The current turn is the log's current turn. Its first model ordinal comes
 * from the model effect that delivered its submissions, or from MCP discovery,
 * which delivers them before a model call and records the reserved ordinal.
 * When no turn is running, undelivered steering submissions are promoted into
 * `pendingPrompts` in log order using the latest prompt's settings.
 */
export function readPiLogState(options: {
  /**
   * Log of the session.
   */
  log: HarnessV2Log;
}): PiLogState {
  const { log } = options;

  /*
   * The log types effect inputs and outputs as any serializable value, since
   * it holds every kind of effect. The key identifies the effect, which
   * determines what was recorded: the drive records each model effect with a
   * `PiModelEffectInput` input and the assistant message as its result, and
   * `executeHostTool()` and `executeBuiltinTool()` record each tool effect's
   * results and partials as `HarnessV2ToolExecutionValue`s.
   */
  const modelEffects: PiModelEffectRecord[] = [];
  for (const { start, end } of log.getEffects({ keyPrefix: 'model:' })) {
    const modelOrdinal = MODEL_KEY_PATTERN.exec(start.data.key)?.[1];
    if (modelOrdinal == null) continue;
    const record: PiModelEffectRecord = {
      ordinal: Number.parseInt(modelOrdinal, 10),
      input: start.data.input as PiRecorded<PiModelEffectInput>,
      deliveredSubmissionIds: start.data.deliveredSubmissionIds,
    };
    if (end != null) {
      record.output = end.data.output as HarnessV2EffectOutput<
        PiRecorded<AssistantMessage>
      >;
    }
    modelEffects.push(record);
  }
  modelEffects.sort((left, right) => left.ordinal - right.ordinal);

  const toolOutputs = new Map<
    string,
    HarnessV2EffectOutput<HarnessV2ToolExecutionValue>
  >();
  const toolSearchEffects: Array<{
    toolCallId: string;
    output: HarnessV2EffectOutput<HarnessV2ToolExecutionValue>;
  }> = [];
  const toolSearchEffectName = `tool.${PI_TOOL_SEARCH_TOOL_NAME}`;
  for (const { start, end } of log.getEffects({ keyPrefix: TOOL_KEY_PREFIX })) {
    if (end == null) continue;
    const toolCallId = start.data.key.slice(TOOL_KEY_PREFIX.length);
    const output = end.data
      .output as HarnessV2EffectOutput<HarnessV2ToolExecutionValue>;
    toolOutputs.set(toolCallId, output);
    if (start.data.name === toolSearchEffectName) {
      toolSearchEffects.push({ toolCallId, output });
    }
  }

  const allSubmissions = log.getSubmissions();
  const allPrompts = toPromptSubmissions(allSubmissions);

  let currentTurn: PiCurrentTurn | undefined;
  const turn = log.getLatestTurn();
  const turnPrompts =
    turn == null
      ? []
      : toTurnPromptSubmissions({
          submissions: turn.submissions,
          fallbackSettings: findPriorPromptSettings({
            allSubmissions,
            turnSubmissions: turn.submissions,
          }),
        });
  const turnSubmissionIds = new Set(turnPrompts.map(prompt => prompt.id));
  const lastSubmission = turnPrompts.at(-1);
  const firstModelEffect =
    lastSubmission == null
      ? undefined
      : modelEffects.find(record =>
          record.deliveredSubmissionIds.some(id => turnSubmissionIds.has(id)),
        );
  const turnDelivery =
    lastSubmission == null
      ? undefined
      : log.getEffect({ key: `turn:${lastSubmission.id}` });
  const discovery =
    lastSubmission == null
      ? undefined
      : log.getEffect({ key: `mcp-discovery:${lastSubmission.id}` });
  const firstModelOrdinal =
    firstModelEffect?.ordinal ??
    (
      turnDelivery?.start.data.input as
        | { firstModelOrdinal?: number }
        | undefined
    )?.firstModelOrdinal ??
    (discovery?.start.data.input as { firstModelOrdinal?: number } | undefined)
      ?.firstModelOrdinal;
  if (turn != null && turnPrompts.length > 0 && firstModelOrdinal != null) {
    currentTurn = {
      prompts: turnPrompts,
      firstModelOrdinal,
      ended: turn.finish != null,
    };
  }

  const undelivered = log.getUndeliveredSubmissions();
  const turnRunning = currentTurn != null && !currentTurn.ended;
  const pendingPrompts = turnRunning
    ? toPromptSubmissions(undelivered)
    : toTurnPromptSubmissions({
        submissions: undelivered,
        fallbackSettings: allPrompts.at(-1)?.settings,
      });

  const reenteredToolCallIds = new Set<string>();
  const lastModelEffect = modelEffects.at(-1);
  if (
    lastModelEffect != null &&
    currentTurn != null &&
    !currentTurn.ended &&
    lastModelEffect.ordinal >= currentTurn.firstModelOrdinal &&
    lastModelEffect.output?.type === 'result'
  ) {
    for (const block of lastModelEffect.output.value.content) {
      if (block.type === 'toolCall') {
        reenteredToolCallIds.add(block.id);
      }
    }
  }
  const loadedDeferredToolNames = new Set<string>();
  for (const { toolCallId, output } of toolSearchEffects) {
    if (reenteredToolCallIds.has(toolCallId)) continue;
    if (output.type === 'result') {
      for (const name of extractLoadedPiToolNames(output.value.raw)) {
        loadedDeferredToolNames.add(name);
      }
    }
  }

  return {
    prompts: allPrompts,
    pendingPrompts,
    modelEffects,
    toolOutputs,
    loadedDeferredToolNames,
    currentTurn,
  };
}

/**
 * Returns the steering submissions waiting for delivery, in log order.
 */
export function getPendingSteers(options: {
  /**
   * Log of the session.
   */
  log: HarnessV2Log;
}): PiSteerSubmission[] {
  return options.log
    .getUndeliveredSubmissions()
    .flatMap(submission =>
      submission.data.type === 'steer'
        ? [{ id: submission.id, message: submission.data.message }]
        : [],
    );
}

/**
 * Returns whether the log has a cancel waiting for delivery. A waiting cancel
 * is always for the running turn: it counts as delivered once that turn
 * finishes with finish reason `cancelled`, and as withdrawn otherwise.
 */
export function hasPendingCancel(options: {
  /**
   * Log of the session.
   */
  log: HarnessV2Log;
}): boolean {
  return options.log
    .getUndeliveredSubmissions()
    .some(submission => submission.data.type === 'cancel');
}

/**
 * Transcript rebuilt from the log, and where Pi continues from it.
 */
export type PiRestoredTranscript = {
  /**
   * Messages to start Pi's agent with.
   */
  messages: Message[];

  /**
   * Number of leading messages already recorded by model effects; the next
   * model call records the messages after them as its `appended` messages.
   */
  recorded: number;

  /**
   * Ordinal of the next model call.
   */
  nextModelOrdinal: number;

  /**
   * Whether the current turn is unfinished, so Pi must re-enter its last
   * model call (`agent.continue()`) before any new prompt.
   */
  resume: boolean;
};

/**
 * Rebuilds Pi's transcript from the recorded model effects.
 *
 * Every model effect contributes its appended messages, and every one but
 * the last also its output. When the current turn is unfinished, the last
 * model call is re-entered: its appended messages belong to it again (a
 * replay records the same messages, and a retry re-records them), so they are
 * not counted as recorded, and the next model ordinal is the last one's.
 *
 * When there is no unfinished turn, the last output is part of the
 * transcript too. If it asked for tool calls that the turn never answered
 * (e.g. a turn the agent ended after a failed drive), each call is answered
 * with its recorded outcome, or with a note that it never ran, because a
 * provider rejects a tool call without a result. Those results are the first
 * messages the next model call appends.
 */
export function restorePiTranscript(options: {
  /**
   * Session state read from the log.
   */
  state: PiLogState;

  /**
   * Whether a tool name refers to one of the harness's built-in tools in the
   * current turn.
   */
  isBuiltinTool: (toolName: string) => boolean;
}): PiRestoredTranscript {
  const { state, isBuiltinTool } = options;
  const { modelEffects, currentTurn } = state;
  const last = modelEffects.at(-1);
  const resume =
    last != null &&
    currentTurn != null &&
    !currentTurn.ended &&
    last.ordinal >= currentTurn.firstModelOrdinal;

  const messages: Message[] = [];
  modelEffects.forEach((record, index) => {
    messages.push(...record.input.appended);
    if (index < modelEffects.length - 1 && record.output?.type === 'result') {
      messages.push(record.output.value);
    }
  });

  if (last == null) {
    return { messages, recorded: 0, nextModelOrdinal: 0, resume: false };
  }
  if (resume) {
    return {
      messages,
      recorded: messages.length - last.input.appended.length,
      nextModelOrdinal: last.ordinal,
      resume: true,
    };
  }

  const response =
    last.output?.type === 'result' ? last.output.value : undefined;
  if (response != null) messages.push(response);
  const recorded = messages.length;
  if (response != null) {
    messages.push(...answerToolCalls({ response, state, isBuiltinTool }));
  }
  return {
    messages,
    recorded,
    nextModelOrdinal: last.ordinal + 1,
    resume: false,
  };
}

/**
 * Returns a result for every tool call of a response: the call's recorded
 * outcome, or that it never ran.
 */
function answerToolCalls(options: {
  /**
   * Model response whose tool calls to answer.
   */
  response: AssistantMessage;

  /**
   * Session state read from the log.
   */
  state: PiLogState;

  /**
   * Whether a tool name refers to one of the harness's built-in tools.
   */
  isBuiltinTool: (toolName: string) => boolean;
}): ToolResultMessage[] {
  const { response, state, isBuiltinTool } = options;
  const timestamp = Date.now();
  return response.content
    .filter((part): part is ToolCall => part.type === 'toolCall')
    .map(call => {
      const output = state.toolOutputs.get(call.id);
      const result =
        output == null
          ? {
              content: [
                {
                  type: 'text' as const,
                  text: 'Not run: the turn ended before this call ran.',
                },
              ],
              details: undefined,
              isError: true,
            }
          : toRecordedAgentToolResult({
              output,
              toolName: call.name,
              builtin: isBuiltinTool(call.name),
            });
      const message: ToolResultMessage = {
        role: 'toolResult',
        toolCallId: call.id,
        toolName: call.name,
        content: result.content,
        details:
          result.details === undefined
            ? undefined
            : toPiJsonValue({ value: result.details }),
        isError: result.isError === true,
        timestamp,
      };
      return message;
    });
}
