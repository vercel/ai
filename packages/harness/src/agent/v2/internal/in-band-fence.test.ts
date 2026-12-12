import type { World } from '@workflow/world';
import { describe, expect, test, vi } from 'vitest';
import { InMemoryWorld } from '../in-memory-world';
import {
  doesEventCountCoverSnapshot,
  extractInBandCounters,
  isInBandFenceSupported,
  isInBandSupersededError,
  probeInBandCounters,
} from './in-band-fence';

describe('in-band-fence', () => {
  test('detects World inBandFence capability', () => {
    const fencedWorld = new InMemoryWorld();
    expect(isInBandFenceSupported({ world: fencedWorld })).toBe(true);

    const unfencedWorld: World = Object.create(fencedWorld, {
      capabilities: { value: {}, enumerable: true },
    });
    expect(isInBandFenceSupported({ world: unfencedWorld })).toBe(false);
  });

  test('matches InBandSupersededError structurally by name or status and code', () => {
    const byName = new Error('superseded');
    byName.name = 'InBandSupersededError';
    expect(isInBandSupersededError({ error: byName })).toBe(true);

    const byStatusAndCode = Object.assign(new Error('412'), {
      status: 412,
      code: 'in-band-superseded',
    });
    expect(isInBandSupersededError({ error: byStatusAndCode })).toBe(true);

    const plainObject = { status: 412, code: 'in-band-superseded' };
    expect(isInBandSupersededError({ error: plainObject })).toBe(true);

    expect(isInBandSupersededError({ error: new Error('other') })).toBe(false);
    expect(isInBandSupersededError({ error: { status: 412 } })).toBe(false);
    expect(isInBandSupersededError({ error: null })).toBe(false);
  });

  test('extracts valid non-negative integer counters from error objects', () => {
    expect(
      extractInBandCounters({
        error: Object.assign(new Error('superseded'), {
          seq: 5,
          seqInBand: 3,
        }),
      }),
    ).toEqual({ seq: 5, seqInBand: 3 });

    expect(extractInBandCounters({ error: { seq: -1, seqInBand: 1 } })).toBe(
      undefined,
    );
    expect(extractInBandCounters({ error: { seq: 1.5, seqInBand: 1 } })).toBe(
      undefined,
    );
    expect(extractInBandCounters({ error: {} })).toBe(undefined);
    expect(extractInBandCounters({ error: null })).toBe(undefined);
  });

  test('checks whether folded eventCount covers snapshot seq', () => {
    expect(
      doesEventCountCoverSnapshot({
        eventCount: 5,
        snapshot: { seq: 5, seqInBand: 2 },
      }),
    ).toBe(true);
    expect(
      doesEventCountCoverSnapshot({
        eventCount: 6,
        snapshot: { seq: 5, seqInBand: 2 },
      }),
    ).toBe(true);
    expect(
      doesEventCountCoverSnapshot({
        eventCount: 4,
        snapshot: { seq: 5, seqInBand: 2 },
      }),
    ).toBe(false);
  });

  test('probes in-band counters via a mismatched attr_set write', async () => {
    const world = new InMemoryWorld();
    const runId = 'probe-run';
    await world.events.create(runId, {
      eventType: 'run_created',
      eventData: { deploymentId: 'test', workflowName: 'harness', input: [] },
    });
    await world.events.create(
      runId,
      {
        eventType: 'step_created',
        correlationId: 'step_1',
        eventData: { stepName: 'test', input: [] },
      },
      { inBand: true, expectedSeqInBand: 1 },
    );

    const counters = await probeInBandCounters({ world, runId });
    expect(counters).toEqual({ seq: 2, seqInBand: 2 });
  });

  test('rethrows non-superseded errors from probeInBandCounters', async () => {
    const networkError = new Error('network down');
    const world = new InMemoryWorld();
    vi.spyOn(world.events, 'create').mockRejectedValue(networkError);

    await expect(probeInBandCounters({ world, runId: 'run-1' })).rejects.toBe(
      networkError,
    );
  });
});
