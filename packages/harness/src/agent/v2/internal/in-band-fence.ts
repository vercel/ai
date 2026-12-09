import type { EventLogSnapshot, World } from '@workflow/world';

/**
 * Returns whether the given World declares support for the in-band writer
 * fence capability (`world.capabilities.inBandFence === true`).
 */
export function isInBandFenceSupported(options: {
  /**
   * World instance to check.
   */
  world: World;
}): boolean {
  return options.world.capabilities?.inBandFence === true;
}

/**
 * Returns whether `error` represents an in-band writer fence refusal from a
 * World (`InBandSupersededError` or HTTP 412 with code `'in-band-superseded'`).
 *
 * Matches structurally rather than with `instanceof` because `@workflow/world`
 * does not export the error class and remote World implementations reconstruct
 * errors by name, status, and code.
 */
export function isInBandSupersededError(options: {
  /**
   * Error thrown by a World event write.
   */
  error: unknown;
}): boolean {
  const { error } = options;
  if (error == null || typeof error !== 'object') return false;
  if (error instanceof Error && error.name === 'InBandSupersededError') {
    return true;
  }
  const record = error as { status?: unknown; code?: unknown };
  return record.status === 412 && record.code === 'in-band-superseded';
}

/**
 * Extracts `{ seq, seqInBand }` counters from an in-band superseded error when
 * both fields are present as non-negative safe integers.
 */
export function extractInBandCounters(options: {
  /**
   * Error thrown by a World event write.
   */
  error: unknown;
}): EventLogSnapshot | undefined {
  const { error } = options;
  if (error == null || typeof error !== 'object') return undefined;
  const record = error as { seq?: unknown; seqInBand?: unknown };
  if (
    typeof record.seq !== 'number' ||
    typeof record.seqInBand !== 'number' ||
    !Number.isSafeInteger(record.seq) ||
    !Number.isSafeInteger(record.seqInBand) ||
    record.seq < 0 ||
    record.seqInBand < 0
  ) {
    return undefined;
  }
  return { seq: record.seq, seqInBand: record.seqInBand };
}

/**
 * Returns whether a log's folded event count covers every event included in
 * `snapshot`. A `seqInBand` counter must only be adopted once the local log
 * has observed at least `snapshot.seq` events, so that unseen in-band writes
 * cannot be skipped past the fence.
 */
export function doesEventCountCoverSnapshot(options: {
  /**
   * Number of World events folded into the local log.
   */
  eventCount: number;
  /**
   * Snapshot counters reported by the World.
   */
  snapshot: EventLogSnapshot;
}): boolean {
  return options.eventCount >= options.snapshot.seq;
}

/**
 * Probes a fencing World for the run's current `{ seq, seqInBand }` counters
 * when `world.events.list()` does not include a `snapshot`.
 *
 * Sends a deliberately mismatched in-band `attr_set` write with
 * `expectedSeqInBand: Number.MAX_SAFE_INTEGER`. The World refuses the write
 * before mutating the log and reports the current counters on the 412 error.
 */
export async function probeInBandCounters(options: {
  /**
   * Fencing World to probe.
   */
  world: World;
  /**
   * Run ID whose in-band counter is being discovered.
   */
  runId: string;
}): Promise<EventLogSnapshot | undefined> {
  const { world, runId } = options;
  try {
    await world.events.create(
      runId,
      {
        eventType: 'attr_set',
        specVersion: world.specVersion,
        eventData: {
          changes: [{ key: 'harness.fence', value: 'probe' }],
          writer: { type: 'workflow' },
        },
      },
      {
        inBand: true,
        expectedSeqInBand: Number.MAX_SAFE_INTEGER,
      },
    );
    return undefined;
  } catch (error) {
    if (isInBandSupersededError({ error })) {
      return extractInBandCounters({ error });
    }
    throw error;
  }
}
