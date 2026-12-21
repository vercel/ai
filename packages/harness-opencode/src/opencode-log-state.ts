import type {
  HarnessV2FinishReason,
  HarnessV2Log,
  HarnessV2LogSubmissionEvent,
  HarnessV2TurnSettings,
  HarnessV2Usage,
} from '@ai-sdk/harness';
import type { JSONValue } from '@ai-sdk/provider';
import type { UserModelMessage } from '@ai-sdk/provider-utils';

/**
 * Serialized OpenCode durable event captured in a turn checkpoint.
 */
export type OpenCodeSerializedEvent = {
  /**
   * Event ID.
   */
  readonly id: string;

  /**
   * Monotonic sequence number within the OpenCode session.
   */
  readonly seq: number;

  /**
   * Creation timestamp in milliseconds.
   */
  readonly created: number;

  /**
   * Versioned event type (e.g. `'session.created.1'`).
   */
  readonly type: string;

  /**
   * Event payload data.
   */
  readonly data: Record<string, JSONValue>;
};

/**
 * Serialized `instruction_blob` row captured in a turn checkpoint.
 */
export type OpenCodeInstructionBlob = {
  /**
   * Content hash primary key.
   */
  readonly hash: string;

  /**
   * Stored JSON value.
   */
  readonly value: JSONValue;
};

/**
 * Input recorded for each model HTTP effect.
 */
export type OpenCodeModelEffectInput = {
  /**
   * Target request URL.
   */
  readonly url: string;

  /**
   * SHA-256 hex digest of the request body.
   */
  readonly digest: string;

  /**
   * Requested model ID, if available.
   */
  readonly model?: string;
};

/**
 * Result recorded for each model HTTP effect so replay can feed the exact
 * response back into OpenCode without making a live network request.
 */
export type OpenCodeModelEffectValue = {
  /**
   * HTTP status code.
   */
  readonly status: number;

  /**
   * HTTP status text.
   */
  readonly statusText: string;

  /**
   * Serialized response headers as `[name, value]` tuples.
   */
  readonly headers: ReadonlyArray<readonly [string, string]>;

  /**
   * Exact UTF-8 response body (SSE stream or JSON).
   */
  readonly body: string;
};

/**
 * Result recorded for each turn checkpoint effect.
 */
export type OpenCodeCheckpointValue = {
  /**
   * OpenCode session ID stored in the checkpoint.
   */
  readonly openCodeSessionId: string;

  /**
   * Project ID from `session.created`.
   */
  readonly projectId: string;

  /**
   * Session working directory stored in `session.created`.
   */
  readonly directory: string;

  /**
   * All durable OpenCode events committed through the end of this turn.
   */
  readonly events: ReadonlyArray<OpenCodeSerializedEvent>;

  /**
   * Instruction blobs referenced by `session.instructions.updated` events.
   */
  readonly blobs: ReadonlyArray<OpenCodeInstructionBlob>;

  /**
   * Finish reason of the turn.
   */
  readonly finishReason: HarnessV2FinishReason;

  /**
   * Total token usage of the turn.
   */
  readonly totalUsage: HarnessV2Usage;
};

/**
 * A prompt or turn-starting steering submission read from the log, paired with
 * the resolved turn settings.
 */
export type OpenCodePromptSubmission = {
  /**
   * Submission event ID.
   */
  readonly id: string;

  /**
   * User message of the submission.
   */
  readonly message: UserModelMessage;

  /**
   * Turn settings associated with the submission.
   */
  readonly settings: HarnessV2TurnSettings;
};

/**
 * A steering submission read from the log.
 */
export type OpenCodeSteerSubmission = {
  /**
   * Submission event ID.
   */
  readonly id: string;

  /**
   * User message of the steering submission.
   */
  readonly message: UserModelMessage;
};

/**
 * A turn reconstructed from the session log.
 */
export type OpenCodeTurnRecord = {
  /**
   * Zero-based turn index.
   */
  readonly index: number;

  /**
   * Prompts delivered to start this turn, in log order.
   */
  readonly prompts: readonly OpenCodePromptSubmission[];

  /**
   * Whether the turn has a `turn-end` event in the log.
   */
  readonly ended: boolean;

  /**
   * Checkpoint recorded at the end of the turn, if any.
   */
  readonly checkpoint?: OpenCodeCheckpointValue;
};

/**
 * Folded view of `HarnessV2Log` at the start of a drive.
 */
export type OpenCodeLogState = {
  /**
   * All turns already started in the log, ordered by `index`.
   */
  readonly turns: readonly OpenCodeTurnRecord[];

  /**
   * Map from steer submission ID to steer submission.
   */
  readonly steersById: ReadonlyMap<string, OpenCodeSteerSubmission>;

  /**
   * Last known turn settings (from the latest prompt submission in the log).
   */
  readonly lastSettings?: HarnessV2TurnSettings;

  /**
   * Completed model effects keyed by `model:<turnIndex>:<ordinal>`.
   */
  readonly completedModelEffects: ReadonlyMap<
    string,
    {
      /**
       * Recorded model HTTP response value.
       */
      readonly value: OpenCodeModelEffectValue;

      /**
       * Submission IDs delivered by this model effect.
       */
      readonly deliveredSubmissionIds: readonly string[];
    }
  >;

  /**
   * Completed step count recorded in the current in-progress turn, if any.
   */
  readonly currentTurnCompletedSteps: number;
};

/**
 * Reads and folds the session log into an `OpenCodeLogState`.
 */
export function readOpenCodeLogState(options: {
  /**
   * Session log provided on `HarnessV2DriveContext`.
   */
  log: HarnessV2Log;
}): OpenCodeLogState {
  const { log } = options;
  const submissions = log.getSubmissions();
  const promptsById = new Map<string, OpenCodePromptSubmission>();
  const steersById = new Map<string, OpenCodeSteerSubmission>();
  let lastSettings: HarnessV2TurnSettings | undefined;

  for (const event of submissions) {
    if (event.data.type === 'prompt') {
      lastSettings = event.data.settings;
      promptsById.set(event.id, {
        id: event.id,
        message: event.data.message,
        settings: event.data.settings,
      });
    } else if (event.data.type === 'steer') {
      steersById.set(event.id, {
        id: event.id,
        message: event.data.message,
      });
    }
  }

  const effects = log.getEffects();
  const completedModelEffects = new Map<
    string,
    {
      readonly value: OpenCodeModelEffectValue;
      readonly deliveredSubmissionIds: readonly string[];
    }
  >();
  const checkpointsByTurn = new Map<number, OpenCodeCheckpointValue>();
  const turnDeliveryByIndex = new Map<number, readonly string[]>();

  for (const attempt of effects) {
    const key = attempt.start.data.key;
    const endOutput = attempt.end?.data.output;
    if (key.startsWith('turn:')) {
      const turnIndex = Number(key.slice('turn:'.length));
      if (Number.isInteger(turnIndex) && turnIndex >= 0) {
        turnDeliveryByIndex.set(
          turnIndex,
          attempt.start.data.deliveredSubmissionIds,
        );
      }
    } else if (key.startsWith('checkpoint:')) {
      const turnIndex = Number(key.slice('checkpoint:'.length));
      if (
        Number.isInteger(turnIndex) &&
        turnIndex >= 0 &&
        endOutput?.type === 'result'
      ) {
        checkpointsByTurn.set(
          turnIndex,
          endOutput.value as OpenCodeCheckpointValue,
        );
      }
    } else if (key.startsWith('model:')) {
      if (endOutput?.type === 'result') {
        completedModelEffects.set(key, {
          value: endOutput.value as OpenCodeModelEffectValue,
          deliveredSubmissionIds: attempt.start.data.deliveredSubmissionIds,
        });
      }
    }
  }

  const logTurns = log.getTurns();
  const turns: OpenCodeTurnRecord[] = [];
  const resolvePrompt = (params: {
    id: string;
    fallbackSettings?: HarnessV2TurnSettings;
  }): OpenCodePromptSubmission | undefined => {
    const prompt = promptsById.get(params.id);
    if (prompt != null) return prompt;
    const steer = steersById.get(params.id);
    if (steer != null && params.fallbackSettings != null) {
      return {
        id: steer.id,
        message: steer.message,
        settings: params.fallbackSettings,
      };
    }
    return undefined;
  };

  let runningSettings: HarnessV2TurnSettings | undefined;
  const maxTurnCount = Math.max(logTurns.length, turnDeliveryByIndex.size);
  for (let index = 0; index < maxTurnCount; index += 1) {
    const deliveryIds = turnDeliveryByIndex.get(index) ?? [];
    const prompts: OpenCodePromptSubmission[] = [];
    for (const id of deliveryIds) {
      const resolved = resolvePrompt({
        id,
        fallbackSettings: runningSettings ?? lastSettings,
      });
      if (resolved != null) {
        runningSettings = resolved.settings;
        prompts.push(resolved);
      }
    }
    const logTurn = logTurns[index];
    const checkpoint = checkpointsByTurn.get(index);
    const ended = logTurn?.finish != null;
    const record: OpenCodeTurnRecord =
      checkpoint == null
        ? {
            index,
            prompts,
            ended,
          }
        : {
            index,
            prompts,
            ended,
            checkpoint,
          };
    turns.push(record);
  }

  const openTurn = turns.find(turn => !turn.ended);
  let currentTurnCompletedSteps = 0;
  if (openTurn != null) {
    const prefix = `model:${openTurn.index}:`;
    for (const key of completedModelEffects.keys()) {
      if (key.startsWith(prefix)) {
        currentTurnCompletedSteps += 1;
      }
    }
  }

  return lastSettings == null
    ? {
        turns,
        steersById,
        completedModelEffects,
        currentTurnCompletedSteps,
      }
    : {
        turns,
        steersById,
        lastSettings,
        completedModelEffects,
        currentTurnCompletedSteps,
      };
}

/**
 * Extracts all waiting `prompt` and `steer` submissions from `log.getUndeliveredSubmissions()`.
 */
export function collectPendingTurnPrompts(options: {
  /**
   * Undelivered submissions returned by `log.getUndeliveredSubmissions()`.
   */
  undelivered: readonly HarnessV2LogSubmissionEvent[];

  /**
   * Fallback settings for steer-only turns.
   */
  fallbackSettings?: HarnessV2TurnSettings;
}): OpenCodePromptSubmission[] {
  const prompts: OpenCodePromptSubmission[] = [];
  let latestSettings = options.fallbackSettings;

  for (const event of options.undelivered) {
    if (event.data.type === 'prompt') {
      latestSettings = event.data.settings;
      prompts.push({
        id: event.id,
        message: event.data.message,
        settings: event.data.settings,
      });
    } else if (event.data.type === 'steer' && latestSettings != null) {
      prompts.push({
        id: event.id,
        message: event.data.message,
        settings: latestSettings,
      });
    }
  }

  return prompts;
}
