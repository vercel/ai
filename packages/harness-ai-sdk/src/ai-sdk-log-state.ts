import type {
  HarnessV2FinishReason,
  HarnessV2Log,
  HarnessV2LogSubmissionEvent,
  HarnessV2TurnSettings,
  HarnessV2Usage,
  HarnessV2UserMessage,
} from '@ai-sdk/harness';
import {
  extractHarnessPromptContent,
  type HarnessPromptContent,
} from '@ai-sdk/harness/utils';
import type { JSONValue } from '@ai-sdk/provider';
import type {
  ModelMessage,
  ToolResultPart,
  UserModelMessage,
} from '@ai-sdk/provider-utils';

/**
 * Serializable tool call summary recorded inside each `model:*` effect output.
 */
export type RecordedAiSdkToolCall = {
  /**
   * Unique identifier of the tool call.
   */
  readonly toolCallId: string;

  /**
   * Name of the tool called by the model.
   */
  readonly toolName: string;

  /**
   * Parsed JSON input of the tool call.
   */
  readonly input: JSONValue;

  /**
   * Whether the AI SDK rejected this call's input against the tool's input
   * schema. An invalid call is never dispatched: the AI SDK already recorded
   * its validation error as the only tool result for this call in the step's
   * response messages.
   *
   * Omitted on step outputs recorded before this field existed, which replay
   * as valid calls.
   */
  readonly invalid?: boolean;

  /**
   * Message of the validation error that made the call invalid.
   */
  readonly errorMessage?: string;
};

/**
 * Returns whether a recorded tool call is one the AI SDK rejected before
 * execution, so the drive must not dispatch it.
 *
 * Records written before the `invalid` field existed carry no marker and stay
 * dispatchable, which is how those recorded steps behaved when they were
 * written.
 */
export function isRejectedRecordedToolCall(
  toolCall: RecordedAiSdkToolCall,
): boolean {
  return toolCall.invalid === true;
}

/**
 * Serializable input recorded on each `model:${turnIndex}:${stepOrdinal}` effect.
 */
export type RecordedAiSdkModelEffectInput = {
  /**
   * Gateway model slug used for this step.
   */
  readonly model: string;

  /**
   * Total length of the `messages` array sent to `ToolLoopAgent` for this step,
   * used to verify deterministic replay.
   */
  readonly messageCount: number;

  /**
   * New messages appended to the conversation immediately prior to this step
   * (user prompt/steering messages and/or prior step tool result messages).
   */
  readonly appended: ReadonlyArray<ModelMessage>;
};

/**
 * Serializable output recorded on each `model:${turnIndex}:${stepOrdinal}` effect.
 */
export type RecordedAiSdkModelEffectOutput = {
  /**
   * Assistant response messages produced by this step.
   */
  readonly responseMessages: ReadonlyArray<ModelMessage>;

  /**
   * Tool calls requested by the model in this step.
   */
  readonly toolCalls: ReadonlyArray<RecordedAiSdkToolCall>;

  /**
   * Unified and raw finish reason for this step.
   */
  readonly finishReason: HarnessV2FinishReason;

  /**
   * Token usage for this step.
   */
  readonly usage: HarnessV2Usage;
};

/**
 * Serializable input recorded on each `compact:${turnIndex}:${stepOrdinal}`
 * effect.
 */
export type RecordedAiSdkCompactEffectInput = {
  /**
   * Gateway model slug used for the compaction summarization call.
   */
  readonly model: string;

  /**
   * Number of compactable messages inspected before compaction.
   */
  readonly messageCount: number;

  /**
   * Estimated context token count before compaction.
   */
  readonly tokensBefore: number;
};

/**
 * Serializable output recorded on each `compact:${turnIndex}:${stepOrdinal}`
 * effect.
 */
export type RecordedAiSdkCompactEffectOutput = {
  /**
   * Generated compaction summary text.
   */
  readonly summary: string;

  /**
   * Replacement `ModelMessage[]` transcript produced by compaction (leading
   * system messages + summary user message + retained recent messages).
   */
  readonly compactedMessages: ReadonlyArray<ModelMessage>;

  /**
   * Estimated context token count before compaction.
   */
  readonly tokensBefore: number;

  /**
   * Estimated context token count after compaction.
   */
  readonly tokensAfter: number;

  /**
   * Token usage consumed by the compaction summarization call.
   */
  readonly usage: HarnessV2Usage;
};

/**
 * Snapshot of pending submissions and reconstructed transcript derived from
 * `HarnessV2Log`.
 */
export type AiSdkLogState = {
  /**
   * Full `ModelMessage[]` transcript reconstructed from all completed
   * `compact:*` and `model:*` effects across completed turns.
   */
  readonly historyMessages: ModelMessage[];

  /**
   * Provider-reported total tokens (`inputTokens + outputTokens`) from the
   * most recent completed `model:*` effect since the latest compaction, if any.
   */
  readonly lastStepContextTokens?: number;

  /**
   * Summary text produced by the most recent completed `compact:*` effect
   * across completed turns, if any.
   */
  readonly lastCompactionSummary?: string;

  /**
   * Number of completed turns (turns with a `finish-turn` event).
   */
  readonly completedTurnCount: number;

  /**
   * Turn settings from the most recent prompt submission, if any.
   */
  readonly lastSettings?: HarnessV2TurnSettings;

  /**
   * Whether an unfinished turn is currently open in the log.
   */
  readonly hasUnfinishedTurn: boolean;

  /**
   * Settings of the currently open unfinished turn, when present.
   */
  readonly currentTurnSettings?: HarnessV2TurnSettings;

  /**
   * Submission events attached to the current unfinished turn.
   */
  readonly currentTurnSubmissions: ReadonlyArray<HarnessV2LogSubmissionEvent>;

  /**
   * Undelivered `prompt` submissions waiting to start a turn.
   */
  readonly pendingPrompts: ReadonlyArray<HarnessV2LogSubmissionEvent>;

  /**
   * Undelivered `steer` submissions waiting to be injected or promoted.
   */
  readonly pendingSteers: ReadonlyArray<HarnessV2LogSubmissionEvent>;

  /**
   * Whether an undelivered `cancel` submission is present.
   */
  readonly hasPendingCancel: boolean;
};

/**
 * Parses `model:${turnIndex}:${stepOrdinal}` effect keys into their numeric
 * turn and step coordinates.
 */
export function parseModelEffectKey(
  key: string,
): { turnIndex: number; stepOrdinal: number } | undefined {
  const match = /^model:(\d+):(\d+)$/.exec(key);
  if (match == null) {
    return undefined;
  }
  return {
    turnIndex: Number(match[1]),
    stepOrdinal: Number(match[2]),
  };
}

/**
 * Formats the canonical effect key for a model step.
 */
export function formatModelEffectKey(options: {
  /**
   * Zero-based turn index.
   */
  turnIndex: number;

  /**
   * Zero-based step ordinal within the turn.
   */
  stepOrdinal: number;
}): string {
  return `model:${options.turnIndex}:${options.stepOrdinal}`;
}

/**
 * Parses `compact:${turnIndex}:${stepOrdinal}` effect keys into their numeric
 * turn and step coordinates.
 */
export function parseCompactEffectKey(
  key: string,
): { turnIndex: number; stepOrdinal: number } | undefined {
  const match = /^compact:(\d+):(\d+)$/.exec(key);
  if (match == null) {
    return undefined;
  }
  return {
    turnIndex: Number(match[1]),
    stepOrdinal: Number(match[2]),
  };
}

/**
 * Formats the canonical effect key for a compaction step preceding a model
 * step.
 */
export function formatCompactEffectKey(options: {
  /**
   * Zero-based turn index.
   */
  turnIndex: number;

  /**
   * Zero-based step ordinal within the turn.
   */
  stepOrdinal: number;
}): string {
  return `compact:${options.turnIndex}:${options.stepOrdinal}`;
}

/**
 * Converts one or more `UserModelMessage` submissions (prompts or steering
 * messages) into a single serializable `UserModelMessage`, preserving images
 * for vision-capable models.
 */
export function mergeUserMessages(options: {
  /**
   * Ordered user messages to merge.
   */
  messages: ReadonlyArray<HarnessV2UserMessage>;
}): UserModelMessage {
  const extracted: HarnessPromptContent[] = options.messages.map(message =>
    extractHarnessPromptContent({ prompt: message }),
  );

  const hasNonText = extracted.some(content => typeof content !== 'string');
  if (!hasNonText) {
    return {
      role: 'user',
      content: (extracted as string[]).join('\n\n'),
    };
  }

  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'file'; data: string; mediaType: string }
  > = [];

  for (let i = 0; i < extracted.length; i++) {
    if (i > 0) {
      parts.push({ type: 'text', text: '\n\n' });
    }
    const content = extracted[i]!;
    if (typeof content === 'string') {
      if (content.length > 0) {
        parts.push({ type: 'text', text: content });
      }
    } else {
      for (const part of content) {
        if (part.type === 'text') {
          parts.push({ type: 'text', text: part.text });
        } else if (part.type === 'image') {
          parts.push({
            type: 'file',
            data: part.data,
            mediaType: part.mediaType,
          });
        } else if (part.type === 'image-url') {
          parts.push({
            type: 'file',
            data: part.url,
            mediaType: part.mediaType ?? 'image',
          });
        }
      }
    }
  }

  return {
    role: 'user',
    content: parts,
  };
}

/**
 * Appends synthetic interrupted `tool-result` parts for any assistant
 * `tool-call` parts that do not have a matching `tool-result` at the end of a
 * completed turn (for example, when a turn was cancelled mid-step).
 */
function closeDanglingToolCalls(options: {
  /**
   * Reconstructed messages up to the end of a completed turn.
   */
  messages: ModelMessage[];
}): void {
  const resolvedToolCallIds = new Set<string>();
  const pendingCalls: Array<{ toolCallId: string; toolName: string }> = [];

  for (const message of options.messages) {
    if (message.role === 'tool' && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part.type === 'tool-result') {
          resolvedToolCallIds.add(part.toolCallId);
        }
      }
    } else if (message.role === 'assistant' && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part.type === 'tool-call') {
          pendingCalls.push({
            toolCallId: part.toolCallId,
            toolName: part.toolName,
          });
        }
      }
    }
  }

  const missing: ToolResultPart[] = pendingCalls
    .filter(call => !resolvedToolCallIds.has(call.toolCallId))
    .map(call => ({
      type: 'tool-result',
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      output: {
        type: 'error-text',
        value: 'Tool call was interrupted before producing a result.',
      },
    }));

  if (missing.length > 0) {
    options.messages.push({
      role: 'tool',
      content: missing,
    });
  }
}

/**
 * Reads `HarnessV2Log` and reconstructs the conversation history, current
 * unfinished turn metadata, and pending submissions.
 */
export function readAiSdkLogState(options: {
  /**
   * Session log from `HarnessV2DriveContext`.
   */
  log: HarnessV2Log;
}): AiSdkLogState {
  const { log } = options;
  const turns = log.getTurns();
  const currentTurn = log.getCurrentTurn();
  const completedTurnCount = turns.filter(turn => turn.finish != null).length;

  let lastSettings: HarnessV2TurnSettings | undefined;
  for (const submission of log.getSubmissions()) {
    if (submission.data.type === 'prompt') {
      lastSettings = submission.data.settings;
    }
  }

  let currentTurnSettings: HarnessV2TurnSettings | undefined;
  if (currentTurn != null) {
    for (const submission of currentTurn.submissions) {
      if (submission.data.type === 'prompt') {
        currentTurnSettings = submission.data.settings;
      }
    }
    currentTurnSettings ??= lastSettings;
  }

  /*
   * Reconstruct the transcript for completed turns from their recorded
   * `compact:<turnIndex>:<stepOrdinal>` and `model:<turnIndex>:<stepOrdinal>`
   * effects. At the same `(turnIndex, stepOrdinal)`, `compact` always precedes
   * `model`. The currently open turn (if any) is replayed step-by-step by
   * `AiSdkDrive` so its effects, tool calls, and step finishes stay
   * synchronized with the engine.
   */
  const completedEffects: Array<{
    attempt: ReturnType<HarnessV2Log['getEffects']>[number];
    kind: 'compact' | 'model';
    kindOrder: number;
    turnIndex: number;
    stepOrdinal: number;
  }> = [];
  for (const attempt of log.getEffects({ keyPrefix: 'compact:' })) {
    const coords = parseCompactEffectKey(attempt.start.data.key);
    if (coords != null && coords.turnIndex < completedTurnCount) {
      completedEffects.push({
        attempt,
        kind: 'compact',
        kindOrder: 0,
        ...coords,
      });
    }
  }
  for (const attempt of log.getEffects({ keyPrefix: 'model:' })) {
    const coords = parseModelEffectKey(attempt.start.data.key);
    if (coords != null && coords.turnIndex < completedTurnCount) {
      completedEffects.push({
        attempt,
        kind: 'model',
        kindOrder: 1,
        ...coords,
      });
    }
  }
  completedEffects.sort((a, b) => {
    if (a.turnIndex !== b.turnIndex) {
      return a.turnIndex - b.turnIndex;
    }
    if (a.stepOrdinal !== b.stepOrdinal) {
      return a.stepOrdinal - b.stepOrdinal;
    }
    return a.kindOrder - b.kindOrder;
  });

  const historyMessages: ModelMessage[] = [];
  let lastStepContextTokens: number | undefined;
  let lastCompactionSummary: string | undefined;
  let previousTurnIndex: number | undefined;
  for (const { attempt, kind, turnIndex } of completedEffects) {
    if (previousTurnIndex !== undefined && turnIndex !== previousTurnIndex) {
      closeDanglingToolCalls({ messages: historyMessages });
    }
    previousTurnIndex = turnIndex;

    const end = attempt.end?.data.output;
    if (kind === 'compact') {
      if (end?.type === 'result') {
        const output = end.value as RecordedAiSdkCompactEffectOutput;
        if (Array.isArray(output?.compactedMessages)) {
          historyMessages.length = 0;
          historyMessages.push(...output.compactedMessages);
        }
        if (typeof output?.summary === 'string') {
          lastCompactionSummary = output.summary;
        }
        lastStepContextTokens = undefined;
      }
      continue;
    }

    const input = attempt.start.data.input as RecordedAiSdkModelEffectInput;
    if (Array.isArray(input?.appended)) {
      historyMessages.push(...input.appended);
    }
    if (end?.type === 'result') {
      const output = end.value as RecordedAiSdkModelEffectOutput;
      if (Array.isArray(output?.responseMessages)) {
        historyMessages.push(...output.responseMessages);
      }
      if (output?.usage?.inputTokens?.total !== undefined) {
        lastStepContextTokens =
          output.usage.inputTokens.total +
          (output.usage.outputTokens?.total ?? 0);
      }
    }
  }
  if (completedEffects.length > 0) {
    closeDanglingToolCalls({ messages: historyMessages });
  }

  const undelivered = log.getUndeliveredSubmissions();
  const pendingPrompts = undelivered.filter(s => s.data.type === 'prompt');
  const pendingSteers = undelivered.filter(s => s.data.type === 'steer');
  const hasPendingCancel = undelivered.some(s => s.data.type === 'cancel');

  return {
    historyMessages,
    lastStepContextTokens,
    lastCompactionSummary,
    completedTurnCount,
    lastSettings,
    hasUnfinishedTurn: currentTurn != null && currentTurn.finish == null,
    currentTurnSettings,
    currentTurnSubmissions:
      currentTurn != null && currentTurn.finish == null
        ? currentTurn.submissions
        : [],
    pendingPrompts,
    pendingSteers,
    hasPendingCancel,
  };
}
