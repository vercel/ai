import {
  cloneSerializableValue,
  DelayedPromise,
  jsonDecodeSerializableValue,
  jsonEncodeSerializableValue,
  parseJSON,
  type ModelMessage,
  type ToolResultOutput,
} from '@ai-sdk/provider-utils';
import {
  requireEventSlot,
  type Event,
  type EventLogSnapshot,
  type EventResult,
  type World,
} from '@workflow/world';
import { monotonicFactory } from 'ulid';
import type { JSONValue, SerializableValue } from '@ai-sdk/provider';
import { decodeJSONRecordValue, encodeJSONRecord } from './encode-json-record';
import { isValidHarnessAgentLogEvent } from './is-valid-harness-agent-log-event';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  HarnessDriveSupersededError,
  HarnessStorageEncryptionError,
} from './errors';
import {
  doesEventCountCoverSnapshot,
  extractInBandCounters,
  isInBandFenceSupported,
  isInBandSupersededError,
  probeInBandCounters,
} from './in-band-fence';
import type { HarnessAgentDriveIdentity } from './start-drive';
import { normalizeLegacySubmissionEvent } from './user-message';
import type { HarnessV2Submission } from '../../../v2/harness-v2-submission';
import type { HarnessV2EffectOutput } from '../../../v2/harness-v2-effect';
import type {
  HarnessV2LogAdapterEvent,
  HarnessV2LogEffectEndEvent,
  HarnessV2LogEffectStartEvent,
  HarnessV2LogFinishTurnEvent,
  HarnessV2LogSubmissionEvent,
  HarnessV2LogTurn,
} from '../../../v2/harness-v2-log';
import type {
  HarnessV2FinishReason,
  HarnessV2Metadata,
  HarnessV2Usage,
} from '../../../v2/harness-v2-stream-part';

/**
 * Engine-only serializable call input recorded on a `prompt` submission when
 * `prepareCall` is configured, so later drives and stream readers can re-run
 * `callOptionsSchema` and `prepareCall` to re-derive host-only `toolsContext`
 * and `runtimeContext`. Stripped before submissions are exposed to adapters.
 */
export type HarnessAgentPromptCallInput = {
  /**
   * Original `prompt` option passed to `generate()`, `stream()`, or `prompt()`.
   */
  readonly prompt?: string | Array<ModelMessage>;

  /**
   * Original `messages` option passed to `generate()` or `stream()`.
   */
  readonly messages?: Array<ModelMessage>;

  /**
   * Raw serializable `options` (`CALL_OPTIONS`) passed to the call before
   * schema transformation.
   */
  readonly options?: SerializableValue;
};

/**
 * Prompt submission with optional engine-only `callInput`.
 */
type HarnessAgentPromptSubmission = Extract<
  HarnessV2Submission,
  {
    /**
     * Prompt submission discriminant.
     */
    type: 'prompt';
  }
> & {
  /**
   * Engine-only serializable call input used to re-derive host-only
   * `toolsContext` and `runtimeContext` via `prepareCall`.
   */
  readonly callInput?: HarnessAgentPromptCallInput;
};

/**
 * User input accepted by the agent engine, including submissions it consumes
 * itself and does not expose to harness adapters.
 */
export type HarnessAgentSubmission =
  | HarnessAgentPromptSubmission
  | Exclude<
      HarnessV2Submission,
      {
        /**
         * Prompt submission discriminant.
         */
        type: 'prompt';
      }
    >
  | {
      /**
       * Answers the approval request of a host tool call, like the AI SDK's
       * `ToolApprovalResponse`. The engine consumes it when the call runs
       * again through `executeHostTool()`.
       */
      readonly type: 'tool-approval-response';

      /**
       * ID of the approval request that is answered.
       */
      readonly approvalId: string;

      /**
       * Whether the tool call is approved.
       */
      readonly approved: boolean;

      /**
       * Optional reason for the approval or denial. The reason of a denial is
       * part of the denial text passed to the model.
       */
      readonly reason?: string;
    }
  | {
      /**
       * Supplies the client-computed result for a suspended client tool call,
       * like the AI SDK's `ToolResultPart`. Consumed by the engine when the
       * call runs again through `executeHostTool()`.
       */
      readonly type: 'tool-result';

      /**
       * ID of the client tool call being answered.
       */
      readonly toolCallId: string;

      /**
       * Name of the client tool being answered.
       */
      readonly toolName: string;

      /**
       * Tool result output (text, json, content, error-text, error-json, etc.).
       */
      readonly output: ToolResultOutput;
    };

/**
 * Records a user prompt, steering message, cancel or tool approval response
 * submitted to the session.
 */
export type HarnessAgentLogSubmissionEvent = Omit<
  HarnessV2LogSubmissionEvent,
  'data'
> & {
  /**
   * Submission payload, including engine-only submissions consumed by the
   * agent rather than delivered to an adapter.
   */
  readonly data: HarnessAgentSubmission;
};

/**
 * Records the start of an effect attempt.
 */
export type HarnessAgentLogEffectStartEvent = HarnessV2LogEffectStartEvent;

/**
 * Records the completion or interruption of an effect attempt.
 */
export type HarnessAgentLogEffectEndEvent = HarnessV2LogEffectEndEvent;

/**
 * Records a finished turn.
 */
export type HarnessAgentLogFinishTurnEvent = HarnessV2LogFinishTurnEvent;

/**
 * Records an adapter-defined event. Unlike in the adapter-facing log, its ID
 * is required, since every stored event has one.
 */
export type HarnessAgentLogAdapterEvent = HarnessV2LogAdapterEvent & {
  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records a complete yielded value of an effect attempt, visible only to the
 * agent engine.
 */
export type HarnessAgentLogEffectProgressEvent = {
  /**
   * Records a complete yielded value, visible only to the agent engine.
   */
  readonly type: 'effect-progress';

  /**
   * Effect attempt and its latest yielded value.
   */
  readonly data: {
    /**
     * ID of the corresponding `effect-start` event.
     */
    readonly startId: string;

    /**
     * Complete yielded value used as partial output on interruption.
     */
    readonly partial: SerializableValue;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records a finished AI SDK step, visible only to the agent engine.
 */
export type HarnessAgentLogFinishStepEvent = {
  /**
   * Records a finished AI SDK step, visible only to the agent engine.
   * Written by the drive context's `finishStep()` under the ID
   * `finish-step:${turnId}:${stepNumber}`.
   */
  readonly type: 'finish-step';

  /**
   * Step identity and the options the step was finished with.
   */
  readonly data: {
    /**
     * ID of the step's turn.
     */
    readonly turnId: string;

    /**
     * Zero-based number of the step within its turn.
     */
    readonly stepNumber: number;

    /**
     * Reason reported for the step's completion.
     */
    readonly finishReason: HarnessV2FinishReason;

    /**
     * Usage attributed to the step.
     */
    readonly usage: HarnessV2Usage;

    /**
     * Provider metadata associated with the step, if any.
     */
    readonly harnessMetadata?: HarnessV2Metadata;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records the start of a turn, visible only to the agent engine.
 */
export type HarnessAgentLogTurnStartEvent = {
  /**
   * Records the start of a turn, visible only to the agent engine. Written
   * by the effect function under the ID `turn-start:${turnId}`, right
   * before the `effect-start` that first delivers the turn's `prompt`
   * submissions. From then on, those submissions have started a turn and the
   * turn is the session's current turn.
   */
  readonly type: 'turn-start';

  /**
   * Turn identity and the prompt submissions that started it.
   */
  readonly data: {
    /**
     * Opaque ID of the turn.
     */
    readonly turnId: string;

    /**
     * IDs of the `prompt` submissions whose delivery started the turn, in
     * log order.
     */
    readonly submissionIds: readonly string[];
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records the start of a drive, visible only to the agent engine.
 */
export type HarnessAgentLogDriveStartEvent = {
  /**
   * Records the start of a drive, visible only to the agent engine.
   * Written under the ID `drive-start:${driveId}` before the drive
   * changes anything else in the session. Recovery uses the latest one
   * to decide whether the drive that left attempts unfinished is gone.
   */
  readonly type: 'drive-start';

  /**
   * Identity of the drive.
   */
  readonly data: HarnessAgentDriveIdentity;

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records that a client tool call (a host tool without `execute`) suspended
 * awaiting a `tool-result` submission from the app.
 */
export type HarnessAgentLogClientToolRequestEvent = {
  /**
   * Discriminant of a client tool request event.
   */
  readonly type: 'client-tool-request';

  /**
   * Identity and input of the suspended client tool call.
   */
  readonly data: {
    /**
     * Turn ID during which the client tool was called.
     */
    readonly turnId: string;

    /**
     * ID of the client tool call.
     */
    readonly toolCallId: string;

    /**
     * Name of the client tool.
     */
    readonly toolName: string;

    /**
     * Validated JSON input passed to the client tool.
     */
    readonly input: JSONValue;
  };

  /**
   * Event ID (`client-tool-request:${toolCallId}`).
   */
  readonly id: string;
};

/**
 * Records that a `tool-result` submission was applied to a suspended client
 * tool call.
 */
export type HarnessAgentLogClientToolResultEvent = {
  /**
   * Discriminant of a client tool result event.
   */
  readonly type: 'client-tool-result';

  /**
   * Applied client tool result payload.
   */
  readonly data: {
    /**
     * Turn ID during which the client tool was called.
     */
    readonly turnId: string;

    /**
     * ID of the client tool call.
     */
    readonly toolCallId: string;

    /**
     * Name of the client tool.
     */
    readonly toolName: string;

    /**
     * Client-computed tool result output.
     */
    readonly output: ToolResultOutput;

    /**
     * Submission ID of the `tool-result` submission applied by this event.
     */
    readonly submissionId: string;
  };

  /**
   * Event ID (`client-tool-result:${toolCallId}`).
   */
  readonly id: string;
};

/**
 * Projection of a client tool call from its request, optional `tool-result`
 * submission, and optional applied result event.
 */
export type HarnessAgentLogClientToolCall = {
  /**
   * Turn ID during which the client tool was called.
   */
  readonly turnId: string;

  /**
   * Recorded request for the client tool call.
   */
  readonly request: HarnessAgentLogClientToolRequestEvent;

  /**
   * First `tool-result` submission for this call, if received.
   */
  readonly submission?: HarnessAgentLogSubmissionEvent;

  /**
   * Applied client tool result event, if recorded.
   */
  readonly result?: HarnessAgentLogClientToolResultEvent;
};

/**
 * Durable telemetry context captured when a turn starts, visible only to the
 * agent engine.
 */
export type HarnessAgentLogTelemetryContextEvent = {
  /**
   * Discriminant of a durable telemetry context record.
   */
  readonly type: 'telemetry-context';

  /**
   * Captured telemetry identity for the turn.
   */
  readonly data: {
    /**
     * Turn ID this telemetry context belongs to.
     */
    readonly turnId: string;

    /**
     * Stable `callId` shared across drives of this turn.
     */
    readonly callId: string;

    /**
     * Serializable `DurableTelemetryContext` captured per integration index,
     * if any integration implements `experimental_durable`.
     */
    readonly contexts?: ReadonlyArray<SerializableValue | null>;
  };

  /**
   * Event ID (`telemetry-context:${turnId}`).
   */
  readonly id: string;
};

/**
 * Requests pausing the session's current open turn at the next safe
 * effect/step boundary, visible only to the agent engine.
 */
export type HarnessAgentLogPauseRequestEvent = {
  /**
   * Requests pausing the turn. Written by `pause()`.
   */
  readonly type: 'pause-request';

  /**
   * Target turn to pause.
   */
  readonly data: {
    /**
     * ID of the turn to pause.
     */
    readonly turnId: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Requests continuing a previously paused turn, visible only to the agent
 * engine.
 */
export type HarnessAgentLogContinueRequestEvent = {
  /**
   * Requests continuing the turn. Written by `continue()`.
   */
  readonly type: 'continue-request';

  /**
   * Target turn to continue.
   */
  readonly data: {
    /**
     * ID of the turn to continue.
     */
    readonly turnId: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Asks the drive running the session's current turn to crash its process,
 * visible only to the agent engine.
 */
export type HarnessAgentLogCrashRequestEvent = {
  /**
   * Asks the drive running the session's current turn to crash its
   * process, visible only to the agent engine. Written by
   * `experimental_crash()`. It applies to the latest `drive-start`
   * before it.
   */
  readonly type: 'crash-request';

  /**
   * How the drive crashes.
   */
  readonly data: {
    /**
     * Whether the drive records a `drive-crash` before it crashes. If
     * not set, the drive crashes like a real crash would, without any
     * record.
     */
    readonly recordCrash?: boolean;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records that a drive is about to crash its process on request, visible
 * only to the agent engine.
 */
export type HarnessAgentLogDriveCrashEvent = {
  /**
   * Records that a drive is about to crash its process on request,
   * visible only to the agent engine. Written under the ID
   * `drive-crash:${driveId}` right before the process is killed, only
   * if the request asked for it (`recordCrash`). It proves to recovery
   * at once that the drive is gone. Its absence proves nothing: a drive
   * may have crashed without it, which recovery then has to prove from
   * the drive's `drive-start`.
   */
  readonly type: 'drive-crash';

  /**
   * Crashing drive and the request it follows.
   */
  readonly data: {
    /**
     * Identifier of the crashing drive.
     */
    readonly driveId: string;

    /**
     * ID of the `crash-request` event the drive follows.
     */
    readonly requestId: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records that a drive ended with a non-permanent error during an unfinished
 * turn, visible only to the agent engine.
 */
export type HarnessAgentLogDriveErrorEvent = {
  /**
   * Records that a drive ended with a non-permanent error during an unfinished
   * turn, visible only to the agent engine. Written under the ID
   * `drive-error:${driveId}` before the drive rethrows. Proves to recovery
   * that the drive is gone, and counts consecutive failed drives for the turn.
   */
  readonly type: 'drive-error';

  /**
   * Failing drive, unfinished turn, and error message.
   */
  readonly data: {
    /**
     * Identifier of the drive that failed.
     */
    readonly driveId: string;

    /**
     * Identifier of the unfinished turn the drive was running.
     */
    readonly turnId: string;

    /**
     * Human-readable message of the error caught from the drive.
     */
    readonly message: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records that a tool call attempt is about to run its tool, visible only to
 * the agent engine.
 */
export type HarnessAgentLogToolExecutionStartEvent = {
  /**
   * Records that a tool call attempt is about to run its tool, visible
   * only to the agent engine. Written under the ID
   * `tool-execution-start:${startId}` and committed right before the tool
   * runs. An abandoned tool attempt without it provably never ran its
   * tool, so recovery may retry it regardless of its replay policy.
   */
  readonly type: 'tool-execution-start';

  /**
   * Effect attempt of the tool call.
   */
  readonly data: {
    /**
     * ID of the corresponding `effect-start` event.
     */
    readonly startId: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records the approval request of a host tool call, visible only to the agent
 * engine.
 */
export type HarnessAgentLogToolApprovalRequestEvent = {
  /**
   * Records the approval request of a host tool call, visible only to the
   * agent engine. Written by `executeHostTool()` under the ID
   * `tool-approval-request:${toolCallId}` once the call is valid and the
   * agent's `toolApproval` setting gives its tool a status other than
   * `not-applicable`. Only the first request of a tool call counts.
   */
  readonly type: 'tool-approval-request';

  /**
   * The approval request, like the AI SDK's `ToolApprovalRequest`, plus the
   * tool call it is for.
   */
  readonly data: {
    /**
     * ID of the approval, referenced by its response.
     */
    readonly approvalId: string;

    /**
     * ID of the tool call the approval is for.
     */
    readonly toolCallId: string;

    /**
     * Name of the called tool.
     */
    readonly toolName: string;

    /**
     * Input of the tool call, as passed to `executeHostTool()`.
     */
    readonly input: JSONValue;

    /**
     * Reason why the tool call requires approval, if any.
     */
    readonly reason?: string;

    /**
     * Whether the agent's `toolApproval` setting approved or denied the call
     * without asking a user. Set only when true.
     */
    readonly isAutomatic?: boolean;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records the approval response that the engine applied to a host tool call,
 * visible only to the agent engine.
 */
export type HarnessAgentLogToolApprovalResponseEvent = {
  /**
   * Records the approval response that the engine applied to a host tool
   * call, visible only to the agent engine. Written by `executeHostTool()`
   * under the ID `tool-approval-response:${toolCallId}`: right after the
   * request for an automatic response, or once the call runs again after a
   * user's `tool-approval-response` submission, which it then delivers. Only
   * the first response of a request counts.
   */
  readonly type: 'tool-approval-response';

  /**
   * The approval response, like the AI SDK's `ToolApprovalResponse`, plus
   * the tool call and the submission it applies.
   */
  readonly data: {
    /**
     * ID of the approval that is answered.
     */
    readonly approvalId: string;

    /**
     * ID of the tool call the approval is for.
     */
    readonly toolCallId: string;

    /**
     * Whether the tool call is approved.
     */
    readonly approved: boolean;

    /**
     * Optional reason for the approval or denial.
     */
    readonly reason?: string;

    /**
     * ID of the `tool-approval-response` submission this response delivers.
     * Absent for an automatic response.
     */
    readonly submissionId?: string;
  };

  /**
   * Stable event identity within the session, used for deduplication.
   * Independent of the event's committed log position.
   */
  readonly id: string;
};

/**
 * Records a key-value write in the session's durable store.
 */
export type HarnessAgentLogStoreSetEvent = {
  /**
   * Event discriminator for store writes.
   */
  readonly type: 'store:set';

  /**
   * Store write payload.
   */
  readonly data: {
    /**
     * Owning store namespace.
     */
    readonly namespace: 'engine' | 'harness';

    /**
     * Key written to the store.
     */
    readonly key: string;

    /**
     * Serializable value written to the store.
     */
    readonly value: SerializableValue;
  };

  /**
   * Stable event identity within the session.
   */
  readonly id: string;
};

/**
 * Records a key deletion in the session's durable store.
 */
export type HarnessAgentLogStoreDeleteEvent = {
  /**
   * Event discriminator for store deletions.
   */
  readonly type: 'store:delete';

  /**
   * Store deletion payload.
   */
  readonly data: {
    /**
     * Owning store namespace.
     */
    readonly namespace: 'engine' | 'harness';

    /**
     * Key removed from the store.
     */
    readonly key: string;
  };

  /**
   * Stable event identity within the session.
   */
  readonly id: string;
};

/**
 * Union of store write and delete log events.
 */
export type HarnessAgentLogStoreEvent =
  | HarnessAgentLogStoreSetEvent
  | HarnessAgentLogStoreDeleteEvent;

/**
 * Event variants stored in the agent log, including events that are private to
 * the HarnessAgent engine. Public event shapes are reused with required IDs
 * for every stored event, including adapter-defined events.
 *
 * Additional union variants beyond HarnessV2LogEvent support framework-internal
 * behavior, such as tracking partial effect output. These events are not exposed
 * to harness adapters and therefore do not belong in HarnessV2LogEvent.
 *
 * The `turnId` of `turn-start`, `finish-step` and `finish-turn` events is an
 * opaque generated ID independent of submission IDs. Adapters only see `turnId`
 * on `finish-turn` events as an opaque string, and learn which submissions
 * started a turn from `HarnessV2LogTurn['submissions']`.
 *
 * Runtime checks for common fields and supported event types live in
 * is-valid-harness-agent-log-event.ts. Changes to these fields or event types
 * must also update that helper and its tests. Variant-specific data payloads
 * are not validated by the helper.
 */
export type HarnessAgentLogEvent =
  | HarnessAgentLogSubmissionEvent
  | HarnessAgentLogEffectStartEvent
  | HarnessAgentLogEffectEndEvent
  | HarnessAgentLogFinishTurnEvent
  | HarnessAgentLogAdapterEvent
  | HarnessAgentLogEffectProgressEvent
  | HarnessAgentLogFinishStepEvent
  | HarnessAgentLogTurnStartEvent
  | HarnessAgentLogDriveStartEvent
  | HarnessAgentLogPauseRequestEvent
  | HarnessAgentLogContinueRequestEvent
  | HarnessAgentLogTelemetryContextEvent
  | HarnessAgentLogCrashRequestEvent
  | HarnessAgentLogDriveCrashEvent
  | HarnessAgentLogDriveErrorEvent
  | HarnessAgentLogToolExecutionStartEvent
  | HarnessAgentLogToolApprovalRequestEvent
  | HarnessAgentLogToolApprovalResponseEvent
  | HarnessAgentLogClientToolRequestEvent
  | HarnessAgentLogClientToolResultEvent
  | HarnessAgentLogStoreSetEvent
  | HarnessAgentLogStoreDeleteEvent;

/**
 * Event type filters for an agent-log append listener.
 */
export type HarnessAgentLogListenerConfig = {
  /**
   * Event types the listener is allowed to receive.
   */
  types?: HarnessAgentLogEvent['type'][];

  /**
   * Event types the listener must not receive.
   */
  ignoreTypes?: HarnessAgentLogEvent['type'][];
};

/**
 * An accepted effect attempt: its `effect-start` event and the log events
 * referring to it.
 *
 * An `effect-start` is accepted only if it is the next attempt of its effect
 * key and the previous attempt, if any, ended with a retryable interruption.
 * Progress and end events only apply to an accepted attempt that is still the
 * latest of its key and has not ended; every other one has no effect.
 */
export type HarnessAgentLogEffectAttempt = {
  /**
   * Start of the attempt.
   */
  readonly start: HarnessAgentLogEffectStartEvent;

  /**
   * Latest committed progress of the attempt, if any.
   */
  readonly progress?: HarnessAgentLogEffectProgressEvent;

  /**
   * First committed end of the attempt, if it ended.
   */
  readonly end?: HarnessAgentLogEffectEndEvent;
};

/**
 * A turn as the adapter sees it, plus the log events only the engine sees.
 */
export type HarnessAgentLogTurn = HarnessV2LogTurn & {
  /**
   * Start of the turn.
   */
  readonly start: HarnessAgentLogTurnStartEvent;

  /**
   * Finished steps of the turn, in step order.
   */
  readonly steps: readonly HarnessAgentLogFinishStepEvent[];
};

/**
 * A drive: its `drive-start` event and the log events referring to its
 * `driveId`.
 */
export type HarnessAgentLogDrive = {
  /**
   * Start of the drive.
   */
  readonly start: HarnessAgentLogDriveStartEvent;

  /**
   * Recorded crash of the drive, if any.
   */
  readonly crash?: HarnessAgentLogDriveCrashEvent;

  /**
   * Recorded non-permanent error that ended the drive, if any.
   */
  readonly error?: HarnessAgentLogDriveErrorEvent;
};

/**
 * The approval of a host tool call: its request and what answers it.
 */
export type HarnessAgentLogToolApproval = {
  /**
   * The approval request.
   */
  readonly request: HarnessAgentLogToolApprovalRequestEvent;

  /**
   * The earliest `tool-approval-response` submission for the request's
   * approval ID, if any. Later ones are ignored.
   */
  readonly submission?: HarnessAgentLogSubmissionEvent;

  /**
   * The response the engine applied, if any.
   */
  readonly response?: HarnessAgentLogToolApprovalResponseEvent;

  /**
   * ID of the turn that was current when the request was recorded.
   */
  readonly turnId?: string;
};

/**
 * Append-only log used by the HarnessAgent engine. The harness adapter
 * receives a narrower version of this (`HarnessV2Log`).
 *
 * The log in the World is the source of truth. A log instance keeps the
 * events it has read or written in memory, in log order, and its lookups
 * answer synchronously from them, applying one set of rules to all events.
 * New events from other processes only arrive through `refresh()`, through an
 * `append()`, or while a listener is registered (on hints and periodically).
 * Lookups return the log's own objects, which callers must not modify.
 */
export type HarnessAgentLog = {
  /**
   * Appends an event and waits for its canonical durable outcome. Returns false
   * if an identical event is found before writing. Returns true when a matching
   * event is confirmed after attempting a write, including when a concurrent
   * append committed it. Conflicting content under the same ID is rejected.
   * Exhausted uncertain-outcome recovery refuses further appends on this
   * instance; lookups and reconstruction through a new log remain available.
   * The lookups include the event once this resolves.
   */
  append(event: HarnessAgentLogEvent): Promise<boolean>;

  /**
   * Appends an event whose ID is freshly generated, skipping the pre-write
   * `world.events.list()` check. Local idempotency (`isCommitted`), in-band
   * fencing, and write-error reconciliation still apply unchanged.
   */
  appendFresh(event: HarnessAgentLogEvent): Promise<boolean>;

  /**
   * Registers a callback for matching new events and returns an unsubscribe
   * function. Each matching canonical event first observed while registered is
   * delivered once, in committed order, with an independent payload snapshot.
   * The callback is called synchronously as soon as a refresh or write adds
   * the event to the log's in-memory copy, after the lookups include it and
   * before that refresh or write resolves. Previously cached events are not
   * replayed.
   * Callback failures are isolated from persistence and other listeners, and
   * asynchronous callback work is not awaited. External writes are discovered
   * through advisory hints, polling, refreshes, or append reconciliation.
   */
  onAppend(options: {
    /**
     * Callback invoked when an event matches the listener configuration.
     */
    listener: (event: HarnessAgentLogEvent) => void;

    /**
     * Optional allowlist and denylist for event types.
     */
    config?: HarnessAgentLogListenerConfig;
  }): () => void;

  /**
   * Fetches the events committed since the last fetch from the World and adds
   * them to the in-memory copy. Called where a decision depends on what other
   * processes may have written, e.g. at the start of a drive.
   */
  refresh(): Promise<void>;

  /**
   * Returns all submissions, including engine-only approval responses, in log
   * order. The adapter-facing log filters out engine-only submissions.
   */
  getSubmissions(): readonly HarnessAgentLogSubmissionEvent[];

  /**
   * Returns the submissions waiting for delivery, in log order:
   *
   * - a prompt until its turn starts or an accepted `effect-start` delivers
   *   it, unless withdrawn beforehand;
   * - a steer until an accepted `effect-start` delivers it, as long as the
   *   turn that was running when it was recorded has not finished and it has
   *   not been withdrawn;
   * - a cancel as long as the turn that was running when it was recorded has
   *   not finished and it has not been withdrawn. It counts as delivered once
   *   that turn finishes with finish reason `cancelled`.
   *
   * A `withdraw` submission is never returned. A steer or cancel recorded
   * while no turn was running, or whose turn finished otherwise, is withdrawn
   * and never returned.
   *
   * A `tool-approval-response` is never returned: `executeHostTool()`
   * consumes it.
   */
  getUndeliveredSubmissions(): readonly HarnessAgentLogSubmissionEvent[];

  /**
   * Returns whether the given submission ID has been delivered.
   */
  isSubmissionDelivered(options: {
    /**
     * ID of the submission.
     */
    submissionId: string;
  }): boolean;

  /**
   * Returns whether the given submission ID was withdrawn before delivery.
   */
  isSubmissionWithdrawn(options: {
    /**
     * ID of the submission.
     */
    submissionId: string;
  }): boolean;

  /**
   * Returns the latest accepted attempt of an effect key.
   */
  getEffect(options: {
    /**
     * Key of the effect.
     */
    key: string;
  }): HarnessAgentLogEffectAttempt | undefined;

  /**
   * Returns the latest accepted attempt of each effect key, ordered by the
   * log position of those attempts' starts.
   */
  getEffects(options?: {
    /**
     * Only effect keys starting with this prefix.
     */
    keyPrefix?: string;

    /**
     * Only attempts started during this turn, i.e. accepted while it was the
     * current turn.
     */
    turnId?: string;
  }): readonly HarnessAgentLogEffectAttempt[];

  /**
   * Returns the turn of the latest `turn-start`, finished or not.
   */
  getLatestTurn(): HarnessAgentLogTurn | undefined;

  /**
   * Returns the currently open (unfinished) turn, or `undefined` if no turn
   * has started or the latest turn has already finished.
   */
  getCurrentTurn(): HarnessAgentLogTurn | undefined;

  /**
   * Returns all turns, in start order.
   */
  getTurns(): readonly HarnessAgentLogTurn[];

  /**
   * Returns the drive of the latest `drive-start`.
   */
  getLatestDrive(): HarnessAgentLogDrive | undefined;

  /**
   * Returns how many consecutive drives recorded a `drive-error` for `turnId`
   * since the turn started or last made progress (`finish-step`, a
   * non-interrupted `effect-end`, a tool approval event, or a new submission
   * during the turn).
   */
  getConsecutiveDriveErrorCount(options: {
    /**
     * ID of the turn to inspect.
     */
    turnId: string;
  }): number;

  /**
   * Returns whether the given turn currently has an active pause request
   * (its latest `pause-request` appears after its latest `continue-request`).
   */
  isTurnPauseRequested(options: {
    /**
     * ID of the turn to inspect.
     */
    turnId: string;
  }): boolean;

  /**
   * Returns the captured durable telemetry context for the given turn, if any.
   */
  getTurnTelemetryContext(options: {
    /**
     * ID of the turn to inspect.
     */
    turnId: string;
  }): HarnessAgentLogTelemetryContextEvent['data'] | undefined;

  /**
   * Returns the adapter's own events, in log order. Backs the adapter-facing
   * log's `getAdapterEvents()`.
   */
  getAdapterEvents(options?: {
    /**
     * Only events of this type.
     */
    type?: `harness:${string}`;
  }): readonly HarnessAgentLogAdapterEvent[];

  /**
   * Returns durable store events in log order, optionally filtered by
   * namespace.
   */
  getStoreEvents(options?: {
    namespace?: 'engine' | 'harness';
  }): readonly HarnessAgentLogStoreEvent[];

  /**
   * Returns the approval of a host tool call, looked up by the tool call ID
   * or the approval ID, if the call requested one.
   */
  getToolApproval(
    options:
      | {
          /**
           * ID of the tool call.
           */
          toolCallId: string;
        }
      | {
          /**
           * ID of the approval.
           */
          approvalId: string;
        },
  ): HarnessAgentLogToolApproval | undefined;

  /**
   * Returns the approvals of host tool calls, in the log order of their
   * requests.
   */
  getToolApprovals(options?: {
    /**
     * Only approvals requested during this turn.
     */
    turnId?: string;
  }): readonly HarnessAgentLogToolApproval[];

  /**
   * Returns the projected client tool call for `toolCallId`, if recorded.
   */
  getClientToolCall(options: {
    /**
     * ID of the client tool call.
     */
    toolCallId: string;
  }): HarnessAgentLogClientToolCall | undefined;

  /**
   * Returns all projected client tool calls, optionally filtered by `turnId`,
   * in the log order of their requests.
   */
  getClientToolCalls(options?: {
    /**
     * Only client tool calls requested during this turn.
     */
    turnId?: string;
  }): readonly HarnessAgentLogClientToolCall[];

  /**
   * Returns whether the tool call attempt with the given start ID committed
   * its `tool-execution-start` event, i.e. whether its tool may have started
   * running. Recovery uses this to retry an abandoned tool call attempt
   * regardless of its replay policy when its tool provably never ran.
   *
   * This is a narrowly scoped helper for that one recovery rule, and only
   * applies to tool call attempts.
   *
   * TODO: Consider a cleaner way to represent the start of a tool's
   * execution, so that tool-specific state does not need its own lookup.
   */
  hasToolExecutionStart(options: {
    /**
     * ID of the attempt's `effect-start` event.
     */
    startId: string;
  }): boolean;

  /**
   * Arms the World's in-band writer fence at the log's currently observed
   * in-band sequence number. Once armed, every subsequent in-band drive event
   * append carries `inBand: true` and `expectedSeqInBand`, so the World
   * refuses the write if another drive wrote in between.
   *
   * No-op when the World does not declare `capabilities.inBandFence`.
   */
  armFence(): Promise<void>;

  /**
   * Returns whether an in-band write on this log has been refused by the
   * World's writer fence.
   */
  isFenceRefused(): boolean;

  /**
   * Returns whether the log has already observed the World's in-band sequence
   * counter from a previous refresh or write, so `armFence()` will not need to
   * probe the World.
   */
  hasObservedSeqInBand(): boolean;

  /**
   * Updates the callback invoked once when an in-band write is refused by the
   * World's writer fence.
   */
  setOnFenceRefused(callback: (() => void) | undefined): void;
};

const LOG_STEP_NAME = 'harness-agent-log';
const PAGE_SIZE = 1000;
const MAX_RESENDS = 3;
const SLOW_WRITE_PROBE_MS = 2000;
const REFRESH_INTERVAL_MS = 15_000;

/**
 * Returns whether an event is written outside a drive's exclusive ownership
 * band, so it must never be gated by or advance the in-band writer fence.
 */
function isOutOfBandEvent(options: { event: HarnessAgentLogEvent }): boolean {
  return (
    options.event.type === 'submission' ||
    options.event.type === 'pause-request' ||
    options.event.type === 'continue-request' ||
    options.event.type === 'telemetry-context' ||
    options.event.type === 'crash-request'
  );
}

/**
 * Input for creating a session log backed by a Workflow World's events.
 */
type CreateLogOptions = {
  /**
   * Run-scoped encryption shared with the session's other storage boundaries.
   */
  encryption: HarnessAgentStorageEncryption;
  /**
   * World that stores the session's authoritative event history.
   */
  world: World;
  /**
   * Existing World run associated with the session.
   */
  runId: string;
  /**
   * Optional callback invoked once when an in-band write is refused by the
   * World's writer fence, so the drive can abort immediately.
   */
  onFenceRefused?: () => void;
};

/**
 * An agent event and its committed World slot.
 */
type LogRecord = {
  /**
   * Event visible to the agent and its adapter.
   */
  event: HarnessAgentLogEvent;
  /**
   * Committed World slot, independent of the event's caller-supplied ID.
   */
  position: number;
};

/**
 * One active callback and its position in the committed World log.
 */
type LogListener = {
  /**
   * Callback invoked when a new event matches this listener.
   */
  listener: (event: HarnessAgentLogEvent) => void;
  /**
   * Event-type allowlist and denylist applied before callback invocation.
   */
  config?: HarnessAgentLogListenerConfig;
  /**
   * Whether this registration still accepts events.
   */
  active: boolean;
  /**
   * Last whole-log position delivered to this listener.
   */
  lastDeliveredPosition: number;
};

/**
 * Resources owned by one generation of the shared hint watcher.
 */
type LogWatcher = {
  /**
   * Aborts reconnect delays when the last listener unsubscribes.
   */
  abortController: AbortController;
  /**
   * Current reader, including one whose read is pending.
   */
  reader?: ReadableStreamDefaultReader<Uint8Array>;
  /**
   * Polling fallback for missing hints or an unavailable stream.
   */
  interval: ReturnType<typeof setInterval>;
};

/**
 * Decodes a World event into an agent log event. Returns `undefined` for World
 * events that are not agent log events. Throws for malformed records in the
 * agent log's namespace, since replay must not skip them.
 */
export async function decodeLogEvent(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * Committed World event.
   */
  event: Event;
}): Promise<HarnessAgentLogEvent | undefined> {
  const { event } = options;
  if (
    event.eventType !== 'step_created' ||
    event.eventData.stepName !== LOG_STEP_NAME
  )
    return;
  if (!(event.eventData.input instanceof Uint8Array)) {
    throw new Error('HarnessAgentLog: invalid storage envelope.');
  }
  const parsed = await parseJSON({
    text: new TextDecoder().decode(
      await options.encryption.decrypt({ data: event.eventData.input }),
    ),
  });
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('HarnessAgentLog: invalid storage envelope.');
  }
  const envelope = parsed as Record<string, JSONValue>;
  if (envelope.version !== 1 || !Object.hasOwn(envelope, 'event')) {
    throw new Error(
      'HarnessAgentLog: invalid or unsupported storage envelope.',
    );
  }
  const value = jsonDecodeSerializableValue({
    value: decodeJSONRecordValue({ value: envelope.event }),
  });
  if (!isValidHarnessAgentLogEvent(value)) {
    throw new Error('HarnessAgentLog: invalid stored event.');
  }
  /*
   * TODO: Remove this read-time normalization call once pre-migration durable
   * World logs containing legacy `UserModelMessage` submissions and
   * `HarnessV2ToolSpec.providerOptions` entries are no longer in use.
   */
  return normalizeLegacySubmissionEvent({
    event: value as HarnessAgentLogEvent,
  });
}

/**
 * Decodes a World event into an agent log event and its committed World slot.
 */
async function deserializeEvent(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * Committed World event.
   */
  event: Event;
}): Promise<LogRecord | undefined> {
  const decoded = await decodeLogEvent(options);
  if (decoded == null) return;
  return { event: decoded, position: requireEventSlot(options.event.eventId) };
}

/**
 * Returns whether an event passes a listener's allowlist and denylist.
 */
function isListenerInterested(options: {
  /**
   * Listener's optional event-type allowlist and denylist.
   */
  config?: HarnessAgentLogListenerConfig;
  /**
   * Event to compare against the listener's configured filters.
   */
  event: HarnessAgentLogEvent;
}): boolean {
  return (
    (options.config?.types == null ||
      options.config.types.includes(options.event.type)) &&
    !options.config?.ignoreTypes?.includes(options.event.type)
  );
}

/**
 * Waits before a retry or reconnect. Watcher delays resolve on cancellation
 * and do not keep a Node process alive after its other work has completed.
 */
function delay(options: {
  /**
   * Delay in milliseconds.
   */
  ms: number;
  /**
   * Optional watcher lifecycle signal.
   */
  abortSignal?: AbortSignal;
}): Promise<void> {
  if (options.abortSignal?.aborted) return Promise.resolve();
  const pending = new DelayedPromise<void>();
  const finish = () => pending.resolve();
  const timer = setTimeout(finish, options.ms);
  if (options.abortSignal) {
    (timer as { unref?: () => void }).unref?.();
    options.abortSignal.addEventListener('abort', finish, { once: true });
  }
  return pending.promise.finally(() => {
    clearTimeout(timer);
    options.abortSignal?.removeEventListener('abort', finish);
  });
}

/**
 * Writable version of a lookup type, used while the log updates its lookups.
 */
type Mutable<T> = { -readonly [KEY in keyof T]: T[KEY] };

/**
 * Returns whether an effect output is an interruption that permits another
 * attempt.
 */
function isRetryableInterruption(output?: HarnessV2EffectOutput): boolean {
  return output?.type === 'interrupted' && output.retryable;
}

/**
 * Creates a log stored as ordered events in the given existing World run.
 * World slots are whole-log positions, including infrastructure records and
 * physical duplicates. Reads expose only the first committed logical event.
 * Appends await durable confirmation; uncertain outcomes are reconciled before
 * resending, and exhausted recovery refuses further writes on this instance.
 * Append listeners follow advisory hints and periodically refresh the log, so
 * stream loss or transport chunk boundaries never determine durable state.
 *
 * The lookups are updated once for each new event, in log order, before
 * listeners are notified. This is the one place that decides what log events
 * mean for the session:
 *
 * - A `submission` is added to the submissions. A `steer` or `cancel`
 *   submission belongs to the turn that is current at that moment if that
 *   turn has not finished, and otherwise to no turn. A prompt or steer counts
 *   as delivered once an accepted `effect-start` lists it. A cancel is never
 *   delivered by an effect: it waits while its turn is unfinished, and counts
 *   as delivered if that turn finishes with finish reason `cancelled`.
 *   Steers and cancels without an unfinished turn are withdrawn.
 * - An `effect-start` is accepted only if its `attempt` is the next attempt
 *   of its key and the key's previous attempt, if any, ended with a
 *   retryable interruption. An accepted start becomes the latest attempt of
 *   its key, is filed under the turn that is current at that moment, and
 *   marks the submissions it delivers as delivered.
 * - `effect-progress` and `effect-end` events only apply to an accepted
 *   attempt that is still the latest of its key and has not ended. Progress
 *   replaces earlier progress; only the first end counts.
 * - A `turn-start` adds a turn and makes it current. Its submissions are the
 *   prompt submission whose ID is the turn ID, which is currently how turns
 *   are identified. `finish-step` events add steps to their turn, and the
 *   first `finish-turn` event of a turn finishes it.
 * - A `drive-start` adds a drive and makes it the latest one; a
 *   `drive-crash` is attached to the drive it names.
 * - `tool-execution-start` events mark the tool call attempt they name.
 *   `crash-request` events do not affect the lookups.
 * - A `tool-approval-request` adds the approval of its tool call, filed
 *   under the turn that is current at that moment, unless the call already
 *   has one. The earliest `tool-approval-response` submission naming an
 *   approval's ID becomes its submission, and the first
 *   `tool-approval-response` event naming its tool call and approval ID
 *   becomes its response; later ones have no effect.
 */
export function createLog({
  world,
  runId,
  encryption,
  onFenceRefused: initialOnFenceRefused,
}: CreateLogOptions): HarnessAgentLog {
  let onFenceRefused = initialOnFenceRefused;
  const listeners = new Set<LogListener>();
  const byId = new Map<string, LogRecord>();
  const evictedProgressIds = new Set<string>();
  const hintStreamName = runId + '_harness_agent_log_hints';
  const hintWriterId = createUlid();
  let position = 0;
  let cursor: string | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let queued = 0;
  let refreshRequested = false;
  let watcher: LogWatcher | undefined;
  let writeFailure: Error | undefined;
  let lookupFailure: Error | undefined;
  let publishingHint = false;
  let hintRequested = false;
  let observedSeqInBand: number | undefined;
  let fenceArmed = false;
  let expectedSeqInBand: number | undefined;
  let fenceRefused = false;

  const submissions: HarnessAgentLogSubmissionEvent[] = [];
  const delivered = new Set<string>();
  const withdrawn = new Set<string>();

  /**
   * Turn each `steer` and `cancel` submission belongs to: the turn that was
   * current and unfinished when the submission was recorded.
   */
  const submissionTurns = new Map<string, Mutable<HarnessAgentLogTurn>>();

  /**
   * Latest accepted attempt of each effect key. A key is moved to the end
   * whenever it gets a new attempt, so iteration follows the log position of
   * the latest attempts' starts.
   */
  const latestAttempts = new Map<
    string,
    Mutable<HarnessAgentLogEffectAttempt>
  >();
  const attemptsByStartId = new Map<
    string,
    Mutable<HarnessAgentLogEffectAttempt>
  >();
  const attemptTurns = new Map<string, string>();
  const toolExecutionStarts = new Set<string>();
  const toolApprovals: Mutable<HarnessAgentLogToolApproval>[] = [];
  const toolApprovalsByToolCallId = new Map<
    string,
    Mutable<HarnessAgentLogToolApproval>
  >();
  const toolApprovalsByApprovalId = new Map<
    string,
    Mutable<HarnessAgentLogToolApproval>
  >();
  const clientToolCalls: Mutable<HarnessAgentLogClientToolCall>[] = [];
  const clientToolCallsByToolCallId = new Map<
    string,
    Mutable<HarnessAgentLogClientToolCall>
  >();
  const turns: Mutable<HarnessAgentLogTurn>[] = [];
  const turnsById = new Map<string, Mutable<HarnessAgentLogTurn>>();
  const startedPromptIds = new Set<string>();
  const drives = new Map<string, Mutable<HarnessAgentLogDrive>>();
  const crashes = new Map<string, HarnessAgentLogDriveCrashEvent>();
  const driveErrors = new Map<string, HarnessAgentLogDriveErrorEvent>();
  const consecutiveDriveErrors = new Map<string, number>();
  const pausedTurns = new Set<string>();
  const turnTelemetryContexts = new Map<
    string,
    HarnessAgentLogTelemetryContextEvent['data']
  >();
  let latestDrive: HarnessAgentLogDrive | undefined;
  const adapterEvents: HarnessAgentLogAdapterEvent[] = [];
  const storeEvents: HarnessAgentLogStoreEvent[] = [];

  /**
   * Throws if an event could not be applied to the lookups. They would no
   * longer reflect the log, so this log instance must not be used anymore.
   */
  function checkLookups(): void {
    if (lookupFailure) throw lookupFailure;
  }

  /**
   * Returns the attempt a progress or end event applies to, if any.
   */
  function getOpenAttempt(options: {
    /**
     * ID of the attempt's `effect-start` event.
     */
    startId: string;
  }): Mutable<HarnessAgentLogEffectAttempt> | undefined {
    const attempt = attemptsByStartId.get(options.startId);
    if (
      attempt == null ||
      attempt.end != null ||
      latestAttempts.get(attempt.start.data.key) !== attempt
    ) {
      return undefined;
    }
    return attempt;
  }

  /**
   * Applies an `effect-start` to the lookups, if it is accepted.
   */
  function applyEffectStart(options: {
    /**
     * Start event to apply.
     */
    event: HarnessAgentLogEffectStartEvent;
  }): void {
    const { event } = options;
    const { key, attempt, deliveredSubmissionIds } = event.data;
    const previous = latestAttempts.get(key);
    if (attempt !== (previous?.start.data.attempt ?? 0) + 1) return;
    if (
      previous != null &&
      !isRetryableInterruption(previous.end?.data.output)
    ) {
      return;
    }
    if (
      deliveredSubmissionIds.some(submissionId => withdrawn.has(submissionId))
    ) {
      return;
    }

    const accepted: Mutable<HarnessAgentLogEffectAttempt> = { start: event };
    latestAttempts.delete(key);
    latestAttempts.set(key, accepted);
    attemptsByStartId.set(event.id, accepted);
    const currentTurn = turns.at(-1);
    if (currentTurn != null) {
      attemptTurns.set(event.id, currentTurn.start.data.turnId);
    }
    for (const submissionId of deliveredSubmissionIds) {
      delivered.add(submissionId);
    }
  }

  /**
   * Applies one new event to the lookups. Events must be applied once each,
   * in log order.
   */
  function applyEvent(options: {
    /**
     * New event, the first committed one with its ID.
     */
    event: HarnessAgentLogEvent;
  }): void {
    const { event } = options;
    switch (event.type) {
      case 'submission': {
        submissions.push(event);
        if (event.data.type === 'withdraw') {
          if (!delivered.has(event.data.submissionId)) {
            withdrawn.add(event.data.submissionId);
          }
          return;
        }
        if (event.data.type === 'tool-approval-response') {
          const approval = toolApprovalsByApprovalId.get(event.data.approvalId);
          if (approval != null && approval.submission == null) {
            approval.submission = event;
          }
        }
        if (event.data.type === 'tool-result') {
          const clientCall = clientToolCallsByToolCallId.get(
            event.data.toolCallId,
          );
          if (clientCall != null && clientCall.submission == null) {
            clientCall.submission = event;
          }
        }
        const currentTurn = turns.at(-1);
        if (
          event.data.type !== 'prompt' &&
          currentTurn != null &&
          currentTurn.finish == null
        ) {
          submissionTurns.set(event.id, currentTurn);
          consecutiveDriveErrors.set(currentTurn.start.data.turnId, 0);
        }
        return;
      }

      case 'effect-start':
        applyEffectStart({ event });
        return;

      case 'effect-progress': {
        const attempt = getOpenAttempt({ startId: event.data.startId });
        if (attempt != null) {
          if (attempt.progress != null && attempt.progress.id !== event.id) {
            byId.delete(attempt.progress.id);
            evictedProgressIds.add(attempt.progress.id);
          }
          attempt.progress = event;
        } else {
          byId.delete(event.id);
          evictedProgressIds.add(event.id);
        }
        return;
      }

      case 'effect-end': {
        const attempt = getOpenAttempt({ startId: event.data.startId });
        if (attempt != null) {
          if (attempt.progress != null) {
            byId.delete(attempt.progress.id);
            evictedProgressIds.add(attempt.progress.id);
          }
          attempt.end = event;
          if (event.data.output.type !== 'interrupted') {
            const turnId = attemptTurns.get(attempt.start.id);
            if (turnId != null) consecutiveDriveErrors.set(turnId, 0);
          }
        }
        return;
      }

      case 'tool-execution-start':
        toolExecutionStarts.add(event.data.startId);
        return;

      case 'tool-approval-request': {
        const { toolCallId, approvalId } = event.data;
        if (
          toolApprovalsByToolCallId.has(toolCallId) ||
          toolApprovalsByApprovalId.has(approvalId)
        ) {
          return;
        }
        const approval: Mutable<HarnessAgentLogToolApproval> = {
          request: event,
        };
        const currentTurn = turns.at(-1);
        if (currentTurn != null) {
          approval.turnId = currentTurn.start.data.turnId;
          consecutiveDriveErrors.set(currentTurn.start.data.turnId, 0);
        }
        toolApprovals.push(approval);
        toolApprovalsByToolCallId.set(toolCallId, approval);
        toolApprovalsByApprovalId.set(approvalId, approval);
        return;
      }

      case 'client-tool-request': {
        const { toolCallId, turnId } = event.data;
        if (clientToolCallsByToolCallId.has(toolCallId)) {
          return;
        }
        const entry: Mutable<HarnessAgentLogClientToolCall> = {
          turnId,
          request: event,
        };
        consecutiveDriveErrors.set(turnId, 0);
        clientToolCalls.push(entry);
        clientToolCallsByToolCallId.set(toolCallId, entry);
        return;
      }

      case 'client-tool-result': {
        const entry = clientToolCallsByToolCallId.get(event.data.toolCallId);
        if (entry == null || entry.result != null) return;
        entry.result = event;
        delivered.add(event.data.submissionId);
        return;
      }

      case 'tool-approval-response': {
        const approval = toolApprovalsByToolCallId.get(event.data.toolCallId);
        if (
          approval != null &&
          approval.response == null &&
          approval.request.data.approvalId === event.data.approvalId
        ) {
          approval.response = event;
          if (approval.turnId != null) {
            consecutiveDriveErrors.set(approval.turnId, 0);
          }
        }
        return;
      }

      case 'turn-start': {
        const { turnId, submissionIds } = event.data;
        if (turnsById.has(turnId)) return;
        const currentTurn = turns.at(-1);
        if (currentTurn != null && currentTurn.finish == null) return;
        if (
          submissionIds.some(
            submissionId =>
              startedPromptIds.has(submissionId) || withdrawn.has(submissionId),
          )
        ) {
          return;
        }
        const requested = new Set(submissionIds);
        const turnSubmissions: HarnessV2LogSubmissionEvent[] = [];
        for (const item of submissions) {
          if (
            (item.data.type === 'prompt' || item.data.type === 'steer') &&
            requested.has(item.id)
          ) {
            turnSubmissions.push({ ...item, data: item.data });
          }
        }
        for (const submission of turnSubmissions) {
          startedPromptIds.add(submission.id);
          delivered.add(submission.id);
        }
        const turn: Mutable<HarnessAgentLogTurn> = {
          start: event,
          submissions: turnSubmissions,
          steps: [],
        };
        turns.push(turn);
        turnsById.set(turnId, turn);
        consecutiveDriveErrors.set(turnId, 0);
        return;
      }

      case 'finish-step': {
        const turn = turnsById.get(event.data.turnId);
        if (turn != null) {
          turn.steps = [...turn.steps, event];
          consecutiveDriveErrors.set(event.data.turnId, 0);
        }
        return;
      }

      case 'finish-turn': {
        const turn = turnsById.get(event.data.turnId);
        if (turn != null && turn.finish == null) {
          turn.finish = event;
          if (event.data.finishReason.unified === 'cancelled') {
            for (const [submissionId, boundTurn] of submissionTurns) {
              if (boundTurn !== turn || withdrawn.has(submissionId)) continue;
              const submission = submissions.find(
                item => item.id === submissionId,
              );
              if (submission?.data.type === 'cancel') {
                delivered.add(submissionId);
              }
            }
          }
        }
        return;
      }

      case 'drive-start': {
        const { driveId } = event.data;
        if (drives.has(driveId)) return;
        const drive: Mutable<HarnessAgentLogDrive> = { start: event };
        const crash = crashes.get(driveId);
        if (crash != null) drive.crash = crash;
        const driveError = driveErrors.get(driveId);
        if (driveError != null) drive.error = driveError;
        drives.set(driveId, drive);
        latestDrive = drive;
        return;
      }

      case 'drive-crash': {
        const { driveId } = event.data;
        if (crashes.has(driveId)) return;
        crashes.set(driveId, event);
        const drive = drives.get(driveId);
        if (drive != null) drive.crash = event;
        return;
      }

      case 'drive-error': {
        const { driveId, turnId } = event.data;
        if (driveErrors.has(driveId)) return;
        driveErrors.set(driveId, event);
        const drive = drives.get(driveId);
        if (drive != null) drive.error = event;
        consecutiveDriveErrors.set(
          turnId,
          (consecutiveDriveErrors.get(turnId) ?? 0) + 1,
        );
        return;
      }

      case 'pause-request':
        pausedTurns.add(event.data.turnId);
        return;

      case 'continue-request':
        pausedTurns.delete(event.data.turnId);
        return;

      case 'telemetry-context':
        if (!turnTelemetryContexts.has(event.data.turnId)) {
          turnTelemetryContexts.set(event.data.turnId, event.data);
        }
        return;

      case 'crash-request':
        return;

      case 'store:set':
      case 'store:delete':
        storeEvents.push(event);
        return;

      default:
        adapterEvents.push(event);
    }
  }

  /**
   * Serializes every mutation of the committed prefix and canonical indexes.
   */
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    queued++;
    const result = queue.then(fn, fn).finally(() => {
      queued--;
      if (queued === 0 && refreshRequested) scheduleRefresh();
    });
    queue = result.catch(() => {});
    return result;
  }

  /**
   * Passes events that were just added to the log's in-memory copy to the
   * registered listeners. A failing listener can neither make a durable
   * append fail nor keep other listeners from being called.
   */
  function notify(options: {
    /**
     * Newly accepted canonical records.
     */
    fresh: LogRecord[];
  }): void {
    for (const record of options.fresh) {
      for (const listener of [...listeners]) {
        if (
          !listener.active ||
          record.position <= listener.lastDeliveredPosition
        )
          continue;
        listener.lastDeliveredPosition = record.position;
        if (
          !isListenerInterested({
            config: listener.config,
            event: record.event,
          })
        )
          continue;
        try {
          const result = listener.listener(
            cloneSerializableValue({
              value: record.event as SerializableValue,
            }) as HarnessAgentLogEvent,
          );
          void Promise.resolve(result).catch(() => {});
        } catch {}
      }
    }
  }

  /**
   * Validates an entire page before committing its prefix or cursor. A failed
   * decode therefore leaves that page available to every subsequent refresh.
   * The page's new events are then added to the in-memory copy of the log
   * and passed to the listeners.
   */
  async function foldPage(options: {
    /**
     * Ordered World records, possibly overlapping the existing prefix.
     */
    events: Event[];
    /**
     * Opaque continuation cursor supplied by the World.
     */
    nextCursor?: string;
  }): Promise<void> {
    checkLookups();
    let nextPosition = position;
    const decoded: LogRecord[] = [];
    for (const event of options.events) {
      const slot = requireEventSlot(event.eventId);
      if (event.runId !== runId)
        throw new Error('HarnessAgentLog: event belongs to another run.');
      if (slot <= nextPosition) continue;
      if (slot !== nextPosition + 1)
        throw new Error('HarnessAgentLog: incomplete World event prefix.');
      let record: LogRecord | undefined;
      try {
        record = await deserializeEvent({ event, encryption });
      } catch (error) {
        if (HarnessStorageEncryptionError.isInstance(error))
          lookupFailure = error;
        throw error;
      }
      if (record) decoded.push(record);
      nextPosition = slot;
    }
    const fresh: LogRecord[] = [];
    for (const record of decoded) {
      if (
        byId.has(record.event.id) ||
        evictedProgressIds.has(record.event.id)
      ) {
        continue;
      }
      byId.set(record.event.id, record);
      fresh.push(record);
    }
    position = nextPosition;
    if (options.nextCursor != null) cursor = options.nextCursor;
    for (const record of fresh) {
      try {
        applyEvent({ event: record.event });
      } catch (error) {
        lookupFailure = Object.assign(
          new Error(
            'HarnessAgentLog: event could not be applied; recreate the log.',
          ),
          { cause: error },
        );
        throw lookupFailure;
      }
    }
    notify({ fresh });
  }

  /**
   * Latches the fence as refused, clears the expected in-band counter, notifies
   * the drive once, and returns the `HarnessDriveSupersededError` to throw.
   */
  function refuseFence(options?: {
    expectedSeqInBand?: number;
    actualSeqInBand?: number;
    cause?: unknown;
  }): HarnessDriveSupersededError {
    const firstRefusal = !fenceRefused;
    fenceRefused = true;
    expectedSeqInBand = undefined;
    const error = new HarnessDriveSupersededError({
      expectedSeqInBand: options?.expectedSeqInBand,
      actualSeqInBand: options?.actualSeqInBand,
      cause: options?.cause,
    });
    if (firstRefusal) {
      onFenceRefused?.();
    }
    return error;
  }

  /**
   * Fetches pages of World events until the end and adds each page's new
   * events to the in-memory copy of the log, keeping the cursor of the last
   * page.
   */
  async function refreshUnlocked(): Promise<void> {
    let latestSnapshot: EventLogSnapshot | undefined;
    for (;;) {
      const page = await world.events.list({
        runId,
        pagination: { sortOrder: 'asc', limit: PAGE_SIZE, cursor },
        resolveData: 'all',
        specVersion: world.specVersion,
      });
      if (page.snapshot != null) {
        latestSnapshot = page.snapshot;
      }
      const previousCursor = cursor;
      await foldPage({
        events: page.data,
        nextCursor: page.cursor ?? undefined,
      });
      if (!page.hasMore) {
        if (
          latestSnapshot != null &&
          doesEventCountCoverSnapshot({
            eventCount: position,
            snapshot: latestSnapshot,
          })
        ) {
          observedSeqInBand = latestSnapshot.seqInBand;
        }
        return;
      }
      if (cursor === previousCursor || page.cursor == null)
        throw new Error('HarnessAgentLog: World pagination did not advance.');
    }
  }

  /**
   * Coalesces hints without accumulating work behind an active read or write.
   */
  function scheduleRefresh(): void {
    refreshRequested = listeners.size > 0;
    if (!refreshRequested || queued > 0) return;
    refreshRequested = false;
    void exclusive(refreshUnlocked).catch(() => {});
  }

  /**
   * Reports the canonical outcome of an append. Identity binds encoded event
   * content; a losing conflicting physical record never replaces the winner.
   */
  function isCommitted(options: {
    /**
     * Immutable event whose committed content must match.
     */
    event: HarnessAgentLogEvent;
  }): boolean {
    if (evictedProgressIds.has(options.event.id)) return true;
    const canonical = byId.get(options.event.id);
    if (!canonical) return false;
    if (
      JSON.stringify(
        jsonEncodeSerializableValue({
          value: canonical.event as SerializableValue,
        }),
      ) !==
      JSON.stringify(
        jsonEncodeSerializableValue({
          value: options.event as SerializableValue,
        }),
      )
    )
      throw new Error(
        'HarnessAgentLog: event ID already has different content.',
      );
    return true;
  }

  /**
   * Publishes a coalesced best-effort hint without delaying durable appends.
   */
  function publishHint(): void {
    hintRequested = true;
    if (publishingHint) return;
    publishingHint = true;
    hintRequested = false;
    void Promise.resolve()
      .then(() =>
        world.streams.write(runId, hintStreamName, `${hintWriterId}\n`),
      )
      .catch(() => {})
      .finally(() => {
        publishingHint = false;
        if (hintRequested) publishHint();
      });
  }

  /**
   * Recognizes a committed write while its response is stalled. Probes share
   * the append's exclusive access; late responses never mutate cached state.
   */
  async function awaitWrite(options: {
    /**
     * Pending transport request whose rejection remains observed.
     */
    pending: Promise<EventResult>;
    /**
     * Event being reconciled by its stable ID.
     */
    event: HarnessAgentLogEvent;
  }): Promise<EventResult | undefined> {
    let settled = false;
    const pending = options.pending.finally(() => {
      settled = true;
    });
    void pending.catch(() => {});
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), SLOW_WRITE_PROBE_MS);
      });
      const result = await Promise.race([pending, tick]).finally(() =>
        clearTimeout(timer),
      );
      if (settled) return pending;
      if (result !== undefined) return result;
      try {
        await refreshUnlocked();
      } catch {}
      if (settled) return pending;
      if (isCommitted({ event: options.event })) return;
    }
  }

  /**
   * Uses a write report only when it covers every missing slot through our
   * commit. Missing or partial reports fall back to authoritative listing.
   */
  async function foldWrite(options: {
    /**
     * World write result.
     */
    result: EventResult;
  }): Promise<void> {
    const own = options.result.event;
    if (!own) return refreshUnlocked();
    const ownSlot = requireEventSlot(own.eventId);
    const events = [...(options.result.events ?? [])];
    if (!events.some(event => event.eventId === own.eventId)) events.push(own);
    const fresh = events.filter(
      event => requireEventSlot(event.eventId) > position,
    );
    const complete =
      fresh.every(
        (event, index) =>
          requireEventSlot(event.eventId) === position + index + 1,
      ) &&
      (fresh.at(-1)?.eventId === own.eventId || ownSlot <= position);
    if (complete) await foldPage({ events: fresh });
    else await refreshUnlocked();
  }

  /**
   * Reconciles rejected writes before resending. Repeated read failure never
   * authorizes another write; exhausting recovery latches a fail-stop state.
   */
  async function appendUnlocked(options: {
    /**
     * Immutable append snapshot with a stable event ID.
     */
    event: HarnessAgentLogEvent;
    /**
     * Encoded envelope reused unchanged by physical resend attempts.
     */
    bytes: Uint8Array;
    /**
     * Whether the caller guarantees the event ID is freshly generated, so a
     * pre-write remote list check can be skipped.
     */
    skipPreRefresh?: boolean;
  }): Promise<boolean> {
    if (writeFailure) throw writeFailure;
    checkLookups();
    const useInBand = fenceArmed && !isOutOfBandEvent({ event: options.event });
    if (useInBand && fenceRefused) {
      throw refuseFence();
    }
    if (isCommitted({ event: options.event })) return false;
    const canSkipPreRefresh =
      options.skipPreRefresh === true ||
      (useInBand && expectedSeqInBand != null);
    if (!canSkipPreRefresh) {
      await refreshUnlocked();
      if (isCommitted({ event: options.event })) return false;
    }
    if (
      useInBand &&
      expectedSeqInBand != null &&
      observedSeqInBand != null &&
      observedSeqInBand !== expectedSeqInBand
    ) {
      throw refuseFence({
        expectedSeqInBand,
        actualSeqInBand: observedSeqInBand,
      });
    }
    let cause: unknown;
    for (let attempt = 0; attempt <= MAX_RESENDS; attempt++) {
      const sentExpectedSeqInBand = useInBand ? expectedSeqInBand : undefined;
      const createParams: Parameters<World['events']['create']>[2] = {
        eventCount: position,
        inBand: false,
        resolveData: 'all',
      };
      if (sentExpectedSeqInBand != null) {
        createParams.inBand = true;
        createParams.expectedSeqInBand = sentExpectedSeqInBand;
      }
      try {
        const result = await awaitWrite({
          event: options.event,
          pending: world.events.create(
            runId,
            {
              eventType: 'step_created',
              specVersion: world.specVersion,
              correlationId: `step_${createUlid()}`,
              eventData: {
                stepName: LOG_STEP_NAME,
                input: options.bytes.slice(),
              },
            },
            createParams,
          ),
        });
        if (result) {
          if (useInBand && sentExpectedSeqInBand != null) {
            expectedSeqInBand = sentExpectedSeqInBand + (result.allocated ?? 1);
            observedSeqInBand = expectedSeqInBand;
          }
          await foldWrite({ result });
        } else if (useInBand && sentExpectedSeqInBand != null) {
          expectedSeqInBand =
            observedSeqInBand != null &&
            observedSeqInBand > sentExpectedSeqInBand
              ? observedSeqInBand
              : sentExpectedSeqInBand + 1;
        }
      } catch (error) {
        if (HarnessStorageEncryptionError.isInstance(error)) throw error;
        if (useInBand && isInBandSupersededError({ error })) {
          const counters = extractInBandCounters({ error });
          throw refuseFence({
            expectedSeqInBand: sentExpectedSeqInBand,
            actualSeqInBand: counters?.seqInBand,
            cause: error,
          });
        }
        cause = error;
      }
      let reconciled = false;
      for (let lookup = 0; lookup <= MAX_RESENDS; lookup++) {
        if (isCommitted({ event: options.event })) {
          if (
            useInBand &&
            sentExpectedSeqInBand != null &&
            expectedSeqInBand === sentExpectedSeqInBand
          ) {
            expectedSeqInBand =
              observedSeqInBand != null &&
              observedSeqInBand > sentExpectedSeqInBand
                ? observedSeqInBand
                : sentExpectedSeqInBand + 1;
          }
          publishHint();
          return true;
        }
        try {
          await refreshUnlocked();
          reconciled = true;
          break;
        } catch (error) {
          if (HarnessStorageEncryptionError.isInstance(error)) throw error;
          cause = error;
          if (lookup < MAX_RESENDS)
            await delay({ ms: Math.min(50 * (lookup + 1), 500) });
        }
      }
      if (isCommitted({ event: options.event })) {
        if (
          useInBand &&
          sentExpectedSeqInBand != null &&
          expectedSeqInBand === sentExpectedSeqInBand
        ) {
          expectedSeqInBand =
            observedSeqInBand != null &&
            observedSeqInBand > sentExpectedSeqInBand
              ? observedSeqInBand
              : sentExpectedSeqInBand + 1;
        }
        publishHint();
        return true;
      }
      if (
        useInBand &&
        sentExpectedSeqInBand != null &&
        observedSeqInBand != null &&
        observedSeqInBand !== sentExpectedSeqInBand
      ) {
        throw refuseFence({
          expectedSeqInBand: sentExpectedSeqInBand,
          actualSeqInBand: observedSeqInBand,
          cause,
        });
      }
      if (!reconciled || attempt === MAX_RESENDS) break;
      await delay({ ms: Math.min(50 * (attempt + 1), 500) });
    }
    writeFailure = Object.assign(
      new Error(
        'HarnessAgentLog: append outcome could not be confirmed; recreate the log before writing again.',
      ),
      { cause },
    );
    throw writeFailure;
  }

  /**
   * Watches advisory bytes, reopening at the tail after disconnects. Every
   * connection also refreshes authoritative state; skipped hints are harmless.
   */
  async function watchHints(options: {
    /**
     * Watcher generation to own and clean up.
     */
    current: LogWatcher;
  }): Promise<void> {
    const { current } = options;
    const abortSignal = current.abortController.signal;
    let backoff = 1000;
    while (!abortSignal.aborted) {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      let received = false;
      try {
        const start = await world.streams.getInfo(runId, hintStreamName).then(
          info => info.tailIndex + 1,
          () => 0,
        );
        if (abortSignal.aborted) return;
        const stream = await world.streams.get(runId, hintStreamName, start);
        if (abortSignal.aborted) {
          await stream.cancel().catch(() => {});
          return;
        }
        reader = stream.getReader();
        current.reader = reader;
        scheduleRefresh();
        const hintDecoder = new TextDecoder();
        let hintBuffer = '';
        while (!abortSignal.aborted) {
          const chunk = await reader.read();
          if (chunk.done) break;
          received = true;
          hintBuffer += hintDecoder.decode(chunk.value, { stream: true });
          let hasForeignHint = false;
          for (
            let newlineIndex = hintBuffer.indexOf('\n');
            newlineIndex !== -1;
            newlineIndex = hintBuffer.indexOf('\n')
          ) {
            const line = hintBuffer.slice(0, newlineIndex);
            hintBuffer = hintBuffer.slice(newlineIndex + 1);
            if (line !== hintWriterId) {
              hasForeignHint = true;
            }
          }
          if (hasForeignHint) {
            scheduleRefresh();
          }
        }
      } catch {
      } finally {
        if (reader) {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
          if (current.reader === reader) current.reader = undefined;
        }
      }
      if (abortSignal.aborted) return;
      await delay({ ms: backoff, abortSignal });
      backoff = received ? 1000 : Math.min(backoff * 2, 10_000);
    }
  }

  function appendEvent(options: {
    event: HarnessAgentLogEvent;
    skipPreRefresh?: boolean;
  }): Promise<boolean> {
    const { event, skipPreRefresh } = options;
    const encoded = jsonEncodeSerializableValue({
      value: {
        type: event.type,
        data: event.data,
        id: event.id,
      } as SerializableValue,
    });
    const snapshot = jsonDecodeSerializableValue({
      value: encoded,
    }) as HarnessAgentLogEvent;
    const bytes = new TextEncoder().encode(
      encodeJSONRecord({
        record: { version: 1, event: encoded },
        field: 'event',
      }),
    );
    return exclusive(async () => {
      if (writeFailure) throw writeFailure;
      checkLookups();
      let encrypted: Uint8Array;
      try {
        encrypted = await encryption.encrypt({ data: bytes });
      } catch (error) {
        if (HarnessStorageEncryptionError.isInstance(error))
          writeFailure = error;
        throw error;
      }
      return appendUnlocked({
        event: snapshot,
        bytes: encrypted,
        skipPreRefresh,
      });
    });
  }

  return {
    append(event) {
      return appendEvent({ event });
    },

    appendFresh(event) {
      return appendEvent({ event, skipPreRefresh: true });
    },

    refresh() {
      return exclusive(async () => {
        checkLookups();
        await refreshUnlocked();
      });
    },

    armFence() {
      return exclusive(async () => {
        checkLookups();
        if (!isInBandFenceSupported({ world })) return;
        if (observedSeqInBand == null) {
          const probed = await probeInBandCounters({ world, runId });
          if (probed != null) {
            await refreshUnlocked();
            if (
              doesEventCountCoverSnapshot({
                eventCount: position,
                snapshot: probed,
              })
            ) {
              observedSeqInBand = probed.seqInBand;
            }
          }
        }
        if (observedSeqInBand != null) {
          fenceArmed = true;
          expectedSeqInBand = observedSeqInBand;
        }
      });
    },

    isFenceRefused() {
      return fenceRefused;
    },

    hasObservedSeqInBand() {
      return observedSeqInBand != null;
    },

    setOnFenceRefused(callback) {
      onFenceRefused = callback;
    },

    getSubmissions() {
      checkLookups();
      return [...submissions];
    },

    getUndeliveredSubmissions() {
      checkLookups();
      return submissions.filter(submission => {
        if (withdrawn.has(submission.id)) return false;
        const turn = submissionTurns.get(submission.id);
        switch (submission.data.type) {
          case 'prompt':
            return !delivered.has(submission.id);
          case 'steer':
            return !delivered.has(submission.id);
          case 'cancel':
            return turn != null && turn.finish == null;
          case 'withdraw':
          case 'tool-approval-response':
            return false;
        }
      });
    },

    isSubmissionDelivered({ submissionId }) {
      checkLookups();
      return delivered.has(submissionId);
    },

    isSubmissionWithdrawn({ submissionId }) {
      checkLookups();
      return withdrawn.has(submissionId);
    },

    getEffect({ key }) {
      checkLookups();
      return latestAttempts.get(key);
    },

    getEffects({ keyPrefix, turnId } = {}) {
      checkLookups();
      return [...latestAttempts.values()].filter(
        attempt =>
          (keyPrefix == null || attempt.start.data.key.startsWith(keyPrefix)) &&
          (turnId == null || attemptTurns.get(attempt.start.id) === turnId),
      );
    },

    getLatestTurn() {
      checkLookups();
      return turns.at(-1);
    },

    getCurrentTurn() {
      checkLookups();
      const latest = turns.at(-1);
      return latest != null && latest.finish == null ? latest : undefined;
    },

    getTurns() {
      checkLookups();
      return [...turns];
    },

    getLatestDrive() {
      checkLookups();
      return latestDrive;
    },

    getConsecutiveDriveErrorCount({ turnId }) {
      checkLookups();
      return consecutiveDriveErrors.get(turnId) ?? 0;
    },

    isTurnPauseRequested({ turnId }) {
      checkLookups();
      return pausedTurns.has(turnId);
    },

    getTurnTelemetryContext({ turnId }) {
      checkLookups();
      return turnTelemetryContexts.get(turnId);
    },

    getAdapterEvents({ type } = {}) {
      checkLookups();
      return adapterEvents.filter(event => type == null || event.type === type);
    },

    getStoreEvents({ namespace } = {}) {
      checkLookups();
      return storeEvents.filter(
        event => namespace == null || event.data.namespace === namespace,
      );
    },

    hasToolExecutionStart({ startId }) {
      checkLookups();
      return toolExecutionStarts.has(startId);
    },

    getToolApproval(options) {
      checkLookups();
      return 'toolCallId' in options
        ? toolApprovalsByToolCallId.get(options.toolCallId)
        : toolApprovalsByApprovalId.get(options.approvalId);
    },

    getToolApprovals({ turnId } = {}) {
      checkLookups();
      return toolApprovals.filter(
        approval => turnId == null || approval.turnId === turnId,
      );
    },

    getClientToolCall({ toolCallId }) {
      checkLookups();
      return clientToolCallsByToolCallId.get(toolCallId);
    },

    getClientToolCalls({ turnId } = {}) {
      checkLookups();
      return clientToolCalls.filter(
        call => turnId == null || call.turnId === turnId,
      );
    },

    onAppend({ listener, config }) {
      const record: LogListener = {
        listener,
        config: config && {
          types: config.types?.slice(),
          ignoreTypes: config.ignoreTypes?.slice(),
        },
        active: true,
        lastDeliveredPosition: position,
      };
      listeners.add(record);
      if (!watcher) {
        const current: LogWatcher = {
          abortController: new AbortController(),
          interval: setInterval(scheduleRefresh, REFRESH_INTERVAL_MS),
        };
        (current.interval as { unref?: () => void }).unref?.();
        watcher = current;
        void watchHints({ current }).catch(() => {});
      }
      scheduleRefresh();
      return () => {
        record.active = false;
        listeners.delete(record);
        if (listeners.size === 0 && watcher) {
          const current = watcher;
          watcher = undefined;
          refreshRequested = false;
          clearInterval(current.interval);
          current.abortController.abort();
          void current.reader?.cancel().catch(() => {});
        }
      };
    },
  };
}

const createUlid = monotonicFactory();
