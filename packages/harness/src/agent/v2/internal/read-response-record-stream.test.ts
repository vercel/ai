import { DelayedPromise } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { World } from '@workflow/world';
import {
  createStorageEncryption,
  type HarnessAgentStorageEncryption,
} from './create-storage-encryption';
import { DefaultHarnessAgentSession } from '../harness-agent-session';
import { InMemoryWorld } from '../in-memory-world';
import {
  createStreamWriter,
  type HarnessAgentStreamPart,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import {
  createLocalDriveStreamTap,
  findLatestResponseStartTurnId,
  readResponseRecordStream,
} from './read-response-record-stream';

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const abortControllers = new Set<AbortController>();

afterEach(() => {
  for (const controller of abortControllers) controller.abort();
  abortControllers.clear();
});

const runId = 'record-session';
const session = new DefaultHarnessAgentSession({
  sessionId: 'session-1',
  sandboxId: 'sandbox-1',
  runId,
});

const finishReason = { unified: 'stop' as const, raw: 'stop' };

const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const finishPart: HarnessAgentStreamPart = {
  type: 'finish-turn',
  finishReason,
  totalUsage: usage,
};

/**
 * Writes records to the session's stream, one chunk per call.
 */
async function writeRecords(options: {
  encryption?: HarnessAgentStorageEncryption;
  world: InMemoryWorld;
  records: HarnessAgentStreamPartRecord[];
}): Promise<void> {
  const abortController = new AbortController();
  abortControllers.add(abortController);
  const writer = createStreamWriter({
    encryption: options.encryption ?? encryption,
    world: options.world,
    session,
    abortSignal: abortController.signal,
  });
  for (const { part, startId, key } of options.records) {
    if (startId != null) writer.emit({ part, startId, key });
    else if (key != null) writer.emit({ part, key });
    else writer.unsafeEmit(part);
  }
  await writer.flush();
}

/**
 * Reads a record stream to its end.
 */
async function readAll(
  stream: ReadableStream<HarnessAgentStreamPartRecord>,
): Promise<HarnessAgentStreamPartRecord[]> {
  const records: HarnessAgentStreamPartRecord[] = [];
  for await (const record of stream) records.push(record);
  return records;
}

describe('readResponseRecordStream', () => {
  test('decrypts fragmented and combined frames while resuming at a World chunk index', async () => {
    const world = new InMemoryWorld();
    const keyedWorld: World = world;
    keyedWorld.getEncryptionKeyForRun = async () => new Uint8Array(32).fill(7);
    const encryption = await createStorageEncryption({
      world,
      runId,
      deploymentId: 'test',
    });
    await writeRecords({
      world,
      encryption,
      records: [{ part: finishPart, key: 'finish-turn:previous' }],
    });
    await writeRecords({
      world,
      encryption,
      records: [{ part: { type: 'start-turn' }, key: 'turn-start:turn' }],
    });
    await writeRecords({
      world,
      encryption,
      records: [
        {
          part: { type: 'text-delta', id: 'text', delta: 'secret' },
          startId: 'attempt',
        },
        { part: finishPart, key: 'finish-turn:turn' },
      ],
    });
    const { data } = await world.streams.getChunks(
      runId,
      session.getStreamName(),
      { limit: 1000 },
    );
    const bytes = new TextEncoder().encode(
      data
        .slice(1)
        .map(chunk => new TextDecoder().decode(chunk.data))
        .join(''),
    );
    const get = vi.spyOn(world.streams, 'get').mockResolvedValue(
      new ReadableStream({
        start(controller) {
          for (let index = 0; index < bytes.length; index += 3)
            controller.enqueue(bytes.slice(index, index + 3));
          controller.close();
        },
      }),
    );
    expect(
      await readAll(
        readResponseRecordStream({
          world,
          session,
          encryption,
          startTurnId: 'turn',
          startIndex: 1,
          driveEnd: Promise.resolve('ran'),
        }),
      ),
    ).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
      {
        part: { type: 'text-delta', id: 'text', delta: 'secret' },
        startId: 'attempt',
      },
      { part: finishPart, key: 'finish-turn:turn' },
    ]);
    expect(get).toHaveBeenCalledWith(runId, session.getStreamName(), 1);
  });

  test('resumes an open World stream after a connection ends mid-frame', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      encryption,
      records: [{ part: { type: 'start-turn' }, key: 'turn-start:turn' }],
    });
    await writeRecords({
      world,
      encryption,
      records: [{ part: { type: 'session-idle' } }],
    });
    const { data } = await world.streams.getChunks(
      runId,
      session.getStreamName(),
      { limit: 2 },
    );
    const get = vi.spyOn(world.streams, 'get').mockResolvedValueOnce(
      new ReadableStream({
        start(controller) {
          controller.enqueue(data[0].data);
          controller.enqueue(data[1].data.slice(0, -1));
          controller.close();
        },
      }),
    );
    const records = await readAll(
      readResponseRecordStream({
        world,
        session,
        encryption,
        startIndex: 0,
        startTurnId: 'turn',
      }),
    );
    expect(records.map(record => record.part.type)).toEqual([
      'start-turn',
      'session-idle',
    ]);
    expect(get).toHaveBeenNthCalledWith(2, runId, session.getStreamName(), 1);
  });

  test('reconnects after a World body read fails', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      encryption,
      records: [{ part: { type: 'session-idle' } }],
    });
    vi.spyOn(world.streams, 'get').mockResolvedValueOnce(
      new ReadableStream({
        start(controller) {
          controller.error(new Error('connection expired'));
        },
      }),
    );
    const records = await readAll(
      readResponseRecordStream({ world, session, encryption, startIndex: 0 }),
    );
    expect(records.map(record => record.part.type)).toEqual(['session-idle']);
  });

  test('follows an idle World across repeated expiries and transient reconnect failures', async () => {
    vi.useFakeTimers();
    try {
      const world = new InMemoryWorld();
      await writeRecords({
        world,
        encryption,
        records: [{ part: { type: 'session-idle' } }],
      });
      const get = vi.spyOn(world.streams, 'get');
      for (let i = 0; i < 7; i++) {
        get.mockResolvedValueOnce(
          new ReadableStream({
            start(controller) {
              controller.close();
            },
          }),
        );
      }
      get.mockRejectedValueOnce(new Error('connection reset'));
      vi.spyOn(world.streams, 'getInfo')
        .mockResolvedValueOnce({ tailIndex: -1, done: false })
        .mockRejectedValueOnce(new Error('temporary outage'));
      const records = readAll(
        readResponseRecordStream({ world, session, encryption, startIndex: 0 }),
      );
      const result = expect(records).resolves.toMatchObject([
        { part: { type: 'session-idle' } },
      ]);
      await vi.runAllTimersAsync();
      await result;
      expect(get).toHaveBeenCalledTimes(9);
    } finally {
      vi.useRealTimers();
    }
  });

  test.each(['cancel', 'abort'])(
    'clears pending backoff on %s',
    async action => {
      vi.useFakeTimers();
      try {
        const world = new InMemoryWorld();
        const controller = new AbortController();
        const get = vi.spyOn(world.streams, 'get');
        if (action === 'cancel') {
          get.mockResolvedValueOnce(
            new ReadableStream({
              start(c) {
                c.close();
              },
            }),
          );
        } else {
          get.mockRejectedValueOnce(new Error('temporary outage'));
        }
        const stream = readResponseRecordStream({
          world,
          session,
          encryption,
          startIndex: 0,
          abortSignal: controller.signal,
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(vi.getTimerCount()).toBe(1);
        if (action === 'cancel') await stream.cancel();
        else controller.abort();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  test('rejects a truncated frame at the end of a stored stream', async () => {
    const world = new InMemoryWorld();
    await world.streams.write(runId, session.getStreamName(), 'incomplete');
    await world.streams.close(runId, session.getStreamName());
    await expect(
      readAll(
        readResponseRecordStream({
          world,
          session,
          encryption,
          startTurnId: 'turn',
          startIndex: 0,
        }),
      ),
    ).rejects.toThrow('truncated storage frame');
  });

  test('drops records before the turn start and closes once the drive ended and its output was read', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        { part: finishPart, key: 'finish-turn:previous' },
        { part: { type: 'retract', startIds: ['old'] } },
        { part: { type: 'start-turn' }, key: 'turn-start:turn' },
        { part: { type: 'text-delta', id: 't', delta: 'hi' }, startId: 'a' },
        { part: { type: 'yield' } },
      ],
    });

    const records = await readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startTurnId: 'turn',
        startIndex: 0,
        driveEnd: Promise.resolve('ran'),
      }),
    );

    expect(records).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
      { part: { type: 'text-delta', id: 't', delta: 'hi' }, startId: 'a' },
      { part: { type: 'yield' } },
    ]);
  });

  test('errors with the reason of a rejected drive', async () => {
    const world = new InMemoryWorld();
    const failure = new Error('drive failed');

    await expect(
      readAll(
        readResponseRecordStream({
          encryption,
          world,
          session,
          startTurnId: 'turn',
          startIndex: 0,
          driveEnd: Promise.reject(failure),
        }),
      ),
    ).rejects.toBe(failure);
  });

  test('follows the session across drives, dropping yields, until it settled', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        { part: { type: 'start-turn' }, key: 'turn-start:turn' },
        { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
        { part: { type: 'yield' } },
      ],
    });
    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startTurnId: 'turn',
        startIndex: 0,
      }),
    );

    await writeRecords({
      world,
      records: [
        { part: { type: 'retract', startIds: ['a'] } },
        { part: finishPart, key: 'finish-turn:turn' },
        { part: { type: 'session-idle' } },
        { part: { type: 'start-turn' }, key: 'turn-start:next' },
      ],
    });

    expect(await reading).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
      { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
      { part: { type: 'retract', startIds: ['a'] } },
      { part: finishPart, key: 'finish-turn:turn' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('drops settle parts that later history supersedes and closes at the one ending the history', async () => {
    const world = new InMemoryWorld();
    const request: HarnessAgentStreamPart = {
      type: 'tool-approval-request',
      approvalId: 'approval-1',
      toolCall: {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'weather',
        input: {},
      },
    };
    await writeRecords({
      world,
      records: [
        { part: { type: 'start-turn' }, key: 'turn-start:turn' },
        { part: request, key: 'tool-approval-request:call-1' },
        { part: { type: 'session-idle' } },
      ],
    });
    await writeRecords({
      world,
      records: [
        { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
        { part: finishPart, key: 'finish-turn:turn' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await readAll(
        readResponseRecordStream({
          encryption,
          world,
          session,
          startTurnId: 'turn',
          startIndex: 0,
        }),
      ),
    ).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
      { part: request, key: 'tool-approval-request:call-1' },
      { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
      { part: finishPart, key: 'finish-turn:turn' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('reads every record from the start index without a start turn', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [{ part: { type: 'session-idle' } }],
    });
    await writeRecords({
      world,
      records: [
        { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await readAll(
        readResponseRecordStream({
          encryption,
          world,
          session,
          startIndex: 1,
          driveEnd: Promise.resolve('ran'),
        }),
      ),
    ).toEqual([
      { part: { type: 'text-delta', id: 't', delta: 'a' }, startId: 'a' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('closes when the abort signal fires', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [{ part: { type: 'start-turn' }, key: 'turn-start:turn' }],
    });
    const abortController = new AbortController();
    const firstRecord = new DelayedPromise<void>();
    const stream = readResponseRecordStream({
      encryption,
      world,
      session,
      startTurnId: 'turn',
      startIndex: 0,
      abortSignal: abortController.signal,
    });

    const reading = (async () => {
      const records: HarnessAgentStreamPartRecord[] = [];
      for await (const record of stream) {
        records.push(record);
        firstRecord.resolve();
      }
      return records;
    })();
    await firstRecord.promise;
    abortController.abort();

    expect(await reading).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
    ]);
  });

  test('starts at the start-turn record whose submissionIds include startSubmissionId', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        { part: { type: 'text-delta', id: 'a', delta: 'first' }, startId: 'a' },
        {
          part: { type: 'start-turn', submissionIds: ['p2', 'p3'] },
          key: 'turn-start:t2',
        },
        {
          part: { type: 'text-delta', id: 'b', delta: 'merged' },
          startId: 'b',
        },
        { part: { type: 'session-idle' } },
      ],
    });

    const stream = readResponseRecordStream({
      encryption,
      world,
      session,
      startSubmissionId: 'p3',
      startIndex: 0,
      driveEnd: Promise.resolve('ran'),
    });

    expect(await readAll(stream)).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['p2', 'p3'] },
        key: 'turn-start:t2',
      },
      { part: { type: 'text-delta', id: 'b', delta: 'merged' }, startId: 'b' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('follows until settle when driveEnd resolves with skipped', async () => {
    const world = new InMemoryWorld();
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();
    const stream = readResponseRecordStream({
      encryption,
      world,
      session,
      startSubmissionId: 'p2',
      startIndex: 0,
      driveEnd: driveEnd.promise,
    });
    const reading = readAll(stream);

    driveEnd.resolve('skipped');
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p2'] },
          key: 'turn-start:t2',
        },
        { part: { type: 'text-delta', id: 'b', delta: 'later' }, startId: 'b' },
        { part: { type: 'yield' } },
      ],
    });
    await writeRecords({
      world,
      records: [{ part: { type: 'session-idle' } }],
    });

    expect(await reading).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['p2'] },
        key: 'turn-start:t2',
      },
      { part: { type: 'text-delta', id: 'b', delta: 'later' }, startId: 'b' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('reads synchronously from localTap without calling world.streams.getInfo or world.streams.get when drive runs', async () => {
    const world = new InMemoryWorld();
    const getInfoSpy = vi.spyOn(world.streams, 'getInfo');
    const getSpy = vi.spyOn(world.streams, 'get');
    const tap = createLocalDriveStreamTap();
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();

    tap.publish({
      record: {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
    });

    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startIndex: 0,
        startSubmissionId: 'p1',
        driveEnd: driveEnd.promise,
        localTap: tap,
      }),
    );

    tap.publish({
      record: {
        part: { type: 'text-delta', id: 'a', delta: 'hello' },
        startId: 'a',
      },
    });
    tap.publish({ record: { part: { type: 'session-idle' } } });
    tap.complete();
    driveEnd.resolve('ran');

    expect(await reading).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
      { part: { type: 'text-delta', id: 'a', delta: 'hello' }, startId: 'a' },
      { part: { type: 'session-idle' } },
    ]);
    expect(getInfoSpy).not.toHaveBeenCalled();
    expect(getSpy).not.toHaveBeenCalled();
  });

  test('falls back to the World stream when localTap drive resolves to skipped', async () => {
    const world = new InMemoryWorld();
    const tap = createLocalDriveStreamTap();
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();

    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startIndex: 0,
        startSubmissionId: 'p1',
        driveEnd: driveEnd.promise,
        localTap: tap,
      }),
    );

    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        {
          part: { type: 'text-delta', id: 'a', delta: 'remote' },
          startId: 'a',
        },
        { part: { type: 'session-idle' } },
      ],
    });
    tap.complete();
    driveEnd.resolve('skipped');

    expect(await reading).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
      { part: { type: 'text-delta', id: 'a', delta: 'remote' }, startId: 'a' },
      { part: { type: 'session-idle' } },
    ]);
  });

  test('retires the localTap replay buffer when abortSignal is already aborted before subscribing', async () => {
    const world = new InMemoryWorld();
    const tap = createLocalDriveStreamTap();
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();
    const abortController = new AbortController();
    abortController.abort();

    tap.publish({
      record: {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
    });

    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startIndex: 0,
        startSubmissionId: 'p1',
        abortSignal: abortController.signal,
        driveEnd: driveEnd.promise,
        localTap: tap,
      }),
    );

    expect(await reading).toEqual([]);

    tap.publish({
      record: {
        part: { type: 'text-delta', id: 'a', delta: 'background' },
        startId: 'a',
      },
    });

    expect(tap.subscribe({ listener: () => {} })).toBeUndefined();
    tap.complete();
    driveEnd.resolve('ran');
  });

  test('discardReplayBuffer does not disrupt an already-subscribed live listener', () => {
    const tap = createLocalDriveStreamTap();
    const received: HarnessAgentStreamPartRecord[] = [];
    const unsubscribe = tap.subscribe({
      listener: record => received.push(record),
    });

    expect(unsubscribe).toBeDefined();
    tap.discardReplayBuffer();
    tap.publish({
      record: {
        part: { type: 'text-delta', id: 'a', delta: 'still-live' },
        startId: 'a',
      },
    });

    expect(received).toEqual([
      {
        part: { type: 'text-delta', id: 'a', delta: 'still-live' },
        startId: 'a',
      },
    ]);
    unsubscribe?.();
    tap.complete();
  });

  test('falls back to the World stream when localTap exceeds maxReplayBufferRecords', async () => {
    const world = new InMemoryWorld();
    const tap = createLocalDriveStreamTap({ maxReplayBufferRecords: 2 });
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();
    const records: HarnessAgentStreamPartRecord[] = [
      {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
      { part: { type: 'text-delta', id: 'a', delta: 'one' }, startId: 'a' },
      { part: { type: 'text-delta', id: 'a', delta: 'two' }, startId: 'a' },
      { part: { type: 'session-idle' } },
    ];

    for (const record of records) {
      tap.publish({ record });
    }
    await writeRecords({ world, records });
    tap.complete();
    driveEnd.resolve('ran');

    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startIndex: 0,
        startSubmissionId: 'p1',
        driveEnd: driveEnd.promise,
        localTap: tap,
      }),
    );

    expect(await reading).toEqual(records);
  });

  test('falls back to the World stream when localTap exceeds maxReplayBufferBytes', async () => {
    const world = new InMemoryWorld();
    const tap = createLocalDriveStreamTap({ maxReplayBufferBytes: 32 });
    const driveEnd = new DelayedPromise<'ran' | 'skipped'>();
    const records: HarnessAgentStreamPartRecord[] = [
      {
        part: { type: 'start-turn', submissionIds: ['p1'] },
        key: 'turn-start:t1',
      },
      {
        part: { type: 'text-delta', id: 'a', delta: 'x'.repeat(64) },
        startId: 'a',
      },
      { part: { type: 'session-idle' } },
    ];

    for (const record of records) {
      tap.publish({ record, bytes: 20 });
    }
    await writeRecords({ world, records });
    tap.complete();
    driveEnd.resolve('ran');

    const reading = readAll(
      readResponseRecordStream({
        encryption,
        world,
        session,
        startIndex: 0,
        startSubmissionId: 'p1',
        driveEnd: driveEnd.promise,
        localTap: tap,
      }),
    );

    expect(await reading).toEqual(records);
  });
});

describe('findLatestResponseStartTurnId', () => {
  test('anchors a multi-turn API response at its first turn when no settle separated the turns', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        { part: finishPart, key: 'finish-turn:t1' },
        {
          part: { type: 'start-turn', submissionIds: ['p2'] },
          key: 'turn-start:t2',
        },
        { part: finishPart, key: 'finish-turn:t2' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await findLatestResponseStartTurnId({
        encryption,
        world,
        session,
        latestTurnId: 't2',
      }),
    ).toBe('t1');
  });

  test('starts a new API response after a settle record', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        { part: finishPart, key: 'finish-turn:t1' },
        { part: { type: 'session-idle' } },
        {
          part: { type: 'start-turn', submissionIds: ['p2'] },
          key: 'turn-start:t2',
        },
        { part: finishPart, key: 'finish-turn:t2' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await findLatestResponseStartTurnId({
        encryption,
        world,
        session,
        latestTurnId: 't2',
      }),
    ).toBe('t2');
  });

  test('keeps a tool-approval continuation and any follow-up turn anchored at the original turn', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        { part: { type: 'session-idle' } },
        {
          part: { type: 'text-delta', id: 'a', delta: 'resumed' },
          startId: 'a',
        },
        { part: finishPart, key: 'finish-turn:t1' },
        {
          part: { type: 'start-turn', submissionIds: ['p2'] },
          key: 'turn-start:t2',
        },
        { part: finishPart, key: 'finish-turn:t2' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await findLatestResponseStartTurnId({
        encryption,
        world,
        session,
        latestTurnId: 't2',
      }),
    ).toBe('t1');
  });

  test('falls back to latestTurnId when its start-turn has not been written after a settled response', async () => {
    const world = new InMemoryWorld();
    await writeRecords({
      world,
      records: [
        {
          part: { type: 'start-turn', submissionIds: ['p1'] },
          key: 'turn-start:t1',
        },
        { part: finishPart, key: 'finish-turn:t1' },
        { part: { type: 'session-idle' } },
      ],
    });

    expect(
      await findLatestResponseStartTurnId({
        encryption,
        world,
        session,
        latestTurnId: 't2',
      }),
    ).toBe('t2');
  });
});
