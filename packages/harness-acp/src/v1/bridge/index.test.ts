import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { ACP_BRIDGE_CONFIGURATION_ENV } from './acp-v1-bridge-environment';

const state = vi.hoisted(() => ({
  emitted: [] as Record<string, unknown>[],
  start: {} as Record<string, unknown>,
  turnError: undefined as unknown,
  onSpawn: undefined as
    | (() => {
        stdin: PassThrough;
        stdout: PassThrough;
        stderr: PassThrough;
        kill: () => boolean;
      })
    | undefined,
}));

vi.mock('node:child_process', () => ({
  spawn: () => state.onSpawn!(),
}));

vi.mock('@ai-sdk/harness/bridge', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runBridge: async ({
    onStart,
  }: {
    onStart: (start: unknown, turn: unknown) => Promise<void>;
  }) => {
    try {
      await onStart(state.start, {
        abortSignal: new AbortController().signal,
        firstTurn: true,
        emit: (event: Record<string, unknown>) => state.emitted.push(event),
        emitWarning: () => {},
        emitError: () => {},
        bridgeLog: () => {},
        requestToolResult: async () => ({ output: {} }),
        requestToolApproval: async () => ({ approved: true }),
      });
    } catch (error) {
      state.turnError = error;
    }
  },
}));

let directory: string;
let originalArgv: string[];
let activeStreams: PassThrough[];

function setupFakeAgent({
  alwaysSendCursorTask = false,
}: {
  alwaysSendCursorTask?: boolean;
} = {}): {
  readonly initializeCapabilities: Array<unknown>;
  readonly cursorTaskAnswers: Array<unknown>;
} {
  const initializeCapabilities: Array<unknown> = [];
  const cursorTaskAnswers: Array<unknown> = [];

  state.onSpawn = () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    activeStreams.push(stdin, stdout, stderr);

    const send = (message: Record<string, unknown>) => {
      stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    };
    const sendText = ({
      sessionId,
      text,
    }: {
      sessionId: string;
      text: string;
    }) => {
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text },
          },
        },
      });
    };

    let subagents = false;
    const pendingRequests = new Map<string, (answer: unknown) => void>();
    const request = ({
      method,
      params,
    }: {
      method: string;
      params: Record<string, unknown>;
    }) => {
      const id = `agent-${pendingRequests.size + 1}`;
      send({ id, method, params });
      return new Promise<unknown>(resolve => pendingRequests.set(id, resolve));
    };

    const handle = async ({
      method,
      params,
    }: {
      method: string;
      params: Record<string, unknown>;
    }) => {
      switch (method) {
        case 'initialize': {
          const capabilities = params.clientCapabilities as
            | { subagents?: unknown; _meta?: { subagents?: unknown } }
            | undefined;
          subagents =
            capabilities?.subagents === true ||
            capabilities?._meta?.subagents === true;
          initializeCapabilities.push(capabilities);
          return {
            protocolVersion: params.protocolVersion,
            agentCapabilities: {
              loadSession: true,
              mcpCapabilities: { http: true },
              sessionCapabilities: subagents ? { subagents: {} } : {},
            },
          };
        }
        case 'session/new':
          return { sessionId: 'session-1' };
        case 'session/prompt': {
          const sessionId = params.sessionId as string;
          sendText({ sessionId, text: 'Started a background sub-agent.' });
          if (!subagents && !alwaysSendCursorTask) {
            return { stopReason: 'end_turn' };
          }
          const answer = await request({
            method: 'cursor/task',
            params: {
              toolCallId: 'tool-task-1',
              description: 'Find the port',
              prompt: 'Find the port the server listens on.',
              subagentType: 'explore',
              agentId: 'agent-a',
              durationMs: 1200,
            },
          });
          cursorTaskAnswers.push(answer);
          if (subagents) {
            sendText({ sessionId, text: 'BG_DONE' });
          }
          return { stopReason: 'end_turn' };
        }
        default:
          throw new Error(`Unsupported method ${method}`);
      }
    };

    const rl = createInterface({ input: stdin });
    rl.on('line', line => {
      if (line.trim().length === 0) return;
      const message = JSON.parse(line) as {
        id?: string;
        method?: string;
        params?: Record<string, unknown>;
        result?: unknown;
        error?: unknown;
      };
      if (message.method == null && message.id != null) {
        pendingRequests.get(message.id)?.(
          message.error == null
            ? { result: message.result }
            : { error: message.error },
        );
        return;
      }
      if (message.id == null || message.method == null) return;
      void handle({
        method: message.method,
        params: message.params ?? {},
      }).then(
        result => send({ id: message.id, result }),
        error =>
          send({
            id: message.id,
            error: { code: -32603, message: String(error) },
          }),
      );
    });

    return {
      stdin,
      stdout,
      stderr,
      kill: () => {
        rl.close();
        stdin.end();
        stdout.end();
        stderr.end();
        return true;
      },
    };
  };

  return { initializeCapabilities, cursorTaskAnswers };
}

function configureBridge({
  bridgeType,
  clientCapabilities = { _meta: { parameterizedModelPicker: true } },
}: {
  bridgeType: string;
  clientCapabilities?: Record<string, unknown>;
}): void {
  process.argv.splice(
    0,
    process.argv.length,
    'node',
    'bridge.mjs',
    '--workdir',
    directory,
    '--bridge-state-dir',
    directory,
    '--bridge-type',
    bridgeType,
  );
  vi.stubEnv('AI_SDK_ACP_CLIENT_APP_NAME', `ai-sdk-harness-${bridgeType}`);
  vi.stubEnv('AI_SDK_ACP_CLIENT_APP_VERSION', '0.0.0-test');
  vi.stubEnv(
    ACP_BRIDGE_CONFIGURATION_ENV,
    JSON.stringify({
      agent: { command: 'fake-acp-agent', args: [] },
      clientCapabilities,
    }),
  );
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'harness-acp-bridge-'));
  state.emitted = [];
  state.turnError = undefined;
  state.onSpawn = undefined;
  activeStreams = [];
  state.start = {
    type: 'start',
    prompt: [{ type: 'text', text: 'Run a background sub-agent.' }],
    tools: [],
    permissionMode: 'allow-all',
  };
  originalArgv = [...process.argv];
});

afterEach(async () => {
  for (const stream of activeStreams) stream.end();
  process.argv.splice(0, process.argv.length, ...originalArgv);
  vi.unstubAllEnvs();
  vi.resetModules();
  await rm(directory, { recursive: true, force: true });
});

test('holds the prompt for a Cursor background sub-agent and answers cursor/task', async () => {
  const observed = setupFakeAgent();
  configureBridge({ bridgeType: 'cursor' });

  await import('./index');

  expect(state.turnError).toBeUndefined();
  expect(
    state.emitted
      .filter(event => event.type === 'text-delta')
      .map(event => event.delta),
  ).toEqual(['Started a background sub-agent.', 'BG_DONE']);
  expect(observed.initializeCapabilities).toEqual([
    {
      subagents: true,
      _meta: {
        parameterizedModelPicker: true,
        subagents: true,
      },
    },
  ]);
  expect(observed.cursorTaskAnswers).toEqual([{ result: {} }]);
  expect(
    state.emitted.find(
      event =>
        event.type === 'raw' &&
        typeof event.rawValue === 'object' &&
        event.rawValue != null &&
        'method' in event.rawValue &&
        event.rawValue.method === 'cursor/task',
    ),
  ).toEqual({
    type: 'raw',
    rawValue: {
      method: 'cursor/task',
      params: {
        toolCallId: 'tool-task-1',
        description: 'Find the port',
        prompt: 'Find the port the server listens on.',
        subagentType: 'explore',
        agentId: 'agent-a',
        durationMs: 1200,
      },
    },
  });
  expect(state.emitted.at(-1)).toMatchObject({ type: 'finish' });
});

test('does not advertise subagents or register cursor/task for non-Cursor bridges', async () => {
  const observed = setupFakeAgent({ alwaysSendCursorTask: true });
  configureBridge({ bridgeType: 'other-acp', clientCapabilities: {} });

  await import('./index');

  expect(state.turnError).toBeUndefined();
  expect(
    state.emitted
      .filter(event => event.type === 'text-delta')
      .map(event => event.delta),
  ).toEqual(['Started a background sub-agent.']);
  expect(observed.initializeCapabilities).toEqual([{}]);
  expect(observed.cursorTaskAnswers).toEqual([
    {
      error: {
        code: -32601,
        data: { method: 'cursor/task' },
        message: '"Method not found": cursor/task',
      },
    },
  ]);
});
