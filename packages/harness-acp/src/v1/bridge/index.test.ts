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

function setupFakeAgent({ extensionMethod }: { extensionMethod: string }): {
  readonly initializeCapabilities: Array<unknown>;
  readonly extensionAnswers: Array<unknown>;
} {
  const initializeCapabilities: Array<unknown> = [];
  const extensionAnswers: Array<unknown> = [];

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
          initializeCapabilities.push(params.clientCapabilities);
          return {
            protocolVersion: params.protocolVersion,
            agentCapabilities: {
              loadSession: true,
              mcpCapabilities: { http: true },
            },
          };
        }
        case 'session/new':
          return { sessionId: 'session-1' };
        case 'session/prompt': {
          const sessionId = params.sessionId as string;
          sendText({ sessionId, text: 'Before extension request.' });
          const answer = await request({
            method: extensionMethod,
            params: {
              toolCallId: 'tool-task-1',
              description: 'Run background work',
              durationMs: 1200,
            },
          });
          extensionAnswers.push(answer);
          sendText({ sessionId, text: 'After extension request.' });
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

  return { initializeCapabilities, extensionAnswers };
}

function configureBridge({
  clientCapabilities = {},
  customExtensionMethods,
}: {
  clientCapabilities?: Record<string, unknown>;
  customExtensionMethods?: ReadonlyArray<string>;
} = {}): void {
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
    'example-acp',
  );
  vi.stubEnv('AI_SDK_ACP_CLIENT_APP_NAME', 'ai-sdk-harness-example');
  vi.stubEnv('AI_SDK_ACP_CLIENT_APP_VERSION', '0.0.0-test');
  vi.stubEnv(
    ACP_BRIDGE_CONFIGURATION_ENV,
    JSON.stringify({
      agent: { command: 'fake-acp-agent', args: [] },
      clientCapabilities,
      ...(customExtensionMethods == null ? {} : { customExtensionMethods }),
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
    prompt: [{ type: 'text', text: 'Run work.' }],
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

test('acknowledges configured extension request methods and forwards them as raw events', async () => {
  const observed = setupFakeAgent({ extensionMethod: 'example/task' });
  configureBridge({
    clientCapabilities: {
      subagents: true,
      _meta: { subagents: true },
    },
    customExtensionMethods: ['example/task'],
  });

  await import('./index');

  expect(state.turnError).toBeUndefined();
  expect(
    state.emitted
      .filter(event => event.type === 'text-delta')
      .map(event => event.delta),
  ).toEqual(['Before extension request.', 'After extension request.']);
  expect(observed.initializeCapabilities).toEqual([
    {
      subagents: true,
      _meta: { subagents: true },
    },
  ]);
  expect(observed.extensionAnswers).toEqual([{ result: {} }]);
  expect(
    state.emitted.find(
      event =>
        event.type === 'raw' &&
        typeof event.rawValue === 'object' &&
        event.rawValue != null &&
        'method' in event.rawValue &&
        event.rawValue.method === 'example/task',
    ),
  ).toEqual({
    type: 'raw',
    rawValue: {
      method: 'example/task',
      params: {
        toolCallId: 'tool-task-1',
        description: 'Run background work',
        durationMs: 1200,
      },
    },
  });
  expect(state.emitted.at(-1)).toMatchObject({ type: 'finish' });
});

test('returns methodNotFound for unconfigured extension request methods', async () => {
  const observed = setupFakeAgent({ extensionMethod: 'example/task' });
  configureBridge();

  await import('./index');

  expect(state.turnError).toBeUndefined();
  expect(observed.initializeCapabilities).toEqual([{}]);
  expect(observed.extensionAnswers).toEqual([
    {
      error: {
        code: -32601,
        data: { method: 'example/task' },
        message: '"Method not found": example/task',
      },
    },
  ]);
});
