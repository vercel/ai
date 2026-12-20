import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import { DefaultHarnessAgentSession } from '../harness-agent-session';
import { InMemoryWorld } from '../in-memory-world';
import {
  createLog,
  decodeLogEvent,
  type HarnessAgentLogEvent,
} from './create-log';
import {
  createStreamWriter,
  decodeStreamRecords,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import {
  getDriveProcess,
  trackRunningDrive,
  type HarnessAgentDriveProcess,
} from './drive-process';
import {
  isSessionIdle,
  startDrive,
  type HarnessAgentDriveIdentity,
} from './start-drive';

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const abortControllers = new Set<AbortController>();

afterEach(() => {
  for (const controller of abortControllers) controller.abort();
  abortControllers.clear();
});

const runId = 'drive-session';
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

const prompt: HarnessAgentLogEvent = {
  type: 'submission',
  id: 'turn',
  data: {
    type: 'prompt',
    message: { role: 'user', content: 'hi' },
    settings: { skills: [], activeTools: [] },
  },
};

const turnStart: HarnessAgentLogEvent = {
  type: 'turn-start',
  id: 'turn-start:turn',
  data: { turnId: 'turn', submissionIds: ['turn'] },
};

/**
 * Returns an `effect-start` event.
 */
function effectStart(options: {
  id: string;
  key: string;
  replay: 'safe' | 'never';
}): HarnessAgentLogEvent {
  return {
    type: 'effect-start',
    id: options.id,
    data: {
      key: options.key,
      attempt: 1,
      name: options.key.startsWith('tool:') ? 'tool.bash' : 'model',
      replay: options.replay,
      input: null,
      deliveredSubmissionIds: [],
    },
  };
}

/**
 * Returns a drive identity without the properties that are not given.
 */
function driveIdentity(options: {
  driveId: string;
  deadline?: number;
  queueJobId?: string;
  process?: HarnessAgentDriveProcess;
}): HarnessAgentDriveIdentity {
  return {
    driveId: options.driveId,
    ...(options.deadline != null && { deadline: options.deadline }),
    ...(options.queueJobId != null && {
      queueJobId: options.queueJobId,
    }),
    ...(options.process != null && { process: options.process }),
  };
}

/**
 * Returns a `drive-start` event.
 */
function driveStart(
  options: Parameters<typeof driveIdentity>[0],
): HarnessAgentLogEvent {
  return {
    type: 'drive-start',
    id: `drive-start:${options.driveId}`,
    data: driveIdentity(options),
  };
}

/**
 * Returns a `drive-crash` event.
 */
function driveCrash(options: { driveId: string }): HarnessAgentLogEvent {
  return {
    type: 'drive-crash',
    id: `drive-crash:${options.driveId}`,
    data: { driveId: options.driveId, requestId: 'request' },
  };
}

async function setup(options: { events: HarnessAgentLogEvent[] }) {
  const world = new InMemoryWorld();
  await world.events.create(runId, {
    eventType: 'run_created',
    eventData: { deploymentId: 'test', workflowName: 'harness', input: [] },
  });
  const log = createLog({ encryption, world, runId });
  for (const event of options.events) await log.append(event);
  const abortController = new AbortController();
  abortControllers.add(abortController);
  const writer = createStreamWriter({
    encryption,
    world,
    session,
    abortSignal: abortController.signal,
  });
  return { world, log, writer };
}

/**
 * Reads the agent log events stored in the World, in log order, keeping the
 * first event of each ID.
 */
async function readLogEvents(options: {
  world: InMemoryWorld;
  types?: HarnessAgentLogEvent['type'][];
}): Promise<HarnessAgentLogEvent[]> {
  const { data } = await options.world.events.list({
    runId,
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

/**
 * Reads every record written to the session's stream so far.
 */
async function readRecords(options: {
  world: InMemoryWorld;
}): Promise<HarnessAgentStreamPartRecord[]> {
  const { data } = await options.world.streams.getChunks(
    runId,
    session.getStreamName(),
    { limit: 1000 },
  );
  return decodeStreamRecords({
    encryption,
    text: data.map(chunk => new TextDecoder().decode(chunk.data)).join(''),
  });
}

describe('startDrive', () => {
  test('returns false without writing when there is nothing to drive', async () => {
    const { world, log, writer } = await setup({
      events: [
        prompt,
        turnStart,
        {
          type: 'finish-turn',
          id: 'finish-turn:turn',
          data: { turnId: 'turn', finishReason, totalUsage: usage },
        },
      ],
    });

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      }),
    ).toBe(false);
    await writer.flush();
    expect(await readLogEvents({ world })).toHaveLength(3);
    expect(await readRecords({ world })).toEqual([]);
  });

  test('does not treat a start that was not accepted as an abandoned attempt', async () => {
    const events: HarnessAgentLogEvent[] = [
      prompt,
      turnStart,
      effectStart({ id: 'model', key: 'model:0', replay: 'safe' }),
      {
        type: 'effect-end',
        id: 'model-end',
        data: { startId: 'model', output: { type: 'result', value: null } },
      },
      effectStart({ id: 'duplicate', key: 'model:0', replay: 'safe' }),
      {
        type: 'finish-turn',
        id: 'finish-turn:turn',
        data: { turnId: 'turn', finishReason, totalUsage: usage },
      },
    ];
    const { world, log, writer } = await setup({ events });

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      }),
    ).toBe(false);
    expect(await readLogEvents({ world })).toEqual(events);
  });

  test('starts a drive for a prompt without a turn, recording its identity', async () => {
    const { world, log, writer } = await setup({ events: [prompt] });
    const driveProcess = {
      pid: 1,
      bootId: 'boot',
      hostname: 'host',
      startedAt: 0,
    };

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: driveIdentity({
          driveId: 'drive',
          deadline: 1_000,
          queueJobId: 'message',
          process: driveProcess,
        }),
      }),
    ).toBe(true);
    expect(await readLogEvents({ world, types: ['drive-start'] })).toEqual([
      driveStart({
        driveId: 'drive',
        deadline: 1_000,
        queueJobId: 'message',
        process: driveProcess,
      }),
    ]);
  });

  test.each([
    {
      case: 'its deadline has not passed',
      drive: () =>
        driveStart({ driveId: 'old', deadline: Date.now() + 60_000 }),
      queueJobId: undefined,
    },
    {
      case: 'it ran under another queue job',
      drive: () => driveStart({ driveId: 'old', queueJobId: 'old-message' }),
      queueJobId: 'new-message',
    },
    {
      case: 'it ran on another host',
      drive: () =>
        driveStart({
          driveId: 'old',
          process: { pid: 1, bootId: 'boot', hostname: '', startedAt: 0 },
        }),
      queueJobId: undefined,
    },
  ])(
    'leaves the session unchanged while the drive of abandoned attempts may still run: $case',
    async ({ drive, queueJobId }) => {
      const events = [
        prompt,
        drive(),
        turnStart,
        effectStart({ id: 'model', key: 'model:0', replay: 'safe' }),
      ];
      const { world, log, writer } = await setup({ events });

      expect(
        await startDrive({
          encryption,
          log,
          writer,
          world,
          session,
          tools: {},
          builtinTools: {},
          driveIdentity: driveIdentity({ driveId: 'drive', queueJobId }),
        }),
      ).toBe(false);
      expect(await readLogEvents({ world })).toEqual(events);
    },
  );

  test.skipIf(getDriveProcess() == null)(
    'leaves the session unchanged while the drive of abandoned attempts runs in this process',
    async () => {
      const untrack = trackRunningDrive({ driveId: 'old' });
      try {
        const events = [
          prompt,
          driveStart({ driveId: 'old', process: getDriveProcess() }),
          turnStart,
          effectStart({ id: 'model', key: 'model:0', replay: 'safe' }),
        ];
        const { world, log, writer } = await setup({ events });

        expect(
          await startDrive({
            encryption,
            log,
            writer,
            world,
            session,
            tools: {},
            builtinTools: {},
            driveIdentity: { driveId: 'drive' },
          }),
        ).toBe(false);
        expect(await readLogEvents({ world })).toEqual(events);
      } finally {
        untrack();
      }
    },
  );

  test('leaves the session unchanged without any drive-start to prove abandoned attempts', async () => {
    const { world, log, writer } = await setup({
      events: [
        prompt,
        turnStart,
        effectStart({ id: 'model', key: 'model:0', replay: 'safe' }),
      ],
    });

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      }),
    ).toBe(false);
  });

  test.each([
    {
      proof: 'a past deadline',
      events: [driveStart({ driveId: 'old', deadline: 1 })],
      queueJobId: undefined,
    },
    {
      proof: 'a drive-crash',
      events: [driveStart({ driveId: 'old' }), driveCrash({ driveId: 'old' })],
      queueJobId: undefined,
    },
    {
      proof: 'a drive-error',
      events: [
        driveStart({ driveId: 'old' }),
        {
          type: 'drive-error' as const,
          id: 'drive-error:old',
          data: { driveId: 'old', turnId: prompt.id, message: 'boom' },
        },
      ],
      queueJobId: undefined,
    },
    {
      proof: 'a redelivered queue job',
      events: [driveStart({ driveId: 'old', queueJobId: 'message' })],
      queueJobId: 'message',
    },
    ...(getDriveProcess() == null
      ? []
      : [
          {
            proof: 'an ended drive of this process',
            events: [
              driveStart({ driveId: 'old', process: getDriveProcess() }),
            ],
            queueJobId: undefined,
          },
        ]),
  ])(
    'recovers abandoned attempts given $proof',
    async ({ events, queueJobId }) => {
      const { world, log, writer } = await setup({
        events: [
          prompt,
          ...events.slice(0, 1),
          turnStart,
          effectStart({ id: 'model', key: 'model:0', replay: 'safe' }),
          {
            type: 'effect-progress',
            id: 'progress',
            data: { startId: 'model', partial: 'partial' },
          },
          effectStart({ id: 'unstarted', key: 'tool:a', replay: 'never' }),
          effectStart({ id: 'executed', key: 'tool:b', replay: 'never' }),
          {
            type: 'tool-execution-start',
            id: 'tool-execution-start:executed',
            data: { startId: 'executed' },
          },
          ...events.slice(1),
        ],
      });

      expect(
        await startDrive({
          encryption,
          log,
          writer,
          world,
          session,
          tools: {},
          builtinTools: {},
          driveIdentity: driveIdentity({ driveId: 'drive', queueJobId }),
        }),
      ).toBe(true);
      await writer.flush();

      const logEvents = await readLogEvents({
        world,
        types: ['drive-start', 'effect-end'],
      });
      expect(logEvents.slice(1)).toEqual([
        driveStart({ driveId: 'drive', queueJobId }),
        {
          type: 'effect-end',
          id: expect.any(String),
          data: {
            startId: 'model',
            output: {
              type: 'interrupted',
              retryable: true,
              partial: 'partial',
            },
          },
        },
        {
          type: 'effect-end',
          id: expect.any(String),
          data: {
            startId: 'unstarted',
            output: { type: 'interrupted', retryable: true },
          },
        },
        {
          type: 'effect-end',
          id: expect.any(String),
          data: {
            startId: 'executed',
            output: { type: 'interrupted', retryable: false },
          },
        },
      ]);
      expect(await readRecords({ world })).toEqual([
        {
          part: { type: 'start-turn', submissionIds: ['turn'] },
          key: 'turn-start:turn',
        },
        {
          part: {
            type: 'prompt-message',
            id: 'turn',
            message: { role: 'user', content: 'hi' },
          },
          key: 'prompt-message:turn',
        },
        { part: { type: 'retract', startIds: ['model', 'unstarted'] } },
        {
          part: {
            type: 'tool-error',
            toolCallId: 'b',
            toolName: 'bash',
            input: null,
            error: 'The bash call was interrupted before it finished.',
            dynamic: true,
          },
          key: 'tool-interrupted:executed',
        },
      ]);
    },
  );

  test('ends an interrupted tool call of the unfinished turn with an error part, once', async () => {
    const finishStep: HarnessAgentLogEvent = {
      type: 'finish-step',
      id: 'finish-step:turn:0',
      data: { turnId: 'turn', stepNumber: 0, finishReason, usage },
    };
    const partial = { raw: { status: 'in-progress' } };
    const { world, log, writer } = await setup({
      events: [
        prompt,
        turnStart,
        finishStep,
        effectStart({ id: 'executed', key: 'tool:call-1', replay: 'never' }),
        {
          type: 'tool-execution-start',
          id: 'tool-execution-start:executed',
          data: { startId: 'executed' },
        },
        {
          type: 'effect-progress',
          id: 'progress',
          data: { startId: 'executed', partial },
        },
        {
          type: 'effect-end',
          id: 'executed-end',
          data: {
            startId: 'executed',
            output: { type: 'interrupted', retryable: false, partial },
          },
        },
      ],
    });

    for (const driveId of ['drive-1', 'drive-2']) {
      expect(
        await startDrive({
          encryption,
          log,
          writer,
          world,
          session,
          tools: {},
          builtinTools: {
            bash: { type: 'harness-builtin', inputSchema: z.object({}) },
          },
          driveIdentity: { driveId },
        }),
      ).toBe(true);
      await writer.flush();
    }

    expect(await readRecords({ world })).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['turn'] },
        key: 'turn-start:turn',
      },
      {
        part: {
          type: 'prompt-message',
          id: 'turn',
          message: { role: 'user', content: 'hi' },
        },
        key: 'prompt-message:turn',
      },
      {
        part: { type: 'finish-step', finishReason, usage },
        key: 'finish-step:turn:0',
      },
      {
        part: {
          type: 'tool-error',
          toolCallId: 'call-1',
          toolName: 'bash',
          input: null,
          error:
            'The bash call was interrupted before it finished.\nPartial output before the interruption:\n{"status":"in-progress"}',
          providerExecuted: true,
        },
        key: 'tool-interrupted:executed',
      },
    ]);
  });

  test('writes only the missing boundary parts of the unfinished turn', async () => {
    const finishStep: HarnessAgentLogEvent = {
      type: 'finish-step',
      id: 'finish-step:turn:0',
      data: { turnId: 'turn', stepNumber: 0, finishReason, usage },
    };
    const { world, log, writer } = await setup({
      events: [prompt, turnStart, finishStep],
    });
    writer.emit({ part: { type: 'start-turn' }, key: 'turn-start:turn' });
    await writer.flush();

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      }),
    ).toBe(true);
    await writer.flush();

    expect(await readRecords({ world })).toEqual([
      { part: { type: 'start-turn' }, key: 'turn-start:turn' },
      {
        part: {
          type: 'prompt-message',
          id: 'turn',
          message: { role: 'user', content: 'hi' },
        },
        key: 'prompt-message:turn',
      },
      {
        part: { type: 'finish-step', finishReason, usage },
        key: 'finish-step:turn:0',
      },
    ]);
  });

  test('does not retract attempts of an earlier turn', async () => {
    const { world, log, writer } = await setup({
      events: [
        effectStart({ id: 'earlier', key: 'model:earlier', replay: 'safe' }),
        {
          type: 'effect-end',
          id: 'earlier-end',
          data: {
            startId: 'earlier',
            output: { type: 'interrupted', retryable: true },
          },
        },
        prompt,
        turnStart,
      ],
    });

    expect(
      await startDrive({
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      }),
    ).toBe(true);
    await writer.flush();

    expect(await readRecords({ world })).toEqual([
      {
        part: { type: 'start-turn', submissionIds: ['turn'] },
        key: 'turn-start:turn',
      },
      {
        part: {
          type: 'prompt-message',
          id: 'turn',
          message: { role: 'user', content: 'hi' },
        },
        key: 'prompt-message:turn',
      },
    ]);
  });

  describe('a turn that waits for tool approval responses', () => {
    const request: HarnessAgentLogEvent = {
      type: 'tool-approval-request',
      id: 'tool-approval-request:call-1',
      data: {
        approvalId: 'approval-1',
        toolCallId: 'call-1',
        toolName: 'weather',
        input: {},
      },
    };

    test('writes lost approval request parts and a settle part without running the harness, once', async () => {
      const { world, log, writer } = await setup({
        events: [prompt, turnStart, request],
      });

      const options = {
        encryption,
        log,
        writer,
        world,
        session,
        tools: {},
        builtinTools: {},
        driveIdentity: { driveId: 'drive' },
      };
      expect(await startDrive(options)).toBe(false);
      await writer.flush();
      expect(await readRecords({ world })).toEqual([
        {
          part: { type: 'start-turn', submissionIds: ['turn'] },
          key: 'turn-start:turn',
        },
        {
          part: {
            type: 'prompt-message',
            id: 'turn',
            message: { role: 'user', content: 'hi' },
          },
          key: 'prompt-message:turn',
        },
        {
          part: {
            type: 'tool-approval-request',
            approvalId: 'approval-1',
            toolCall: {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'weather',
              input: {},
            },
          },
          key: 'tool-approval-request:call-1',
        },
        { part: { type: 'session-idle', stoppedBy: 'approval' } },
      ]);
      expect(
        await readLogEvents({ world, types: ['drive-start'] }),
      ).toHaveLength(1);

      expect(
        await startDrive({
          ...options,
          driveIdentity: { driveId: 'drive-2' },
        }),
      ).toBe(false);
      await writer.flush();
      expect(await readRecords({ world })).toHaveLength(4);
      expect(
        await readLogEvents({ world, types: ['drive-start'] }),
      ).toHaveLength(1);
    });

    test('drives the turn once every approval has a response submission', async () => {
      const { world, log, writer } = await setup({
        events: [
          prompt,
          turnStart,
          request,
          {
            type: 'submission',
            id: 'response',
            data: {
              type: 'tool-approval-response',
              approvalId: 'approval-1',
              approved: true,
            },
          },
        ],
      });

      expect(
        await startDrive({
          encryption,
          log,
          writer,
          world,
          session,
          tools: {},
          builtinTools: {},
          driveIdentity: { driveId: 'drive' },
        }),
      ).toBe(true);
    });

    test('drives the turn when a cancel waits for it', async () => {
      const { world, log, writer } = await setup({
        events: [
          prompt,
          turnStart,
          request,
          { type: 'submission', id: 'cancel', data: { type: 'cancel' } },
        ],
      });

      expect(
        await startDrive({
          encryption,
          log,
          writer,
          world,
          session,
          tools: {},
          builtinTools: {},
          driveIdentity: { driveId: 'drive' },
        }),
      ).toBe(true);
    });

    test('isSessionIdle stays true when awaiting tool approvals even with a queued prompt', async () => {
      const { log } = await setup({
        events: [
          prompt,
          turnStart,
          request,
          {
            type: 'submission',
            id: 'queued',
            data: {
              type: 'prompt',
              message: { role: 'user', content: 'next' },
              settings: { skills: [], activeTools: [] },
            },
          },
        ],
      });

      expect(isSessionIdle({ log })).toBe(true);
    });
  });
});
