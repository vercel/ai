import type { SerializableValue } from '@ai-sdk/provider';
import { DelayedPromise } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { HarnessAdapterContractError } from '../../../errors/harness-adapter-contract-error';
import { HarnessCancellationError } from '../../../errors/harness-cancellation-error';
import { HarnessEffectError } from '../../../errors/harness-effect-error';
import { HarnessInvalidDriveStateError } from '../../../errors/harness-invalid-drive-state-error';
import type {
  HarnessV2EffectContext,
  HarnessV2EffectOutput,
} from '../../../v2/harness-v2-effect';
import { DefaultHarnessAgentSession } from '../harness-agent-session';
import { InMemoryWorld } from '../in-memory-world';
import {
  createEffectFunction,
  type HarnessAgentEffectFunction,
  type HarnessAgentEffectOptions,
} from './create-effect-function';
import {
  createLog,
  decodeLogEvent,
  type HarnessAgentLog,
  type HarnessAgentLogEvent,
} from './create-log';
import {
  createStreamWriter,
  decodeStreamRecords,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const abortControllers = new Set<AbortController>();

/**
 * Reads the agent log events stored in the World, in log order, keeping the
 * first event of each ID.
 */
async function readLogEvents(options: {
  world: InMemoryWorld;
  runId: string;
  types?: HarnessAgentLogEvent['type'][];
}): Promise<HarnessAgentLogEvent[]> {
  const { data } = await options.world.events.list({
    runId: options.runId,
    pagination: { sortOrder: 'asc', limit: 10_000 },
    resolveData: 'all',
  });
  const events: HarnessAgentLogEvent[] = [];
  const ids = new Set<string>();
  for (const worldEvent of data) {
    const event = await decodeLogEvent({ encryption, event: worldEvent });
    if (event == null || ids.has(event.id)) continue;
    ids.add(event.id);
    if (options.types == null || options.types.includes(event.type)) {
      events.push(event);
    }
  }
  return events;
}

afterEach(() => {
  for (const controller of abortControllers) controller.abort();
  abortControllers.clear();
});

/**
 * Creates a log of the session refreshed like a drive's log at its start, as
 * a later drive would use it.
 */
async function createRefreshedLog(options: {
  world: InMemoryWorld;
  runId: string;
}): Promise<HarnessAgentLog> {
  const log = createLog({ ...options, encryption });
  await log.refresh();
  return log;
}

function createAbortController(): AbortController {
  const controller = new AbortController();
  abortControllers.add(controller);
  return controller;
}

/**
 * Creates an effect function with a stream writer bound to the same drive
 * signal, writing to the given World or to a separate one.
 */
function createTestEffectFunction(options: {
  log: HarnessAgentLog;
  stopAbortSignal: AbortSignal;
  yieldAbortSignal?: AbortSignal;
  world?: InMemoryWorld;
  runId?: string;
}): HarnessAgentEffectFunction {
  return createEffectFunction({
    log: options.log,
    stopAbortSignal: options.stopAbortSignal,
    yieldAbortSignal:
      options.yieldAbortSignal ?? createAbortController().signal,
    writer: createStreamWriter({
      encryption,
      world: options.world ?? new InMemoryWorld(),
      session: createSession({ runId: options.runId ?? 'effect-session' }),
      abortSignal: options.stopAbortSignal,
    }),
  });
}

/**
 * Creates a session for the given run, used to resolve its stream name.
 */
function createSession(options: { runId: string }): DefaultHarnessAgentSession {
  return new DefaultHarnessAgentSession({
    sessionId: 'session-1',
    sandboxId: 'sandbox-1',
    runId: options.runId,
  });
}

/**
 * Reads every record written to a session's stream so far.
 */
async function readStream(options: {
  world: InMemoryWorld;
  runId: string;
}): Promise<HarnessAgentStreamPartRecord[]> {
  const { data } = await options.world.streams.getChunks(
    options.runId,
    createSession({ runId: options.runId }).getStreamName(),
    { limit: 1000 },
  );
  return decodeStreamRecords({
    encryption,
    text: data.map(chunk => new TextDecoder().decode(chunk.data)).join(''),
  });
}

const effectOptions: Omit<HarnessAgentEffectOptions, 'key' | 'fn'> = {
  name: 'tool.test',
  replay: 'safe',
  input: { query: 'test' },
};

async function setup(options: { yieldAbortSignal?: AbortSignal } = {}) {
  const world = new InMemoryWorld();
  const runId = 'effect-session';
  await world.events.create(runId, {
    eventType: 'run_created',
    eventData: { deploymentId: 'test', workflowName: 'harness', input: [] },
  });
  const log = createLog({ encryption, world, runId });
  const abortController = createAbortController();
  const effect = createTestEffectFunction({
    log,
    stopAbortSignal: abortController.signal,
    yieldAbortSignal: options.yieldAbortSignal,
    world,
    runId,
  });
  return { world, runId, log, abortController, effect };
}

function startEvent(
  options: {
    id?: string;
    attempt?: number;
    replay?: 'safe' | 'never';
    deliveredSubmissionIds?: string[];
  } = {},
): Extract<HarnessAgentLogEvent, { type: 'effect-start' }> {
  return {
    type: 'effect-start',
    id: options.id ?? 'start',
    data: {
      key: 'key',
      attempt: options.attempt ?? 1,
      ...effectOptions,
      replay: options.replay ?? 'safe',
      deliveredSubmissionIds: options.deliveredSubmissionIds ?? [],
    },
  };
}

describe('createEffectFunction', () => {
  test('looks up history in the log without refreshing it', async () => {
    const { effect, log, world, runId } = await setup();
    const writer = createLog({ encryption, world, runId });
    await writer.append(startEvent());
    await writer.append({
      type: 'effect-end',
      id: 'existing-end',
      data: { startId: 'start', output: { type: 'result', value: 'existing' } },
    });
    await log.refresh();
    const refresh = vi.spyOn(log, 'refresh');
    const replacement = vi.fn(async () => 'unexpected');
    expect(
      await effect({ key: 'key', ...effectOptions, fn: replacement }),
    ).toEqual({
      type: 'result',
      value: 'existing',
    });
    for (let index = 0; index < 8; index++) {
      expect(
        await effect({
          key: `key-${index}`,
          ...effectOptions,
          fn: async function* () {
            yield { index };
            yield { index, done: true };
          },
        }),
      ).toEqual({ type: 'result', value: { index, done: true } });
    }
    for (let index = 0; index < 8; index++) {
      await effect({ key: `key-${index}`, ...effectOptions, fn: replacement });
    }
    expect(refresh).not.toHaveBeenCalled();
    expect(await readLogEvents({ world, runId })).toHaveLength(34);
    expect(replacement).not.toHaveBeenCalled();
  });

  test('ignores unrelated events', async () => {
    const { effect, log, world, runId } = await setup();
    const refresh = vi.spyOn(log, 'refresh');
    const fn = vi.fn(async () => 'value');
    await effect({ key: 'key', ...effectOptions, fn });
    await createLog({ encryption, world, runId }).append({
      type: 'harness:journal',
      id: 'unrelated',
      data: null,
    });
    await world.events.create(runId, {
      eventType: 'step_created',
      correlationId: 'infrastructure',
      eventData: { stepName: 'other', input: [] },
    });
    await effect({ key: 'other', ...effectOptions, fn });
    await effect({ key: 'key', ...effectOptions, fn });
    expect(refresh).not.toHaveBeenCalled();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test('does not serialize callbacks for different keys', async () => {
    const { effect } = await setup();
    const firstEntered = new DelayedPromise<void>();
    const secondEntered = new DelayedPromise<void>();
    const releaseCallbacks = new DelayedPromise<string>();
    const first = effect({
      key: 'first',
      ...effectOptions,
      fn: () => {
        firstEntered.resolve();
        return releaseCallbacks.promise;
      },
    });
    const second = effect({
      key: 'second',
      ...effectOptions,
      fn: () => {
        secondEntered.resolve();
        return releaseCallbacks.promise;
      },
    });
    try {
      await Promise.all([firstEntered.promise, secondEntered.promise]);
    } finally {
      releaseCallbacks.resolve('result');
    }
    await expect(Promise.all([first, second])).resolves.toEqual([
      { type: 'result', value: 'result' },
      { type: 'result', value: 'result' },
    ]);
  });

  test('preserves winning attempts and outputs across incremental external writes', async () => {
    const { effect, log, world, runId } = await setup();
    const writer = createLog({ encryption, world, runId });
    const fn = vi.fn(async () => 'unexpected');
    await writer.append(startEvent());
    await log.refresh();
    await expect(
      effect({ key: 'key', ...effectOptions, fn }),
    ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);
    await writer.append(startEvent({ id: 'losing-start' }));
    await writer.append(startEvent({ id: 'invalid-retry', attempt: 3 }));
    await writer.append({
      type: 'effect-end',
      id: 'losing-end',
      data: {
        startId: 'losing-start',
        output: { type: 'result', value: 'loser' },
      },
    });
    await log.refresh();
    await expect(
      effect({ key: 'key', ...effectOptions, fn }),
    ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);
    await writer.append({
      type: 'effect-end',
      id: 'interrupted',
      data: {
        startId: 'start',
        output: { type: 'interrupted', retryable: true },
      },
    });
    await writer.append(startEvent({ id: 'retry', attempt: 2 }));
    await log.refresh();
    await expect(
      effect({ key: 'key', ...effectOptions, fn }),
    ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);
    await writer.append({
      type: 'effect-progress',
      id: 'late-progress',
      data: { startId: 'start', partial: 'late' },
    });
    await writer.append({
      type: 'effect-end',
      id: 'late-end',
      data: { startId: 'start', output: { type: 'result', value: 'late' } },
    });
    await writer.append({
      type: 'effect-end',
      id: 'retry-end',
      data: { startId: 'retry', output: { type: 'result', value: 'winner' } },
    });
    await log.refresh();
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'winner',
    });
    await writer.append({
      type: 'effect-end',
      id: 'losing-retry-end',
      data: { startId: 'retry', output: { type: 'result', value: 'loser' } },
    });
    await log.refresh();
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'winner',
    });
    expect(fn).not.toHaveBeenCalled();
    expect(
      (await readLogEvents({ world, runId, types: ['effect-start'] })).map(
        event => event.id,
      ),
    ).toEqual(['start', 'losing-start', 'invalid-retry', 'retry']);
  });

  test('does not replace newer committed progress when a local append returns', async () => {
    const { effect, log, abortController } = await setup();
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(async event => {
      const result = await append(event);
      if (event.type === 'effect-progress') {
        await append({
          type: 'effect-progress',
          id: 'external-progress',
          data: { startId: event.data.startId, partial: 'external' },
        });
        await effect({
          key: 'other',
          ...effectOptions,
          fn: async () => 'other',
        });
      }
      return result;
    });
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async function* () {
          yield 'local';
          abortController.abort();
        },
      }),
    ).toEqual({ type: 'interrupted', retryable: true, partial: 'external' });
  });

  test('replays a committed output without refreshing the log', async () => {
    const { effect, log } = await setup();
    const refresh = vi.spyOn(log, 'refresh');
    const fn = vi.fn(async () => 'committed');
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'committed',
    });
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'committed',
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test.each(['result', 'interrupted'] as const)(
    'isolates returned %s values from retained state on the same factory',
    async type => {
      const { effect, abortController, world, runId } = await setup();
      const value = {
        nested: { count: 1 },
        date: new Date(0),
        bytes: new Uint8Array([1]),
        map: new Map([['key', new Set(['original'])]]),
      };
      const expected: HarnessV2EffectOutput<typeof value> =
        type === 'result'
          ? { type: 'result', value }
          : { type: 'interrupted', retryable: false, partial: value };
      const fn = vi.fn(async function* () {
        yield value;
        if (type === 'interrupted') abortController.abort();
      });
      for (let index = 0; index < 3; index++) {
        const output = await effect({
          key: 'key',
          ...effectOptions,
          replay: 'never',
          fn,
        });
        expect(output).toEqual(expected);
        const returned =
          output.type === 'result'
            ? output.value
            : output.type === 'interrupted'
              ? output.partial
              : undefined;
        expect(returned).toBeDefined();
        returned!.nested.count = 2;
        returned!.date.setTime(100);
        returned!.bytes[0] = 2;
        returned!.map.get('key')!.add('changed');
      }
      expect(fn).toHaveBeenCalledTimes(1);
      const ends = await readLogEvents({ world, runId, types: ['effect-end'] });
      expect(ends[0].data).toEqual({
        startId: expect.any(String),
        output: expected,
      });
    },
  );

  test('commits the start before execution and replays the committed result by key', async () => {
    const { effect, world, runId, abortController } = await setup();
    const fn = vi.fn(async context => {
      expect(context.abortSignal).toBe(abortController.signal);
      expect(await readLogEvents({ world, runId })).toEqual([
        {
          type: 'effect-start',
          id: context.startId,
          data: {
            ...effectOptions,
            key: 'key',
            attempt: 1,
            deliveredSubmissionIds: [],
          },
        },
      ]);
      return { answer: 42 };
    });
    const output = await effect({ key: 'key', ...effectOptions, fn });
    expect(output).toEqual({ type: 'result', value: { answer: 42 } });
    if (output.type === 'result') output.value.answer = 0;

    const replay = createTestEffectFunction({
      log: await createRefreshedLog({ world, runId }),
      stopAbortSignal: AbortSignal.abort(),
    });
    const replacement = vi.fn(async () => 'changed');
    expect(
      await replay({
        key: 'key',
        ...effectOptions,
        input: 'changed',
        fn: replacement,
      }),
    ).toEqual({ type: 'result', value: { answer: 42 } });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(
      (await readLogEvents({ world, runId })).map(event => event.type),
    ).toEqual(['effect-start', 'effect-end']);
  });

  test.each([
    { error: new Error('failed'), message: 'Error: failed' },
    { error: 'failed', message: 'failed' },
    { error: undefined, message: 'unknown error' },
    { error: Symbol('failed'), message: 'Symbol(failed)' },
  ])(
    'records and replays callback errors: $message',
    async ({ error, message }) => {
      const { effect, world, runId } = await setup();
      const output = await effect({
        key: 'key',
        ...effectOptions,
        fn: () => {
          throw error;
        },
      });
      expect(output).toEqual({ type: 'error', error: { message } });
      const replacement = vi.fn(async () => 'unexpected');
      expect(
        await createTestEffectFunction({
          log: await createRefreshedLog({ world, runId }),
          stopAbortSignal: createAbortController().signal,
        })({ key: 'key', ...effectOptions, fn: replacement }),
      ).toEqual(output);
      expect(replacement).not.toHaveBeenCalled();
      expect(await readLogEvents({ world, runId })).toHaveLength(2);
    },
  );

  test('records rejected promises and iterator failures as callback errors', async () => {
    const { effect, world, runId } = await setup();
    expect(
      await effect({
        key: 'promise',
        ...effectOptions,
        replay: 'never',
        fn: async () => {
          throw new Error('promise failed');
        },
      }),
    ).toEqual({ type: 'error', error: { message: 'Error: promise failed' } });
    expect(
      await effect({
        key: 'iterator',
        ...effectOptions,
        replay: 'never',
        fn: async function* () {
          yield 'partial';
          throw new Error('iterator failed');
        },
      }),
    ).toEqual({ type: 'error', error: { message: 'Error: iterator failed' } });
    expect(
      (await readLogEvents({ world, runId, types: ['effect-progress'] })).map(
        event => event.data,
      ),
    ).toEqual([{ startId: expect.any(String), partial: 'partial' }]);
  });

  test('retries transient errors on replay: safe effects with reset-step and emits no error part on recovery', async () => {
    const { effect, world, runId } = await setup();
    let calls = 0;
    const output = await effect({
      key: 'transient-recovery',
      ...effectOptions,
      replay: 'safe',
      fn: async ({ emit }) => {
        calls++;
        if (calls === 1) {
          emit({ type: 'text-start', id: 'text-1' });
          emit({ type: 'text-delta', id: 'text-1', delta: 'partial' });
          throw new HarnessEffectError({
            message: 'Internal error during token generation',
            isRetryable: true,
          });
        }
        emit({ type: 'text-start', id: 'text-2' });
        emit({ type: 'text-delta', id: 'text-2', delta: 'recovered' });
        emit({ type: 'text-end', id: 'text-2' });
        return 'ok';
      },
    });
    expect(calls).toBe(2);
    expect(output).toEqual({ type: 'result', value: 'ok' });
    const parts = (await readStream({ world, runId })).map(
      record => record.part,
    );
    expect(parts.some(part => part.type === 'reset-step')).toBe(true);
    expect(parts.some(part => part.type === 'error')).toBe(false);
  });

  test('does not retry permanent HarnessEffectError and emits one error stream part', async () => {
    const { effect, world, runId } = await setup();
    let calls = 0;
    const output = await effect({
      key: 'permanent-error',
      ...effectOptions,
      replay: 'safe',
      fn: async () => {
        calls++;
        throw new HarnessEffectError({
          message: 'HTTP 401 unauthorized',
          isRetryable: false,
        });
      },
    });
    expect(calls).toBe(1);
    expect(output).toEqual({
      type: 'error',
      error: { message: 'HTTP 401 unauthorized' },
    });
    const parts = (await readStream({ world, runId })).map(
      record => record.part,
    );
    expect(parts).toEqual([
      { type: 'error', error: { message: 'HTTP 401 unauthorized' } },
    ]);
  });

  test('records the message of a thrown HarnessEffectError unchanged', async () => {
    const { effect } = await setup();
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async () => {
          throw new HarnessEffectError({ message: 'command failed' });
        },
      }),
    ).toEqual({ type: 'error', error: { message: 'command failed' } });
  });

  test('records a thrown HarnessCancellationError as an interruption', async () => {
    const { effect, log } = await setup();
    expect(
      await effect({
        key: 'promise',
        ...effectOptions,
        fn: async () => {
          throw new HarnessCancellationError();
        },
      }),
    ).toEqual({ type: 'interrupted', retryable: true });
    expect(
      await effect({
        key: 'iterator',
        ...effectOptions,
        replay: 'never',
        fn: async function* () {
          yield 'partial';
          throw new HarnessCancellationError();
        },
      }),
    ).toEqual({ type: 'interrupted', retryable: false, partial: 'partial' });
    expect(log.getEffect({ key: 'promise' })?.end?.data.output).toEqual({
      type: 'interrupted',
      retryable: true,
    });
  });

  test('keeps undefined results, ignores generator returns, and allows zero yields', async () => {
    const { effect, world, runId } = await setup();
    expect(
      await effect({
        key: 'promise',
        ...effectOptions,
        fn: async () => undefined,
      }),
    ).toEqual({
      type: 'result',
      value: undefined,
    });
    expect(
      await effect({
        key: 'empty',
        ...effectOptions,
        fn: async function* () {
          yield* [];
          return 'ignored';
        },
      }),
    ).toEqual({ type: 'result', value: undefined });
    expect(
      await effect({
        key: 'yield',
        ...effectOptions,
        fn: async function* () {
          yield;
          return 'ignored';
        },
      }),
    ).toEqual({ type: 'result', value: undefined });
    expect(
      await readLogEvents({ world, runId, types: ['effect-progress'] }),
    ).toHaveLength(1);
  });

  test('persists yielded snapshots and uses the last snapshot as the result', async () => {
    const { effect, world, runId } = await setup();
    const value = { count: 1 };
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async function* () {
          yield value;
          value.count = 2;
          yield value;
          value.count = 3;
          return { count: 4 };
        },
      }),
    ).toEqual({ type: 'result', value: { count: 2 } });
    expect(
      (await readLogEvents({ world, runId, types: ['effect-progress'] })).map(
        event => event.data,
      ),
    ).toEqual([
      { startId: expect.any(String), partial: { count: 1 } },
      { startId: expect.any(String), partial: { count: 2 } },
    ]);
  });

  test.each([false, true])(
    'waits for committed progress before advancing the iterator, cancellation: %s',
    async cancel => {
      const { effect, log, abortController, world, runId } = await setup();
      const writing = new DelayedPromise<void>();
      const release = new DelayedPromise<void>();
      const resumed = vi.fn();
      const append = log.append.bind(log);
      vi.spyOn(log, 'append').mockImplementation(async event => {
        if (event.type === 'effect-progress') {
          writing.resolve();
          await release.promise;
        }
        return append(event);
      });
      const running = effect({
        key: 'key',
        ...effectOptions,
        fn: async function* () {
          yield 'partial';
          resumed();
        },
      });
      await writing.promise;
      expect(resumed).not.toHaveBeenCalled();
      expect(
        await readLogEvents({ world, runId, types: ['effect-progress'] }),
      ).toEqual([]);
      if (cancel) abortController.abort();
      release.resolve();
      expect(await running).toEqual(
        cancel
          ? { type: 'interrupted', retryable: true, partial: 'partial' }
          : { type: 'result', value: 'partial' },
      );
      expect(resumed).toHaveBeenCalledTimes(cancel ? 0 : 1);
    },
  );

  test('round-trips extended serializable values in inputs, progress, and outputs', async () => {
    const { effect, world, runId } = await setup();
    const value = {
      undefined,
      bigint: 42n,
      date: new Date('2026-01-01T00:00:00.000Z'),
      bytes: new Uint8Array([1, 2]),
      map: new Map([['set', new Set(['item'])]]),
    };
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        input: value,
        fn: async function* () {
          yield value;
        },
      }),
    ).toEqual({ type: 'result', value });
    const records = await readLogEvents({ world, runId });
    expect(records[0]).toEqual({
      ...startEvent(),
      id: expect.any(String),
      data: { ...startEvent().data, input: value },
    });
    expect(records[1]).toEqual({
      type: 'effect-progress',
      id: expect.any(String),
      data: { startId: records[0].id, partial: value },
    });
    const replay = await effect({
      key: 'key',
      ...effectOptions,
      fn: async () => null,
    });
    expect(replay).toEqual({ type: 'result', value });
    expect(await readLogEvents({ world, runId })).toEqual(records);
  });

  test('caps persisted effect-progress records while still returning the latest yielded value', async () => {
    const { effect, world, runId } = await setup();
    const result = await effect({
      key: 'many-progress',
      ...effectOptions,
      fn: async function* () {
        for (let i = 0; i < 100; i += 1) {
          yield { step: i };
        }
      },
    });
    expect(result).toEqual({ type: 'result', value: { step: 99 } });
    const records = await readLogEvents({ world, runId });
    const progressRecords = records.filter(
      record => record.type === 'effect-progress',
    );
    expect(progressRecords).toHaveLength(64);
  });

  test.each(['safe', 'never'] as const)(
    'does not consume an attempt when already aborted: %s',
    async replay => {
      const { effect, log, abortController, world, runId } = await setup();
      abortController.abort();
      const fn = vi.fn(async () => 'value');
      expect(
        await effect({ key: 'key', ...effectOptions, replay, fn }),
      ).toEqual({
        type: 'interrupted',
        retryable: replay === 'safe',
      });
      expect(fn).not.toHaveBeenCalled();
      expect(await readLogEvents({ world, runId })).toEqual([]);
      expect(
        await createTestEffectFunction({
          log,
          stopAbortSignal: createAbortController().signal,
        })({ key: 'key', ...effectOptions, replay, fn }),
      ).toEqual({ type: 'result', value: 'value' });
    },
  );

  test('records interruption without invoking work if cancelled during the start append', async () => {
    const { log, effect, abortController, world, runId } = await setup();
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(async event => {
      const result = await append(event);
      if (event.type === 'effect-start') abortController.abort();
      return result;
    });
    const fn = vi.fn(async () => 'unexpected');
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'interrupted',
      retryable: true,
    });
    expect(fn).not.toHaveBeenCalled();
    expect(
      (await readLogEvents({ world, runId })).map(event => event.type),
    ).toEqual(['effect-start', 'effect-end']);
  });

  test('waits for callback work to settle after cancellation', async () => {
    const { effect, abortController, world, runId } = await setup();
    const entered = new DelayedPromise<void>();
    const pending = new DelayedPromise<string>();
    const running = effect({
      key: 'key',
      ...effectOptions,
      fn: () => {
        entered.resolve();
        return pending.promise;
      },
    });
    let settled = false;
    void running.then(() => {
      settled = true;
    });
    await entered.promise;
    abortController.abort();
    expect(
      await readLogEvents({ world, runId, types: ['effect-end'] }),
    ).toEqual([]);
    expect(settled).toBe(false);
    pending.resolve('too late');
    expect(await running).toEqual({ type: 'interrupted', retryable: true });
  });

  test.each(['safe', 'never'] as const)(
    'interrupts with the last committed partial and cleans up iteration: %s',
    async replay => {
      const { effect, log, abortController, world, runId } = await setup();
      const cleanup = vi.fn();
      const output = await effect({
        key: 'key',
        ...effectOptions,
        replay,
        fn: async function* () {
          try {
            yield 'committed';
            abortController.abort();
            yield 'too late';
          } finally {
            cleanup();
          }
        },
      });
      expect(output).toEqual({
        type: 'interrupted',
        retryable: replay === 'safe',
        partial: 'committed',
      });
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(
        await readLogEvents({ world, runId, types: ['effect-progress'] }),
      ).toHaveLength(1);
      const retry = vi.fn(async () => 'retry');
      expect(
        await createTestEffectFunction({
          log,
          stopAbortSignal: createAbortController().signal,
        })({ key: 'key', ...effectOptions, replay, fn: retry }),
      ).toEqual(
        replay === 'safe' ? { type: 'result', value: 'retry' } : output,
      );
      expect(retry).toHaveBeenCalledTimes(replay === 'safe' ? 1 : 0);
    },
  );

  test.each([true, false])(
    'distinguishes yielded undefined from absent progress: %s',
    async hasProgress => {
      const { effect, abortController } = await setup();
      expect(
        await effect({
          key: 'key',
          ...effectOptions,
          fn: async function* () {
            if (hasProgress) yield;
            abortController.abort();
          },
        }),
      ).toStrictEqual(
        hasProgress
          ? { type: 'interrupted', retryable: true, partial: undefined }
          : { type: 'interrupted', retryable: true },
      );
    },
  );

  test('does not classify an AbortError as interruption without an aborted signal', async () => {
    const { effect } = await setup();
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async () => {
          throw new DOMException('failed', 'AbortError');
        },
      }),
    ).toEqual({ type: 'error', error: { message: 'AbortError: failed' } });
  });

  test.each(['safe', 'never'] as const)(
    'records interruption before propagating a drive-rebuild error: %s',
    async replay => {
      const { effect, log, world, runId } = await setup();
      const error = new HarnessInvalidDriveStateError({ message: 'rebuild' });
      await expect(
        effect({
          key: 'key',
          ...effectOptions,
          replay,
          fn: async function* () {
            yield 'partial';
            throw error;
          },
        }),
      ).rejects.toBe(error);
      expect(
        await readLogEvents({ world, runId, types: ['effect-end'] }),
      ).toEqual([
        {
          type: 'effect-end',
          id: expect.any(String),
          data: {
            startId: expect.any(String),
            output: {
              type: 'interrupted',
              retryable: replay === 'safe',
              partial: 'partial',
            },
          },
        },
      ]);
      const retry = vi.fn(async () => 'retry');
      const replayed = await createTestEffectFunction({
        log,
        stopAbortSignal: createAbortController().signal,
      })({ key: 'key', ...effectOptions, replay, fn: retry });
      expect(replayed).toEqual(
        replay === 'safe'
          ? { type: 'result', value: 'retry' }
          : { type: 'interrupted', retryable: false, partial: 'partial' },
      );
      expect(retry).toHaveBeenCalledTimes(replay === 'safe' ? 1 : 0);
    },
  );

  test.each(['safe', 'never'] as const)(
    'requires engine recovery for an unfinished attempt: %s',
    async replay => {
      const { effect, log, world, runId } = await setup();
      const start = startEvent({ replay });
      await log.append(start);
      const fn = vi.fn(async () => 'unexpected');
      await expect(
        effect({ key: 'key', ...effectOptions, replay, fn }),
      ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);
      expect(fn).not.toHaveBeenCalled();
      expect(await readLogEvents({ world, runId })).toEqual([start]);
    },
  );

  test('increments retry attempts and retains previously delivered submission IDs', async () => {
    const { effect, log, world, runId } = await setup();
    await log.append(startEvent({ deliveredSubmissionIds: ['submission'] }));
    await log.append({
      type: 'effect-end',
      id: 'interruption',
      data: {
        startId: 'start',
        output: { type: 'interrupted', retryable: true },
      },
    });
    expect(
      await effect({ key: 'key', ...effectOptions, fn: async () => 'retried' }),
    ).toEqual({
      type: 'result',
      value: 'retried',
    });
    const starts = await readLogEvents({
      world,
      runId,
      types: ['effect-start'],
    });
    expect(starts[1]).toEqual({
      type: 'effect-start',
      id: expect.any(String),
      data: {
        ...effectOptions,
        key: 'key',
        attempt: 2,
        deliveredSubmissionIds: ['submission'],
      },
    });
  });

  test('refuses overlapping calls for a key while allowing other keys to progress', async () => {
    const { effect } = await setup();
    const entered = new DelayedPromise<void>();
    const pending = new DelayedPromise<string>();
    const first = effect({
      key: 'key',
      ...effectOptions,
      fn: () => {
        entered.resolve();
        return pending.promise;
      },
    });
    await entered.promise;
    const duplicate = vi.fn(async () => 'unexpected');
    await expect(
      effect({ key: 'key', ...effectOptions, fn: duplicate }),
    ).rejects.toBeInstanceOf(HarnessAdapterContractError);
    expect(
      await effect({ key: 'other', ...effectOptions, fn: async () => 'other' }),
    ).toEqual({
      type: 'result',
      value: 'other',
    });
    pending.resolve('first');
    expect(await first).toEqual({ type: 'result', value: 'first' });
    expect(duplicate).not.toHaveBeenCalled();
  });

  test('only executes the first committed start across competing factories', async () => {
    const { world, runId, log } = await setup();
    const secondLog = createLog({ encryption, world, runId });
    const startsReady = new DelayedPromise<void>();
    const entered = new DelayedPromise<void>();
    const contended = new DelayedPromise<void>();
    const pending = new DelayedPromise<string>();
    let arrivals = 0;
    for (const current of [log, secondLog]) {
      const append = current.append.bind(current);
      vi.spyOn(current, 'append').mockImplementation(async event => {
        if (event.type === 'effect-start') {
          if (++arrivals === 2) startsReady.resolve();
          await startsReady.promise;
        }
        return append(event);
      });
    }
    const fn = vi.fn(() => {
      entered.resolve();
      return pending.promise;
    });
    const calls = [log, secondLog].map(current =>
      createTestEffectFunction({
        log: current,
        stopAbortSignal: createAbortController().signal,
      })({ key: 'key', ...effectOptions, fn }).catch(error => {
        contended.resolve();
        throw error;
      }),
    );
    const results = Promise.allSettled(calls);
    await entered.promise;
    await contended.promise;
    pending.resolve('winner');
    const settled = await results;
    expect(fn).toHaveBeenCalledTimes(1);
    expect(settled.filter(result => result.status === 'fulfilled')).toEqual([
      { status: 'fulfilled', value: { type: 'result', value: 'winner' } },
    ]);
    expect(settled.filter(result => result.status === 'rejected')).toEqual([
      { status: 'rejected', reason: expect.any(HarnessInvalidDriveStateError) },
    ]);
    expect(
      await readLogEvents({ world, runId, types: ['effect-start'] }),
    ).toHaveLength(2);
  });

  test.each<HarnessV2EffectOutput>([
    { type: 'result', value: 'other result' },
    { type: 'interrupted', retryable: true, partial: 'other partial' },
    { type: 'interrupted', retryable: false },
  ])(
    'keeps an end that commits ahead of the local end: $type',
    async output => {
      const { effect, log, world, runId } = await setup();
      const append = log.append.bind(log);
      vi.spyOn(log, 'append').mockImplementation(async event => {
        if (event.type === 'effect-end') {
          await append({
            ...event,
            id: 'competing-end',
            data: { ...event.data, output },
          });
        }
        return append(event);
      });
      expect(
        await effect({ key: 'key', ...effectOptions, fn: async () => 'local' }),
      ).toEqual(output);
      expect(
        await readLogEvents({ world, runId, types: ['effect-end'] }),
      ).toHaveLength(2);
    },
  );

  test('ignores losing starts, invalid retry numbers, and late events from earlier attempts', async () => {
    const { effect, log, world, runId } = await setup();
    const events: HarnessAgentLogEvent[] = [
      startEvent(),
      startEvent({ id: 'losing-start' }),
      {
        type: 'effect-end',
        id: 'losing-end',
        data: {
          startId: 'losing-start',
          output: { type: 'result', value: 'loser' },
        },
      },
      {
        type: 'effect-end',
        id: 'interruption',
        data: {
          startId: 'start',
          output: { type: 'interrupted', retryable: true },
        },
      },
      startEvent({ id: 'invalid-retry', attempt: 3 }),
      startEvent({ id: 'retry', attempt: 2 }),
      {
        type: 'effect-progress',
        id: 'late-progress',
        data: { startId: 'start', partial: 'late' },
      },
      {
        type: 'effect-end',
        id: 'late-end',
        data: { startId: 'start', output: { type: 'result', value: 'late' } },
      },
      {
        type: 'effect-end',
        id: 'retry-end',
        data: { startId: 'retry', output: { type: 'result', value: 'winner' } },
      },
    ];
    for (const event of events) await log.append(event);
    const fn = vi.fn(async () => 'unexpected');
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'winner',
    });
    expect(fn).not.toHaveBeenCalled();
    expect(await readLogEvents({ world, runId })).toEqual(events);
  });

  test('replays an outcome recorded while the start append was being acknowledged', async () => {
    const { log, effect, world, runId } = await setup();
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(async event => {
      const result = await append(event);
      if (event.type === 'effect-start') {
        await append({
          type: 'effect-end',
          id: 'early-end',
          data: {
            startId: event.id,
            output: { type: 'result', value: 'recorded' },
          },
        });
      }
      return result;
    });
    const fn = vi.fn(async () => 'unexpected');
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'recorded',
    });
    expect(fn).not.toHaveBeenCalled();
    expect(await readLogEvents({ world, runId })).toHaveLength(2);
  });

  test('keeps a committed result ahead of a late recovery interruption', async () => {
    const { log, effect, world, runId } = await setup();
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        replay: 'never',
        fn: async () => 'first',
      }),
    ).toEqual({
      type: 'result',
      value: 'first',
    });
    const start = (
      await readLogEvents({ world, runId, types: ['effect-start'] })
    )[0];
    await log.append({
      type: 'effect-end',
      id: 'late-interruption',
      data: {
        startId: start.id,
        output: { type: 'interrupted', retryable: false },
      },
    });
    const fn = vi.fn(async () => 'unexpected');
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'first',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  test.each(['effect-start', 'effect-progress', 'effect-end'] as const)(
    'propagates append failure without recording it as callback failure: %s',
    async failedType => {
      const { effect, log, world, runId } = await setup();
      const failure = new Error('storage failed');
      const append = log.append.bind(log);
      vi.spyOn(log, 'append').mockImplementation(event =>
        event.type === failedType ? Promise.reject(failure) : append(event),
      );
      const entered = vi.fn();
      const resumed = vi.fn();
      const cleanup = vi.fn();
      await expect(
        effect({
          key: 'key',
          ...effectOptions,
          fn: async function* () {
            entered();
            try {
              yield 'partial';
              resumed();
            } finally {
              cleanup();
            }
          },
        }),
      ).rejects.toBe(failure);
      expect(entered).toHaveBeenCalledTimes(
        failedType === 'effect-start' ? 0 : 1,
      );
      expect(resumed).toHaveBeenCalledTimes(
        failedType === 'effect-end' ? 1 : 0,
      );
      expect(cleanup).toHaveBeenCalledTimes(
        failedType === 'effect-start' ? 0 : 1,
      );
      expect(
        await readLogEvents({ world, runId, types: ['effect-end'] }),
      ).toEqual([]);
      if (failedType !== 'effect-start') {
        const fn = vi.fn(async () => 'unexpected');
        await expect(
          effect({ key: 'key', ...effectOptions, fn }),
        ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);
        expect(fn).not.toHaveBeenCalled();
      }
    },
  );

  test('propagates start append failures before invoking the callback', async () => {
    const { effect, log, world, runId } = await setup();
    const failure = new Error('append failed');
    vi.spyOn(log, 'append').mockRejectedValueOnce(failure);
    const fn = vi.fn(async () => 'unexpected');
    await expect(effect({ key: 'key', ...effectOptions, fn })).rejects.toBe(
      failure,
    );
    expect(fn).not.toHaveBeenCalled();
    expect(await readLogEvents({ world, runId })).toEqual([]);
  });

  test('replays a committed result after append reports failure without rerunning work', async () => {
    const { log, effect, world, runId } = await setup();
    const failure = new Error('acknowledgement failed');
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(async event => {
      const result = await append(event);
      if (event.type === 'effect-end') throw failure;
      return result;
    });
    const fn = vi.fn(async () => 'committed');
    await expect(effect({ key: 'key', ...effectOptions, fn })).rejects.toBe(
      failure,
    );
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'committed',
    });
    const restored = createLog({ encryption, world, runId });
    await restored.refresh();
    expect(
      await createTestEffectFunction({
        log: restored,
        stopAbortSignal: createAbortController().signal,
      })({ key: 'key', ...effectOptions, fn }),
    ).toEqual({ type: 'result', value: 'committed' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test('records a callback error even if the thrown value cannot be stringified', async () => {
    const { effect } = await setup();
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async () => {
          throw circular;
        },
      }),
    ).toEqual({
      type: 'error',
      error: { message: 'Unknown effect error' },
    });
  });

  test.each(['input', 'progress', 'result'] as const)(
    'rejects nonserializable %s without manufacturing an error output',
    async location => {
      const { effect, world, runId } = await setup();
      // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- intentionally invalid value for a runtime validation test.
      const invalid = (() => {}) as unknown as SerializableValue;
      const fn = vi.fn(async () => invalid);
      const running =
        location === 'progress'
          ? effect({
              key: 'key',
              ...effectOptions,
              fn: async function* () {
                yield invalid;
              },
            })
          : effect({
              key: 'key',
              ...effectOptions,
              input: location === 'input' ? invalid : null,
              fn,
            });
      await expect(running).rejects.toBeInstanceOf(TypeError);
      expect(fn).toHaveBeenCalledTimes(location === 'result' ? 1 : 0);
      expect(
        await readLogEvents({ world, runId, types: ['effect-end'] }),
      ).toEqual([]);
    },
  );

  test('propagates interruption-write failure instead of the callback rebuild error', async () => {
    const { effect, log } = await setup();
    const failure = new Error('write failed');
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(event =>
      event.type === 'effect-end' ? Promise.reject(failure) : append(event),
    );
    await expect(
      effect({
        key: 'key',
        ...effectOptions,
        fn: async () => {
          throw new HarnessInvalidDriveStateError({ message: 'rebuild' });
        },
      }),
    ).rejects.toBe(failure);
  });

  test('does not replace an interruption with an iterator cleanup failure', async () => {
    const { effect, abortController } = await setup();
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async function* () {
          try {
            yield 'partial';
            abortController.abort();
            yield 'late';
          } finally {
            throw new Error('cleanup failed');
          }
        },
      }),
    ).toEqual({ type: 'interrupted', retryable: true, partial: 'partial' });
  });

  test('does not overwrite a committed result when cancellation arrives afterward', async () => {
    const { log, effect, abortController } = await setup();
    const append = log.append.bind(log);
    vi.spyOn(log, 'append').mockImplementation(async event => {
      const result = await append(event);
      if (event.type === 'effect-end') abortController.abort();
      return result;
    });
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async () => 'committed',
      }),
    ).toEqual({
      type: 'result',
      value: 'committed',
    });
  });

  test('observes cancellation when callback work completes before submitting the end', async () => {
    const { effect, abortController } = await setup();
    expect(
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async () => {
          abortController.abort();
          return 'uncommitted';
        },
      }),
    ).toEqual({ type: 'interrupted', retryable: true });
  });

  test('uses events the log recorded after earlier lookups', async () => {
    const { effect, log } = await setup();
    const fn = vi.fn(async () => 'unexpected');
    expect(
      await effect({ key: 'other', ...effectOptions, fn: async () => 'other' }),
    ).toEqual({ type: 'result', value: 'other' });
    await log.append(startEvent());
    await log.append({
      type: 'effect-end',
      id: 'end',
      data: {
        startId: 'start',
        output: { type: 'interrupted', retryable: true },
      },
    });
    await log.append(startEvent({ id: 'retry', attempt: 2 }));
    await log.append({
      type: 'effect-end',
      id: 'retry-end',
      data: { startId: 'retry', output: { type: 'result', value: 'recorded' } },
    });
    expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
      type: 'result',
      value: 'recorded',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  test('records the interruption of every in-flight attempt after a stop', async () => {
    const { effect, abortController, world, runId } = await setup();
    const firstEntered = new DelayedPromise<void>();
    const secondEntered = new DelayedPromise<void>();
    const releaseFirst = new DelayedPromise<void>();
    const releaseSecond = new DelayedPromise<void>();
    const first = effect({
      key: 'first',
      ...effectOptions,
      fn: async function* () {
        yield 'first partial';
        firstEntered.resolve();
        await releaseFirst.promise;
      },
    });
    const second = effect({
      key: 'second',
      ...effectOptions,
      fn: async function* () {
        yield 'second partial';
        secondEntered.resolve();
        await releaseSecond.promise;
      },
    });
    await Promise.all([firstEntered.promise, secondEntered.promise]);
    abortController.abort();
    releaseFirst.resolve();
    expect(await first).toEqual({
      type: 'interrupted',
      retryable: true,
      partial: 'first partial',
    });
    releaseSecond.resolve();
    expect(await second).toEqual({
      type: 'interrupted',
      retryable: true,
      partial: 'second partial',
    });
    expect(
      await readLogEvents({ world, runId, types: ['effect-end'] }),
    ).toHaveLength(2);
  });

  test('rejects without writing or running the callback when a lookup fails', async () => {
    const { effect, log, world, runId } = await setup();
    const failure = new Error('lookup failed');
    vi.spyOn(log, 'getEffect').mockImplementation(() => {
      throw failure;
    });
    const fn = vi.fn(async () => 'unexpected');
    await expect(effect({ key: 'key', ...effectOptions, fn })).rejects.toBe(
      failure,
    );
    expect(fn).not.toHaveBeenCalled();
    expect(await readLogEvents({ world, runId })).toEqual([]);
  });

  test.each([1, 2])(
    'reconciles a lost write acknowledgement at write %s without rerunning the callback',
    async failedWrite => {
      const { effect, world } = await setup();
      const create = world.events.create.bind(world.events);
      let writes = 0;
      vi.spyOn(world.events, 'create').mockImplementation(async (...args) => {
        const result = await create(...args);
        if (++writes === failedWrite) throw new Error('lost acknowledgement');
        return result;
      });
      const fn = vi.fn(async () => 'value');
      expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
        type: 'result',
        value: 'value',
      });
      expect(fn).toHaveBeenCalledTimes(1);
    },
  );

  describe('stream emission', () => {
    const part = (delta: string) => ({
      type: 'text-delta' as const,
      id: 'text',
      delta,
    });

    test('tags callback parts with the attempt start ID', async () => {
      const { effect, world, runId } = await setup();
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async ({ emit }) => {
          emit(part('a'));
          emit(part('b'));
          return 'done';
        },
      });
      const [start] = await readLogEvents({
        world,
        runId,
        types: ['effect-start'],
      });
      expect(await readStream({ world, runId })).toEqual([
        { part: part('a'), startId: start.id },
        { part: part('b'), startId: start.id },
      ]);
    });

    test('drops parts emitted after the callback settled', async () => {
      const { effect, world, runId } = await setup();
      let lateEmit: HarnessV2EffectContext['emit'] | undefined;
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async ({ emit }) => {
          lateEmit = emit;
          return 'done';
        },
      });
      lateEmit?.(part('late'));
      expect(await readStream({ world, runId })).toEqual([]);
    });

    test('commits the effect end only after emitted parts were written', async () => {
      const { effect, world, runId } = await setup();
      const write = world.streams.write.bind(world.streams);
      const pending = new DelayedPromise<void>();
      const streamName = createSession({ runId }).getStreamName();
      const writeSpy = vi
        .spyOn(world.streams, 'write')
        .mockImplementation(async (...args) => {
          if (args[1] === streamName) await pending.promise;
          return write(...args);
        });
      const running = effect({
        key: 'key',
        ...effectOptions,
        fn: async ({ emit }) => {
          emit(part('a'));
          return 'done';
        },
      });
      await vi.waitFor(() =>
        expect(writeSpy).toHaveBeenCalledWith(
          runId,
          streamName,
          expect.any(String),
        ),
      );
      expect(
        await readLogEvents({ world, runId, types: ['effect-end'] }),
      ).toEqual([]);
      pending.resolve();
      expect(await running).toEqual({ type: 'result', value: 'done' });
      expect(await readStream({ world, runId })).toHaveLength(1);
    });

    test('does not emit when replaying a committed output', async () => {
      const { effect, world, runId } = await setup();
      await effect({
        key: 'key',
        ...effectOptions,
        fn: async ({ emit }) => {
          emit(part('a'));
          return 'done';
        },
      });
      const replayed = vi.fn(async ({ emit }: HarnessV2EffectContext) => {
        emit(part('again'));
        return 'again';
      });
      expect(
        await createTestEffectFunction({
          log: await createRefreshedLog({ world, runId }),
          stopAbortSignal: createAbortController().signal,
          world,
          runId,
        })({ key: 'key', ...effectOptions, fn: replayed }),
      ).toEqual({ type: 'result', value: 'done' });
      expect(replayed).not.toHaveBeenCalled();
      expect(await readStream({ world, runId })).toEqual([
        { part: part('a'), startId: expect.any(String) },
      ]);
    });

    test('tags a retried attempt with its own start ID', async () => {
      const { effect, world, runId, abortController } = await setup();
      expect(
        await effect({
          key: 'key',
          ...effectOptions,
          fn: async ({ emit }) => {
            emit(part('cut off'));
            await new Promise(resolve => setTimeout(resolve, 0));
            abortController.abort();
            return 'too late';
          },
        }),
      ).toEqual({ type: 'interrupted', retryable: true });
      expect(
        await createTestEffectFunction({
          log: await createRefreshedLog({ world, runId }),
          stopAbortSignal: createAbortController().signal,
          world,
          runId,
        })({
          key: 'key',
          ...effectOptions,
          fn: async ({ emit }) => {
            emit(part('retried'));
            return 'done';
          },
        }),
      ).toEqual({ type: 'result', value: 'done' });
      const starts = await readLogEvents({
        world,
        runId,
        types: ['effect-start'],
      });
      expect(starts).toHaveLength(2);
      expect(await readStream({ world, runId })).toEqual([
        { part: part('cut off'), startId: starts[0].id },
        { part: part('retried'), startId: starts[1].id },
      ]);
    });
  });

  describe('yield', () => {
    test('refuses a new attempt without recording anything once the yield signal fired', async () => {
      const yieldController = createAbortController();
      const { effect, world, runId } = await setup({
        yieldAbortSignal: yieldController.signal,
      });
      yieldController.abort();
      const fn = vi.fn(async () => 'value');
      expect(await effect({ key: 'key', ...effectOptions, fn })).toEqual({
        type: 'interrupted',
        retryable: true,
      });
      expect(fn).not.toHaveBeenCalled();
      expect(await readLogEvents({ world, runId })).toEqual([]);
    });

    test('still replays a recorded output once the yield signal fired', async () => {
      const yieldController = createAbortController();
      const { effect, log } = await setup({
        yieldAbortSignal: yieldController.signal,
      });
      await log.append(startEvent());
      await log.append({
        type: 'effect-end',
        id: 'end',
        data: { startId: 'start', output: { type: 'result', value: 'done' } },
      });
      yieldController.abort();
      expect(
        await effect({ key: 'key', ...effectOptions, fn: async () => 'new' }),
      ).toEqual({ type: 'result', value: 'done' });
    });
  });

  describe('turn start', () => {
    const message = { role: 'user' as const, content: 'hello' };

    async function appendSubmission(options: {
      log: HarnessAgentLog;
      id: string;
      type: 'prompt' | 'steer';
    }): Promise<void> {
      await options.log.append({
        type: 'submission',
        id: options.id,
        data:
          options.type === 'prompt'
            ? {
                type: 'prompt',
                message,
                settings: { skills: [], activeTools: [] },
              }
            : { type: 'steer', message },
      });
    }

    test('starts the turn of a delivered prompt before the effect start', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await effect({
        key: 'key',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'done',
      });
      const events = await readLogEvents({
        world,
        runId,
        types: ['turn-start', 'effect-start'],
      });
      expect(events.map(event => event.type)).toEqual([
        'turn-start',
        'effect-start',
      ]);
      expect(events[0]).toMatchObject({
        type: 'turn-start',
        data: { submissionIds: ['prompt-1'] },
      });
      const turnId =
        events[0].type === 'turn-start' ? events[0].data.turnId : undefined;
      expect(turnId).toEqual(expect.any(String));
      expect(turnId).not.toBe('prompt-1');
      expect(events[0].id).toBe(`turn-start:${turnId}`);
      expect(await readStream({ world, runId })).toEqual([
        {
          part: { type: 'start-turn', submissionIds: ['prompt-1'] },
          key: `turn-start:${turnId}`,
        },
        {
          part: {
            type: 'prompt-message',
            id: 'prompt-1',
            message: { role: 'user', content: 'hello' },
          },
          key: 'prompt-message:prompt-1',
        },
      ]);
    });

    test('does not start a turn again for a retry or a second delivery', async () => {
      const { effect, log, world, runId, abortController } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      expect(
        await effect({
          key: 'key',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-1'],
          fn: async () => {
            abortController.abort();
            return 'too late';
          },
        }),
      ).toEqual({ type: 'interrupted', retryable: true });
      const retryLog = createLog({ encryption, world, runId });
      await retryLog.refresh();
      const retry = createTestEffectFunction({
        log: retryLog,
        stopAbortSignal: createAbortController().signal,
        world,
        runId,
      });
      await retry({ key: 'key', ...effectOptions, fn: async () => 'done' });
      await retry({
        key: 'other',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'done',
      });
      expect(
        await readLogEvents({ world, runId, types: ['turn-start'] }),
      ).toHaveLength(1);
      expect(
        (await readStream({ world, runId })).filter(
          record => 'part' in record && record.part.type === 'start-turn',
        ),
      ).toHaveLength(1);
    });

    test('does not start a turn for an unknown submission or a mid-turn steer, and emits steering-message mid-turn', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await effect({
        key: 'model:0',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'step-0',
      });
      await appendSubmission({ log, id: 'steer-1', type: 'steer' });
      await effect({
        key: 'model:1',
        ...effectOptions,
        deliveredSubmissionIds: ['steer-1', 'unknown'],
        fn: async () => 'step-1',
      });
      expect(
        await readLogEvents({ world, runId, types: ['turn-start'] }),
      ).toHaveLength(1);
      expect(await readStream({ world, runId })).toContainEqual({
        part: {
          type: 'steering-message',
          id: 'steer-1',
          message: { role: 'user', content: 'hello' },
        },
        key: 'steering-message:steer-1',
      });
    });

    test('starts a turn for an undelivered steer when no turn is open', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'steer-1', type: 'steer' });
      await effect({
        key: 'key',
        ...effectOptions,
        deliveredSubmissionIds: ['steer-1', 'unknown'],
        fn: async () => 'done',
      });
      const turnStarts = await readLogEvents({
        world,
        runId,
        types: ['turn-start'],
      });
      expect(turnStarts).toHaveLength(1);
      expect(turnStarts[0]).toMatchObject({
        type: 'turn-start',
        data: { submissionIds: ['steer-1'] },
      });
      expect(log.getCurrentTurn()?.submissions.map(s => s.id)).toEqual([
        'steer-1',
      ]);
    });

    test('starts a single turn for several waiting prompts delivered together in log order', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await appendSubmission({ log, id: 'prompt-2', type: 'prompt' });

      expect(
        await effect({
          key: 'key',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-2', 'prompt-1'],
          fn: async () => 'done',
        }),
      ).toEqual({ type: 'result', value: 'done' });

      const turnStarts = await readLogEvents({
        world,
        runId,
        types: ['turn-start'],
      });
      expect(turnStarts).toHaveLength(1);
      expect(turnStarts[0]).toMatchObject({
        type: 'turn-start',
        data: { submissionIds: ['prompt-1', 'prompt-2'] },
      });
      const turnId =
        turnStarts[0].type === 'turn-start'
          ? turnStarts[0].data.turnId
          : undefined;
      expect(log.getCurrentTurn()?.submissions.map(s => s.id)).toEqual([
        'prompt-1',
        'prompt-2',
      ]);
      expect(await readStream({ world, runId })).toEqual([
        {
          part: {
            type: 'start-turn',
            submissionIds: ['prompt-1', 'prompt-2'],
          },
          key: `turn-start:${turnId}`,
        },
        {
          part: {
            type: 'prompt-message',
            id: 'prompt-1',
            message: { role: 'user', content: 'hello' },
          },
          key: 'prompt-message:prompt-1',
        },
        {
          part: {
            type: 'prompt-message',
            id: 'prompt-2',
            message: { role: 'user', content: 'hello' },
          },
          key: 'prompt-message:prompt-2',
        },
      ]);
    });

    test('rejects a prompt while the latest turn has not finished', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await effect({
        key: 'first',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'done',
      });
      await appendSubmission({ log, id: 'prompt-2', type: 'prompt' });
      const fn = vi.fn(async () => 'done');

      await expect(
        effect({
          key: 'second',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-2'],
          fn,
        }),
      ).rejects.toSatisfy(HarnessAdapterContractError.isInstance);
      expect(fn).not.toHaveBeenCalled();
      expect(
        (
          await readLogEvents({
            world,
            runId,
            types: ['turn-start', 'effect-start'],
          })
        ).map(event => event.type),
      ).toEqual(['turn-start', 'effect-start']);
    });

    test('starts the next turn once the latest turn finished', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await effect({
        key: 'first',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'done',
      });
      await appendSubmission({ log, id: 'prompt-2', type: 'prompt' });
      const firstTurnId = log.getCurrentTurn()!.start.data.turnId;
      await log.append({
        type: 'finish-turn',
        id: `finish-turn:${firstTurnId}`,
        data: {
          turnId: firstTurnId,
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: {
            inputTokens: {
              total: 1,
              noCache: 1,
              cacheRead: undefined,
              cacheWrite: undefined,
            },
            outputTokens: { total: 1, text: 1, reasoning: undefined },
          },
        },
      });

      await effect({
        key: 'second',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-2'],
        fn: async () => 'done',
      });

      const turnStarts = await readLogEvents({
        world,
        runId,
        types: ['turn-start'],
      });
      expect(
        turnStarts.map(event =>
          event.type === 'turn-start' ? event.data.submissionIds : undefined,
        ),
      ).toEqual([['prompt-1'], ['prompt-2']]);
    });

    test('lets only one of two concurrent effects start a turn', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await appendSubmission({ log, id: 'prompt-2', type: 'prompt' });

      const results = await Promise.allSettled([
        effect({
          key: 'first',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-1'],
          fn: async () => 'done',
        }),
        effect({
          key: 'second',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-2'],
          fn: async () => 'done',
        }),
      ]);

      expect(results.map(result => result.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(
        await readLogEvents({ world, runId, types: ['turn-start'] }),
      ).toHaveLength(1);
    });

    test('rejects with HarnessInvalidDriveStateError when a delivered prompt was already withdrawn', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await log.append({
        type: 'submission',
        id: 'withdraw-1',
        data: { type: 'withdraw', submissionId: 'prompt-1' },
      });
      const fn = vi.fn(async () => 'done');

      await expect(
        effect({
          key: 'model:0',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-1'],
          fn,
        }),
      ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);

      expect(fn).not.toHaveBeenCalled();
      expect(
        await readLogEvents({
          world,
          runId,
          types: ['turn-start', 'effect-start'],
        }),
      ).toEqual([]);
    });

    test('rejects with HarnessInvalidDriveStateError when a withdraw commits concurrently before turn-start', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      const otherLog = createLog({ world, runId, encryption });
      const append = log.append.bind(log);
      vi.spyOn(log, 'append').mockImplementation(async event => {
        if (event.type === 'turn-start') {
          await otherLog.append({
            type: 'submission',
            id: 'withdraw-1',
            data: { type: 'withdraw', submissionId: 'prompt-1' },
          });
        }
        return append(event);
      });
      const fn = vi.fn(async () => 'done');

      await expect(
        effect({
          key: 'model:0',
          ...effectOptions,
          deliveredSubmissionIds: ['prompt-1'],
          fn,
        }),
      ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);

      expect(fn).not.toHaveBeenCalled();
      expect(log.getCurrentTurn()).toBeUndefined();
      expect(
        await readLogEvents({ world, runId, types: ['effect-start'] }),
      ).toEqual([]);
    });

    test('rejects with HarnessInvalidDriveStateError when a withdraw commits concurrently before effect-start for a steer', async () => {
      const { effect, log, world, runId } = await setup();
      await appendSubmission({ log, id: 'prompt-1', type: 'prompt' });
      await effect({
        key: 'model:0',
        ...effectOptions,
        deliveredSubmissionIds: ['prompt-1'],
        fn: async () => 'turn-started',
      });
      await appendSubmission({ log, id: 'steer-1', type: 'steer' });
      const otherLog = createLog({ world, runId, encryption });
      const append = log.append.bind(log);
      vi.spyOn(log, 'append').mockImplementation(async event => {
        if (event.type === 'effect-start') {
          await otherLog.append({
            type: 'submission',
            id: 'withdraw-1',
            data: { type: 'withdraw', submissionId: 'steer-1' },
          });
        }
        return append(event);
      });
      const fn = vi.fn(async () => 'steered');

      await expect(
        effect({
          key: 'model:1',
          ...effectOptions,
          deliveredSubmissionIds: ['steer-1'],
          fn,
        }),
      ).rejects.toBeInstanceOf(HarnessInvalidDriveStateError);

      expect(fn).not.toHaveBeenCalled();
      expect(log.getEffect({ key: 'model:1' })).toBeUndefined();
    });
  });
});
