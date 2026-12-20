import { delay } from '@ai-sdk/provider-utils';
import type { World } from '@workflow/world';
import type { HarnessAgentSession } from '../harness-agent-session';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  decodeStreamRecords,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import type { SessionDriveOutcome } from './session-drives';

const DEFAULT_MAX_REPLAY_BUFFER_BYTES = 1 * 1024 * 1024;
const DEFAULT_MAX_REPLAY_BUFFER_RECORDS = 1_000;
const replayTextEncoder = new TextEncoder();

/**
 * In-process pub/sub tap connecting a local drive's stream writer to a
 * same-process `readResponseRecordStream()` consumer.
 *
 * Records emitted before the initial subscriber attaches are buffered up to
 * bounded record and byte limits so none are missed. Once the first subscriber
 * attaches and drains that buffer, or if the buffer is retired or exceeds its
 * limits, the buffer is released so long-running drives do not retain every
 * emitted record in memory; any late subscriber that arrives after the buffer
 * was released returns `undefined` from `subscribe()` so it can fall back to
 * the durable World stream.
 */
export type LocalDriveStreamTap = {
  /**
   * Publishes an accepted stream record synchronously to active subscribers
   * (or buffers it until the initial subscriber attaches).
   */
  publish(options: {
    record: HarnessAgentStreamPartRecord;
    bytes?: number;
  }): void;

  /**
   * Subscribes to records from this drive. Replays any buffered records in
   * order and delivers subsequent records synchronously. Returns an
   * unsubscribe function, or `undefined` if the tap has already released its
   * initial buffer or completed without retaining replay history.
   */
  subscribe(options: {
    listener: (record: HarnessAgentStreamPartRecord) => void;
  }): (() => void) | undefined;

  /**
   * Drops the initial replay buffer without cancelling active subscribers or
   * marking the tap complete. Subsequent `subscribe()` calls return
   * `undefined` so readers fall back to the durable World stream.
   */
  discardReplayBuffer(): void;

  /**
   * Marks the tap complete once the drive settles, releasing buffered records
   * and subscribers.
   */
  complete(): void;
};

/**
 * Creates a `LocalDriveStreamTap` for one local drive execution.
 */
export function createLocalDriveStreamTap(options?: {
  maxReplayBufferBytes?: number;
  maxReplayBufferRecords?: number;
}): LocalDriveStreamTap {
  const maxReplayBufferBytes =
    options?.maxReplayBufferBytes ?? DEFAULT_MAX_REPLAY_BUFFER_BYTES;
  const maxReplayBufferRecords =
    options?.maxReplayBufferRecords ?? DEFAULT_MAX_REPLAY_BUFFER_RECORDS;
  const listeners = new Set<(record: HarnessAgentStreamPartRecord) => void>();
  let replayBuffer: HarnessAgentStreamPartRecord[] | undefined = [];
  let replayBufferBytes = 0;
  let completed = false;

  return {
    publish({ record, bytes }) {
      if (completed) return;
      if (replayBuffer != null) {
        const recordBytes =
          bytes ?? replayTextEncoder.encode(JSON.stringify(record)).byteLength;
        if (
          replayBuffer.length + 1 > maxReplayBufferRecords ||
          replayBufferBytes + recordBytes > maxReplayBufferBytes
        ) {
          replayBuffer = undefined;
          replayBufferBytes = 0;
        } else {
          replayBuffer.push(record);
          replayBufferBytes += recordBytes;
        }
      }
      for (const listener of [...listeners]) {
        listener(record);
      }
    },

    subscribe({ listener }) {
      if (completed) return;
      if (replayBuffer == null) return;

      const buffered = replayBuffer;
      replayBuffer = undefined;
      replayBufferBytes = 0;
      listeners.add(listener);

      for (const record of buffered) {
        if (!listeners.has(listener)) break;
        listener(record);
      }

      return () => {
        listeners.delete(listener);
      };
    },

    discardReplayBuffer() {
      replayBuffer = undefined;
      replayBufferBytes = 0;
    },

    complete() {
      completed = true;
      replayBuffer = undefined;
      replayBufferBytes = 0;
      listeners.clear();
    },
  };
}

/**
 * Reads the records of one response from the session's World stream, which
 * holds every turn of the session, and returns them as a stream.
 *
 * Reading starts at the chunk `startIndex`. With `startTurnId`, records
 * before that turn's `start-turn` record (keyed `turn-start:${startTurnId}`)
 * are dropped; with `startSubmissionId`, records before the `start-turn`
 * record whose `submissionIds` include `startSubmissionId` are dropped. That
 * record and every record after it are delivered. How reading ends depends on
 * `driveEnd`:
 *
 * - With `driveEnd` resolving to `'ran'`, the stream belongs to one drive:
 *   once `driveEnd` resolved, reading continues up to the World stream's end
 *   at that moment and then closes. If `driveEnd` rejects, the stream errors
 *   with its reason. The drive flushes its writer before it settles, and every
 *   chunk of the World stream ends with a blank line; counting those lines is
 *   how the reader knows it reached that end.
 * - Without `driveEnd`, or when `driveEnd` resolves to `'skipped'` (because
 *   another drive owns the session or the current turn awaits tool approval
 *   responses), the stream follows the session across drives: `yield` records
 *   are dropped, and the stream closes right after the effective `settle`
 *   record. The chunks up to the World stream's end when reading starts are
 *   its history: a `settle` record in the history that other delivered records
 *   follow is superseded and dropped, and one that ends the history is
 *   delivered once the history was read. After the history, the first `settle`
 *   record is effective.
 *
 * Either way, the stream closes as soon as `abortSignal` fired, when the
 * World stream ends, or when it is cancelled. Reading never affects a drive.
 */
export function readResponseRecordStream(options: {
  encryption: HarnessAgentStorageEncryption;
  /**
   * World that stores the session's stream.
   */
  world: World;

  /**
   * Session whose stream is read.
   */
  session: HarnessAgentSession;

  /**
   * Index of the first World stream chunk to read.
   */
  startIndex: number;

  /**
   * ID of the turn whose `start-turn` record the response starts at, if
   * records before it are not part of the response.
   */
  startTurnId?: string;

  /**
   * ID of the `prompt` submission whose turn's `start-turn` record the
   * response starts at, if records before it are not part of the response.
   */
  startSubmissionId?: string;

  /**
   * Ends reading early.
   */
  abortSignal?: AbortSignal;

  /**
   * Settles once the drive that writes the response ended. Omit it to follow
   * the session until it settled; resolving to `'skipped'` also transitions to
   * following the session until it settled.
   */
  driveEnd?: Promise<SessionDriveOutcome>;

  /**
   * Optional in-process stream tap for a local drive. When provided alongside
   * `driveEnd`, records are delivered synchronously from the local drive
   * without round-tripping through the World stream; if `driveEnd` resolves to
   * `'skipped'` or the tap has already released its replay buffer, reading
   * falls back transparently to the World stream.
   */
  localTap?: LocalDriveStreamTap;

  /**
   * Lazily resolves `startIndex` when falling back from `localTap` to the
   * World stream. Defaults to `startIndex`.
   */
  resolveStartIndex?: () => Promise<number>;
}): ReadableStream<HarnessAgentStreamPartRecord> {
  const {
    world,
    session,
    startTurnId,
    startSubmissionId,
    startIndex,
    abortSignal,
    driveEnd,
    encryption,
    localTap,
    resolveStartIndex,
  } = options;
  const { runId } = session;
  const streamName = session.getStreamName();
  const startKey =
    startTurnId == null ? undefined : `turn-start:${startTurnId}`;

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let unsubscribeLocalTap: (() => void) | undefined;
  const backoff = new AbortController();
  let ended = false;
  let onAbort = (): void => {};

  /**
   * Returns whether reading ended. `ended` is set by callbacks (the drive's
   * end, the abort signal, cancellation), so loops check it through this
   * function after every await.
   */
  const isEnded = (): boolean => ended;

  /**
   * Marks reading as ended and stops reading the World stream.
   */
  const release = (): void => {
    ended = true;
    backoff.abort();
    abortSignal?.removeEventListener('abort', onAbort);
    unsubscribeLocalTap?.();
    unsubscribeLocalTap = undefined;
    void reader?.cancel().catch(() => {});
  };

  return new ReadableStream<HarnessAgentStreamPartRecord>({
    start(controller) {
      let lastChunk = startIndex - 1;
      let tailIndex: number | undefined;
      let historyTail: number | undefined;
      let heldIdle: HarnessAgentStreamPartRecord | undefined;
      let following = driveEnd == null;
      let deliveredIdle = false;
      let started = startKey == null && startSubmissionId == null;

      /**
       * Closes the stream, once.
       */
      const close = (): void => {
        if (ended) return;
        release();
        controller.close();
      };

      /**
       * Errors the stream, once.
       */
      const fail = (error: unknown): void => {
        if (ended) return;
        release();
        controller.error(error);
      };

      /**
       * Closes the stream once the drive ended and every chunk written
       * before that was read.
       */
      const closeIfDrained = (): void => {
        if (tailIndex != null && lastChunk >= tailIndex) close();
      };

      /**
       * Delivers a held `session-idle` record once the history was read, and
       * closes the stream after it.
       */
      const releaseHistory = (): void => {
        if (
          heldIdle == null ||
          historyTail == null ||
          lastChunk < historyTail
        ) {
          return;
        }
        controller.enqueue(heldIdle);
        heldIdle = undefined;
        close();
      };

      /**
       * Delivers a record of the response, dropping records before its start
       * and, when following the session, `yield` records. When following the
       * session, a `session-idle` record in the history is held until it is
       * known whether later records supersede it, and the stream closes after
       * the effective `session-idle` record.
       */
      const deliver = (record: HarnessAgentStreamPartRecord): void => {
        if (!started) {
          if (startKey != null) {
            if (record.key !== startKey) return;
          } else if (startSubmissionId != null) {
            if (
              record.part.type !== 'start-turn' ||
              !record.part.submissionIds?.includes(startSubmissionId)
            ) {
              return;
            }
          }
          started = true;
        }
        if (!following) {
          if (record.part.type === 'session-idle') deliveredIdle = true;
          controller.enqueue(record);
          return;
        }
        if (record.part.type === 'yield') return;
        if (record.part.type === 'session-idle') {
          if (historyTail != null && lastChunk < historyTail) {
            heldIdle = record;
            return;
          }
          controller.enqueue(record);
          close();
          return;
        }
        heldIdle = undefined;
        controller.enqueue(record);
      };

      if (abortSignal != null) {
        if (abortSignal.aborted) {
          localTap?.discardReplayBuffer();
          close();
          return;
        }
        onAbort = close;
        abortSignal.addEventListener('abort', onAbort, { once: true });
      }

      const startWorldStreamReader = async (
        worldStartIndex: number,
      ): Promise<void> => {
        const retryRequest = async <T>(
          request: () => Promise<T>,
        ): Promise<T> => {
          for (let attempt = 0; ; attempt++) {
            try {
              return await request();
            } catch (error) {
              if (isEnded() || attempt >= 3) throw error;
              await delay(100 * 2 ** attempt, { abortSignal: backoff.signal });
              if (isEnded()) throw error;
            }
          }
        };
        const getInfo = () =>
          retryRequest(() => world.streams.getInfo(runId, streamName));
        lastChunk = worldStartIndex - 1;
        if (driveEnd == null || following) {
          historyTail = (await getInfo()).tailIndex;
        }
        let retryDelay = 100;
        let consecutiveErrors = 0;
        while (!isEnded()) {
          const previousChunk = lastChunk;
          const stream = await retryRequest(() =>
            world.streams.get(runId, streamName, lastChunk + 1),
          );
          reader = stream.getReader();
          if (isEnded()) {
            void reader.cancel().catch(() => {});
            return;
          }
          let readError: unknown;
          const decoder = new TextDecoder();
          let buffer = '';
          while (!isEnded()) {
            let result: ReadableStreamReadResult<Uint8Array>;
            try {
              result = await reader.read();
            } catch (error) {
              readError = error;
              break;
            }
            const { done, value } = result;
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            // Only deliver complete World chunks so a reconnect can replay
            // an interrupted frame without duplicating any records.
            for (
              let index = buffer.indexOf('\n\n');
              index !== -1 && !isEnded();
              index = buffer.indexOf('\n\n')
            ) {
              const line = buffer.slice(0, index);
              buffer = buffer.slice(index + 2);
              for (const record of await decodeStreamRecords({
                text: line,
                encryption,
              })) {
                if (!isEnded()) deliver(record);
              }
              lastChunk++;
              retryDelay = 100;
              closeIfDrained();
              releaseHistory();
            }
          }
          reader.releaseLock();
          if (isEnded()) return;
          const info = await getInfo();
          consecutiveErrors =
            readError == null || lastChunk !== previousChunk
              ? 0
              : consecutiveErrors + 1;
          if (info.done && lastChunk >= info.tailIndex) {
            if (buffer.length > 0)
              throw new Error('HarnessAgentStream: truncated storage frame.');
            break;
          }
          if (
            // Clean expiry on an open stream is normal during long idle turns.
            (info.done || consecutiveErrors >= 6) &&
            lastChunk === previousChunk &&
            (retryDelay >= 2000 ||
              (info.done && buffer.length > 0 && retryDelay > 100))
          ) {
            throw (
              readError ??
              new Error(
                buffer.length > 0
                  ? 'HarnessAgentStream: truncated storage frame.'
                  : 'HarnessAgentStream: World stream ended without progress.',
              )
            );
          }
          // A remote connection can expire while the World stream is open.
          await delay(retryDelay, { abortSignal: backoff.signal });
          retryDelay = Math.min(2000, retryDelay * 2);
        }
        close();
      };

      const subscribedTap =
        localTap != null && driveEnd != null
          ? localTap.subscribe({
              listener: record => {
                if (!isEnded()) deliver(record);
              },
            })
          : undefined;

      if (subscribedTap != null && driveEnd != null) {
        unsubscribeLocalTap = subscribedTap;
        void driveEnd
          .then(async outcome => {
            unsubscribeLocalTap?.();
            unsubscribeLocalTap = undefined;
            if (isEnded()) return;
            if (outcome === 'ran') {
              close();
              return;
            }
            following = true;
            if (deliveredIdle) {
              close();
              return;
            }
            const fallbackStartIndex =
              resolveStartIndex != null
                ? await resolveStartIndex()
                : startIndex;
            if (!isEnded()) {
              await startWorldStreamReader(fallbackStartIndex);
            }
          })
          .catch(fail);
        return;
      }

      void driveEnd
        ?.then(async outcome => {
          if (outcome === 'skipped') {
            following = true;
            if (deliveredIdle) close();
            return;
          }
          tailIndex = (await world.streams.getInfo(runId, streamName))
            .tailIndex;
          closeIfDrained();
        })
        .catch(fail);

      void (async () => {
        const effectiveStartIndex =
          resolveStartIndex != null ? await resolveStartIndex() : startIndex;
        if (!isEnded()) {
          await startWorldStreamReader(effectiveStartIndex);
        }
      })().catch(fail);
    },

    cancel() {
      release();
    },
  });
}

/**
 * Finds the `turnId` of the first turn in the session's latest API response by
 * scanning the session's World stream.
 *
 * A `start-turn` record begins a new API response when it is the first turn in
 * the stream or follows a `settle` record with no intervening output (meaning
 * the previous response settled before this turn started). A `start-turn` with
 * no preceding `settle` continues the same multi-turn API response, so the
 * response's starting turn stays unchanged. A tool-approval continuation writes
 * non-`start-turn` records after the approval pause's `settle`, which clears
 * the settled state and keeps the response anchored at the turn that requested
 * approval.
 *
 * Falls back to `latestTurnId` when the stream has not recorded `latestTurnId`
 * yet (for example after a crash between `turn-start` in the log and its stream
 * write) and either no response exists in the stream or the latest recorded
 * response already settled.
 */
export async function findLatestResponseStartTurnId(options: {
  /**
   * Storage encryption for the session's stream.
   */
  encryption: HarnessAgentStorageEncryption;

  /**
   * World that stores the session's stream.
   */
  world: World;

  /**
   * Session whose stream is scanned.
   */
  session: HarnessAgentSession;

  /**
   * Turn ID of the session's latest turn from the log, used as fallback if its
   * `start-turn` record has not been written to the stream yet.
   */
  latestTurnId: string;
}): Promise<string> {
  const { encryption, world, session, latestTurnId } = options;
  const { runId } = session;
  const streamName = session.getStreamName();
  const decoder = new TextDecoder();

  let responseStartTurnId: string | undefined;
  let idle = false;
  const seenTurnIds = new Set<string>();
  let cursor: string | undefined;

  for (;;) {
    const page = await world.streams.getChunks(runId, streamName, {
      limit: 1000,
      cursor,
    });
    for (const chunk of page.data) {
      for (const record of await decodeStreamRecords({
        encryption,
        text: decoder.decode(chunk.data),
      })) {
        if (record.part.type === 'session-idle') {
          idle = true;
          continue;
        }
        if (record.part.type === 'yield') {
          continue;
        }
        if (
          record.part.type === 'start-turn' &&
          record.key?.startsWith('turn-start:')
        ) {
          const turnId = record.key.slice('turn-start:'.length);
          seenTurnIds.add(turnId);
          if (responseStartTurnId == null || idle) {
            responseStartTurnId = turnId;
          }
          idle = false;
          continue;
        }
        idle = false;
      }
    }
    if (!page.hasMore || page.cursor == null) break;
    cursor = page.cursor;
  }

  if (responseStartTurnId == null || (idle && !seenTurnIds.has(latestTurnId))) {
    return latestTurnId;
  }
  return responseStartTurnId;
}
