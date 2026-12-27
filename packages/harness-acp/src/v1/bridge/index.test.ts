import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { ACP_BRIDGE_CONFIGURATION_ENV } from './acp-v1-bridge-environment';
import { INITIAL_CATALOG_REFRESH_TIMEOUT_MS } from './refresh-host-tool-catalog';

const state = vi.hoisted(() => ({
  abortController: new AbortController(),
  emitted: [] as Record<string, unknown>[],
  start: {} as Record<string, unknown>,
  turnError: undefined as unknown,
  // A turn to run after the first one, on the same bridge.
  nextStart: undefined as Record<string, unknown> | undefined,
  nextTurnError: undefined as unknown,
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
    const runTurn = ({
      start,
      abortSignal,
      firstTurn,
    }: {
      start: Record<string, unknown>;
      abortSignal: AbortSignal;
      firstTurn: boolean;
    }) =>
      onStart(start, {
        abortSignal,
        firstTurn,
        emit: (event: Record<string, unknown>) => state.emitted.push(event),
        emitWarning: () => {},
        emitError: () => {},
        bridgeLog: () => {},
        requestToolResult: async () => ({ output: {} }),
        requestToolApproval: async () => ({ approved: true }),
      });
    try {
      await runTurn({
        start: state.start,
        abortSignal: state.abortController.signal,
        firstTurn: true,
      });
    } catch (error) {
      state.turnError = error;
    }
    if (state.nextStart == null) return;
    try {
      await runTurn({
        start: state.nextStart,
        abortSignal: new AbortController().signal,
        firstTurn: false,
      });
    } catch (error) {
      state.nextTurnError = error;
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

/**
 * An agent that never lists the host tools, like one whose MCP servers are
 * still starting. It answers its prompt once the prompt is cancelled.
 */
function setupAgentWithoutHostTools(): { readonly methods: Array<string> } {
  const methods: Array<string> = [];

  state.onSpawn = () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    activeStreams.push(stdin, stdout, stderr);

    const send = (message: Record<string, unknown>) => {
      stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    };
    let finishPrompt: (() => void) | undefined;

    const rl = createInterface({ input: stdin });
    rl.on('line', line => {
      if (line.trim().length === 0) return;
      const message = JSON.parse(line) as {
        id?: string;
        method?: string;
        params?: Record<string, unknown>;
      };
      if (message.method == null) return;
      methods.push(message.method);
      switch (message.method) {
        case 'initialize': {
          send({
            id: message.id,
            result: {
              protocolVersion: message.params?.protocolVersion,
              agentCapabilities: { mcpCapabilities: { http: true } },
            },
          });
          break;
        }
        case 'session/new': {
          send({ id: message.id, result: { sessionId: 'session-1' } });
          break;
        }
        case 'session/prompt': {
          finishPrompt = () =>
            send({ id: message.id, result: { stopReason: 'cancelled' } });
          break;
        }
        case 'session/cancel': {
          finishPrompt?.();
          break;
        }
      }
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

  return { methods };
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
  state.abortController = new AbortController();
  state.emitted = [];
  state.turnError = undefined;
  state.nextStart = undefined;
  state.nextTurnError = undefined;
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
  vi.useRealTimers();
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

test('ends an aborted first prompt without waiting for the host tools', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const agent = setupAgentWithoutHostTools();
  configureBridge();
  state.start = {
    ...state.start,
    tools: [{ name: 'lookup', inputSchema: { type: 'object' } }],
  };

  const bridge = import('./index');
  await vi.waitFor(() => expect(agent.methods).toContain('session/prompt'));

  state.abortController.abort();
  await bridge;

  expect(agent.methods).toContain('session/cancel');
  expect(state.turnError).toBeUndefined();
  expect(state.emitted.at(-1)).toMatchObject({ type: 'finish' });
});

test('waits for the host tools again on the prompt after an aborted first prompt', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const agent = setupAgentWithoutHostTools();
  configureBridge();
  state.start = {
    ...state.start,
    tools: [{ name: 'lookup', inputSchema: { type: 'object' } }],
  };
  state.nextStart = state.start;

  const bridge = import('./index');
  await vi.waitFor(() => expect(agent.methods).toContain('session/prompt'));
  state.abortController.abort();

  // The next prompt reaches the agent although it has not listed the host
  // tools, and the bridge then waits for them like on a first prompt.
  await vi.waitFor(() =>
    expect(
      agent.methods.filter(method => method === 'session/prompt'),
    ).toHaveLength(2),
  );
  expect(state.turnError).toBeUndefined();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(state.nextTurnError).toBeUndefined();

  await vi.advanceTimersByTimeAsync(INITIAL_CATALOG_REFRESH_TIMEOUT_MS);
  await bridge;
  expect(state.nextTurnError).toMatchObject({
    name: 'AI_HarnessBridgeCapabilityUnsupportedError',
  });
});

test('waits longer than 10 seconds for the host tools on the first prompt', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const agent = setupAgentWithoutHostTools();
  configureBridge();
  state.start = {
    ...state.start,
    tools: [{ name: 'lookup', inputSchema: { type: 'object' } }],
  };

  const bridge = import('./index');
  await vi.waitFor(() => expect(agent.methods).toContain('session/prompt'));

  // A cold MCP start: the agent has not listed the host tools 12 seconds in.
  await vi.advanceTimersByTimeAsync(12_000);
  expect(state.turnError).toBeUndefined();

  await vi.advanceTimersByTimeAsync(INITIAL_CATALOG_REFRESH_TIMEOUT_MS);
  await bridge;
  expect(state.turnError).toMatchObject({
    name: 'AI_HarnessBridgeCapabilityUnsupportedError',
  });
});

test('streams unknown extension session updates immediately while a prompt waits silently', async () => {
  let releasePrompt: (() => void) | undefined;
  let sendExtensionUpdate:
    | ((update: Record<string, unknown>, sessionId?: string) => void)
    | undefined;

  state.onSpawn = () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    activeStreams.push(stdin, stdout, stderr);

    const send = (message: Record<string, unknown>) => {
      stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    };

    sendExtensionUpdate = (update, sessionId = 'session-1') => {
      send({
        method: 'session/update',
        params: {
          sessionId,
          update,
        },
      });
    };

    const rl = createInterface({ input: stdin });
    rl.on('line', line => {
      if (line.trim().length === 0) return;
      const message = JSON.parse(line) as {
        id?: string;
        method?: string;
        params?: Record<string, unknown>;
      };
      if (message.id == null || message.method == null) return;
      switch (message.method) {
        case 'initialize':
          send({
            id: message.id,
            result: {
              protocolVersion: message.params?.protocolVersion,
              agentCapabilities: { loadSession: true },
            },
          });
          return;
        case 'session/new':
          send({ id: message.id, result: { sessionId: 'session-1' } });
          return;
        case 'session/prompt': {
          const promptId = message.id;
          send({
            method: 'session/update',
            params: {
              sessionId: 'session-1',
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: { type: 'text', text: 'Starting background task.' },
              },
            },
          });
          sendExtensionUpdate?.({
            sessionUpdate: 'subagent_spawned',
            agentId: 'sub-1',
          });
          releasePrompt = () => {
            send({
              method: 'session/update',
              params: {
                sessionId: 'session-1',
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: { type: 'text', text: ' Done.' },
                },
              },
            });
            send({ id: promptId, result: { stopReason: 'end_turn' } });
          };
          return;
        }
        default:
          send({
            id: message.id,
            error: { code: -32601, message: `Unsupported ${message.method}` },
          });
      }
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

  configureBridge();
  const bridge = import('./index');

  await vi.waitFor(() =>
    expect(
      state.emitted.some(
        event =>
          event.type === 'raw' &&
          typeof event.rawValue === 'object' &&
          event.rawValue != null &&
          (event.rawValue as { sessionUpdate?: string }).sessionUpdate ===
            'subagent_spawned',
      ),
    ).toBe(true),
  );

  const textIndex = state.emitted.findIndex(
    event =>
      event.type === 'text-delta' &&
      event.delta === 'Starting background task.',
  );
  const spawnedIndex = state.emitted.findIndex(
    event =>
      event.type === 'raw' &&
      (event.rawValue as { sessionUpdate?: string })?.sessionUpdate ===
        'subagent_spawned',
  );
  expect(textIndex).toBeGreaterThanOrEqual(0);
  expect(spawnedIndex).toBeGreaterThan(textIndex);

  sendExtensionUpdate?.(
    { sessionUpdate: 'subagent_state_update', agentId: 'other', state: 'done' },
    'other-session',
  );
  sendExtensionUpdate?.({
    sessionUpdate: 'subagent_state_update',
    agentId: 'sub-1',
    state: 'completed',
  });

  await vi.waitFor(() =>
    expect(
      state.emitted.some(
        event =>
          event.type === 'raw' &&
          (event.rawValue as { sessionUpdate?: string })?.sessionUpdate ===
            'subagent_state_update',
      ),
    ).toBe(true),
  );
  expect(
    state.emitted.some(
      event =>
        event.type === 'raw' &&
        (event.rawValue as { agentId?: string })?.agentId === 'other',
    ),
  ).toBe(false);
  expect(state.emitted.some(event => event.type === 'finish')).toBe(false);

  releasePrompt?.();
  await bridge;
  expect(state.turnError).toBeUndefined();
  expect(state.emitted.at(-1)).toMatchObject({ type: 'finish' });
});
