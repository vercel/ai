import type { JSONValue, SerializableValue } from '@ai-sdk/provider';
import {
  convertBase64ToUint8Array,
  convertUint8ArrayToBase64,
  jsonDecodeSerializableValue,
  jsonEncodeSerializableValue,
  parseJSON,
  type ToolResultOutput,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type {
  StaticToolOutputDenied,
  StepResultPerformance,
  StoppedBy,
  ToolApprovalRequestOutput,
  ToolApprovalResponseOutput,
  TypedToolError,
  TypedToolResult,
} from 'ai';
import type { World } from '@workflow/world';
import type { HarnessAgentSession } from '../harness-agent-session';
import { decodeJSONRecordValue, encodeJSONRecord } from './encode-json-record';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import { nowTimestamp, PROCESS_ID } from './process-clock';
import type { HarnessV2EffectError } from '../../../v2/harness-v2-effect';
import type { HarnessV2UserMessage } from '../../../v2/harness-v2-user-message';
import type {
  HarnessV2CallWarning,
  HarnessV2FinishReason,
  HarnessV2Metadata,
  HarnessV2ToolCall,
  HarnessV2ToolInputDelta,
  HarnessV2ToolInputEnd,
  HarnessV2ToolInputStart,
  HarnessV2Usage,
} from '../../../v2/harness-v2-stream-part';

/**
 * Approval request for a host tool call. Emitted by the engine only, keyed
 * `tool-approval-request:${toolCallId}`.
 */
type HarnessAgentToolApprovalRequestPart<TOOLS extends ToolSet> =
  ToolApprovalRequestOutput<TOOLS>;

/**
 * Automatic approval response for a host tool call. Emitted by the engine
 * only, keyed `tool-approval-response:${toolCallId}`.
 */
type HarnessAgentToolApprovalResponsePart<TOOLS extends ToolSet> =
  ToolApprovalResponseOutput<TOOLS>;

/**
 * Reports that a host tool call was denied and its tool did not run.
 * Emitted by the engine only, keyed `tool-output-denied:${toolCallId}`.
 */
type HarnessAgentToolOutputDeniedPart<TOOLS extends ToolSet> = {
  /**
   * Reports that a host tool call was denied.
   */
  type: 'tool-output-denied';
} & StaticToolOutputDenied<TOOLS>;

/**
 * Result of a tool call. Emitted by the engine only, through the effect
 * attempt that executed or gated the tool.
 */
type HarnessAgentToolResultPart<TOOLS extends ToolSet> = {
  /**
   * Reports the result of a tool call.
   */
  type: 'tool-result';

  /**
   * Pre-computed model output from `tool.toModelOutput`, recorded by the
   * engine so `responseMessages` can reuse it without invoking
   * `toModelOutput` a second time. Stripped before surfacing to stream
   * consumers.
   */
  modelOutput?: ToolResultOutput;

  /**
   * Engine-measured tool execution duration in milliseconds, stripped before
   * surfacing to stream consumers.
   */
  toolExecutionMs?: number;
} & TypedToolResult<TOOLS>;

/**
 * Error result of a tool call. Emitted by the engine only, through the effect
 * attempt that executed or gated the tool, or keyed
 * `tool-interrupted:${startId}` for an attempt interrupted by a crash.
 */
type HarnessAgentToolErrorPart<TOOLS extends ToolSet> = {
  /**
   * Reports the error result of a tool call.
   */
  type: 'tool-error';

  /**
   * Engine-measured tool execution duration in milliseconds, stripped before
   * surfacing to stream consumers.
   */
  toolExecutionMs?: number;
} & TypedToolError<TOOLS>;

/**
 * Stream events handled by the HarnessAgent engine: the engine-side superset of
 * `HarnessV2StreamPart`. The `start-turn`, `finish-step`, `finish-turn`,
 * `retract`, `yield`, `settle`, `tool-approval-request`,
 * `tool-approval-response`, `tool-output-denied`, `tool-result` and
 * `tool-error` variants
 * are produced only by the engine: `start-turn` when a turn starts, the
 * finish parts from the drive context's `finishStep()` and `finishTurn()`,
 * `retract` from the stream writer's `retract()`, `yield` when a drive yields
 * at its deadline, `settle` when a drive leaves nothing to drive, the
 * approval and denial parts from `executeHostTool()`, and `tool-result` and
 * `tool-error` from the tool execution functions and `gateBuiltinTool()`. A
 * harness never emits them.
 *
 * This union is redeclared rather than derived from `HarnessV2StreamPart`, so
 * every change to that type must be mirrored here.
 */
export type HarnessAgentStreamPart =
  | {
      /**
       * Marks the start of a turn. Emitted by the engine only, keyed
       * `turn-start:${turnId}`.
       */
      type: 'start-turn';

      /**
       * IDs of the `prompt` submissions whose delivery started the turn, in
       * log order.
       */
      readonly submissionIds?: readonly string[];
    }
  | {
      /**
       * A `prompt` submission delivered to start a turn. Emitted by the engine
       * only, keyed `prompt-message:${id}`.
       */
      type: 'prompt-message';

      /**
       * Submission ID of the prompt.
       */
      id: string;

      /**
       * User message of the prompt submission.
       */
      message: HarnessV2UserMessage;
    }
  | {
      /**
       * A `steer` submission delivered mid-turn. Emitted by the engine only,
       * keyed `steering-message:${id}`.
       */
      type: 'steering-message';

      /**
       * Submission ID of the steering message.
       */
      id: string;

      /**
       * User message of the steering submission.
       */
      message: HarnessV2UserMessage;
    }
  | {
      /**
       * Begins a model or harness stream and may report call-level warnings.
       */
      type: 'stream-start';

      /**
       * Unsupported settings or tools encountered for this call.
       */
      warnings?: ReadonlyArray<HarnessV2CallWarning>;

      /**
       * Provider model identifier when the harness can report it.
       */
      modelId?: string;
    }
  | {
      /**
       * Begins a text segment whose deltas share the same ID.
       */
      type: 'text-start';

      /**
       * Identifier pairing this start with its deltas and end event.
       */
      id: string;

      /**
       * Optional provider metadata associated with this segment.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Emits an incremental text segment.
       */
      type: 'text-delta';

      /**
       * Identifier of the text segment being extended.
       */
      id: string;

      /**
       * Newly generated text, not the complete accumulated segment.
       */
      delta: string;

      /**
       * Optional provider metadata associated with this delta.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Ends the text segment identified by `id`.
       */
      type: 'text-end';

      /**
       * Identifier of the text segment being closed.
       */
      id: string;

      /**
       * Optional provider metadata associated with the end event.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Begins a reasoning segment whose deltas share the same ID.
       */
      type: 'reasoning-start';

      /**
       * Identifier pairing this start with its deltas and end event.
       */
      id: string;

      /**
       * Optional provider metadata associated with this segment.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Emits an incremental reasoning segment.
       */
      type: 'reasoning-delta';

      /**
       * Identifier of the reasoning segment being extended.
       */
      id: string;

      /**
       * Newly emitted reasoning text.
       */
      delta: string;

      /**
       * Optional provider metadata associated with this delta.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Ends the reasoning segment identified by `id`.
       */
      type: 'reasoning-end';

      /**
       * Identifier of the reasoning segment being closed.
       */
      id: string;

      /**
       * Optional provider metadata associated with the end event.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | HarnessV2ToolInputStart
  | HarnessV2ToolInputDelta
  | HarnessV2ToolInputEnd
  | HarnessV2ToolCall
  | HarnessAgentToolApprovalRequestPart<ToolSet>
  | HarnessAgentToolResultPart<ToolSet>
  | HarnessAgentToolErrorPart<ToolSet>
  | {
      /**
       * Completes one model step.
       */
      type: 'finish-step';

      /**
       * Reason reported for the step's completion.
       */
      finishReason: HarnessV2FinishReason;

      /**
       * Usage attributed to this step.
       */
      usage: HarnessV2Usage;

      /**
       * Optional provider metadata associated with this step.
       */
      harnessMetadata?: HarnessV2Metadata;

      /**
       * Engine-computed performance metrics for this step, attached so
       * continuation streams that resumed mid-step retain full metrics.
       */
      performance?: StepResultPerformance;
    }
  | {
      /**
       * Marks the end of a turn. Emitted by the engine only, keyed
       * `finish-turn:${turnId}`.
       */
      type: 'finish-turn';

      /**
       * Reason reported for the turn's completion.
       */
      finishReason: HarnessV2FinishReason;

      /**
       * Aggregate usage across all steps in the turn.
       */
      totalUsage: HarnessV2Usage;

      /**
       * Optional provider metadata associated with the turn.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Reports a filesystem change made during the harness session.
       */
      type: 'file-change';

      /**
       * Kind of operation performed on the path.
       */
      event: 'create' | 'modify' | 'delete';

      /**
       * Path affected by the operation.
       */
      path: string;

      /**
       * Optional provider metadata associated with the change.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Reports that prior context was compacted.
       */
      type: 'compaction';

      /**
       * Whether compaction was explicitly requested or automatic.
       */
      trigger: 'manual' | 'auto';

      /**
       * Summary replacing the compacted context.
       */
      summary: string;

      /**
       * Token count before compaction, when available.
       */
      tokensBefore?: number;

      /**
       * Token count after compaction, when available.
       */
      tokensAfter?: number;

      /**
       * Optional provider metadata associated with compaction.
       */
      harnessMetadata?: HarnessV2Metadata;
    }
  | {
      /**
       * Reports an error surfaced by the harness.
       */
      type: 'error';

      /**
       * Serializable error data, normalized by the adapter from whatever its
       * runtime threw.
       */
      error: HarnessV2EffectError;
    }
  | {
      /**
       * Carries an adapter-specific value without interpreting it.
       */
      type: 'raw';

      /**
       * Adapter-specific payload, passed through unmodified if serializable
       * and converted otherwise.
       */
      rawValue: SerializableValue;
    }
  | {
      /**
       * Marks that the current model step's streamed content should reset.
       */
      type: 'reset-step';
    }
  | {
      /**
       * Instructs readers to retract the output of interrupted effect
       * attempts. Emitted by the engine only.
       */
      type: 'retract';

      /**
       * Start IDs of the attempts whose output readers retract.
       */
      startIds: string[];
    }
  | {
      /**
       * Marks that the drive yielded at its deadline. The current turn, if
       * unfinished, continues in a later drive. Emitted by the engine only.
       */
      type: 'yield';
    }
  | {
      /**
       * Marks that the session is idle: no prompt waits, and the current turn,
       * if any, finished, waits for tool approval responses, or is paused.
       * Written at the end of a drive. Emitted by the engine only.
       */
      type: 'session-idle';
      /**
       * Why the current API response/stream stopped. For `'approval'` and
       * `'stop-condition'`, the response stopped while the underlying turn
       * remains open and paused.
       */
      stoppedBy?: StoppedBy;
    }
  | HarnessAgentToolApprovalResponsePart<ToolSet>
  | HarnessAgentToolOutputDeniedPart<ToolSet>;

/**
 * One record of a session's stream: a part, plus the engine-only tags readers
 * use to attribute and deduplicate it.
 */
export type HarnessAgentStreamPartRecord = {
  /**
   * Stream part to translate for consumers.
   */
  part: HarnessAgentStreamPart;

  /**
   * Effect attempt that emitted the part, if any.
   */
  startId?: string;

  /**
   * Log key of a boundary or approval part, if any, used to drop duplicates
   * and to repair parts a crash lost.
   */
  key?: string;

  /**
   * Epoch timestamp (ms) when this record was emitted, recorded when
   * `recordTimestamps` is enabled.
   */
  timestamp?: number;

  /**
   * Process ID of the JS realm that recorded `timestamp`, used to guard
   * against cross-machine clock skew in performance calculations.
   */
  pid?: string;
};

/**
 * Ordered, best-effort writer for one session's stream, owned by one drive.
 *
 * Emitting never blocks: records are encoded synchronously, then written in
 * strict order, with exactly one World write in flight at a time. Records
 * emitted during the same synchronous burst, or while a write is in flight,
 * share the next chunk. Failed writes are ignored, since the stream carries
 * output, never session state. Once the drive's abort signal fires, records not
 * yet sent are discarded and new records are dropped.
 */
export type HarnessAgentStreamWriter = {
  /**
   * Emits a part tagged with the effect attempt that produced it and/or the
   * log key of a step or turn finish. `startId` lets readers retract the part
   * if its attempt was interrupted; `key` lets readers drop duplicate finishes.
   * Throws synchronously if the part is not serializable.
   */
  emit(
    options: {
      /**
       * Stream part to write.
       */
      part: HarnessAgentStreamPart;

      /**
       * Optional pre-captured epoch timestamp (ms) for this record.
       */
      timestamp?: number;

      /**
       * Optional pre-captured process ID for this record.
       */
      pid?: string;
    } & (
      | {
          /**
           * Effect attempt that produced the part.
           */
          startId: string;

          /**
           * Log key of a step or turn finish part.
           */
          key?: string;
        }
      | {
          /**
           * Effect attempt that produced the part.
           */
          startId?: string;

          /**
           * Log key of a step or turn finish part.
           */
          key: string;
        }
    ),
  ): void;

  /**
   * Emits an untagged part, as produced by the drive context's `unsafeEmit()`.
   * Readers can never retract it. Throws synchronously if the part is not
   * serializable.
   */
  unsafeEmit(part: HarnessAgentStreamPart): void;

  /**
   * Emits the engine-only `retract` part retracting the output of the given
   * effect attempts.
   */
  retract(options: {
    /**
     * Start IDs of the attempts whose output readers retract.
     */
    startIds: readonly string[];
  }): void;

  /**
   * Resolves once every record emitted so far has been written or failed.
   */
  flush(): Promise<void>;

  /**
   * Stops accepting records, flushes, then closes the World stream (best
   * effort). Only call it when the session ends, never at the end of a drive,
   * since the stream spans every drive of the session. Calling it again has
   * no effect.
   */
  close(): Promise<void>;
};

const STREAM_RECORD_VERSION = 1;

/**
 * Encodes one stream record as a JSON text line followed by a newline. The part is
 * encoded immediately, so later mutations by the caller cannot change what
 * is written; encoding errors propagate to the caller.
 */
function encodeRecord(options: {
  /**
   * Record to encode.
   */
  record: HarnessAgentStreamPartRecord;
}): { line: string; encodedPart: JSONValue } {
  const { record } = options;
  const encodedPart = jsonEncodeSerializableValue({
    value: record.part as SerializableValue,
  });
  const envelope: Record<string, JSONValue> = Object.assign(
    Object.create(null),
    {
      version: STREAM_RECORD_VERSION,
      part: encodedPart,
    },
  );
  if (record.startId != null) envelope.startId = record.startId;
  if (record.key != null) envelope.key = record.key;
  if (record.timestamp != null) envelope.timestamp = record.timestamp;
  if (record.pid != null) envelope.pid = record.pid;
  return {
    line: encodeJSONRecord({ record: envelope, field: 'part' }) + '\n',
    encodedPart,
  };
}

/**
 * Default maximum UTF-8 bytes of encoded records buffered in memory waiting
 * for `world.streams.write`.
 */
const DEFAULT_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

/**
 * Default maximum number of records buffered in memory waiting for
 * `world.streams.write`.
 */
const DEFAULT_MAX_BUFFERED_RECORDS = 100_000;

/**
 * Creates the writer for a session's stream, owned by one drive.
 *
 * Records are written to one World stream per session, in strict order: a chunk
 * is sent only after the previous write settled. The first record of an idle
 * burst schedules a send on the next microtask, so records emitted in the same
 * synchronous burst share a chunk, and records emitted while a write is in
 * flight form the next chunk. Every chunk ends with a blank line, giving
 * readers a chunk boundary they can count when resuming.
 *
 * Write failures are ignored, because the stream carries output rather than
 * session state. When the drive's abort signal fires, records not yet sent are
 * discarded and new records are dropped; a write already in flight cannot be
 * recalled.
 *
 * Encryption failures are retained and surfaced by emission and flush, not
 * treated as best-effort transport failures. A storage chunk contains one
 * base64-framed encrypted batch; the blank-line chunk delimiter is plaintext.
 */
export function createStreamWriter(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * World that stores the session's stream.
   */
  world: World;
  /**
   * Session whose run and stream the writer writes to.
   */
  session: HarnessAgentSession;
  /**
   * Abort signal of the drive that owns this writer.
   */
  abortSignal: AbortSignal;
  /**
   * Optional observer notified synchronously whenever a record is accepted.
   */
  observer?: {
    /**
     * Observes an emitted stream part.
     */
    observe(options: {
      /**
       * Emitted stream part.
       */
      part: HarnessAgentStreamPart;

      /**
       * Effect attempt ID, if any.
       */
      startId?: string;

      /**
       * Log key of the record, if any.
       */
      key?: string;

      /**
       * Epoch timestamp (ms) when the record was emitted, if recorded.
       */
      timestamp?: number;

      /**
       * Process ID of the realm that recorded `timestamp`, if recorded.
       */
      pid?: string;
    }): void;
  };
  /**
   * Optional callback invoked synchronously with each accepted record for
   * same-process stream fan-out while durable World persistence runs
   * asynchronously.
   */
  onEmit?: (options: {
    record: HarnessAgentStreamPartRecord;
    bytes: number;
  }) => void;
  /**
   * When `true`, attaches epoch `timestamp` (ms) to each emitted record so
   * durable telemetry preserves original span timing across drives.
   */
  recordTimestamps?: boolean;
  /**
   * Maximum pending UTF-8 bytes buffered in memory before failing the writer.
   * Defaults to 16 MiB.
   */
  maxBufferBytes?: number;
  /**
   * Maximum pending records buffered in memory before failing the writer.
   * Defaults to 100,000.
   */
  maxBufferedRecords?: number;
}): HarnessAgentStreamWriter {
  const {
    world,
    session,
    abortSignal,
    encryption,
    observer,
    onEmit,
    recordTimestamps = false,
    maxBufferBytes = DEFAULT_MAX_BUFFER_BYTES,
    maxBufferedRecords = DEFAULT_MAX_BUFFERED_RECORDS,
  } = options;
  const { runId } = session;
  const name = session.getStreamName();
  const textEncoder = new TextEncoder();
  let buffer = '';
  let bufferedBytes = 0;
  let bufferedRecords = 0;
  let sending: Promise<void> | undefined;
  let closing: Promise<void> | undefined;
  let encryptionFailure: unknown;
  let encryptionFailed = false;
  let bufferOverflowFailure: Error | undefined;

  const discardUnsent = () => {
    buffer = '';
    bufferedBytes = 0;
    bufferedRecords = 0;
  };
  abortSignal.addEventListener('abort', discardUnsent, { once: true });

  /**
   * Sends buffered records one chunk at a time until the buffer is empty. Only
   * one invocation runs at a time, which keeps exactly one write in flight.
   */
  async function send(): Promise<void> {
    try {
      await Promise.resolve();
      while (buffer.length > 0) {
        const chunk = buffer;
        buffer = '';
        bufferedBytes = 0;
        bufferedRecords = 0;
        const encrypted = await encryption.encrypt({
          data: textEncoder.encode(chunk),
        });
        if (abortSignal.aborted) return;
        const framed = convertUint8ArrayToBase64(encrypted) + '\n\n';
        await Promise.resolve()
          .then(() => {
            if (!abortSignal.aborted)
              return world.streams.write(runId, name, framed);
          })
          .catch(() => {});
      }
    } catch (error) {
      encryptionFailed = true;
      encryptionFailure = error;
      discardUnsent();
    } finally {
      sending = undefined;
    }
  }

  /**
   * Buffers an encoded record, unless the writer was closed or the drive
   * aborted, and starts sending if no send is running.
   */
  function push(record: HarnessAgentStreamPartRecord): void {
    if (closing != null || abortSignal.aborted) return;
    if (encryptionFailed) throw encryptionFailure;
    if (bufferOverflowFailure != null) throw bufferOverflowFailure;
    const stampedRecord =
      recordTimestamps && (record.timestamp == null || record.pid == null)
        ? {
            ...record,
            timestamp: record.timestamp ?? nowTimestamp(),
            pid: record.pid ?? PROCESS_ID,
          }
        : record;
    const { line: encoded, encodedPart } = encodeRecord({
      record: stampedRecord,
    });
    const encodedBytes = textEncoder.encode(encoded).byteLength;
    if (
      bufferedRecords + 1 > maxBufferedRecords ||
      bufferedBytes + encodedBytes > maxBufferBytes
    ) {
      bufferOverflowFailure = new Error(
        `Harness stream writer exceeded pending buffer limit (${maxBufferBytes} bytes / ${maxBufferedRecords} records).`,
      );
      discardUnsent();
      throw bufferOverflowFailure;
    }
    buffer += encoded;
    bufferedBytes += encodedBytes;
    bufferedRecords += 1;
    sending ??= send();
    if (onEmit != null) {
      onEmit({
        record: {
          ...stampedRecord,
          part: jsonDecodeSerializableValue({
            value: encodedPart,
          }) as HarnessAgentStreamPart,
        },
        bytes: encodedBytes,
      });
    }
    observer?.observe({
      part: stampedRecord.part,
      startId: stampedRecord.startId,
      key: stampedRecord.key,
      timestamp: stampedRecord.timestamp,
      pid: stampedRecord.pid,
    });
  }

  /**
   * Waits until no record is buffered and no write is in flight.
   */
  async function flush(): Promise<void> {
    for (let current = sending; current != null; current = sending) {
      await current;
    }
    if (encryptionFailed) throw encryptionFailure;
    if (bufferOverflowFailure != null) throw bufferOverflowFailure;
  }

  return {
    emit({ part, startId, key, timestamp, pid }) {
      const record: HarnessAgentStreamPartRecord = { part };
      if (startId != null) record.startId = startId;
      if (key != null) record.key = key;
      if (timestamp != null) record.timestamp = timestamp;
      if (pid != null) record.pid = pid;
      push(record);
    },

    unsafeEmit(part) {
      push({ part });
    },

    retract({ startIds }) {
      push({ part: { type: 'retract', startIds: [...startIds] } });
    },

    flush,

    close() {
      closing ??= (async () => {
        try {
          await flush();
          await Promise.resolve()
            .then(() => world.streams.close(runId, name))
            .catch(() => {});
        } finally {
          abortSignal.removeEventListener('abort', discardUnsent);
        }
      })();
      return closing;
    },
  };
}

/**
 * Decodes stream text into records, one per line, skipping the blank lines that mark chunk
 * boundaries. Accepts text concatenated from several chunks. Throws on a
 * malformed record or an unsupported version, since skipping a record would make
 * readers misattribute or lose output.
 *
 * Each nonblank storage line holds one base64-framed batch. Decryption
 * precedes JSON parsing; the decrypted batch contains the record lines.
 */
export async function decodeStreamRecords(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * Stream text, possibly spanning several chunks.
   */
  text: string;
}): Promise<HarnessAgentStreamPartRecord[]> {
  const records: HarnessAgentStreamPartRecord[] = [];
  for (const frame of options.text.split('\n')) {
    if (frame === '') continue;
    const data = await options.encryption.decrypt({
      data: convertBase64ToUint8Array(frame),
    });
    const batch = new TextDecoder().decode(data);
    for (const text of batch.split('\n')) {
      if (text === '') continue;
      const parsed = await parseJSON({ text });
      if (
        parsed == null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed)
      ) {
        throw new Error('HarnessAgentStream: invalid or unsupported record.');
      }
      const envelope = parsed as Record<string, JSONValue>;
      if (envelope.version !== STREAM_RECORD_VERSION) {
        throw new Error('HarnessAgentStream: invalid or unsupported record.');
      }
      const { startId, key, timestamp, pid } = envelope;
      if (
        !Object.hasOwn(envelope, 'part') ||
        (startId !== undefined && typeof startId !== 'string') ||
        (key !== undefined && typeof key !== 'string') ||
        (timestamp !== undefined && typeof timestamp !== 'number') ||
        (pid !== undefined && typeof pid !== 'string')
      ) {
        throw new Error('HarnessAgentStream: invalid part record.');
      }
      const part = jsonDecodeSerializableValue({
        value: decodeJSONRecordValue({ value: envelope.part }),
      });
      if (
        part == null ||
        typeof part !== 'object' ||
        typeof (part as { type?: unknown }).type !== 'string'
      ) {
        throw new Error('HarnessAgentStream: invalid stream part.');
      }
      const record: HarnessAgentStreamPartRecord = {
        part: part as HarnessAgentStreamPart,
      };
      if (startId !== undefined) record.startId = startId;
      if (key !== undefined) record.key = key;
      if (timestamp !== undefined) record.timestamp = timestamp;
      if (pid !== undefined) record.pid = pid;
      records.push(record);
    }
  }
  return records;
}
