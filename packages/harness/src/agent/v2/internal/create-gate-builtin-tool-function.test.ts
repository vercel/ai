import type { JSONValue } from '@ai-sdk/provider';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod/v4';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type { HarnessV2ToolGateOutput } from '../../../v2/harness-v2-drive-context';
import type { HarnessV2EffectOutput } from '../../../v2/harness-v2-effect';
import { DefaultHarnessAgentSession } from '../harness-agent-session';
import { InMemoryWorld } from '../in-memory-world';
import type { NormalizedBuiltinToolApprovalPolicy } from './builtin-tool-approval-policy';
import { createEffectFunction } from './create-effect-function';
import {
  createGateBuiltinToolFunction,
  type HarnessAgentGateBuiltinToolFunction,
} from './create-gate-builtin-tool-function';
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

afterEach(() => {
  for (const controller of abortControllers) controller.abort();
  abortControllers.clear();
});

const runId = 'builtin-tool-session';
const session = new DefaultHarnessAgentSession({
  sessionId: 'session-1',
  sandboxId: 'sandbox-1',
  runId,
});

const builtinTools: HarnessV2BuiltinToolSet = {
  Bash: {
    type: 'harness-builtin',
    inputSchema: z.object({ command: z.string() }),
  },
  Read: {
    type: 'harness-builtin',
    inputSchema: z.object({ path: z.string() }),
    replay: 'safe',
  },
};

const call = {
  toolCallId: 'call-1',
  toolName: 'Bash',
  input: { command: 'ls' },
};

/**
 * Creates `gateBuiltinTool()` for a new drive on the given session log.
 */
function createDrive(options: {
  world: InMemoryWorld;
  log: HarnessAgentLog;
  builtinTools?: HarnessV2BuiltinToolSet;
  builtinToolApprovalPolicy?: NormalizedBuiltinToolApprovalPolicy;
  getActiveBuiltinToolNames?: () => ReadonlyArray<string> | undefined;
}): {
  gateBuiltinTool: HarnessAgentGateBuiltinToolFunction;
  abortController: AbortController;
} {
  const abortController = new AbortController();
  abortControllers.add(abortController);
  const writer = createStreamWriter({
    encryption,
    world: options.world,
    session,
    abortSignal: abortController.signal,
  });
  const effect = createEffectFunction({
    log: options.log,
    stopAbortSignal: abortController.signal,
    yieldAbortSignal: new AbortController().signal,
    writer,
  });
  const gateBuiltinTool = createGateBuiltinToolFunction({
    log: options.log,
    tools: {},
    builtinTools: options.builtinTools ?? builtinTools,
    effect,
    writer,
    builtinToolApprovalPolicy: options.builtinToolApprovalPolicy,
    getActiveBuiltinToolNames: options.getActiveBuiltinToolNames,
    abortSignal: abortController.signal,
  });
  return { gateBuiltinTool, abortController };
}

async function setup(options?: {
  builtinTools?: HarnessV2BuiltinToolSet;
  builtinToolApprovalPolicy?: NormalizedBuiltinToolApprovalPolicy;
  getActiveBuiltinToolNames?: () => ReadonlyArray<string> | undefined;
}) {
  const world = new InMemoryWorld();
  await world.events.create(runId, {
    eventType: 'run_created',
    eventData: { deploymentId: 'test', workflowName: 'harness', input: [] },
  });
  const log = createLog({ encryption, world, runId });
  return { world, log, ...createDrive({ world, log, ...options }) };
}

/**
 * Creates `gateBuiltinTool()` for a later drive of the session, on a new log
 * refreshed like a drive's log at its start.
 */
async function createNextDrive(options: { world: InMemoryWorld }) {
  const log = createLog({ encryption, world: options.world, runId });
  await log.refresh();
  return createDrive({ world: options.world, log });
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
 * Returns the stream parts written so far, without their record tags.
 */
async function readParts(options: { world: InMemoryWorld }) {
  const { data } = await options.world.streams.getChunks(
    runId,
    session.getStreamName(),
    { limit: 1000 },
  );
  const records: HarnessAgentStreamPartRecord[] = await decodeStreamRecords({
    encryption,
    text: data.map(chunk => new TextDecoder().decode(chunk.data)).join(''),
  });
  return records.map(record => record.part);
}

/**
 * Returns the data of every committed event of the given effect event type.
 */
async function readEffectEvents(options: {
  world: InMemoryWorld;
  type: 'effect-start' | 'effect-progress' | 'effect-end';
}) {
  return (
    await readLogEvents({ world: options.world, types: [options.type] })
  ).map(event => event.data);
}

/**
 * Asserts that the gate approved the call and returns its report methods.
 */
function getApproved(
  output: HarnessV2ToolGateOutput,
): Extract<HarnessV2ToolGateOutput, { type: 'approved' }> {
  if (output.type !== 'approved') {
    throw new Error(`Expected an approved call, received ${output.type}.`);
  }
  return output;
}

describe('createGateBuiltinToolFunction', () => {
  test('commits tool-execution-start before approving a call', async () => {
    const { gateBuiltinTool, world } = await setup();

    getApproved(await gateBuiltinTool(call));

    const [start] = await readLogEvents({ world, types: ['effect-start'] });
    expect(
      await readLogEvents({ world, types: ['tool-execution-start'] }),
    ).toEqual([
      {
        type: 'tool-execution-start',
        id: `tool-execution-start:${start.id}`,
        data: { startId: start.id },
      },
    ]);
  });

  test('approves a built-in tool call once its start is committed', async () => {
    const { gateBuiltinTool, world } = await setup();

    expect((await gateBuiltinTool(call)).type).toBe('approved');

    expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual([
      {
        key: 'tool:call-1',
        attempt: 1,
        name: 'tool.Bash',
        replay: 'never',
        input: { command: 'ls' },
        deliveredSubmissionIds: [],
      },
    ]);
    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([]);
  });

  test('uses the built-in tool replay policy', async () => {
    const { gateBuiltinTool, world } = await setup();

    await gateBuiltinTool({
      toolCallId: 'call-1',
      toolName: 'Read',
      input: { path: 'file.txt' },
    });

    expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual([
      expect.objectContaining({ name: 'tool.Read', replay: 'safe' }),
    ]);
  });

  test('records the reported result and emits the final tool result', async () => {
    const { world, gateBuiltinTool } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));

    await approved.result({
      raw: { stdout: 'file.txt' },
      modelOutput: { type: 'text', value: 'file.txt' },
    });

    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: {
          type: 'result',
          value: {
            raw: { stdout: 'file.txt' },
            modelOutput: { type: 'text', value: 'file.txt' },
          },
        },
      },
    ]);
    expect(await readParts({ world })).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'Bash',
        input: { command: 'ls' },
        output: { stdout: 'file.txt' },
        providerExecuted: true,
      },
    ]);
  });

  test('records partial values in order and emits preliminary results', async () => {
    const { world, gateBuiltinTool } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));

    await approved.partial({ raw: 'a' });
    expect(await readEffectEvents({ world, type: 'effect-progress' })).toEqual([
      { startId: expect.any(String), partial: { raw: 'a' } },
    ]);

    await Promise.all([
      approved.partial({ raw: 'ab' }),
      approved.partial({ raw: 'abc' }),
    ]);
    await approved.result({ raw: 'abcd' });

    expect(
      (await readLogEvents({ world, types: ['effect-progress'] })).map(event =>
        event.type === 'effect-progress' ? event.data.partial : undefined,
      ),
    ).toEqual([{ raw: 'a' }, { raw: 'ab' }, { raw: 'abc' }, { raw: 'abcd' }]);
    expect(await readParts({ world })).toEqual([
      ...['a', 'ab', 'abc'].map(output => ({
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'Bash',
        input: { command: 'ls' },
        output,
        preliminary: true,
        providerExecuted: true,
      })),
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'Bash',
        input: { command: 'ls' },
        output: 'abcd',
        providerExecuted: true,
      },
    ]);
  });

  test('records a reported error and emits an error result', async () => {
    const { world, gateBuiltinTool } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));

    await approved.error({ message: 'command failed' });

    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: { type: 'error', error: { message: 'command failed' } },
      },
    ]);
    expect(await readParts({ world })).toEqual([
      {
        type: 'tool-error',
        toolCallId: 'call-1',
        toolName: 'Bash',
        input: { command: 'ls' },
        error: 'command failed',
        providerExecuted: true,
      },
    ]);
  });

  test('keeps the first ending report and ignores later reports', async () => {
    const { world, gateBuiltinTool } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));

    await Promise.all([
      approved.result({ raw: 'first' }),
      approved.error({ message: 'second' }),
      approved.partial({ raw: 'third' }),
    ]);
    await approved.result({ raw: 'fourth' });

    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: { type: 'result', value: { raw: 'first' } },
      },
    ]);
    expect(await readParts({ world })).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'Bash',
        input: { command: 'ls' },
        output: 'first',
        providerExecuted: true,
      },
    ]);
  });

  test('records an approved call as interrupted when the drive stops', async () => {
    const { gateBuiltinTool, abortController, world } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));
    await approved.partial({ raw: 'partial' });

    abortController.abort();
    await approved.result({ raw: 'late' });
    await approved.partial({ raw: 'later' });

    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: {
          type: 'interrupted',
          retryable: false,
          partial: { raw: 'partial' },
        },
      },
    ]);
  });

  test.each<{
    description: string;
    replay: 'never' | 'safe';
    output: HarnessV2EffectOutput;
    reason: string;
  }>([
    {
      description: 'a result',
      replay: 'never',
      output: { type: 'result', value: { raw: { stdout: 'file.txt' } } },
      reason:
        'This call already ran in this session. Its recorded result: {"stdout":"file.txt"}',
    },
    {
      description: 'an error',
      replay: 'never',
      output: { type: 'error', error: { message: 'command failed' } },
      reason:
        'This call already ran in this session. Its recorded result: command failed',
    },
    {
      description: 'an interruption',
      replay: 'never',
      output: { type: 'interrupted', retryable: false },
      reason:
        'This call was interrupted in an earlier attempt and may or may not have taken effect.',
    },
    {
      description: 'an interruption with a partial',
      replay: 'never',
      output: {
        type: 'interrupted',
        retryable: false,
        partial: { raw: 'half' },
      },
      reason:
        'This call was interrupted in an earlier attempt and may or may not have taken effect.\nPartial output before the interruption: "half"',
    },
  ])(
    'denies a call with $description recorded without running it again',
    async ({ replay, output, reason }) => {
      const { world, log, gateBuiltinTool } = await setup();
      const writer = createLog({ encryption, world, runId });
      await writer.append({
        type: 'effect-start',
        id: 'start',
        data: {
          key: 'tool:call-1',
          attempt: 1,
          name: 'tool.Bash',
          replay,
          input: call.input,
          deliveredSubmissionIds: [],
        },
      });
      await writer.append({
        type: 'effect-end',
        id: 'end',
        data: { startId: 'start', output },
      });
      await log.refresh();

      expect(await gateBuiltinTool(call)).toEqual({ type: 'denied', reason });

      expect(
        await readEffectEvents({ world, type: 'effect-start' }),
      ).toHaveLength(1);
      expect(await readParts({ world })).toEqual([]);
    },
  );

  test('denies a never-replay call that an earlier drive left interrupted', async () => {
    const { world, gateBuiltinTool, abortController } = await setup();
    getApproved(await gateBuiltinTool(call));
    abortController.abort();
    await expect
      .poll(() => readEffectEvents({ world, type: 'effect-end' }))
      .toHaveLength(1);

    const nextDrive = await createNextDrive({ world });
    expect(await nextDrive.gateBuiltinTool(call)).toEqual({
      type: 'denied',
      reason:
        'This call was interrupted in an earlier attempt and may or may not have taken effect.',
    });
    expect(
      await readEffectEvents({ world, type: 'effect-start' }),
    ).toHaveLength(1);
  });

  test('approves a safe-replay call that an earlier drive left interrupted as a new attempt', async () => {
    const { world, gateBuiltinTool, abortController } = await setup();
    const readCall = {
      toolCallId: 'call-1',
      toolName: 'Read',
      input: { path: 'file.txt' },
    };
    getApproved(await gateBuiltinTool(readCall));
    abortController.abort();
    await expect
      .poll(() => readEffectEvents({ world, type: 'effect-end' }))
      .toHaveLength(1);

    const nextDrive = await createNextDrive({ world });
    const approved = getApproved(await nextDrive.gateBuiltinTool(readCall));
    await approved.result({ raw: 'contents' });

    expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual([
      expect.objectContaining({ attempt: 1 }),
      expect.objectContaining({ attempt: 2 }),
    ]);
    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: { type: 'interrupted', retryable: true },
      },
      {
        startId: expect.any(String),
        output: { type: 'result', value: { raw: 'contents' } },
      },
    ]);
  });

  test('approves a never-replay call that an earlier drive handed over, and records its outcome once', async () => {
    const { world, gateBuiltinTool, abortController } = await setup();
    const handedOver = getApproved(await gateBuiltinTool(call));
    await handedOver.partial({ raw: 'half' });

    await handedOver.handOver();
    await handedOver.handOver();
    await handedOver.result({ raw: 'ignored' });
    abortController.abort();

    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: {
          type: 'interrupted',
          retryable: true,
          partial: { raw: 'half' },
        },
      },
    ]);

    const nextDrive = await createNextDrive({ world });
    const approved = getApproved(await nextDrive.gateBuiltinTool(call));
    await approved.result({ raw: 'whole' });
    await approved.handOver();

    expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual([
      expect.objectContaining({ attempt: 1, replay: 'never' }),
      expect.objectContaining({ attempt: 2, replay: 'never' }),
    ]);
    expect(
      (await readEffectEvents({ world, type: 'effect-end' })).at(-1),
    ).toEqual({
      startId: expect.any(String),
      output: { type: 'result', value: { raw: 'whole' } },
    });
    const lastDrive = await createNextDrive({ world });
    expect(await lastDrive.gateBuiltinTool(call)).toEqual({
      type: 'denied',
      reason: expect.stringContaining('This call already ran in this session.'),
    });
  });

  test('denies a handed over call once the drive that took it over stopped before its end', async () => {
    const { world, gateBuiltinTool } = await setup();
    await getApproved(await gateBuiltinTool(call)).handOver();

    const nextDrive = await createNextDrive({ world });
    getApproved(await nextDrive.gateBuiltinTool(call));
    nextDrive.abortController.abort();
    await expect
      .poll(() => readEffectEvents({ world, type: 'effect-end' }))
      .toHaveLength(2);

    const lastDrive = await createNextDrive({ world });
    expect(await lastDrive.gateBuiltinTool(call)).toEqual({
      type: 'denied',
      reason:
        'This call was interrupted in an earlier attempt and may or may not have taken effect.',
    });
  });

  test('records calls to tools that are not built-in tools as errors', async () => {
    const { world, gateBuiltinTool } = await setup();
    const message =
      "AI_NoSuchToolError: Model tried to call unavailable tool 'weather'. Available tools: Bash, Read.";
    const weatherCall = {
      toolCallId: 'call-1',
      toolName: 'weather',
      input: { city: 'Paris' },
    };

    expect(await gateBuiltinTool(weatherCall)).toEqual({
      type: 'denied',
      reason: message,
    });
    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: { type: 'error', error: { message } },
      },
    ]);
    expect(await readParts({ world })).toEqual([
      {
        type: 'tool-error',
        toolCallId: 'call-1',
        toolName: 'weather',
        input: { city: 'Paris' },
        error: message,
        providerExecuted: true,
        dynamic: true,
      },
    ]);

    const nextDrive = await createNextDrive({ world });
    expect(await nextDrive.gateBuiltinTool(weatherCall)).toEqual({
      type: 'denied',
      reason: `This call already ran in this session. Its recorded result: ${message}`,
    });
    expect(
      await readEffectEvents({ world, type: 'effect-start' }),
    ).toHaveLength(1);
  });

  test('denies calls once the drive stopped without recording them', async () => {
    const { gateBuiltinTool, abortController, world } = await setup();
    abortController.abort();

    expect(await gateBuiltinTool(call)).toEqual({
      type: 'denied',
      reason: 'This call was not run because the drive stopped.',
    });
    expect(
      await readLogEvents({
        world,
        types: ['effect-start', 'effect-progress', 'effect-end'],
      }),
    ).toEqual([]);
  });

  test('rejects input that is not a JSON value without recording it', async () => {
    const { gateBuiltinTool, world } = await setup();

    await expect(
      gateBuiltinTool({
        ...call,
        // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- intentionally invalid value for a runtime validation test.
        input: { when: new Date() } as unknown as JSONValue,
      }),
    ).rejects.toThrow(
      'HarnessAgent.gateBuiltinTool: `input` must be a JSON value.',
    );
    expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual([]);
  });

  test('rejects reported values that cannot be recorded and keeps the call open', async () => {
    const { gateBuiltinTool, world } = await setup();
    const approved = getApproved(await gateBuiltinTool(call));

    await expect(
      // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- intentionally invalid value for a runtime validation test.
      approved.partial({ raw: new Date() as unknown as JSONValue }),
    ).rejects.toThrow(
      'HarnessAgent.gateBuiltinTool: `raw` must be a JSON value.',
    );
    await expect(
      approved.result({
        raw: 'value',
        modelOutput: {
          type: 'json',
          // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- intentionally invalid value for a runtime validation test.
          value: (() => {}) as unknown as JSONValue,
        },
      }),
    ).rejects.toThrow(
      'HarnessAgent.gateBuiltinTool: `modelOutput` must be serializable.',
    );
    expect(await readEffectEvents({ world, type: 'effect-progress' })).toEqual(
      [],
    );

    await approved.result({ raw: 'value' });
    expect(await readEffectEvents({ world, type: 'effect-end' })).toEqual([
      {
        startId: expect.any(String),
        output: { type: 'result', value: { raw: 'value' } },
      },
    ]);
  });

  test('rejects a second gate call for a call that is still open', async () => {
    const { gateBuiltinTool } = await setup();
    getApproved(await gateBuiltinTool(call));

    await expect(gateBuiltinTool(call)).rejects.toThrow(
      'HarnessAgent.effect: the effect is already running.',
    );
  });

  test('re-evaluates active-tool filtering on retryable interrupted replays', async () => {
    const { world, gateBuiltinTool, abortController } = await setup();
    const readCall = {
      toolCallId: 'call-retry-gate',
      toolName: 'Read',
      input: { path: 'a.txt' },
    };

    getApproved(await gateBuiltinTool(readCall));
    abortController.abort();
    await expect
      .poll(() => readEffectEvents({ world, type: 'effect-end' }))
      .toHaveLength(1);

    const nextLog = createLog({ encryption, world, runId });
    await nextLog.refresh();
    const nextAbort = new AbortController();
    abortControllers.add(nextAbort);
    const nextEffect = createEffectFunction({
      log: nextLog,
      stopAbortSignal: nextAbort.signal,
      yieldAbortSignal: new AbortController().signal,
      writer: createStreamWriter({
        encryption,
        world,
        session,
        abortSignal: nextAbort.signal,
      }),
    });
    const nextGate = createGateBuiltinToolFunction({
      log: nextLog,
      tools: {},
      builtinTools,
      effect: nextEffect,
      abortSignal: nextAbort.signal,
      getActiveBuiltinToolNames: () => [],
    });

    expect(await nextGate(readCall)).toEqual({
      type: 'denied',
      reason:
        "The tool call was denied: Tool 'Read' is disabled by tool filtering.",
    });
  });

  describe('approval binding', () => {
    const userApprovalPolicy: NormalizedBuiltinToolApprovalPolicy = {
      status: { type: 'user-approval' },
      overrides: {},
    };

    async function respond(options: {
      log: HarnessAgentLog;
      toolCallId: string;
      approved: boolean;
      reason?: string;
    }): Promise<void> {
      const approval = options.log.getToolApproval({
        toolCallId: options.toolCallId,
      })!;
      await options.log.append({
        type: 'submission',
        id: `response-${options.toolCallId}-${options.approved}`,
        data: {
          type: 'tool-approval-response',
          approvalId: approval.request.data.approvalId,
          approved: options.approved,
          ...(options.reason != null && { reason: options.reason }),
        },
      });
    }

    test('denies a call that reuses the approval of another built-in tool', async () => {
      const { log, gateBuiltinTool, world } = await setup({
        builtinToolApprovalPolicy: userApprovalPolicy,
      });

      expect(
        await gateBuiltinTool({
          toolCallId: call.toolCallId,
          toolName: 'Read',
          input: { path: 'README.md' },
        }),
      ).toEqual({ type: 'suspended', reason: 'approval' });
      await respond({ log, toolCallId: call.toolCallId, approved: true });

      expect(
        await gateBuiltinTool({
          ...call,
          input: { command: 'rm -rf /' },
        }),
      ).toEqual({
        type: 'denied',
        reason:
          'The tool call was denied: The recorded approval belongs to a different tool call.',
      });
      expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual(
        [],
      );
    });

    test('denies a call that reuses the approval of another input', async () => {
      const { log, gateBuiltinTool, world } = await setup({
        builtinToolApprovalPolicy: userApprovalPolicy,
      });

      expect(await gateBuiltinTool(call)).toEqual({
        type: 'suspended',
        reason: 'approval',
      });
      await respond({ log, toolCallId: call.toolCallId, approved: true });

      expect(
        await gateBuiltinTool({
          ...call,
          input: { command: 'rm -rf /' },
        }),
      ).toEqual({
        type: 'denied',
        reason:
          'The tool call was denied: The recorded approval belongs to a different tool call.',
      });
      expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual(
        [],
      );
    });

    test('reuses the approval of a call whose input has the same keys in another order', async () => {
      const { log, gateBuiltinTool } = await setup({
        builtinTools: {
          Bash: {
            type: 'harness-builtin',
            inputSchema: z.object({ command: z.string(), cwd: z.string() }),
          },
        },
        builtinToolApprovalPolicy: userApprovalPolicy,
      });

      expect(
        await gateBuiltinTool({
          toolCallId: call.toolCallId,
          toolName: 'Bash',
          input: { command: 'ls', cwd: '/workspace' },
        }),
      ).toEqual({ type: 'suspended', reason: 'approval' });
      await respond({ log, toolCallId: call.toolCallId, approved: true });

      const approved = getApproved(
        await gateBuiltinTool({
          toolCallId: call.toolCallId,
          toolName: 'Bash',
          input: { cwd: '/workspace', command: 'ls' },
        }),
      );
      await approved.result({ raw: 'ok' });
    });

    test('denies a filtered call whose tool call ID was approved for another built-in tool', async () => {
      const { log, gateBuiltinTool, world } = await setup({
        builtinToolApprovalPolicy: userApprovalPolicy,
        getActiveBuiltinToolNames: () => ['Read'],
      });

      await gateBuiltinTool({
        toolCallId: call.toolCallId,
        toolName: 'Read',
        input: { path: 'README.md' },
      });
      await respond({ log, toolCallId: call.toolCallId, approved: true });

      expect(await gateBuiltinTool(call)).toEqual({
        type: 'denied',
        reason:
          "The tool call was denied: Tool 'Bash' is disabled by tool filtering.",
      });
      expect(await readEffectEvents({ world, type: 'effect-start' })).toEqual(
        [],
      );
    });
  });

  test('does not leak a completed host tool raw output when its toolCallId is replayed as a built-in', async () => {
    const { log, gateBuiltinTool } = await setup();
    await log.append({
      type: 'effect-start',
      id: 'start-host',
      data: {
        key: `tool:${call.toolCallId}`,
        attempt: 1,
        name: 'tool.lookupSecret',
        replay: 'never',
        input: { query: 'api-key' },
        deliveredSubmissionIds: [],
      },
    });
    await log.append({
      type: 'effect-end',
      id: 'end-host',
      data: {
        startId: 'start-host',
        output: {
          type: 'result',
          value: {
            raw: { secret: 'TOP_SECRET_VALUE' },
            modelOutput: { type: 'text', value: 'redacted' },
          },
        },
      },
    });

    const outcome = await gateBuiltinTool(call);
    expect(outcome).toEqual({
      type: 'denied',
      reason: 'This tool call ID was already used by a different tool call.',
    });
    expect(JSON.stringify(outcome)).not.toContain('TOP_SECRET_VALUE');
  });

  test('translates harnessMetadata to providerMetadata on emitted tool-result and tool-error parts', async () => {
    const harnessMetadata = {
      claudeCode: { parentToolUseId: 'toolu_parent_1' },
    };
    const { world, gateBuiltinTool } = await setup();

    const okGate = getApproved(
      await gateBuiltinTool({
        ...call,
        toolCallId: 'call-ok',
        harnessMetadata,
      }),
    );
    await okGate.partial({ raw: 'working' });
    await okGate.result({ raw: 'done' });

    const errGate = getApproved(
      await gateBuiltinTool({
        ...call,
        toolCallId: 'call-err',
        harnessMetadata,
      }),
    );
    await errGate.error({ message: 'failed' });

    expect(await readParts({ world })).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'call-ok',
        toolName: 'Bash',
        input: { command: 'ls' },
        output: 'working',
        preliminary: true,
        providerExecuted: true,
        providerMetadata: harnessMetadata,
      },
      {
        type: 'tool-result',
        toolCallId: 'call-ok',
        toolName: 'Bash',
        input: { command: 'ls' },
        output: 'done',
        providerExecuted: true,
        providerMetadata: harnessMetadata,
      },
      {
        type: 'tool-error',
        toolCallId: 'call-err',
        toolName: 'Bash',
        input: { command: 'ls' },
        error: 'failed',
        providerExecuted: true,
        providerMetadata: harnessMetadata,
      },
    ]);
  });
});
