import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { HarnessV2Bootstrap } from '../../../v2/harness-v2-bootstrap';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import type { HarnessAgentSession } from '../harness-agent-session';
import { InMemoryWorld } from '../in-memory-world';
import { createDriveContext } from './create-drive-context';
import {
  createLog,
  type HarnessAgentLog,
  type HarnessAgentLogEvent,
} from './create-log';
import type { HarnessAgentEffectFunction } from './create-effect-function';
import type {
  HarnessAgentExecuteBuiltinToolFunction,
  HarnessAgentExecuteHostToolFunction,
} from './create-execute-tool-functions';
import type {
  HarnessAgentFinishStepFunction,
  HarnessAgentFinishTurnFunction,
} from './create-finish-functions';
import type { HarnessAgentGateBuiltinToolFunction } from './create-gate-builtin-tool-function';
import type { HarnessAgentStreamWriter } from './create-stream-writer';

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const abortControllers = new Set<AbortController>();

afterEach(() => {
  for (const controller of abortControllers) controller.abort();
  abortControllers.clear();
});

const runId = 'drive-context-session';

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const finishReason = { unified: 'stop' as const, raw: 'stop' };

/**
 * Engine events covering every adapter-visible and engine-internal type.
 */
const allEvents: HarnessAgentLogEvent[] = [
  {
    type: 'submission',
    id: 'prompt-1',
    data: {
      type: 'prompt',
      message: { role: 'user', content: 'hello' },
      settings: { skills: [], tools: [] },
    },
  },
  {
    type: 'turn-start',
    id: 'turn-start:prompt-1',
    data: { turnId: 'prompt-1', submissionIds: ['prompt-1'] },
  },
  {
    type: 'effect-start',
    id: 'start-1',
    data: {
      key: 'model:1',
      attempt: 1,
      name: 'model',
      replay: 'safe',
      input: null,
      deliveredSubmissionIds: ['prompt-1'],
    },
  },
  {
    type: 'effect-progress',
    id: 'progress-1',
    data: { startId: 'start-1', partial: 'partial' },
  },
  {
    type: 'effect-end',
    id: 'end-1',
    data: { startId: 'start-1', output: { type: 'result', value: 'done' } },
  },
  {
    type: 'finish-step',
    id: 'finish-step:prompt-1:0',
    data: { turnId: 'prompt-1', stepNumber: 0, finishReason, usage },
  },
  {
    type: 'finish-turn',
    id: 'finish-turn:prompt-1',
    data: { turnId: 'prompt-1', finishReason, totalUsage: usage },
  },
  { type: 'harness:journal', id: 'journal-1', data: { entry: 1 } },
];

/**
 * Creates a sandbox session whose `run` answers `pwd`, `$HOME` and `mkdir`
 * commands.
 */
function createSandboxSession(options?: {
  pwd?: string;
  pwdExitCode?: number;
  mkdirExitCode?: number;
}) {
  const run = vi.fn(async ({ command }: { command: string }) => {
    if (command === 'printf "%s" "$HOME"') {
      return { exitCode: 0, stdout: '/home/user', stderr: '' };
    }
    if (command === 'pwd') {
      const exitCode = options?.pwdExitCode ?? 0;
      return {
        exitCode,
        stdout: exitCode === 0 ? `${options?.pwd ?? '/root/'}\n` : '',
        stderr: exitCode === 0 ? '' : 'no shell',
      };
    }
    const exitCode = options?.mkdirExitCode ?? 0;
    return { exitCode, stdout: '', stderr: exitCode === 0 ? '' : 'denied' };
  });
  const sandboxSession: SandboxSession = {
    description: 'mock sandbox',
    readFile: vi.fn(),
    readBinaryFile: vi.fn(),
    readTextFile: vi.fn(),
    writeFile: vi.fn(),
    writeBinaryFile: vi.fn(),
    writeTextFile: vi.fn(),
    stat: vi.fn(),
    listDirectory: vi.fn(),
    deleteFile: vi.fn(),
    spawn: vi.fn(),
    run,
  };
  return { sandboxSession, run };
}

async function setup(options?: {
  sandboxSession?: SandboxSession | HarnessV2NetworkSandboxSession;
  sessionId?: string;
  workDir?: string;
  bootstrap?: HarnessV2Bootstrap;
}) {
  const world = new InMemoryWorld();
  await world.events.create(runId, {
    eventType: 'run_created',
    eventData: { deploymentId: 'test', workflowName: 'harness', input: [] },
  });
  const log = createLog({ encryption, world, runId });
  const abortController = new AbortController();
  abortControllers.add(abortController);
  const yieldController = new AbortController();
  const getSandboxSession = vi.fn(
    async () =>
      options?.sandboxSession ?? createSandboxSession().sandboxSession,
  );
  const session: HarnessAgentSession = {
    sessionId: options?.sessionId ?? 'session-1',
    sandboxId: 'sandbox-1',
    runId,
    getStreamName: () => runId + '_harness_agent',
    setSandboxSessionResolver: () => {},
    getSandboxSession,
  };
  const writer = {
    emit: vi.fn(),
    unsafeEmit: vi.fn(),
    retract: vi.fn(),
    flush: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  } satisfies HarnessAgentStreamWriter;
  const effect: HarnessAgentEffectFunction = vi.fn();
  const executeHostTool: HarnessAgentExecuteHostToolFunction = vi.fn();
  const gateBuiltinTool: HarnessAgentGateBuiltinToolFunction = vi.fn();
  const executeBuiltinTool: HarnessAgentExecuteBuiltinToolFunction = vi.fn();
  const executeMcpTool = vi.fn();
  const finishStep: HarnessAgentFinishStepFunction = vi.fn();
  const finishTurn: HarnessAgentFinishTurnFunction = vi.fn();
  const context = createDriveContext({
    session,
    log,
    effect,
    writer,
    finishStep,
    finishTurn,
    executeHostTool,
    executeBuiltinTool,
    executeMcpTool,
    gateBuiltinTool,
    harnessId: 'mock-harness',
    workDir: options?.workDir,
    getBootstrap:
      options?.bootstrap == null ? undefined : async () => options.bootstrap!,
    stopAbortSignal: abortController.signal,
    yieldAbortSignal: yieldController.signal,
  });
  return {
    log,
    context,
    abortController,
    yieldController,
    getSandboxSession,
    writer,
    effect,
    executeHostTool,
    executeBuiltinTool,
    executeMcpTool,
    gateBuiltinTool,
    finishStep,
    finishTurn,
  };
}

async function appendAll(options: { log: HarnessAgentLog }): Promise<void> {
  for (const event of allEvents) await options.log.append(event);
}

describe('createDriveContext', () => {
  test('passes the engine functions and signals through unchanged', async () => {
    const {
      context,
      abortController,
      yieldController,
      effect,
      executeHostTool,
      executeBuiltinTool,
      executeMcpTool,
      gateBuiltinTool,
      finishStep,
      finishTurn,
    } = await setup();

    expect(context.effect).toBe(effect);
    expect(context.executeHostTool).toBe(executeHostTool);
    expect(context.executeBuiltinTool).toBe(executeBuiltinTool);
    expect(context.executeMcpTool).toBe(executeMcpTool);
    expect(context.gateBuiltinTool).toBe(gateBuiltinTool);
    expect(context.finishStep).toBe(finishStep);
    expect(context.finishTurn).toBe(finishTurn);
    expect(context.stopAbortSignal).toBe(abortController.signal);
    expect(context.yieldAbortSignal).toBe(yieldController.signal);
  });

  test('builds unsafeEmit from the writer', async () => {
    const { context, writer } = await setup();
    const part = { type: 'text-delta' as const, id: 'text-1', delta: 'hi' };

    context.unsafeEmit(part);

    expect(writer.unsafeEmit).toHaveBeenCalledWith(part);
  });

  describe('log', () => {
    test('keeps approval response submissions and their notifications internal', async () => {
      const { log, context } = await setup();
      const listener = vi.fn();
      context.log.onAppend(listener);
      const response = {
        type: 'submission',
        id: 'approval-response-1',
        data: {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
      } as const;

      await log.append(response);

      expect(log.getSubmissions()).toEqual([response]);
      expect(context.log.getSubmissions()).toEqual([]);
      expect(context.log.getUndeliveredSubmissions()).toEqual([]);
      expect(listener).not.toHaveBeenCalled();

      await log.append(allEvents[0]);

      expect(log.getSubmissions()).toEqual([response, allEvents[0]]);
      expect(context.log.getSubmissions()).toEqual([allEvents[0]]);
      expect(context.log.getUndeliveredSubmissions()).toEqual([allEvents[0]]);
      expect(listener).toHaveBeenCalledTimes(1);

      const withdrawal = {
        type: 'submission',
        id: 'withdraw-1',
        data: {
          type: 'withdraw',
          submissionId: allEvents[0].id,
        },
      } as const;
      await log.append(withdrawal);

      expect(context.log.getSubmissions()).toEqual([allEvents[0], withdrawal]);
      expect(context.log.getUndeliveredSubmissions()).toEqual([]);
      expect(listener).toHaveBeenCalledTimes(2);
    });

    test('looks up the adapter-facing shapes without what only the engine sees', async () => {
      const { log, context } = await setup();
      await appendAll({ log });
      const turn = { submissions: [allEvents[0]], finish: allEvents[6] };
      const attempt = { start: allEvents[2], end: allEvents[4] };

      expect(context.log.getSubmissions()).toEqual([allEvents[0]]);
      expect(context.log.getUndeliveredSubmissions()).toEqual([]);
      expect(context.log.getEffect({ key: 'model:1' })).toEqual(attempt);
      expect(context.log.getEffect({ key: 'model:2' })).toBeUndefined();
      expect(context.log.getEffects()).toEqual([attempt]);
      expect(context.log.getEffects({ keyPrefix: 'tool:' })).toEqual([]);
      expect(context.log.getCurrentTurn()).toEqual(turn);
      expect(context.log.getTurns()).toEqual([turn]);
      expect(context.log.getAdapterEvents()).toEqual([allEvents[7]]);
      expect(context.log.getAdapterEvents({ type: 'harness:other' })).toEqual(
        [],
      );
    });

    test('leaves out an unfinished attempt end and turn finish', async () => {
      const { log, context } = await setup();
      for (const event of allEvents.slice(0, 4)) await log.append(event);

      expect(context.log.getEffect({ key: 'model:1' })).toEqual({
        start: allEvents[2],
      });
      expect(context.log.getCurrentTurn()).toEqual({
        submissions: [allEvents[0]],
      });
    });

    test('returns copies that do not change the engine log', async () => {
      const { log, context } = await setup();
      await appendAll({ log });

      const attempt = context.log.getEffect({ key: 'model:1' })!;
      (attempt.start.data as { key: string }).key = 'changed';
      const [submission] = context.log.getSubmissions();
      (submission as { id: string }).id = 'changed';

      expect(log.getEffect({ key: 'model:1' })?.start.data.key).toBe('model:1');
      expect(log.getSubmissions()[0].id).toBe('prompt-1');
    });

    test('appends harness events and generates a missing ID', async () => {
      const { log, context } = await setup();

      await expect(
        context.log.append({ type: 'harness:journal', data: { entry: 2 } }),
      ).resolves.toBe(true);

      const events = log.getAdapterEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'harness:journal',
        data: { entry: 2 },
      });
      expect(typeof events[0].id).toBe('string');
    });

    test('returns false for an identical event with the same ID', async () => {
      const { context } = await setup();
      const event = {
        type: 'harness:journal' as const,
        id: 'journal-2',
        data: { entry: 2 },
      };

      await expect(context.log.append(event)).resolves.toBe(true);
      await expect(context.log.append(event)).resolves.toBe(false);
    });

    test('rejects appending a non-harness event without writing', async () => {
      const { log, context } = await setup();

      await expect(context.log.append(allEvents[0] as never)).rejects.toThrow(
        'only `harness:` events can be appended',
      );
      await log.refresh();
      expect(log.getSubmissions()).toEqual([]);
    });

    test('rejects appending after the drive aborted without writing', async () => {
      const { log, context, abortController } = await setup();
      const reason = new Error('drive stopped');
      abortController.abort(reason);

      await expect(
        context.log.append({ type: 'harness:journal', data: null }),
      ).rejects.toBe(reason);
      await log.refresh();
      expect(log.getAdapterEvents()).toEqual([]);
    });

    test('notifies listeners only for engine-written HarnessV2 events', async () => {
      const { log, context } = await setup();
      const listener = vi.fn();
      context.log.onAppend(listener);

      for (const event of allEvents) {
        listener.mockClear();
        await log.append(event);
        expect(listener.mock.calls.length, event.type).toBe(
          ['submission', 'effect-start', 'effect-end', 'finish-turn'].includes(
            event.type,
          )
            ? 1
            : 0,
        );
        for (const call of listener.mock.calls) expect(call).toEqual([]);
      }

      listener.mockClear();
      await context.log.append({ type: 'harness:journal', data: null });
      expect(listener).not.toHaveBeenCalled();
    });

    test('stops notifying after unsubscribing', async () => {
      const { log, context } = await setup();
      const listener = vi.fn();
      const unsubscribe = context.log.onAppend(listener);

      unsubscribe();
      unsubscribe();
      await log.append(allEvents[0]);

      expect(listener).not.toHaveBeenCalled();
    });

    test('unsubscribes listeners when the drive aborts', async () => {
      const { log, context, abortController } = await setup();
      const listener = vi.fn();
      context.log.onAppend(listener);

      abortController.abort();
      await log.append(allEvents[0]);

      expect(listener).not.toHaveBeenCalled();
    });

    test('registers nothing after the drive aborted', async () => {
      const { log, context, abortController } = await setup();
      abortController.abort();
      const listener = vi.fn();

      const unsubscribe = context.log.onAppend(listener);
      await log.append(allEvents[0]);
      unsubscribe();

      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('sandbox', () => {
    test('uses the default working directory of a network sandbox session', async () => {
      const { sandboxSession, run } = createSandboxSession();
      const networkSession = Object.assign(sandboxSession, {
        defaultWorkingDirectory: '/vercel/sandbox',
      }) as HarnessV2NetworkSandboxSession;
      const { context } = await setup({ sandboxSession: networkSession });

      const result = await context.sandbox();

      expect(result).toEqual({
        session: networkSession,
        workDir: '/vercel/sandbox/mock-harness-session-1',
      });
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith({
        command: 'mkdir -p "$WORK_DIR"',
        env: { WORK_DIR: '/vercel/sandbox/mock-harness-session-1' },
        abortSignal: expect.any(AbortSignal),
      });
    });

    test('resolves the default working directory with pwd and encodes the default directory', async () => {
      const { sandboxSession, run } = createSandboxSession({ pwd: '/home/u/' });
      const { context } = await setup({
        sandboxSession,
        sessionId: 'a/b',
      });

      const result = await context.sandbox();

      expect(result.workDir).toBe('/home/u/mock-harness-a%2Fb');
      expect(run.mock.calls.map(([options]) => options.command)).toEqual([
        'pwd',
        'mkdir -p "$WORK_DIR"',
      ]);
      expect(Object.keys(result)).toEqual(['session', 'workDir']);
    });

    test('uses a configured work directory', async () => {
      const nested = await setup({
        sandboxSession: createSandboxSession().sandboxSession,
        workDir: 'project/app',
      });
      const root = await setup({
        sandboxSession: createSandboxSession().sandboxSession,
        workDir: '.',
      });

      expect((await nested.context.sandbox()).workDir).toBe(
        '/root/project/app',
      );
      expect((await root.context.sandbox()).workDir).toBe('/root');
    });

    test('resolves the sandbox once per drive', async () => {
      const { context, getSandboxSession } = await setup();

      const [first, second] = await Promise.all([
        context.sandbox(),
        context.sandbox(),
      ]);
      const third = await context.sandbox();

      expect(getSandboxSession).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
      expect(third).toBe(first);
    });

    test('does not cache a failed resolution', async () => {
      const { sandboxSession } = createSandboxSession({ mkdirExitCode: 1 });
      const { context, getSandboxSession } = await setup({ sandboxSession });

      await expect(context.sandbox()).rejects.toThrow(
        'Failed to create sandbox work directory /root/mock-harness-session-1 (exit 1): denied',
      );
      await expect(context.sandbox()).rejects.toThrow(
        'Failed to create sandbox work directory',
      );
      expect(getSandboxSession).toHaveBeenCalledTimes(2);
    });

    test('keeps a root pwd as the base', async () => {
      const { context } = await setup({
        sandboxSession: createSandboxSession({ pwd: '/' }).sandboxSession,
        workDir: 'app',
      });

      expect((await context.sandbox()).workDir).toBe('/app');
    });

    test.each([
      ['', 'mock-harness-%'],
      ['.', 'mock-harness-%2E'],
      ['..', 'mock-harness-%2E%2E'],
    ])(
      'encodes the session ID %j within a single path segment',
      async (sessionId, directory) => {
        const { context } = await setup({
          sandboxSession: createSandboxSession({ pwd: '/w' }).sandboxSession,
          sessionId,
        });

        expect((await context.sandbox()).workDir).toBe(`/w/${directory}`);
      },
    );

    test('rejects when pwd fails', async () => {
      const { context } = await setup({
        sandboxSession: createSandboxSession({ pwdExitCode: 2 }).sandboxSession,
      });

      await expect(context.sandbox()).rejects.toThrow(
        'Failed to resolve sandbox default working directory (exit 2): no shell',
      );
    });

    test('rejects a relative pwd', async () => {
      const { context } = await setup({
        sandboxSession: createSandboxSession({ pwd: 'relative' })
          .sandboxSession,
      });

      await expect(context.sandbox()).rejects.toThrow(
        'expected an absolute path, got "relative"',
      );
    });
  });

  describe('bootstrap', () => {
    const recipe: HarnessV2Bootstrap = {
      harnessId: 'mock-harness',
      bootstrapDir: '.harness-bootstrap/mock-harness',
      files: [
        {
          path: '.harness-bootstrap/mock-harness/package.json',
          content: '{}',
        },
      ],
      commands: [{ command: 'npm install' }],
    };

    function describeCalls(sandboxSession: SandboxSession) {
      return {
        commands: vi
          .mocked(sandboxSession.run)
          .mock.calls.map(([call]) =>
            call.workingDirectory == null
              ? call.command
              : `${call.command} (in ${call.workingDirectory})`,
          ),
        writtenFiles: vi
          .mocked(sandboxSession.writeTextFile)
          .mock.calls.map(([call]) => call.path),
      };
    }

    test('applies the bootstrap recipe before returning the sandbox', async () => {
      const { sandboxSession } = createSandboxSession();
      vi.mocked(sandboxSession.readTextFile).mockResolvedValue(null);
      const { context } = await setup({ sandboxSession, bootstrap: recipe });

      await context.sandbox();

      expect(describeCalls(sandboxSession)).toMatchInlineSnapshot(`
        {
          "commands": [
            "printf "%s" "$HOME"",
            "mkdir -p "$BOOTSTRAP_DIR"",
            "npm install (in /home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness)",
            "pwd",
            "mkdir -p "$WORK_DIR"",
          ],
          "writtenFiles": [
            "/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/package.json",
            "/home/user/.ai-sdk-harness/.harness-bootstrap/mock-harness/.bootstrap-9ae408d86377dcd6.ok",
          ],
        }
      `);
    });

    test('skips a recipe whose marker already exists', async () => {
      const { sandboxSession } = createSandboxSession();
      vi.mocked(sandboxSession.readTextFile).mockResolvedValue('');
      const { context } = await setup({ sandboxSession, bootstrap: recipe });

      await context.sandbox();

      expect(describeCalls(sandboxSession)).toMatchInlineSnapshot(`
        {
          "commands": [
            "printf "%s" "$HOME"",
            "pwd",
            "mkdir -p "$WORK_DIR"",
          ],
          "writtenFiles": [],
        }
      `);
    });

    test('rejects on a failed command and runs the recipe again on the next call', async () => {
      const { sandboxSession, run } = createSandboxSession();
      vi.mocked(sandboxSession.readTextFile).mockResolvedValue(null);
      const defaultRun = run.getMockImplementation()!;
      let failNextInstall = true;
      run.mockImplementation(async call => {
        if (call.command === 'npm install' && failNextInstall) {
          failNextInstall = false;
          return { exitCode: 1, stdout: '', stderr: 'network down' };
        }
        return defaultRun(call);
      });
      const { context } = await setup({ sandboxSession, bootstrap: recipe });

      await expect(context.sandbox()).rejects.toThrow(
        "Bootstrap command failed for harness 'mock-harness' (exit 1): npm install\nnetwork down",
      );
      const markerWrites = () =>
        vi
          .mocked(sandboxSession.writeTextFile)
          .mock.calls.filter(([call]) => call.path.endsWith('.ok'));
      expect(markerWrites()).toHaveLength(0);

      await context.sandbox();

      expect(markerWrites()).toHaveLength(1);
    });

    test('does not touch the sandbox for bootstrap without a recipe', async () => {
      const { sandboxSession } = createSandboxSession();
      const { context } = await setup({ sandboxSession });

      await context.sandbox();

      expect(describeCalls(sandboxSession)).toMatchInlineSnapshot(`
        {
          "commands": [
            "pwd",
            "mkdir -p "$WORK_DIR"",
          ],
          "writtenFiles": [],
        }
      `);
    });
  });
});
