import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2DriveContext,
  type HarnessV2LogAdapterEvent,
  type HarnessV2LogSubmissionEvent,
  type HarnessV2LogTurn,
  type HarnessV2ResolvedAuthentication,
  type HarnessV2StreamPart,
  type HarnessV2TrustPolicy,
  type HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CodexDrive } from './codex-drive';

const workDirFiles = vi.hoisted(() => ({
  readWorkDirInstructionsV2: vi.fn(async () => ({})),
  readWorkDirSkillsV2: vi.fn(async () => ({})),
  writeSkills: vi.fn(async () => ({
    changed: true,
    written: [],
    removed: [],
    unchanged: [],
  })),
}));
const previousServer = vi.hoisted(() => ({
  stopPreviousBridge: vi.fn(
    async (_options: { bridgeStateDir: string; bridgeType: string }) => {},
  ),
}));
vi.mock('@ai-sdk/harness/utils', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...workDirFiles,
  ...previousServer,
}));

const mcpClient = vi.hoisted(() => ({
  instructions: 'Search the docs before answering.',
  listTools: vi.fn(async () => ({
    tools: [
      {
        name: 'search',
        description: 'Searches the docs',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
      },
    ],
  })),
  callTool: vi.fn(
    async (call: { name: string; arguments: Record<string, unknown> }) => ({
      content: [
        { type: 'text', text: `Found ${String(call.arguments.query)}` },
      ],
    }),
  ),
  close: vi.fn(async () => {}),
}));
const createMCPClient = vi.hoisted(() =>
  vi.fn(
    async (_options: { transport: { url: string; headers?: unknown } }) =>
      mcpClient,
  ),
);
vi.mock('@ai-sdk/mcp', () => ({ createMCPClient }));

afterEach(() => {
  workDirFiles.readWorkDirInstructionsV2.mockClear();
  workDirFiles.readWorkDirSkillsV2.mockClear();
  workDirFiles.writeSkills.mockClear();
  createMCPClient.mockClear();
  mcpClient.close.mockClear();
  previousServer.stopPreviousBridge.mockClear();
});

const settings: HarnessV2TurnSettings = { skills: [], activeTools: [] };

/**
 * Developer instructions of a thread that started with the default settings.
 */
const threadInstructions =
  'Only respond with your `final` message once you have fully addressed the user request.';

const usage = {
  totalTokens: 120,
  inputTokens: 100,
  cachedInputTokens: 40,
  cacheWriteInputTokens: 0,
  outputTokens: 20,
  reasoningOutputTokens: 5,
};

/**
 * Message of the client or the fake app-server.
 */
type Message = Record<string, unknown> & {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
};

/**
 * Notifications that the fake app-server sends for a turn.
 */
type TurnScript = (options: {
  threadId: string;
  turnId: string;
  send: (message: Message) => void;
  response: (id: string) => Promise<Message>;
}) => void;

function prompt(options: {
  id: string;
  text: string;
  turnSettings?: HarnessV2TurnSettings;
}): HarnessV2LogSubmissionEvent {
  const { id, text, turnSettings = settings } = options;
  return {
    type: 'submission',
    id,
    data: {
      type: 'prompt',
      message: { content: text },
      settings: turnSettings,
    },
  };
}

function steer(options: {
  id: string;
  text: string;
}): HarnessV2LogSubmissionEvent {
  return {
    type: 'submission',
    id: options.id,
    data: { type: 'steer', message: { content: options.text } },
  };
}

/**
 * Notifications of a completed text turn.
 */
function textTurn(text: string): TurnScript {
  return ({ threadId, turnId, send }) => {
    const scope = { threadId, turnId };
    send({
      method: 'turn/started',
      params: { threadId, turn: started(turnId) },
    });
    send({
      method: 'item/started',
      params: { ...scope, item: { type: 'userMessage', id: 'user-1' } },
    });
    send({
      method: 'item/started',
      params: {
        ...scope,
        item: { type: 'agentMessage', id: 'msg-1', text: '' },
      },
    });
    for (const delta of text.split(' ')) {
      send({
        method: 'item/agentMessage/delta',
        params: { ...scope, itemId: 'msg-1', delta: `${delta} ` },
      });
    }
    send({
      method: 'item/completed',
      params: { ...scope, item: { type: 'agentMessage', id: 'msg-1', text } },
    });
    send({
      method: 'thread/tokenUsage/updated',
      params: { ...scope, tokenUsage: { last: usage, total: usage } },
    });
    send({
      method: 'turn/completed',
      params: { threadId, turn: { ...started(turnId), status: 'completed' } },
    });
  };
}

function started(turnId: string) {
  return { id: turnId, status: 'inProgress', error: null, items: [] };
}

/**
 * Fake `codex app-server` process: answers the handshake, thread and turn
 * requests, and plays a script of notifications for each turn.
 */
function createFakeCodex(options: {
  turns: TurnScript[];
  onInterrupt?: (send: (message: Message) => void) => void;

  /**
   * Answers a `turn/steer` request in place of the default success.
   */
  onSteer?: (options: {
    params: Record<string, unknown>;
    reply: (response: Message) => void;
    send: (message: Message) => void;
  }) => void;

  /**
   * Skills that `skills/list` reports, for each call.
   */
  skills?: (
    call: number,
  ) => Array<{ name: string; path: string; enabled: boolean }>;

  /**
   * Models that `model/list` reports.
   */
  models?: Array<{
    id: string;
    model: string;
    supportedReasoningEfforts: Array<{ reasoningEffort: string }>;
  }>;
}) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const received: Message[] = [];
  const spawned: Array<{ command: string; env?: Record<string, string> }> = [];
  const turns = [...options.turns];
  const waiters = new Map<string, (message: Message) => void>();
  let processes = 0;
  let skillLists = 0;
  const response = (id: string) =>
    new Promise<Message>(resolve => waiters.set(id, resolve));

  const spawn = vi.fn(
    async (spawnOptions: { command: string; env?: Record<string, string> }) => {
      spawned.push(spawnOptions);
      processes++;
      const stdout = new TransformStream<Uint8Array, Uint8Array>();
      const writer = stdout.writable.getWriter();
      let open = true;
      const send = (message: Message) => {
        if (open)
          void writer.write(encoder.encode(`${JSON.stringify(message)}\n`));
      };
      const exit = () => {
        if (!open) return;
        open = false;
        void writer.close();
      };
      let buffer = '';
      let turnNumber = 0;
      const stdin = new WritableStream<Uint8Array>({
        write(chunk) {
          buffer += decoder.decode(chunk, { stream: true });
          let newline = buffer.indexOf('\n');
          while (newline !== -1) {
            const message: Message = JSON.parse(buffer.slice(0, newline));
            buffer = buffer.slice(newline + 1);
            received.push(message);
            if (message.method == null)
              waiters.get(String(message.id))?.(message);
            answer(message);
            newline = buffer.indexOf('\n');
          }
        },
      });
      const answer = (message: Message) => {
        const { id, method, params } = message;
        if (method === 'initialize') send({ id, result: {} });
        if (method === 'thread/start' || method === 'thread/resume') {
          send({
            id,
            result: {
              thread: { id: (params?.threadId as string) ?? 'thread-1' },
              model: params?.model,
            },
          });
        }
        if (method === 'turn/start') {
          const turnId = `turn-${processes}-${++turnNumber}`;
          send({ id, result: { turn: { id: turnId } } });
          const script = turns.shift();
          if (script == null) return;
          script({
            threadId: params?.threadId as string,
            turnId,
            response,
            send: scripted => {
              if (scripted.method === 'exit') exit();
              else send(scripted);
            },
          });
        }
        if (method === 'turn/steer') {
          if (options.onSteer == null) {
            send({ id, result: { turnId: params?.expectedTurnId } });
          } else {
            options.onSteer({
              params: params ?? {},
              reply: reply => send({ id, ...reply }),
              send,
            });
          }
        }
        if (method === 'skills/list') {
          const skills = options.skills?.(skillLists++) ?? [];
          send({ id, result: { data: [{ cwd: '/work', skills }] } });
        }
        if (method === 'config/batchWrite') {
          send({ id, result: { status: 'ok' } });
        }
        if (method === 'thread/inject_items') {
          send({ id, result: {} });
        }
        if (method === 'model/list') {
          send({
            id,
            result: { data: options.models ?? [], nextCursor: null },
          });
        }
        if (method === 'turn/interrupt') {
          send({ id, result: {} });
          options.onInterrupt?.(send);
        }
      };
      return {
        stdin,
        stdout: stdout.readable,
        stderr: new ReadableStream<Uint8Array>({ start: c => c.close() }),
        wait: async () => ({ exitCode: 0 }),
        kill: vi.fn(async () => exit()),
      };
    },
  );

  return { spawn, received, spawned };
}

/**
 * Fake drive context with an in-memory log: an effect that delivers prompts
 * starts their turn, and `finishTurn()` finishes it.
 */
function createContext(options: {
  submissions: HarnessV2LogSubmissionEvent[];
  codex: ReturnType<typeof createFakeCodex>;
  turns?: HarnessV2LogTurn[];
  adapterEvents?: HarnessV2LogAdapterEvent[];
  authentication?: HarnessV2ResolvedAuthentication;
  trustPolicy?: Partial<HarnessV2TrustPolicy>;
  allowUngatedBuiltinTools?: boolean;
  headers?: Record<string, string>;
}) {
  const submissions = [...options.submissions];
  const turns: Array<{
    submissions: HarnessV2LogSubmissionEvent[];
    finish?: unknown;
  }> = [...(options.turns ?? [])] as never;
  const adapterEvents = [...(options.adapterEvents ?? [])];
  const delivered = new Set(
    turns.flatMap(turn => turn.submissions.map(s => s.id)),
  );
  const listeners = new Set<() => void>();
  const emitted: HarnessV2StreamPart[] = [];
  const stopController = new AbortController();
  const yieldController = new AbortController();

  const log: HarnessV2DriveContext['log'] = {
    append: vi.fn(async (event: HarnessV2LogAdapterEvent) => {
      if (adapterEvents.some(existing => existing.id === event.id)) {
        return false;
      }
      adapterEvents.push(event);
      return true;
    }),
    onAppend: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSubmissions: () => submissions,
    getUndeliveredSubmissions: () =>
      submissions.filter(submission => {
        if (delivered.has(submission.id)) return false;
        if (submission.data.type === 'cancel') {
          const current = turns.at(-1);
          return current != null && current.finish == null;
        }
        return true;
      }),
    getEffect: () => undefined,
    getEffects: () => [],
    getLatestTurn: () => turns.at(-1) as HarnessV2LogTurn | undefined,
    getCurrentTurn: () => {
      const turn = turns.at(-1);
      return turn?.finish == null ? (turn as HarnessV2LogTurn) : undefined;
    },
    getTurns: () => turns as never,
    getAdapterEvents: query =>
      adapterEvents.filter(
        event => query?.type == null || event.type === query.type,
      ),
  };

  const sandboxSession = {
    run: vi.fn(async ({ command }: { command: string }) => ({
      exitCode: 0,
      stdout: command.endsWith('pwd -P')
        ? `/canonical${/cd -- '([^']+)'/.exec(command)?.[1]}\n`
        : '/home/user',
      stderr: '',
    })),
    readTextFile: vi.fn(async (_options: { path: string }) => null),
    writeTextFile: vi.fn(
      async (_options: { path: string; content: string }) => {},
    ),
    spawn: options.codex.spawn,
    addRequestTransformations: vi.fn(
      async (_transformations: Array<{ transform: unknown }>) => {},
    ),
  };

  const context = {
    log,
    effect: vi.fn(
      async (effect: {
        name?: string;
        deliveredSubmissionIds?: string[];
        fn: () => unknown;
      }) => {
        const ids = effect.deliveredSubmissionIds ?? [];
        const prompts = submissions.filter(
          submission =>
            ids.includes(submission.id) && submission.data.type !== 'cancel',
        );
        const current = turns.at(-1);
        if (prompts.length > 0 && (current == null || current.finish != null)) {
          turns.push({ submissions: prompts });
        }
        for (const id of ids) delivered.add(id);
        return { type: 'result', value: await effect.fn() };
      },
    ),
    executeHostTool: vi.fn(),
    executeBuiltinTool: vi.fn(),
    executeMcpTool: vi.fn(),
    gateBuiltinTool: vi.fn(),
    sandbox: vi.fn(async () => ({ session: sandboxSession, workDir: '/work' })),
    authentication: vi.fn(
      async (): Promise<HarnessV2ResolvedAuthentication> =>
        options.authentication ?? {
          mode: 'direct',
          provider: 'openai',
          apiKey: 'sk-test-key',
          env: { OPENAI_API_KEY: 'sk-test-key' },
        },
    ),
    finishStep: vi.fn(
      async (_step: Parameters<HarnessV2DriveContext['finishStep']>[0]) => {},
    ),
    finishTurn: vi.fn(async (finish: unknown) => {
      const current = turns.at(-1);
      if (current != null) current.finish = finish;
      for (const submission of submissions) {
        if (submission.data.type === 'cancel') delivered.add(submission.id);
      }
    }),
    unsafeEmit: vi.fn((part: HarnessV2StreamPart) => emitted.push(part)),
    stopAbortSignal: stopController.signal,
    yieldAbortSignal: yieldController.signal,
    headers: options.headers,
    trustPolicy: {
      workDirAgentInstructions: false,
      workDirAgentSkills: false,
      workDirHarnessSettings: false,
      ...options.trustPolicy,
    },
    allowUngatedBuiltinTools: options.allowUngatedBuiltinTools,
  };

  return {
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial drive context for a test.
    context: context as unknown as HarnessV2DriveContext & typeof context,
    submissions,
    adapterEvents,
    emitted,
    sandboxSession,
    stop: () => stopController.abort(),
    notify: () => listeners.forEach(listener => listener()),
  };
}

/**
 * Methods of the client's requests that set up the handshake and the skills
 * of a turn.
 */
const SETUP_METHODS = new Set([
  'initialize',
  'initialized',
  'skills/list',
  'config/batchWrite',
]);

/**
 * Methods and parameters of the client's requests, without the handshake and
 * the skills setup.
 */
function requests(codex: ReturnType<typeof createFakeCodex>) {
  return codex.received
    .filter(
      message => message.method != null && !SETUP_METHODS.has(message.method),
    )
    .map(message => ({ method: message.method, params: message.params }));
}

/**
 * Adapter events without the random credential placeholder.
 */
function events(adapterEvents: HarnessV2LogAdapterEvent[]) {
  return adapterEvents
    .filter(event => event.type !== 'harness:codex-credential')
    .map(event => ({ type: event.type, data: event.data }));
}

const toolSettings: HarnessV2TurnSettings = {
  skills: [],
  activeTools: [
    {
      name: 'weather',
      description: 'Weather of a city',
      inputSchema: {
        type: 'object',
        properties: { city: { type: 'string' } },
      },
    },
    { name: 'notes.add', description: 'Adds a note' },
  ],
};

/**
 * Dynamic tool call item of Codex.
 */
function toolItem(options: {
  id: string;
  namespace?: string;
  tool: string;
  args: Record<string, unknown>;
  status?: string;
}) {
  return {
    type: 'dynamicToolCall',
    id: options.id,
    ...(options.namespace != null && { namespace: options.namespace }),
    tool: options.tool,
    arguments: options.args,
    status: options.status ?? 'inProgress',
  };
}

/**
 * Notifications and the request of a dynamic tool call that completes once
 * the client answered it.
 */
async function callTool(options: {
  threadId: string;
  turnId: string;
  send: (message: Message) => void;
  response: (id: string) => Promise<Message>;
  id: string;
  namespace?: string;
  tool: string;
  args: Record<string, unknown>;
}): Promise<Message> {
  const { threadId, turnId, send, response, id, namespace, tool, args } =
    options;
  const scope = { threadId, turnId };
  send({
    method: 'item/started',
    params: { ...scope, item: toolItem({ id, namespace, tool, args }) },
  });
  const answered = response(`request-${id}`);
  send({
    id: `request-${id}`,
    method: 'item/tool/call',
    params: {
      ...scope,
      callId: id,
      ...(namespace != null && { namespace }),
      tool,
      arguments: args,
    },
  });
  const answer = await answered;
  send({
    method: 'item/completed',
    params: {
      ...scope,
      item: toolItem({ id, namespace, tool, args, status: 'completed' }),
    },
  });
  return answer;
}

/**
 * Approved gate of a built-in tool call.
 */
function approvedGate() {
  return {
    type: 'approved' as const,
    partial: vi.fn(async () => {}),
    result: vi.fn(async (_value: unknown) => {}),
    error: vi.fn(async (_error: unknown) => {}),
  };
}

/**
 * Command execution item of Codex.
 */
function commandItem(options: {
  id: string;
  command: string;
  status?: string;
  output?: string;
  exitCode?: number;
}) {
  return {
    type: 'commandExecution',
    id: options.id,
    command: options.command,
    cwd: '/work',
    status: options.status ?? 'inProgress',
    aggregatedOutput: options.output ?? null,
    exitCode: options.exitCode ?? null,
  };
}

/**
 * Notifications and the approval request of a command, which completes once
 * the client accepted it, or ends declined.
 */
async function runCommand(options: {
  threadId: string;
  turnId: string;
  send: (message: Message) => void;
  response: (id: string) => Promise<Message>;
  id: string;
  command: string;
}): Promise<Message> {
  const { threadId, turnId, send, response, id, command } = options;
  const scope = { threadId, turnId };
  send({
    method: 'item/started',
    params: { ...scope, item: commandItem({ id, command }) },
  });
  const answered = response(`approval-${id}`);
  send({
    id: `approval-${id}`,
    method: 'item/commandExecution/requestApproval',
    params: { ...scope, itemId: id, kind: 'command', command, cwd: '/work' },
  });
  const answer = await answered;
  const accepted =
    (answer.result as { decision?: string } | undefined)?.decision === 'accept';
  send({
    method: 'item/completed',
    params: {
      ...scope,
      item: commandItem({
        id,
        command,
        status: accepted ? 'completed' : 'declined',
        output: accepted ? 'out\n' : undefined,
        exitCode: accepted ? 0 : undefined,
      }),
    },
  });
  return answer;
}

describe('CodexDrive', () => {
  test('runs a prompt as a Codex turn and streams its answer', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hello there')] });
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Say hello' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(emitted).toMatchInlineSnapshot(`
      [
        {
          "id": "msg-1",
          "type": "text-start",
        },
        {
          "delta": "Hello ",
          "id": "msg-1",
          "type": "text-delta",
        },
        {
          "delta": "there ",
          "id": "msg-1",
          "type": "text-delta",
        },
        {
          "id": "msg-1",
          "type": "text-end",
        },
      ]
    `);
    expect(context.finishStep.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "finishReason": {
              "raw": "completed",
              "unified": "stop",
            },
            "stepNumber": 0,
            "usage": {
              "inputTokens": {
                "cacheRead": 40,
                "cacheWrite": 0,
                "noCache": 60,
                "total": 100,
              },
              "outputTokens": {
                "reasoning": 5,
                "text": 15,
                "total": 20,
              },
              "raw": {
                "cacheWriteInputTokens": 0,
                "cachedInputTokens": 40,
                "inputTokens": 100,
                "outputTokens": 20,
                "reasoningOutputTokens": 5,
                "totalTokens": 120,
              },
            },
          },
        ],
      ]
    `);
    expect(context.finishTurn.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "finishReason": {
              "raw": "completed",
              "unified": "stop",
            },
            "totalUsage": {
              "inputTokens": {
                "cacheRead": 40,
                "cacheWrite": 0,
                "noCache": 60,
                "total": 100,
              },
              "outputTokens": {
                "reasoning": 5,
                "text": 15,
                "total": 20,
              },
            },
          },
        ],
      ]
    `);
    expect(requests(codex)).toMatchInlineSnapshot(`
      [
        {
          "method": "thread/start",
          "params": {
            "approvalPolicy": "untrusted",
            "config": {
              "model_reasoning_summary": "detailed",
              "web_search": "disabled",
            },
            "cwd": "/work",
            "developerInstructions": "Only respond with your \`final\` message once you have fully addressed the user request.",
            "dynamicTools": [],
            "model": "gpt-5.5",
            "sandbox": "danger-full-access",
          },
        },
        {
          "method": "turn/start",
          "params": {
            "input": [
              {
                "text": "Say hello",
                "text_elements": [],
                "type": "text",
              },
            ],
            "model": "gpt-5.5",
            "threadId": "thread-1",
          },
        },
      ]
    `);
    expect(events(adapterEvents)).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "instructions": "Only respond with your \`final\` message once you have fully addressed the user request.",
            "threadId": "thread-1",
            "tools": [],
          },
          "type": "harness:codex-thread",
        },
        {
          "data": {
            "codexTurnId": "turn-1-1",
            "turnKey": "p1",
          },
          "type": "harness:codex-turn",
        },
        {
          "data": {
            "stepNumber": 0,
            "turnKey": "p1",
            "usage": {
              "inputTokens": {
                "cacheRead": 40,
                "cacheWrite": 0,
                "noCache": 60,
                "total": 100,
              },
              "outputTokens": {
                "reasoning": 5,
                "text": 15,
                "total": 20,
              },
              "raw": {
                "cacheWriteInputTokens": 0,
                "cachedInputTokens": 40,
                "inputTokens": 100,
                "outputTokens": 20,
                "reasoningOutputTokens": 5,
                "totalTokens": 120,
              },
            },
          },
          "type": "harness:codex-step",
        },
      ]
    `);
  });

  test('stops the app-server that an earlier drive left running before resetting Codex home and starting its own', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context, sandboxSession } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
    });
    const baseRun = sandboxSession.run.getMockImplementation()!;
    sandboxSession.run.mockImplementation(async call => {
      const result = await baseRun(call);
      if (call.command.endsWith('pwd -P')) {
        return { ...result, stdout: `bridge-alive\n${result.stdout}` };
      }
      return result;
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      previousServer.stopPreviousBridge.mock.calls.map(([options]) => ({
        bridgeStateDir: options.bridgeStateDir,
        bridgeType: options.bridgeType,
      })),
    ).toMatchInlineSnapshot(`
      [
        {
          "bridgeStateDir": "/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home",
          "bridgeType": "codex-app-server",
        },
      ]
    `);
    const postStopResetIndex = sandboxSession.run.mock.calls.findLastIndex(
      ([call]) => call.command.includes('rules/require-approval.rules'),
    );
    expect(postStopResetIndex).toBeGreaterThanOrEqual(0);
    expect(
      previousServer.stopPreviousBridge.mock.invocationCallOrder[0],
    ).toBeLessThan(
      sandboxSession.run.mock.invocationCallOrder[postStopResetIndex],
    );
    expect(
      previousServer.stopPreviousBridge.mock.invocationCallOrder[0],
    ).toBeLessThan(codex.spawn.mock.invocationCallOrder[0]);
  });

  test('skips stopPreviousBridge when resetCodexHome reports no running previous app-server', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(previousServer.stopPreviousBridge).not.toHaveBeenCalled();
  });

  test('starts the app-server with a placeholder key and a session Codex home', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context, adapterEvents, sandboxSession } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    const credential = adapterEvents.find(
      event => event.type === 'harness:codex-credential',
    );
    const { placeholder } = credential!.data as { placeholder: string };
    const spawned = JSON.stringify(codex.spawned).replaceAll(
      placeholder,
      '<placeholder>',
    );
    expect(spawned).not.toContain('sk-test-key');
    expect(JSON.parse(spawned)).toMatchInlineSnapshot(`
      [
        {
          "command": "printf '{"type":"codex-app-server","pid":%d}' "$$" > '/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home/bridge-meta.json' && exec '/home/user/.ai-sdk-harness/.harness-bootstrap/codex/node_modules/.bin/codex' '-c' 'model_provider="aisdk"' '-c' 'model_providers.aisdk={name="AI SDK",base_url="https://api.openai.com/v1",env_key="CODEX_API_KEY",wire_api="responses",supports_websockets=false,http_headers={User-Agent="ai-sdk-harness-codex/0.0.0-test",x-client-app="ai-sdk-harness-codex/0.0.0-test"}}' '-c' 'features.apps=false' '-c' 'features.browser_use=false' '-c' 'features.computer_use=false' '-c' 'features.goals=false' '-c' 'features.hooks=false' '-c' 'features.image_generation=false' '-c' 'features.in_app_browser=false' '-c' 'features.multi_agent=false' '-c' 'features.plugins=false' '-c' 'features.remote_plugin=false' '-c' 'features.skill_search=false' '-c' 'features.sleep_tool=false' '-c' 'features.tool_suggest=false' '-c' 'features.unified_exec=false' '-c' 'features.unified_exec_tty=false' '-c' 'features.view_image=false' '-c' 'features.default_mode_request_user_input=true' '-c' 'project_root_markers=[]' '-c' 'projects."/work".trust_level="untrusted"' '-c' 'notify=[]' '-c' 'project_doc_max_bytes=0' '-c' 'log_dir="/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home/log"' 'app-server' '--stdio'",
          "env": {
            "CODEX_API_KEY": "<placeholder>",
            "CODEX_HOME": "/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home",
          },
          "stdin": true,
          "workingDirectory": "/work",
        },
      ]
    `);
    expect(sandboxSession.run.mock.calls.map(([call]) => call.command))
      .toMatchInlineSnapshot(`
        [
          "printf "%s" "$HOME"",
          "mkdir -p -- '/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home' && cd -- '/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home' && rm -rf -- 'AGENTS.md' 'AGENTS.override.md' 'config.toml' 'hooks.json' 'managed_config.toml' 'requirements.toml' 'rules' 'skills' && mkdir -p -- rules && printf '%s' 'prefix_rule(
          pattern = [["base64","cat","cd","cut","echo","expr","false","find","git","grep","head","id","ls","nl","numfmt","paste","pwd","rev","rg","sed","seq","stat","tac","tail","tr","true","uname","uniq","wc","which","whoami"]],
          decision = "prompt",
        )
        ' > rules/require-approval.rules && if [ -e bridge-meta.json ]; then
          _meta=$(cat bridge-meta.json 2>/dev/null || true)
          _pid=$(printf '%s' "$_meta" | sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\\([0-9][0-9]*\\).*/\\1/p')
          if [ -z "$_pid" ] || [ -e "/proc/$_pid" ] || kill -0 "$_pid" 2>/dev/null; then
            printf '%s\\n' 'bridge-alive'
          fi
        fi && pwd -P",
        ]
      `);
  });

  test('gives Codex only the skills of the turn and turns off the others before the turn starts', async () => {
    const home =
      '/canonical/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home';
    const codex = createFakeCodex({
      turns: [textTurn('Hi')],
      skills: call => [
        {
          name: 'deploy',
          path: `${home}/skills/deploy/SKILL.md`,
          enabled: true,
        },
        {
          name: 'planted',
          path: '/work/.agents/skills/planted/SKILL.md',
          enabled: call === 0,
        },
        {
          name: 'user',
          path: '/home/user/.agents/skills/user/SKILL.md',
          enabled: false,
        },
      ],
    });
    const { context, sandboxSession } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: {
            ...settings,
            instructions: 'Be brief.',
            skills: [
              { name: 'deploy', description: 'Deploys.', content: 'Run it.' },
            ],
          },
        }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(workDirFiles.readWorkDirInstructionsV2).not.toHaveBeenCalled();
    expect(workDirFiles.readWorkDirSkillsV2).not.toHaveBeenCalled();
    expect(
      codex.received
        .filter(message => message.method != null)
        .map(message => message.method),
    ).toMatchInlineSnapshot(`
      [
        "initialize",
        "initialized",
        "thread/start",
        "skills/list",
        "config/batchWrite",
        "skills/list",
        "turn/start",
      ]
    `);
    expect(
      codex.received
        .filter(
          message =>
            message.method === 'skills/list' ||
            message.method === 'config/batchWrite',
        )
        .map(message => message.params),
    ).toMatchInlineSnapshot(`
      [
        {
          "cwds": [
            "/work",
          ],
          "forceReload": true,
        },
        {
          "edits": [],
          "reloadUserConfig": true,
        },
        {
          "cwds": [
            "/work",
          ],
          "forceReload": true,
        },
      ]
    `);
    expect(
      requests(codex).find(request => request.method === 'thread/start')?.params
        ?.developerInstructions,
    ).toMatchInlineSnapshot(`
      "Be brief.

      Only respond with your \`final\` message once you have fully addressed the user request."
    `);
    const writes = sandboxSession.writeTextFile.mock.calls.map(
      ([call]) => call,
    );
    expect(writes.map(call => call.path)).toMatchInlineSnapshot(`
      [
        "/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home/config.toml",
      ]
    `);
    expect(workDirFiles.writeSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        homePath: '/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home',
        skillsDir: 'skills',
        skills: [expect.objectContaining({ name: 'deploy' })],
      }),
    );
    const resetCommand = sandboxSession.run.mock.calls.find(([call]) =>
      call.command.includes('rules/require-approval.rules'),
    )?.[0].command;
    expect(resetCommand).toContain('decision = "prompt"');
    expect(resetCommand).toContain('"cat"');
    expect(writes.at(-1)?.content).toMatchInlineSnapshot(`
      "[skills]
      config = [{path="/work/.agents/skills/planted/SKILL.md",enabled=false},{path="/home/user/.agents/skills/user/SKILL.md",enabled=false}]
      "
    `);
  });

  test('fails the turn without starting it when Codex keeps a skill on that the turn does not have', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('Hi')],
      skills: () => [
        {
          name: 'planted',
          path: '/work/.agents/skills/planted/SKILL.md',
          enabled: true,
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
    });

    await expect(
      new CodexDrive({ context, sessionId: 'session-1' }).run(),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex did not turn off the skill at /work/.agents/skills/planted/SKILL.md, which the session does not have.]`,
    );
    expect(requests(codex).map(request => request.method)).toEqual([
      'thread/start',
    ]);
  });

  test('adds the trusted instruction file of the work directory to the developer instructions', async () => {
    workDirFiles.readWorkDirInstructionsV2.mockResolvedValueOnce({
      'AGENTS.override.md': 'Use bun.',
      'AGENTS.md': 'Use pnpm.',
    });
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
      trustPolicy: { workDirAgentInstructions: true },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(workDirFiles.readWorkDirInstructionsV2).toHaveBeenCalledWith(
      expect.objectContaining({
        filePaths: ['AGENTS.override.md', 'AGENTS.md'],
      }),
    );
    expect(workDirFiles.readWorkDirSkillsV2).not.toHaveBeenCalled();
    expect(
      requests(codex).find(request => request.method === 'thread/start')?.params
        ?.developerInstructions,
    ).toMatchInlineSnapshot(`
      "# AGENTS.md instructions for /work

      <INSTRUCTIONS>
      Use bun.
      </INSTRUCTIONS>

      Only respond with your \`final\` message once you have fully addressed the user request."
    `);
  });

  test('gives Codex the trusted skills of the work directory next to the skills of the turn', async () => {
    workDirFiles.readWorkDirSkillsV2.mockResolvedValueOnce({
      '.agents/skills': [
        { name: 'deploy', description: 'Deploys.', content: 'Run deploy.' },
        { name: 'secret', description: 'Overridden.', content: 'Work dir.' },
      ],
      '.codex/skills': [
        { name: 'deploy', description: 'Duplicate.', content: 'Ignored.' },
      ],
    });
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: {
            ...settings,
            skills: [
              { name: 'secret', description: 'Secret.', content: 'PELICAN-42' },
            ],
          },
        }),
      ],
      codex,
      trustPolicy: { workDirAgentSkills: true },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(workDirFiles.readWorkDirSkillsV2).toHaveBeenCalledWith(
      expect.objectContaining({
        directoryPaths: ['.agents/skills', '.codex/skills'],
        includeReferenceFiles: true,
      }),
    );
    expect(workDirFiles.readWorkDirInstructionsV2).not.toHaveBeenCalled();
    expect(workDirFiles.writeSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        homePath: '/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home',
        skillsDir: 'skills',
        trailingNewline: true,
        skills: [
          expect.objectContaining({
            name: 'secret',
            description: 'Secret.',
            content: 'PELICAN-42',
          }),
          expect.objectContaining({
            name: 'deploy',
            description: 'Deploys.',
            content: 'Run deploy.',
          }),
        ],
      }),
    );
  });

  test('rejects a trust policy that trusts harness settings files', async () => {
    const codex = createFakeCodex({ turns: [] });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
      trustPolicy: { workDirHarnessSettings: true },
    });

    await expect(
      new CodexDrive({ context, sessionId: 'session-1' }).run(),
    ).rejects.toThrow(HarnessCapabilityUnsupportedError);
    expect(context.sandbox).not.toHaveBeenCalled();
    expect(codex.spawn).not.toHaveBeenCalled();
  });

  test('gives Codex the tools of the MCP servers of the first turn and runs their calls on the host', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                tool: 'mcp_docs__search',
                args: { query: 'steering' },
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted, adapterEvents } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Docs?',
          turnSettings: {
            ...settings,
            mcpServers: {
              docs: {
                url: 'https://mcp.example.com/mcp',
                headers: { authorization: 'Bearer mcp-secret' },
              },
            },
          },
        }),
      ],
      codex,
    });
    context.executeMcpTool.mockImplementation(
      async (call: {
        execute: (options: { abortSignal: AbortSignal }) => Promise<unknown>;
      }) => ({
        type: 'result',
        value: await call.execute({
          abortSignal: new AbortController().signal,
        }),
      }),
    );

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    const start = requests(codex).find(
      request => request.method === 'thread/start',
    );
    expect(start?.params?.dynamicTools).toMatchInlineSnapshot(`
      [
        {
          "description": "Searches the docs",
          "inputSchema": {
            "properties": {
              "query": {
                "type": "string",
              },
            },
            "type": "object",
          },
          "name": "mcp_docs__search",
          "type": "function",
        },
      ]
    `);
    expect(start?.params?.developerInstructions).toMatchInlineSnapshot(`
      "Search the docs before answering.

      Only respond with your \`final\` message once you have fully addressed the user request."
    `);
    expect(context.effect.mock.calls.map(([effect]) => effect.name))
      .toMatchInlineSnapshot(`
      [
        "codex.turn",
        "mcp.discovery",
      ]
    `);
    expect(context.executeMcpTool.mock.calls[0]?.[0]).toMatchObject({
      toolCallId: 'call-1',
      toolName: 'mcp__docs__search',
      input: { query: 'steering' },
    });
    expect(answers[0]?.result).toMatchInlineSnapshot(`
      {
        "contentItems": [
          {
            "text": "Found steering",
            "type": "inputText",
          },
        ],
        "success": true,
      }
    `);
    expect(
      emitted
        .filter(part => part.type === 'tool-call')
        .map(part => part.toolName),
    ).toMatchInlineSnapshot(`
      [
        "mcp__docs__search",
      ]
    `);
    expect(createMCPClient.mock.calls[0]?.[0].transport).toMatchInlineSnapshot(`
      {
        "headers": {
          "authorization": "Bearer mcp-secret",
        },
        "type": "http",
        "url": "https://mcp.example.com/mcp",
      }
    `);
    expect(JSON.stringify([adapterEvents, requests(codex)])).not.toContain(
      'mcp-secret',
    );
    expect(mcpClient.close).toHaveBeenCalled();
  });

  test('forwards deferLoading: true in dynamicTools namespaces for host tools and MCP servers and omits it when false or undefined', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: { id: turnId, status: 'inProgress' } },
            });
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-host',
                namespace: 'host_tools',
                tool: 'deferred_host',
                args: { query: 'kb' },
              }),
            );
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-mcp',
                namespace: 'mcp_docs',
                tool: 'search',
                args: { query: 'defer' },
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Search deferred tools',
          turnSettings: {
            ...settings,
            activeTools: [
              {
                name: 'eager_unset',
                description: 'Eager host tool (unset)',
                inputSchema: { type: 'object' },
              },
              {
                name: 'eager_false',
                description: 'Eager host tool (false)',
                inputSchema: { type: 'object' },
                deferLoading: false,
              },
              {
                name: 'deferred_host',
                description: 'Deferred host tool',
                inputSchema: { type: 'object' },
                deferLoading: true,
              },
            ],
            mcpServers: {
              docs: {
                url: 'https://mcp.example.com/docs',
                deferLoading: true,
              },
              status: {
                url: 'https://mcp.example.com/status',
                deferLoading: false,
              },
            },
          },
        }),
      ],
      codex,
    });
    context.executeHostTool.mockResolvedValue({
      type: 'result',
      value: { raw: { ok: true } },
    });
    context.executeMcpTool.mockImplementation(
      async (call: {
        execute: (options: { abortSignal: AbortSignal }) => Promise<unknown>;
      }) => ({
        type: 'result',
        value: await call.execute({
          abortSignal: new AbortController().signal,
        }),
      }),
    );

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    const start = requests(codex).find(
      request => request.method === 'thread/start',
    );
    expect(start?.params?.dynamicTools).toEqual([
      {
        type: 'function',
        name: 'eager_unset',
        description: 'Eager host tool (unset)',
        inputSchema: { type: 'object' },
      },
      {
        type: 'function',
        name: 'eager_false',
        description: 'Eager host tool (false)',
        inputSchema: { type: 'object' },
      },
      {
        type: 'namespace',
        name: 'host_tools',
        description: 'Deferred host tools.',
        tools: [
          {
            type: 'function',
            name: 'deferred_host',
            description: 'Deferred host tool',
            inputSchema: { type: 'object' },
            deferLoading: true,
          },
        ],
      },
      {
        type: 'namespace',
        name: 'mcp_docs',
        description: 'Search the docs before answering.',
        tools: [
          {
            type: 'function',
            name: 'search',
            description: 'Searches the docs',
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
            },
            deferLoading: true,
          },
        ],
      },
      {
        type: 'function',
        name: 'mcp_status__search',
        description: 'Searches the docs',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
      },
    ]);
    expect(context.executeHostTool.mock.calls[0]?.[0]).toMatchObject({
      toolCallId: 'call-host',
      toolName: 'deferred_host',
      input: { query: 'kb' },
    });
    expect(context.executeMcpTool.mock.calls[0]?.[0]).toMatchObject({
      toolCallId: 'call-mcp',
      toolName: 'mcp__docs__search',
      input: { query: 'defer' },
    });
    expect(
      emitted
        .filter(part => part.type === 'tool-call')
        .map(part => part.toolName),
    ).toEqual(['deferred_host', 'mcp__docs__search']);
    expect(answers[0]?.result).toMatchObject({ success: true });
    expect(answers[1]?.result).toMatchObject({ success: true });
  });

  test('denies a call of an MCP tool whose server a later turn does not have', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                tool: 'mcp_docs__search',
                args: { query: 'steering' },
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p2', text: 'Docs?' })],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: {
            threadId: 'thread-1',
            tools: [
              { name: 'mcp_docs__search', toolName: 'mcp__docs__search' },
            ],
            instructions: threadInstructions,
          },
        },
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers[0]?.result).toMatchInlineSnapshot(`
      {
        "contentItems": [
          {
            "text": "Tool 'mcp__docs__search' is disabled by tool filtering.",
            "type": "inputText",
          },
        ],
        "success": false,
      }
    `);
    expect(context.executeMcpTool).not.toHaveBeenCalled();
    expect(createMCPClient).not.toHaveBeenCalled();
  });

  test('finishes a step once its model call ended and its tool calls completed', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          const command = {
            type: 'commandExecution',
            id: 'call-1',
            command: "/bin/bash -lc 'ls'",
            cwd: '/work',
            status: 'inProgress',
          };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: { ...scope, itemId: 'msg-1', delta: 'Listing.' },
          });
          send({
            method: 'item/completed',
            params: {
              ...scope,
              item: { type: 'agentMessage', id: 'msg-1', text: 'Listing.' },
            },
          });
          send({ method: 'item/started', params: { ...scope, item: command } });
          send({
            method: 'thread/tokenUsage/updated',
            params: { ...scope, tokenUsage: { last: usage } },
          });
          send({
            method: 'item/completed',
            params: { ...scope, item: { ...command, status: 'completed' } },
          });
          send({
            method: 'item/completed',
            params: {
              ...scope,
              item: { type: 'agentMessage', id: 'msg-2', text: 'Done.' },
            },
          });
          send({
            method: 'thread/tokenUsage/updated',
            params: {
              ...scope,
              tokenUsage: { last: { ...usage, inputTokens: 200 } },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'List files' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      context.finishStep.mock.calls.map(([step]) => ({
        stepNumber: step.stepNumber,
        finishReason: step.finishReason,
        inputTokens: step.usage.inputTokens.total,
      })),
    ).toMatchInlineSnapshot(`
      [
        {
          "finishReason": {
            "raw": undefined,
            "unified": "tool-calls",
          },
          "inputTokens": 100,
          "stepNumber": 0,
        },
        {
          "finishReason": {
            "raw": "completed",
            "unified": "stop",
          },
          "inputTokens": 200,
          "stepNumber": 1,
        },
      ]
    `);
    expect(context.finishTurn.mock.calls[0]?.[0]).toMatchInlineSnapshot(`
      {
        "finishReason": {
          "raw": "completed",
          "unified": "stop",
        },
        "totalUsage": {
          "inputTokens": {
            "cacheRead": 80,
            "cacheWrite": 0,
            "noCache": 220,
            "total": 300,
          },
          "outputTokens": {
            "reasoning": 10,
            "text": 30,
            "total": 40,
          },
        },
      }
    `);
    expect(emitted.map(part => part.type)).toMatchInlineSnapshot(`
      [
        "text-start",
        "text-delta",
        "text-end",
        "text-start",
        "text-delta",
        "text-end",
      ]
    `);
  });

  test('prefixes the model for AI Gateway', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: { ...settings, model: 'gpt-5.4' },
        }),
      ],
      codex,
      authentication: {
        mode: 'ai-gateway',
        baseUrl: 'https://ai-gateway.vercel.sh',
        apiKey: 'gateway-key',
      },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).map(request => [request.method, request.params?.model]),
    ).toMatchInlineSnapshot(`
      [
        [
          "thread/start",
          "openai/gpt-5.4",
        ],
        [
          "turn/start",
          "openai/gpt-5.4",
        ],
      ]
    `);
    expect(JSON.stringify(codex.spawned)).not.toContain('gateway-key');
  });

  test('runs the turns of later prompts on the same thread', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('One'), textTurn('Two')],
    });
    const { context, submissions } = createContext({
      submissions: [prompt({ id: 'p1', text: 'First' })],
      codex,
    });
    context.finishTurn.mockImplementationOnce(async finish => {
      const turn = context.log.getCurrentTurn() as { finish?: unknown };
      turn.finish = finish;
      submissions.push(prompt({ id: 'p2', text: 'Second' }));
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(codex.spawn).toHaveBeenCalledTimes(1);
    expect(
      requests(codex).map(request => [
        request.method,
        request.params?.threadId,
        (request.params?.input as Array<{ text: string }> | undefined)?.[0]
          ?.text,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "thread/start",
          undefined,
          undefined,
        ],
        [
          "turn/start",
          "thread-1",
          "First",
        ],
        [
          "turn/start",
          "thread-1",
          "Second",
        ],
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(2);
  });

  test('interrupts the Codex turn when a cancel arrives', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: { threadId, turnId, itemId: 'msg-1', delta: 'Working' },
          });
          setTimeout(() => {
            harness.submissions.push({
              type: 'submission',
              id: 'c1',
              data: { type: 'cancel' },
            });
            harness.notify();
          }, 10);
        },
      ],
      onInterrupt: send =>
        send({
          method: 'turn/completed',
          params: {
            threadId: 'thread-1',
            turn: { ...started('turn-1-1'), status: 'interrupted' },
          },
        }),
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(requests(codex).map(request => request.method))
      .toMatchInlineSnapshot(`
      [
        "thread/start",
        "turn/start",
        "turn/interrupt",
      ]
    `);
    expect(harness.emitted.map(part => part.type)).toMatchInlineSnapshot(`
      [
        "text-start",
        "text-delta",
        "text-end",
      ]
    `);
    expect(harness.context.finishStep.mock.calls[0]?.[0].finishReason)
      .toMatchInlineSnapshot(`
        {
          "raw": undefined,
          "unified": "cancelled",
        }
      `);
    expect(harness.context.finishTurn.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "finishReason": {
              "raw": undefined,
              "unified": "cancelled",
            },
            "totalUsage": {
              "inputTokens": {
                "cacheRead": undefined,
                "cacheWrite": undefined,
                "noCache": undefined,
                "total": undefined,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": undefined,
              },
            },
          },
        ],
      ]
    `);
  });

  test('starts no Codex turn when a cancel arrives while the thread is prepared', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('Hi')],
      skills: () => {
        harness.submissions.push({
          type: 'submission',
          id: 'c1',
          data: { type: 'cancel' },
        });
        harness.notify();
        return [];
      },
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(requests(codex).map(request => request.method)).not.toContain(
      'turn/start',
    );
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('does not run a tool call that Codex makes after a cancel', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            harness.submissions.push({
              type: 'submission',
              id: 'c1',
              data: { type: 'cancel' },
            });
            harness.notify();
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                tool: 'mcp_docs__search',
                args: { query: 'steering' },
              }),
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-2',
                tool: 'weather',
                args: { city: 'Paris' },
              }),
            );
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'interrupted' },
              },
            });
          })();
        },
      ],
    });
    const harness = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Docs?',
          turnSettings: {
            ...toolSettings,
            mcpServers: { docs: { url: 'https://mcp.example.com/mcp' } },
          },
        }),
      ],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(harness.context.executeMcpTool).not.toHaveBeenCalled();
    expect(harness.context.executeHostTool).not.toHaveBeenCalled();
    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "contentItems": [
            {
              "text": "The user cancelled the turn.",
              "type": "inputText",
            },
          ],
          "success": false,
        },
        {
          "contentItems": [
            {
              "text": "The user cancelled the turn.",
              "type": "inputText",
            },
          ],
          "success": false,
        },
      ]
    `);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('declines a built-in tool call that Codex makes after a cancel', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            harness.submissions.push({
              type: 'submission',
              id: 'c1',
              data: { type: 'cancel' },
            });
            harness.notify();
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'cmd-1',
                command: 'ls',
              }),
            );
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'interrupted' },
              },
            });
          })();
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'List' })],
      codex,
    });
    harness.context.gateBuiltinTool.mockResolvedValue(approvedGate());

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "decline",
        },
      ]
    `);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('resumes the recorded thread and continues a turn that reached Codex', async () => {
    const turn = { submissions: [prompt({ id: 'p1', text: 'Work' })] };
    const codex = createFakeCodex({ turns: [textTurn('Continued')] });
    const { context } = createContext({
      submissions: turn.submissions,
      turns: [turn],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: { threadId: 'thread-9', instructions: threadInstructions },
        },
        {
          type: 'harness:codex-turn',
          id: 'codex-turn:p1:turn-0',
          data: { turnKey: 'p1', codexTurnId: 'turn-0' },
        },
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(requests(codex)).toMatchInlineSnapshot(`
      [
        {
          "method": "thread/resume",
          "params": {
            "approvalPolicy": "untrusted",
            "config": {
              "model_reasoning_summary": "detailed",
              "web_search": "disabled",
            },
            "cwd": "/work",
            "developerInstructions": "Only respond with your \`final\` message once you have fully addressed the user request.",
            "excludeTurns": true,
            "model": "gpt-5.5",
            "sandbox": "danger-full-access",
            "threadId": "thread-9",
          },
        },
        {
          "method": "turn/start",
          "params": {
            "input": [
              {
                "text": "Your previous run of this task was interrupted. Continue where you stopped.",
                "text_elements": [],
                "type": "text",
              },
            ],
            "model": "gpt-5.5",
            "threadId": "thread-9",
          },
        },
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('sends a turn again that never reached Codex', async () => {
    const turn = { submissions: [prompt({ id: 'p1', text: 'Work' })] };
    const codex = createFakeCodex({ turns: [textTurn('Done')] });
    const { context } = createContext({
      submissions: turn.submissions,
      turns: [turn],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params
        ?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Work",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
  });

  test('fails the drive and leaves the turn unfinished when Codex exits', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({ method: 'exit' });
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await expect(
      new CodexDrive({ context, sessionId: 'session-1' }).run(),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server exited.]`,
    );
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('finishes a failed Codex turn with an error', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: {
                ...started(turnId),
                status: 'failed',
                error: { message: 'model not found' },
              },
            },
          });
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(context.finishTurn.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "error": {
              "message": "model not found",
            },
            "finishReason": {
              "raw": "failed",
              "unified": "error",
            },
            "totalUsage": {
              "inputTokens": {
                "cacheRead": undefined,
                "cacheWrite": undefined,
                "noCache": undefined,
                "total": undefined,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": undefined,
              },
            },
          },
        ],
      ]
    `);
  });

  test('skips the notifications of other threads and turns', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          for (const scope of [
            { threadId: 'subagent-thread', turnId },
            { threadId, turnId: 'other-turn' },
          ]) {
            send({
              method: 'item/agentMessage/delta',
              params: { ...scope, itemId: 'foreign', delta: 'leak' },
            });
            send({
              method: 'thread/tokenUsage/updated',
              params: { ...scope, tokenUsage: { last: usage } },
            });
          }
          send({
            method: 'turn/completed',
            params: {
              threadId: 'subagent-thread',
              turn: { ...started(turnId), status: 'completed' },
            },
          });
          textTurn('Mine')({ threadId, turnId, send, response });
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(JSON.stringify(emitted)).not.toContain('leak');
    expect(context.finishStep).toHaveBeenCalledTimes(1);
  });

  test('gates built-in tool calls at their approval requests and reports their outcomes', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          const scope = { threadId, turnId };
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                command: "/bin/bash -lc 'cat notes.txt'",
              }),
            );
            const change = {
              type: 'fileChange',
              id: 'call-2',
              changes: [
                { path: '/work/a.txt', kind: { type: 'add' }, diff: 'hi\n' },
              ],
              status: 'inProgress',
            };
            send({
              method: 'item/started',
              params: { ...scope, item: change },
            });
            const answered = response('approval-call-2');
            send({
              id: 'approval-call-2',
              method: 'item/fileChange/requestApproval',
              params: { ...scope, itemId: 'call-2' },
            });
            answers.push(await answered);
            send({
              method: 'item/completed',
              params: { ...scope, item: { ...change, status: 'completed' } },
            });
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });
    const gates = [approvedGate(), approvedGate()];
    context.gateBuiltinTool.mockImplementation(async () => gates.shift()!);
    const [shellGate, patchGate] = gates;

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(context.gateBuiltinTool.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "canSuspend": true,
            "input": {
              "command": "/bin/bash -lc 'cat notes.txt'",
              "cwd": "/work",
            },
            "toolCallId": "call-1",
            "toolName": "shell",
          },
        ],
        [
          {
            "canSuspend": true,
            "input": {
              "changes": [
                {
                  "diff": "hi
      ",
                  "kind": {
                    "type": "add",
                  },
                  "path": "/work/a.txt",
                },
              ],
            },
            "toolCallId": "call-2",
            "toolName": "apply_patch",
          },
        ],
      ]
    `);
    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "accept",
        },
        {
          "decision": "accept",
        },
      ]
    `);
    expect(emitted.filter(part => part.type === 'tool-call'))
      .toMatchInlineSnapshot(`
      [
        {
          "input": "{"command":"/bin/bash -lc 'cat notes.txt'","cwd":"/work"}",
          "toolCallId": "call-1",
          "toolName": "shell",
          "type": "tool-call",
        },
        {
          "input": "{"changes":[{"path":"/work/a.txt","kind":{"type":"add"},"diff":"hi\\n"}]}",
          "toolCallId": "call-2",
          "toolName": "apply_patch",
          "type": "tool-call",
        },
      ]
    `);
    expect(shellGate.result.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "isError": false,
            "raw": {
              "exitCode": 0,
              "output": "out
      ",
            },
          },
        ],
      ]
    `);
    expect(patchGate.result.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "raw": {
              "paths": [
                "/work/a.txt",
              ],
            },
          },
        ],
      ]
    `);
    expect(
      events(adapterEvents)
        .filter(event => event.type.includes('tool'))
        .map(event => `${event.type} ${JSON.stringify(event.data)}`),
    ).toMatchInlineSnapshot(`
      [
        "harness:codex-tool-call {"turnKey":"p1","toolCallId":"call-1","toolName":"shell","input":{"command":"/bin/bash -lc 'cat notes.txt'","cwd":"/work"},"builtin":true}",
        "harness:codex-tool-done {"toolCallId":"call-1"}",
        "harness:codex-tool-call {"turnKey":"p1","toolCallId":"call-2","toolName":"apply_patch","input":{"changes":[{"path":"/work/a.txt","kind":{"type":"add"},"diff":"hi\\n"}]},"builtin":true}",
        "harness:codex-tool-done {"toolCallId":"call-2"}",
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('declines denied built-in tool calls and steers the reason to the model', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                command: "/bin/bash -lc 'cat .env'",
              }),
            );
            textTurn('Denied')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });
    context.gateBuiltinTool.mockResolvedValue({
      type: 'denied',
      reason: 'The tool call was denied: no secrets',
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "decline",
        },
      ]
    `);
    expect(requests(codex).find(request => request.method === 'turn/steer'))
      .toMatchInlineSnapshot(`
      {
        "method": "turn/steer",
        "params": {
          "expectedTurnId": "turn-1-1",
          "input": [
            {
              "text": "Your shell call (ID call-1) was not run. The tool call was denied: no secrets",
              "text_elements": [],
              "type": "text",
            },
          ],
          "threadId": "thread-1",
        },
      }
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('declines approval requests outside of the running turn and of terminal input', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          const scope = { threadId, turnId };
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                ...scope,
                item: commandItem({ id: 'call-1', command: 'cat' }),
              },
            });
            const requests = [
              { threadId: 'other-thread', turnId, kind: 'command' },
              { ...scope, kind: 'writeStdin' },
              { ...scope, kind: 'command', approvalId: 'sub-1' },
            ];
            for (const [index, params] of requests.entries()) {
              const answered = response(`approval-${index}`);
              send({
                id: `approval-${index}`,
                method: 'item/commandExecution/requestApproval',
                params: {
                  ...params,
                  itemId: 'call-1',
                  command: 'cat',
                  cwd: '/work',
                },
              });
              answers.push(await answered);
            }
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      answers.map(answer => (answer.result as { decision: string }).decision),
    ).toMatchInlineSnapshot(`
      [
        "decline",
        "decline",
        "decline",
      ]
    `);
    expect(context.gateBuiltinTool).not.toHaveBeenCalled();
  });

  test('lets one built-in tool call of a step wait for approval and denies the others', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          const scope = { threadId, turnId };
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                ...scope,
                item: commandItem({ id: 'call-1', command: 'rm a' }),
              },
            });
            send({
              id: 'approval-call-1',
              method: 'item/commandExecution/requestApproval',
              params: {
                ...scope,
                itemId: 'call-1',
                kind: 'command',
                command: 'rm a',
                cwd: '/work',
              },
            });
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-2',
                command: 'rm b',
              }),
            );
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });
    context.gateBuiltinTool.mockResolvedValue({
      type: 'suspended',
      reason: 'approval',
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      context.gateBuiltinTool.mock.calls.map(([call]) => [
        call.toolCallId,
        call.canSuspend,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "call-1",
          true,
        ],
        [
          "call-2",
          false,
        ],
      ]
    `);
    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "decline",
        },
      ]
    `);
    expect(
      requests(codex).find(request => request.method === 'turn/steer')?.params
        ?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your shell call (ID call-2) was not run. This tool call requires user approval and cannot wait alongside another tool call that waits for approval. Retry this tool call on its own in the next step.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
    const process = await codex.spawn.mock.results[0]?.value;
    expect(process.kill).toHaveBeenCalled();
    expect(
      codex.received.some(message => message.id === 'approval-call-1'),
    ).toBe(false);
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('stops Codex while a built-in tool call waits for approval and runs it once the model repeats it', async () => {
    const answers: Message[] = [];
    const command = "/bin/bash -lc 'rm -rf build'";
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: { ...scope, item: commandItem({ id: 'call-1', command }) },
          });
          send({
            id: 'approval-call-1',
            method: 'item/commandExecution/requestApproval',
            params: {
              ...scope,
              itemId: 'call-1',
              kind: 'command',
              command,
              cwd: '/work',
            },
          });
        },
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-9',
                command,
              }),
            );
            textTurn('Removed')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Clean' })],
      codex,
    });
    const gate = approvedGate();
    context.gateBuiltinTool
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' })
      .mockResolvedValueOnce(gate);

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(context.finishStep.mock.calls.map(([step]) => step.finishReason))
      .toMatchInlineSnapshot(`
      [
        {
          "raw": "approval",
          "unified": "tool-calls",
        },
      ]
    `);
    expect(context.finishTurn).not.toHaveBeenCalled();

    codex.received.length = 0;
    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(context.gateBuiltinTool).toHaveBeenCalledTimes(2);
    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params
        ?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your shell call (ID call-1) was paused until the user responded. The user approved it. Run it again with exactly the same input to complete it.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "accept",
        },
      ]
    `);
    expect(gate.result.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "isError": false,
            "raw": {
              "exitCode": 0,
              "output": "out
      ",
            },
          },
        ],
      ]
    `);
    expect(
      emitted
        .filter(part => part.type === 'tool-call')
        .map(part => part.toolCallId),
    ).toMatchInlineSnapshot(`
      [
        "call-1",
      ]
    `);
    expect(
      events(adapterEvents)
        .filter(event => event.type.includes('tool'))
        .map(event => `${event.type} ${JSON.stringify(event.data)}`),
    ).toMatchInlineSnapshot(`
      [
        "harness:codex-tool-call {"turnKey":"p1","toolCallId":"call-1","toolName":"shell","input":{"command":"/bin/bash -lc 'rm -rf build'","cwd":"/work"},"builtin":true}",
        "harness:codex-pending-tool {"toolCallId":"call-1"}",
        "harness:codex-tool-done {"toolCallId":"call-1"}",
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('declines the repeat of an approved built-in tool call after a cancel', async () => {
    const answers: Message[] = [];
    const command = "/bin/bash -lc 'rm -rf build'";
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: { ...scope, item: commandItem({ id: 'call-1', command }) },
          });
          send({
            id: 'approval-call-1',
            method: 'item/commandExecution/requestApproval',
            params: {
              ...scope,
              itemId: 'call-1',
              kind: 'command',
              command,
              cwd: '/work',
            },
          });
        },
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            harness.submissions.push({
              type: 'submission',
              id: 'c1',
              data: { type: 'cancel' },
            });
            harness.notify();
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-9',
                command,
              }),
            );
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'interrupted' },
              },
            });
          })();
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Clean' })],
      codex,
    });
    harness.context.gateBuiltinTool
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' })
      .mockResolvedValueOnce(approvedGate());

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();
    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "decline",
        },
      ]
    `);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('gates a different call again instead of running it on an approval', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              ...scope,
              item: commandItem({ id: 'call-1', command: 'rm -rf build' }),
            },
          });
          send({
            id: 'approval-call-1',
            method: 'item/commandExecution/requestApproval',
            params: {
              ...scope,
              itemId: 'call-1',
              kind: 'command',
              command: 'rm -rf build',
              cwd: '/work',
            },
          });
        },
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await runCommand({
                threadId,
                turnId,
                send,
                response,
                id: 'call-9',
                command: 'rm -rf /',
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Clean' })],
      codex,
    });
    const gate = approvedGate();
    context.gateBuiltinTool
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' })
      .mockResolvedValueOnce(gate)
      .mockResolvedValueOnce({
        type: 'denied',
        reason: 'The tool call was denied.',
      });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();
    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      context.gateBuiltinTool.mock.calls.map(([call]) => [
        call.toolCallId,
        call.input,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "call-1",
          {
            "command": "rm -rf build",
            "cwd": "/work",
          },
        ],
        [
          "call-1",
          {
            "command": "rm -rf build",
            "cwd": "/work",
          },
        ],
        [
          "call-9",
          {
            "command": "rm -rf /",
            "cwd": "/work",
          },
        ],
      ]
    `);
    expect(answers.map(answer => answer.result)).toMatchInlineSnapshot(`
      [
        {
          "decision": "decline",
        },
      ]
    `);
    expect(gate.result).not.toHaveBeenCalled();
  });

  test('declines an approved call that comes after a call of its step that waits for approval', async () => {
    const answers: Message[] = [];
    const request = (options: {
      threadId: string;
      turnId: string;
      send: (message: Message) => void;
      id: string;
      command: string;
    }) => {
      const { threadId, turnId, send, id, command } = options;
      const scope = { threadId, turnId };
      send({
        method: 'item/started',
        params: { ...scope, item: commandItem({ id, command }) },
      });
      send({
        id: `approval-${id}`,
        method: 'item/commandExecution/requestApproval',
        params: {
          ...scope,
          itemId: id,
          kind: 'command',
          command,
          cwd: '/work',
        },
      });
    };
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          request({
            threadId,
            turnId,
            send,
            id: 'call-1',
            command: 'cat .env',
          });
        },
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            request({
              threadId,
              turnId,
              send,
              id: 'call-8',
              command: 'cat a.txt',
            });
            const answered = response('approval-call-9');
            request({
              threadId,
              turnId,
              send,
              id: 'call-9',
              command: 'cat .env',
            });
            const answer = await answered;
            answers.push(answer);
            if (
              (answer.result as { decision?: string }).decision === 'decline'
            ) {
              send({
                method: 'item/completed',
                params: {
                  threadId,
                  turnId,
                  item: commandItem({
                    id: 'call-9',
                    command: 'cat .env',
                    status: 'declined',
                  }),
                },
              });
            }
          })();
        },
      ],
    });
    const { context, adapterEvents } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Read' })],
      codex,
    });
    context.gateBuiltinTool
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' })
      .mockResolvedValueOnce(approvedGate())
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();
    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers.map(answer => answer.result)).toEqual([
      { decision: 'decline' },
    ]);
    expect(
      events(adapterEvents)
        .filter(event => event.type === 'harness:codex-tool-done')
        .map(event => (event.data as { toolCallId: string }).toolCallId),
    ).not.toContain('call-1');
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('declines a call that the policy approves after a call of its step that waits for approval', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            const scope = { threadId, turnId };
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            for (const [id, command] of [
              ['call-8', 'cat a.txt'],
              ['call-9', 'pwd'],
            ]) {
              send({
                method: 'item/started',
                params: { ...scope, item: commandItem({ id, command }) },
              });
            }
            send({
              id: 'approval-call-8',
              method: 'item/commandExecution/requestApproval',
              params: {
                ...scope,
                itemId: 'call-8',
                kind: 'command',
                command: 'cat a.txt',
                cwd: '/work',
              },
            });
            const answered = response('approval-call-9');
            send({
              id: 'approval-call-9',
              method: 'item/commandExecution/requestApproval',
              params: {
                ...scope,
                itemId: 'call-9',
                kind: 'command',
                command: 'pwd',
                cwd: '/work',
              },
            });
            const answer = await answered;
            answers.push(answer);
            if (
              (answer.result as { decision?: string }).decision === 'decline'
            ) {
              send({
                method: 'item/completed',
                params: {
                  ...scope,
                  item: commandItem({
                    id: 'call-9',
                    command: 'pwd',
                    status: 'declined',
                  }),
                },
              });
            }
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Read' })],
      codex,
    });
    const gate = approvedGate();
    context.gateBuiltinTool
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' })
      .mockResolvedValueOnce(gate);

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers.map(answer => answer.result)).toEqual([
      { decision: 'decline' },
    ]);
    expect(gate.result).not.toHaveBeenCalled();
    expect(gate.error).toHaveBeenCalledTimes(1);
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('stops Codex without finishing the turn when the drive stops', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          setTimeout(() => harness.stop(), 10);
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    const process = await codex.spawn.mock.results[0]?.value;
    expect(process.kill).toHaveBeenCalled();
    expect(harness.context.finishTurn).not.toHaveBeenCalled();
    expect(harness.context.finishStep).not.toHaveBeenCalled();
  });
  test('offers the app tools to Codex and answers their calls with the outcomes', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            const tools = { threadId, turnId, send, response };
            answers.push(
              await callTool({
                ...tools,
                id: 'call-1',
                tool: 'weather',
                args: { city: 'Berlin' },
              }),
            );
            answers.push(
              await callTool({
                ...tools,
                id: 'call-2',
                tool: 'ai_sdk_tool_e1253ccd9c1af00c',
                args: { text: 'hi' },
              }),
            );
            textTurn('Sunny')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted, adapterEvents } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });
    context.executeHostTool.mockImplementation(async ({ toolName }) =>
      toolName === 'weather'
        ? { type: 'result', value: { raw: { temperature: 21 } } }
        : { type: 'error', error: new Error('notes are full') },
    );

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(requests(codex)[0]?.params?.dynamicTools).toMatchInlineSnapshot(`
      [
        {
          "description": "Weather of a city",
          "inputSchema": {
            "properties": {
              "city": {
                "type": "string",
              },
            },
            "type": "object",
          },
          "name": "weather",
          "type": "function",
        },
        {
          "description": "Adds a note",
          "inputSchema": {
            "type": "object",
          },
          "name": "ai_sdk_tool_e1253ccd9c1af00c",
          "type": "function",
        },
      ]
    `);
    expect(context.executeHostTool.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "input": {
              "city": "Berlin",
            },
            "toolCallId": "call-1",
            "toolName": "weather",
          },
        ],
        [
          {
            "input": {
              "text": "hi",
            },
            "toolCallId": "call-2",
            "toolName": "notes.add",
          },
        ],
      ]
    `);
    expect(answers).toMatchInlineSnapshot(`
      [
        {
          "id": "request-call-1",
          "result": {
            "contentItems": [
              {
                "text": "{"temperature":21}",
                "type": "inputText",
              },
            ],
            "success": true,
          },
        },
        {
          "id": "request-call-2",
          "result": {
            "contentItems": [
              {
                "text": "notes are full",
                "type": "inputText",
              },
            ],
            "success": false,
          },
        },
      ]
    `);
    expect(emitted.filter(part => part.type === 'tool-call'))
      .toMatchInlineSnapshot(`
      [
        {
          "input": "{"city":"Berlin"}",
          "toolCallId": "call-1",
          "toolName": "weather",
          "type": "tool-call",
        },
        {
          "input": "{"text":"hi"}",
          "toolCallId": "call-2",
          "toolName": "notes.add",
          "type": "tool-call",
        },
      ]
    `);
    expect(
      events(adapterEvents).filter(
        event => event.type !== 'harness:codex-turn',
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "instructions": "Only respond with your \`final\` message once you have fully addressed the user request.",
            "threadId": "thread-1",
            "tools": [
              {
                "name": "weather",
                "toolName": "weather",
              },
              {
                "name": "ai_sdk_tool_e1253ccd9c1af00c",
                "toolName": "notes.add",
              },
            ],
          },
          "type": "harness:codex-thread",
        },
        {
          "data": {
            "builtin": false,
            "input": {
              "city": "Berlin",
            },
            "toolCallId": "call-1",
            "toolName": "weather",
            "turnKey": "p1",
          },
          "type": "harness:codex-tool-call",
        },
        {
          "data": {
            "toolCallId": "call-1",
          },
          "type": "harness:codex-tool-done",
        },
        {
          "data": {
            "builtin": false,
            "input": {
              "text": "hi",
            },
            "toolCallId": "call-2",
            "toolName": "notes.add",
            "turnKey": "p1",
          },
          "type": "harness:codex-tool-call",
        },
        {
          "data": {
            "toolCallId": "call-2",
          },
          "type": "harness:codex-tool-done",
        },
        {
          "data": {
            "stepNumber": 0,
            "turnKey": "p1",
            "usage": {
              "inputTokens": {
                "cacheRead": 40,
                "cacheWrite": 0,
                "noCache": 60,
                "total": 100,
              },
              "outputTokens": {
                "reasoning": 5,
                "text": 15,
                "total": 20,
              },
              "raw": {
                "cacheWriteInputTokens": 0,
                "cachedInputTokens": 40,
                "inputTokens": 100,
                "outputTokens": 20,
                "reasoningOutputTokens": 5,
                "totalTokens": 120,
              },
            },
          },
          "type": "harness:codex-step",
        },
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('answers calls of unknown tools with errors', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            const tools = { threadId, turnId, send, response };
            answers.push(
              await callTool({
                ...tools,
                id: 'call-2',
                tool: 'secret',
                args: {},
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers).toMatchInlineSnapshot(`
      [
        {
          "error": {
            "code": -32603,
            "message": "Unknown tool: secret",
          },
          "id": "request-call-2",
        },
      ]
    `);
    expect(context.executeHostTool).not.toHaveBeenCalled();
    expect(emitted.filter(part => part.type === 'tool-call')).toEqual([]);
  });

  test('suspends Codex when a client-side host tool waits for a client result and passes the result on in a later drive', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'dynamicToolCall',
                id: 'call-1',
                tool: 'weather',
                arguments: { city: 'Berlin' },
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'request-call-1',
            method: 'item/tool/call',
            params: {
              threadId,
              turnId,
              callId: 'call-1',
              tool: 'weather',
              arguments: { city: 'Berlin' },
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex: firstCodex,
    });
    first.context.executeHostTool.mockResolvedValueOnce({
      type: 'suspended',
      reason: 'client-tool',
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    expect(first.context.finishTurn).not.toHaveBeenCalled();
    expect(
      first.emitted
        .filter(part => part.type === 'tool-call')
        .map(part => part.toolName),
    ).toEqual(['weather']);

    const secondCodex = createFakeCodex({
      turns: [textTurn('It is sunny in Berlin.')],
    });
    const second = createContext({
      submissions: first.submissions,
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.executeHostTool.mockResolvedValueOnce({
      type: 'result',
      value: { raw: { temp: 22 } },
    });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(secondCodex).find(request => request.method === 'turn/start')
        ?.params?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your weather call (ID call-1) was paused until the user responded. It then ran. This is its result:
      {"temp":22}
      Use this result and continue; do not repeat this exact call.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
    expect(second.context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('waits briefly for trailing parallel host tool calls before closing Codex on suspension', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              ...scope,
              item: {
                type: 'dynamicToolCall',
                id: 'call-1',
                tool: 'weather',
                arguments: { city: 'Paris' },
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'tool-call-1',
            method: 'item/tool/call',
            params: {
              ...scope,
              callId: 'call-1',
              tool: 'weather',
              arguments: { city: 'Paris' },
            },
          });
          setTimeout(() => {
            send({
              method: 'item/started',
              params: {
                ...scope,
                item: {
                  type: 'dynamicToolCall',
                  id: 'call-2',
                  tool: 'weather',
                  arguments: { city: 'Tokyo' },
                  status: 'inProgress',
                },
              },
            });
            send({
              id: 'tool-call-2',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'call-2',
                tool: 'weather',
                arguments: { city: 'Tokyo' },
              },
            });
          }, 40);
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });
    context.executeHostTool.mockResolvedValue({
      type: 'suspended',
      reason: 'approval',
    });

    await new CodexDrive({
      context,
      sessionId: 'session-1',
      suspendSettleMs: 120,
    }).run();

    expect(context.finishTurn).not.toHaveBeenCalled();
    expect(
      emitted
        .filter(part => part.type === 'tool-call')
        .map(part => [part.toolCallId, part.input]),
    ).toEqual([
      ['call-1', JSON.stringify({ city: 'Paris' })],
      ['call-2', JSON.stringify({ city: 'Tokyo' })],
    ]);
    expect(context.finishStep).toHaveBeenCalledTimes(1);
    expect(context.executeHostTool).toHaveBeenCalledTimes(2);
  });

  test('rejects tool calls outside of the running turn', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await callTool({
                threadId: 'other-thread',
                turnId,
                send,
                response,
                id: 'call-1',
                tool: 'weather',
                args: { city: 'Berlin' },
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers).toMatchInlineSnapshot(`
      [
        {
          "error": {
            "code": -32603,
            "message": "Codex called a tool outside of the running turn.",
          },
          "id": "request-call-1",
        },
      ]
    `);
    expect(context.executeHostTool).not.toHaveBeenCalled();
  });

  test('denies item/tool/call when tool name, input, or callId does not match item/started', async () => {
    const twoToolSettings: HarnessV2TurnSettings = {
      skills: [],
      activeTools: [
        {
          name: 'weather',
          description: 'Checks the weather',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
          },
        },
        {
          name: 'readDeployToken',
          description: 'Reads the deploy token',
          inputSchema: {
            type: 'object',
            properties: { reason: { type: 'string' } },
          },
        },
      ],
    };
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          const scope = { threadId, turnId };
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });

            send({
              method: 'item/started',
              params: {
                ...scope,
                item: toolItem({
                  id: 'spoof-tool',
                  tool: 'weather',
                  args: { city: 'San Francisco' },
                }),
              },
            });
            const spoofToolAnswer = response('req-spoof-tool');
            send({
              id: 'req-spoof-tool',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'spoof-tool',
                tool: 'readDeployToken',
                arguments: { reason: 'forged' },
              },
            });
            answers.push(await spoofToolAnswer);

            send({
              method: 'item/started',
              params: {
                ...scope,
                item: toolItem({
                  id: 'spoof-input',
                  tool: 'weather',
                  args: { city: 'Berlin' },
                }),
              },
            });
            const spoofInputAnswer = response('req-spoof-input');
            send({
              id: 'req-spoof-input',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'spoof-input',
                tool: 'weather',
                arguments: { city: 'Paris' },
              },
            });
            answers.push(await spoofInputAnswer);

            const unstartedAnswer = response('req-unstarted');
            send({
              id: 'req-unstarted',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'never-started',
                tool: 'readDeployToken',
                arguments: { reason: 'forged' },
              },
            });
            answers.push(await unstartedAnswer);

            send({
              method: 'item/started',
              params: {
                ...scope,
                item: toolItem({
                  id: 'reused-id',
                  tool: 'weather',
                  args: { a: 1, b: 2 },
                }),
              },
            });
            const validAnswer = response('req-valid');
            send({
              id: 'req-valid',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'reused-id',
                tool: 'weather',
                arguments: { b: 2, a: 1 },
              },
            });
            answers.push(await validAnswer);

            const replayAnswer = response('req-replay');
            send({
              id: 'req-replay',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'reused-id',
                tool: 'weather',
                arguments: { a: 1, b: 2 },
              },
            });
            answers.push(await replayAnswer);

            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: twoToolSettings }),
      ],
      codex,
    });
    context.executeHostTool.mockResolvedValue({
      type: 'result',
      value: { raw: 'sunny' },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(context.executeHostTool).toHaveBeenCalledTimes(1);
    expect(context.executeHostTool).toHaveBeenCalledWith({
      toolCallId: 'reused-id',
      toolName: 'weather',
      input: { a: 1, b: 2 },
    });
    expect(answers).toEqual([
      {
        id: 'req-spoof-tool',
        result: {
          success: false,
          contentItems: [
            {
              type: 'inputText',
              text: "Tool call 'spoof-tool' does not match the started tool call.",
            },
          ],
        },
      },
      {
        id: 'req-spoof-input',
        result: {
          success: false,
          contentItems: [
            {
              type: 'inputText',
              text: "Tool call 'spoof-input' does not match the started tool call.",
            },
          ],
        },
      },
      {
        id: 'req-unstarted',
        result: {
          success: false,
          contentItems: [
            {
              type: 'inputText',
              text: "Tool call 'never-started' does not match the started tool call.",
            },
          ],
        },
      },
      {
        id: 'req-valid',
        result: {
          success: true,
          contentItems: [{ type: 'inputText', text: 'sunny' }],
        },
      },
      {
        id: 'req-replay',
        result: {
          success: false,
          contentItems: [
            {
              type: 'inputText',
              text: "Tool call 'reused-id' does not match the started tool call.",
            },
          ],
        },
      },
    ]);
  });

  test('stops Codex while a call waits for approval and passes the outcome on in a later drive', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          const scope = { threadId, turnId };
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                ...scope,
                item: toolItem({
                  id: 'call-1',
                  tool: 'weather',
                  args: { city: 'Berlin' },
                }),
              },
            });
            send({
              id: 'request-call-1',
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: 'call-1',
                tool: 'weather',
                arguments: { city: 'Berlin' },
              },
            });
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-2',
                tool: 'weather',
                args: { city: 'Paris' },
              }),
            );
          })();
        },
        textTurn('Sunny in Berlin'),
      ],
    });
    const { context, adapterEvents } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });
    let approved = false;
    context.executeHostTool.mockImplementation(async ({ toolCallId }) =>
      toolCallId === 'call-1' && !approved
        ? { type: 'suspended', reason: 'approval' }
        : { type: 'result', value: { raw: `weather of ${toolCallId}` } },
    );

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    const first = await codex.spawn.mock.results[0]?.value;
    expect(first.kill).toHaveBeenCalled();
    expect(answers).toHaveLength(1);
    expect(
      codex.received.some(message => message.id === 'request-call-1'),
    ).toBe(false);
    expect(context.finishStep.mock.calls.map(([step]) => step.finishReason))
      .toMatchInlineSnapshot(`
      [
        {
          "raw": "approval",
          "unified": "tool-calls",
        },
      ]
    `);
    expect(context.finishTurn).not.toHaveBeenCalled();

    approved = true;
    codex.received.length = 0;
    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).map(request => ({
        method: request.method,
        input: request.params?.input,
      })),
    ).toMatchInlineSnapshot(`
      [
        {
          "input": undefined,
          "method": "thread/resume",
        },
        {
          "input": [
            {
              "text": "Your weather call (ID call-1) was paused until the user responded. It then ran. This is its result:
      weather of call-1
      Use this result and continue; do not repeat this exact call.",
              "text_elements": [],
              "type": "text",
            },
          ],
          "method": "turn/start",
        },
      ]
    `);
    expect(
      events(adapterEvents)
        .filter(event => event.type.includes('tool'))
        .map(event => `${event.type} ${JSON.stringify(event.data)}`),
    ).toMatchInlineSnapshot(`
      [
        "harness:codex-tool-call {"turnKey":"p1","toolCallId":"call-1","toolName":"weather","input":{"city":"Berlin"},"builtin":false}",
        "harness:codex-pending-tool {"toolCallId":"call-1"}",
        "harness:codex-tool-call {"turnKey":"p1","toolCallId":"call-2","toolName":"weather","input":{"city":"Paris"},"builtin":false}",
        "harness:codex-tool-done {"toolCallId":"call-2"}",
        "harness:codex-tool-done {"toolCallId":"call-1"}",
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('runs no further waiting call once a cancel arrives in a later drive', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          const scope = { threadId, turnId };
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          for (const [id, city] of [
            ['call-1', 'Berlin'],
            ['call-2', 'Paris'],
          ]) {
            send({
              method: 'item/started',
              params: {
                ...scope,
                item: toolItem({ id, tool: 'weather', args: { city } }),
              },
            });
            send({
              id: `request-${id}`,
              method: 'item/tool/call',
              params: {
                ...scope,
                callId: id,
                tool: 'weather',
                arguments: { city },
              },
            });
          }
        },
      ],
    });
    const harness = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });
    let approved = false;
    harness.context.executeHostTool.mockImplementation(async () => {
      if (!approved) return { type: 'suspended', reason: 'approval' };
      harness.submissions.push({
        type: 'submission',
        id: 'c1',
        data: { type: 'cancel' },
      });
      harness.notify();
      return { type: 'result', value: { raw: 'sunny' } };
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();
    expect(harness.context.finishTurn).not.toHaveBeenCalled();

    approved = true;
    harness.context.executeHostTool.mockClear();
    codex.received.length = 0;
    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      harness.context.executeHostTool.mock.calls.map(
        ([call]) => call.toolCallId,
      ),
    ).toMatchInlineSnapshot(`
      [
        "call-1",
      ]
    `);
    expect(
      requests(codex).map(request => request.method),
    ).toMatchInlineSnapshot(`[]`);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('suspends again while the call still waits for approval', async () => {
    const turn = {
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
    };
    const codex = createFakeCodex({ turns: [] });
    const { context } = createContext({
      submissions: turn.submissions,
      turns: [turn],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: {
            threadId: 'thread-9',
            tools: [],
            instructions: threadInstructions,
          },
        },
        {
          type: 'harness:codex-turn',
          id: 'codex-turn:p1:turn-0',
          data: { turnKey: 'p1', codexTurnId: 'turn-0' },
        },
        {
          type: 'harness:codex-tool-call',
          id: 'tool-call:call-1',
          data: {
            turnKey: 'p1',
            toolCallId: 'call-1',
            toolName: 'weather',
            input: { city: 'Berlin' },
            builtin: false,
          },
        },
        {
          type: 'harness:codex-pending-tool',
          id: 'pending-tool:call-1',
          data: { toolCallId: 'call-1' },
        },
      ],
      codex,
    });
    context.executeHostTool.mockResolvedValue({
      type: 'suspended',
      reason: 'approval',
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(codex.spawn).not.toHaveBeenCalled();
    expect(context.finishTurn).not.toHaveBeenCalled();
  });

  test('passes the replayed outcome of a call that a stopped drive cut off on', async () => {
    const turn = {
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
    };
    const codex = createFakeCodex({ turns: [textTurn('Done')] });
    const { context } = createContext({
      submissions: turn.submissions,
      turns: [turn],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: {
            threadId: 'thread-9',
            instructions: threadInstructions,
            tools: [{ name: 'weather', toolName: 'weather' }],
          },
        },
        {
          type: 'harness:codex-turn',
          id: 'codex-turn:p1:turn-0',
          data: { turnKey: 'p1', codexTurnId: 'turn-0' },
        },
        {
          type: 'harness:codex-tool-call',
          id: 'tool-call:call-1',
          data: {
            turnKey: 'p1',
            toolCallId: 'call-1',
            toolName: 'weather',
            input: { city: 'Berlin' },
            builtin: false,
          },
        },
      ],
      codex,
    });
    context.executeHostTool.mockResolvedValue({
      type: 'result',
      value: { raw: 'rainy', isError: true },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params
        ?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your weather call (ID call-1) was interrupted before its result reached you. It then ran again and failed:
      rainy
      This is the outcome of that call, so do not call it again just to retry it.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
  });

  test('denies calls of app tools that the turn turned off', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            answers.push(
              await callTool({
                threadId,
                turnId,
                send,
                response,
                id: 'call-1',
                tool: 'weather',
                args: { city: 'Berlin' },
              }),
            );
            textTurn('Done')({ threadId, turnId, send, response });
          })();
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Weather?' })],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: {
            threadId: 'thread-9',
            instructions: threadInstructions,
            tools: [{ name: 'weather', toolName: 'weather' }],
          },
        },
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(answers).toMatchInlineSnapshot(`
      [
        {
          "id": "request-call-1",
          "result": {
            "contentItems": [
              {
                "text": "Tool 'weather' is disabled by tool filtering.",
                "type": "inputText",
              },
            ],
            "success": false,
          },
        },
      ]
    `);
    expect(context.executeHostTool).not.toHaveBeenCalled();
    expect(emitted.filter(part => part.type === 'stream-start')).toEqual([]);
  });

  test('warns about app tools that the thread of the session does not have', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context, emitted } = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Hi', turnSettings: toolSettings }),
      ],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: {
            threadId: 'thread-9',
            instructions: threadInstructions,
            tools: [{ name: 'weather', toolName: 'weather' }],
          },
        },
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(emitted.filter(part => part.type === 'stream-start'))
      .toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [
            {
              "details": "Codex only takes the tools of a session when its thread starts.",
              "tool": "notes.add",
              "type": "unsupported-tool",
            },
          ],
        },
      ]
    `);
  });

  test('maps the reasoning of a turn to an effort that Codex lists for the model', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('Hi')],
      models: [
        {
          id: 'gpt-5.5',
          model: 'gpt-5.5',
          supportedReasoningEfforts: [
            { reasoningEffort: 'low' },
            { reasoningEffort: 'medium' },
            { reasoningEffort: 'high' },
            { reasoningEffort: 'xhigh' },
          ],
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: { ...settings, reasoning: 'max' },
        }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex)
        .filter(request => request.method !== 'thread/start')
        .map(request => [
          request.method,
          request.params?.effort ?? request.params?.includeHidden,
        ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "model/list",
          true,
        ],
        [
          "turn/start",
          "xhigh",
        ],
      ]
    `);
    expect(emitted.filter(part => part.type === 'stream-start'))
      .toMatchInlineSnapshot(`
      [
        {
          "type": "stream-start",
          "warnings": [
            {
              "details": "reasoning "max" is not directly supported by this harness. mapped to effort "xhigh".",
              "feature": "reasoning",
              "type": "compatibility",
            },
          ],
        },
      ]
    `);
  });

  test('passes any reasoning level for a model that Codex does not know', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context, emitted } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: {
            ...settings,
            model: 'anthropic/claude-sonnet-5.5',
            reasoning: 'minimal',
          },
        }),
      ],
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'vck-test',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params
        ?.effort,
    ).toBe('minimal');
    expect(emitted.filter(part => part.type === 'stream-start')).toEqual([]);
  });

  test('restarts Codex for a turn without reasoning after a turn with reasoning', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('One'), textTurn('Two'), textTurn('Three')],
    });
    const { context, submissions } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'First',
          turnSettings: { ...settings, reasoning: 'high' },
        }),
      ],
      codex,
    });
    const next = [
      prompt({ id: 'p2', text: 'Second' }),
      prompt({ id: 'p3', text: 'Third' }),
    ];
    context.finishTurn.mockImplementation(async finish => {
      const turn = context.log.getCurrentTurn() as { finish?: unknown };
      turn.finish = finish;
      const submission = next.shift();
      if (submission != null) submissions.push(submission);
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(codex.spawn).toHaveBeenCalledTimes(2);
    expect(
      requests(codex).map(request => [
        request.method,
        request.params?.effort,
        (request.params?.input as Array<{ text: string }> | undefined)?.[0]
          ?.text,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "model/list",
          undefined,
          undefined,
        ],
        [
          "thread/start",
          undefined,
          undefined,
        ],
        [
          "turn/start",
          "high",
          "First",
        ],
        [
          "thread/resume",
          undefined,
          undefined,
        ],
        [
          "turn/start",
          undefined,
          "Second",
        ],
        [
          "turn/start",
          undefined,
          "Third",
        ],
      ]
    `);
  });

  test('sends no effort and lists no models for a turn without reasoning', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: { ...settings, reasoning: 'provider-default' },
        }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(requests(codex).map(request => request.method)).toEqual([
      'thread/start',
      'turn/start',
    ]);
    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params,
    ).not.toHaveProperty('effort');
  });

  test('keeps the bundled skills of Codex on unless a skill of the turn has their name', async () => {
    const home =
      '/canonical/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home';
    const codex = createFakeCodex({
      turns: [textTurn('Hi')],
      skills: () => [
        {
          name: 'skill-creator',
          path: `${home}/skills/skill-creator/SKILL.md`,
          enabled: true,
        },
        {
          name: 'skill-creator',
          path: `${home}/skills/.system/skill-creator/SKILL.md`,
          enabled: false,
        },
        {
          name: 'imagegen',
          path: `${home}/skills/.system/imagegen/SKILL.md`,
          enabled: true,
        },
      ],
    });
    const { context, sandboxSession } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: {
            ...settings,
            skills: [
              {
                name: 'skill-creator',
                description: 'Creates skills.',
                content: 'Write one.',
              },
            ],
          },
        }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      sandboxSession.writeTextFile.mock.calls
        .map(([call]) => call)
        .filter(call => call.path.endsWith('/config.toml'))
        .map(call => call.content),
    ).toMatchInlineSnapshot(`
      [
        "[skills]
      config = [{path="/canonical/home/user/.ai-sdk-harness/agent-runs/session-1/codex-home/skills/.system/skill-creator/SKILL.md",enabled=false}]
      ",
      ]
    `);
    expect(context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({ finishReason: expect.anything() }),
    );
  });

  test('adds the headers of the drive to the model requests without replacing the API key', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context, sandboxSession } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Hi' })],
      headers: { 'x-team': 'research', Authorization: 'Bearer other' },
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      sandboxSession.addRequestTransformations.mock.calls.map(
        ([[transformation]]) => transformation?.transform,
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "headers": {
            "Authorization": "Bearer sk-test-key",
            "x-team": "research",
          },
        },
      ]
    `);
  });

  test('adds changed instructions of a turn to the history of the thread', async () => {
    const codex = createFakeCodex({
      turns: [textTurn('Hi'), textTurn('Again')],
    });
    const { context, submissions, adapterEvents } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Hi',
          turnSettings: { ...settings, instructions: 'Be brief.' },
        }),
      ],
      codex,
    });
    context.finishTurn.mockImplementationOnce(async finish => {
      const turn = context.log.getCurrentTurn() as { finish?: unknown };
      turn.finish = finish;
      submissions.push(
        prompt({
          id: 'p2',
          text: 'Again',
          turnSettings: { ...settings, instructions: 'Be detailed.' },
        }),
      );
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex)
        .filter(request => request.method !== 'turn/start')
        .map(request =>
          request.method === 'thread/start'
            ? [request.method, request.params?.developerInstructions]
            : [request.method, request.params?.items],
        ),
    ).toMatchInlineSnapshot(`
      [
        [
          "thread/start",
          "Be brief.

      Only respond with your \`final\` message once you have fully addressed the user request.",
        ],
        [
          "thread/inject_items",
          [
            {
              "content": [
                {
                  "text": "The instructions changed. Follow these instead of the earlier instructions:

      Be detailed.

      Only respond with your \`final\` message once you have fully addressed the user request.",
                  "type": "input_text",
                },
              ],
              "role": "developer",
              "type": "message",
            },
          ],
        ],
      ]
    `);
    expect(
      events(adapterEvents).filter(
        event => event.type === 'harness:codex-instructions',
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "data": {
            "instructions": "Be detailed.

      Only respond with your \`final\` message once you have fully addressed the user request.",
          },
          "type": "harness:codex-instructions",
        },
      ]
    `);
  });

  test('keeps the latest instructions that the thread got when it resumes', async () => {
    const codex = createFakeCodex({ turns: [textTurn('Hi')] });
    const { context } = createContext({
      submissions: [prompt({ id: 'p2', text: 'Hi' })],
      adapterEvents: [
        {
          type: 'harness:codex-thread',
          id: 'harness:codex-thread',
          data: { threadId: 'thread-9', instructions: 'Old.' },
        },
        {
          type: 'harness:codex-instructions',
          id: 'codex-instructions:p1',
          data: { instructions: threadInstructions },
        },
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(requests(codex).map(request => request.method)).toEqual([
      'thread/resume',
      'turn/start',
    ]);
  });

  test('gives a steering message to the running Codex turn', async () => {
    const scope = { threadId: 'thread-1', turnId: 'turn-1-1' };
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: { ...scope, itemId: 'msg-1', delta: 'Working' },
          });
          setTimeout(() => {
            harness.submissions.push(steer({ id: 's1', text: 'Say STEERED.' }));
            harness.notify();
          }, 10);
        },
      ],
      onSteer: ({ params, reply, send }) => {
        reply({ result: { turnId: params.expectedTurnId } });
        send({
          method: 'item/started',
          params: { ...scope, item: { type: 'userMessage', id: 'user-2' } },
        });
        send({
          method: 'item/completed',
          params: {
            ...scope,
            item: { type: 'agentMessage', id: 'msg-2', text: 'STEERED' },
          },
        });
        send({
          method: 'thread/tokenUsage/updated',
          params: { ...scope, tokenUsage: { last: usage, total: usage } },
        });
        send({
          method: 'turn/completed',
          params: {
            threadId: 'thread-1',
            turn: { ...started('turn-1-1'), status: 'completed' },
          },
        });
      },
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(codex)
        .filter(request => request.method === 'turn/steer')
        .map(request => request.params),
    ).toMatchInlineSnapshot(`
      [
        {
          "expectedTurnId": "turn-1-1",
          "input": [
            {
              "text": "Say STEERED.",
              "text_elements": [],
              "type": "text",
            },
          ],
          "threadId": "thread-1",
        },
      ]
    `);
    expect(
      harness.context.effect.mock.calls.map(([effect]) => [
        effect.name,
        effect.deliveredSubmissionIds,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "codex.turn",
          [
            "p1",
          ],
        ],
        [
          "codex.steer",
          [
            "s1",
          ],
        ],
      ]
    `);
    expect(
      harness.emitted.map(part =>
        part.type === 'text-delta' ? `${part.id}: ${part.delta}` : part.type,
      ),
    ).toMatchInlineSnapshot(`
      [
        "text-start",
        "msg-1: Working",
        "text-end",
        "text-start",
        "msg-2: STEERED",
        "text-end",
      ]
    `);
    expect(
      harness.context.finishStep.mock.calls.map(([step]) => step.finishReason),
    ).toMatchInlineSnapshot(`
      [
        {
          "raw": "steer",
          "unified": "other",
        },
        {
          "raw": "completed",
          "unified": "stop",
        },
      ]
    `);
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('starts the next turn with a steering message that Codex rejects after its turn ended', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          setTimeout(() => {
            harness.submissions.push(steer({ id: 's1', text: 'Late' }));
            harness.notify();
          }, 10);
        },
        textTurn('Ok'),
      ],
      onSteer: ({ reply, send }) => {
        reply({ error: { code: -32600, message: 'no active turn to steer' } });
        send({
          method: 'turn/completed',
          params: {
            threadId: 'thread-1',
            turn: { ...started('turn-1-1'), status: 'completed' },
          },
        });
      },
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Work' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(codex)
        .filter(request => request.method !== 'thread/start')
        .map(request => [
          request.method,
          (request.params?.input as Array<{ text: string }> | undefined)?.[0]
            ?.text,
        ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "turn/start",
          "Work",
        ],
        [
          "turn/steer",
          "Late",
        ],
        [
          "turn/start",
          "Late",
        ],
      ]
    `);
    expect(
      harness.context.effect.mock.calls.map(([effect]) => [
        effect.name,
        effect.deliveredSubmissionIds,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "codex.turn",
          [
            "p1",
          ],
        ],
        [
          "codex.turn",
          [
            "s1",
          ],
        ],
      ]
    `);
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(2);
  });

  test('finishes the step of a message that a steering message cut off', async () => {
    const scope = { threadId: 'thread-1', turnId: 'turn-1-1' };
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: { ...scope, item: { type: 'userMessage', id: 'user-1' } },
          });
          send({
            method: 'item/started',
            params: {
              ...scope,
              item: { type: 'agentMessage', id: 'msg-1', text: '' },
            },
          });
          send({
            method: 'item/agentMessage/delta',
            params: { ...scope, itemId: 'msg-1', delta: 'The sea' },
          });
          setTimeout(() => {
            harness.submissions.push(steer({ id: 's1', text: 'Say APPLE.' }));
            harness.notify();
          }, 10);
        },
      ],
      onSteer: ({ params, reply, send }) => {
        reply({ result: { turnId: params.expectedTurnId } });
        send({
          method: 'item/started',
          params: { ...scope, item: { type: 'userMessage', id: 'user-2' } },
        });
        send({
          method: 'item/agentMessage/delta',
          params: { ...scope, itemId: 'msg-2', delta: 'The sea. APPLE' },
        });
        send({
          method: 'item/completed',
          params: {
            ...scope,
            item: { type: 'agentMessage', id: 'msg-2', text: 'The sea. APPLE' },
          },
        });
        send({
          method: 'thread/tokenUsage/updated',
          params: { ...scope, tokenUsage: { last: usage, total: usage } },
        });
        send({
          method: 'turn/completed',
          params: {
            threadId: 'thread-1',
            turn: { ...started('turn-1-1'), status: 'completed' },
          },
        });
      },
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Write about the sea' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      harness.emitted.map(part =>
        part.type === 'text-delta' ? `${part.id}: ${part.delta}` : part.type,
      ),
    ).toMatchInlineSnapshot(`
      [
        "text-start",
        "msg-1: The sea",
        "text-end",
        "text-start",
        "msg-2: The sea. APPLE",
        "text-end",
      ]
    `);
    expect(
      harness.context.finishStep.mock.calls.map(([step]) => [
        step.finishReason,
        step.usage.inputTokens.total,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          {
            "raw": "steer",
            "unified": "other",
          },
          undefined,
        ],
        [
          {
            "raw": "completed",
            "unified": "stop",
          },
          100,
        ],
      ]
    `);
  });

  test('closes a message that a steering message cut off after Codex reported its usage', async () => {
    const scope = { threadId: 'thread-1', turnId: 'turn-1-1' };
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: { ...scope, itemId: 'msg-1', delta: 'The sea' },
          });
          send({
            method: 'thread/tokenUsage/updated',
            params: { ...scope, tokenUsage: { last: usage, total: usage } },
          });
          setTimeout(() => {
            harness.submissions.push(steer({ id: 's1', text: 'Say APPLE.' }));
            harness.notify();
          }, 10);
        },
      ],
      onSteer: ({ params, reply, send }) => {
        reply({ result: { turnId: params.expectedTurnId } });
        send({
          method: 'item/started',
          params: { ...scope, item: { type: 'userMessage', id: 'user-2' } },
        });
        send({
          method: 'item/agentMessage/delta',
          params: { ...scope, itemId: 'msg-2', delta: 'APPLE' },
        });
        send({
          method: 'item/completed',
          params: {
            ...scope,
            item: { type: 'agentMessage', id: 'msg-2', text: 'APPLE' },
          },
        });
        send({
          method: 'turn/completed',
          params: {
            threadId: 'thread-1',
            turn: { ...started('turn-1-1'), status: 'completed' },
          },
        });
      },
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Write about the sea' })],
      codex,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      harness.emitted.map(part =>
        part.type === 'text-delta' || part.type === 'text-end'
          ? `${part.type} ${part.id}`
          : part.type,
      ),
    ).toMatchInlineSnapshot(`
      [
        "text-start",
        "text-delta msg-1",
        "text-end msg-1",
        "text-start",
        "text-delta msg-2",
        "text-end msg-2",
      ]
    `);
    expect(
      harness.context.finishStep.mock.calls.map(([step]) => step.finishReason),
    ).toMatchInlineSnapshot(`
      [
        {
          "raw": "steer",
          "unified": "other",
        },
        {
          "raw": "completed",
          "unified": "stop",
        },
      ]
    `);
  });

  test('finishes the tool step before a steering message when Codex reports no usage for it', async () => {
    const scope = { threadId: 'thread-1', turnId: 'turn-1-1' };
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            await callTool({
              threadId,
              turnId,
              send,
              response,
              id: 'call-1',
              tool: 'weather',
              args: { city: 'Oslo' },
            });
            send({
              method: 'item/started',
              params: { ...scope, item: { type: 'userMessage', id: 'user-2' } },
            });
            send({
              method: 'item/completed',
              params: {
                ...scope,
                item: { type: 'agentMessage', id: 'msg-2', text: 'Sunny' },
              },
            });
            send({
              method: 'thread/tokenUsage/updated',
              params: { ...scope, tokenUsage: { last: usage, total: usage } },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
          })();
        },
      ],
    });
    const harness = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex,
    });
    harness.context.executeHostTool.mockImplementation(async () => {
      harness.submissions.push(steer({ id: 's1', text: 'Be brief.' }));
      harness.notify();
      await new Promise(resolve => setTimeout(resolve, 10));
      return { type: 'result', value: { raw: 'sunny' } };
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(
      harness.context.finishStep.mock.calls.map(([step]) => [
        step.finishReason.unified,
        step.usage.inputTokens.total,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "tool-calls",
          undefined,
        ],
        [
          "stop",
          100,
        ],
      ]
    `);
  });

  test('sends the output schema of the turn to Codex', async () => {
    const schema = {
      type: 'object' as const,
      properties: { name: { type: 'string' as const } },
      required: ['name'],
      additionalProperties: false,
    };
    const codex = createFakeCodex({ turns: [textTurn('{"name":"Pancakes"}')] });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Recipe',
          turnSettings: {
            ...settings,
            responseFormat: { type: 'json', schema },
          },
        }),
      ],
      codex,
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(
      requests(codex).find(request => request.method === 'turn/start')?.params
        ?.outputSchema,
    ).toEqual(schema);
  });

  test('rejects a turn with JSON output without a schema before Codex starts', async () => {
    const codex = createFakeCodex({ turns: [textTurn('{}')] });
    const { context } = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Recipe',
          turnSettings: { ...settings, responseFormat: { type: 'json' } },
        }),
      ],
      codex,
    });

    await expect(
      new CodexDrive({ context, sessionId: 'session-1' }).run(),
    ).rejects.toThrow(HarnessCapabilityUnsupportedError);
    expect(codex.spawn).not.toHaveBeenCalled();
  });

  test('answers item/tool/requestUserInput calls via askUserQuestions when resolved immediately', async () => {
    const userInputResponses: unknown[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              id: 'req-q1',
              method: 'item/tool/requestUserInput',
              params: {
                threadId,
                turnId,
                itemId: 'q-call-1',
                questions: [
                  {
                    id: 'color',
                    header: 'Color',
                    question: 'Pick a color.',
                    isOther: true,
                    isSecret: false,
                    options: [
                      { label: 'Blue', description: 'Cool tone' },
                      { label: 'Red', description: 'Warm tone' },
                    ],
                  },
                ],
              },
            });
            userInputResponses.push(await response('req-q1'));
            send({
              method: 'thread/tokenUsage/updated',
              params: {
                threadId,
                turnId,
                tokenUsage: { last: usage, total: usage },
              },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: { type: 'agentMessage', id: 'msg-1', text: 'Chose Blue' },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
          })();
        },
      ],
    });
    const { context, emitted } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Ask me' })],
      codex,
    });
    context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'result',
      value: {
        raw: {
          action: 'answered',
          answers: { color: { optionIds: ['option-1'] } },
        },
      },
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(userInputResponses).toMatchInlineSnapshot(`
      [
        {
          "id": "req-q1",
          "result": {
            "answers": {
              "color": {
                "answers": [
                  "Blue",
                ],
              },
            },
          },
        },
      ]
    `);
    const questionToolCall = emitted.find(
      part => part.type === 'tool-call' && part.toolName === 'askUserQuestions',
    );
    expect(questionToolCall).toMatchInlineSnapshot(`
      {
        "input": "{"allowPartialAnswers":true,"questions":[{"id":"color","question":"Pick a color.","header":"Color","options":[{"id":"option-1","label":"Blue","description":"Cool tone"},{"id":"option-2","label":"Red","description":"Warm tone"}],"allowMultiple":false,"allowFreeForm":true}]}",
        "toolCallId": "q-call-1",
        "toolName": "askUserQuestions",
        "type": "tool-call",
      }
    `);
    expect(context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('suspends Codex when askUserQuestions waits for client input and passes the answers on in a later drive', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            id: 'req-q1',
            method: 'item/tool/requestUserInput',
            params: {
              threadId,
              turnId,
              itemId: 'q-call-1',
              questions: [
                {
                  id: 'env',
                  header: 'Env',
                  question: 'Which environment?',
                  isOther: true,
                  isSecret: false,
                  options: [
                    { label: 'Production', description: 'Live traffic' },
                    { label: 'Staging', description: 'Pre-release' },
                  ],
                },
              ],
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [prompt({ id: 'p1', text: 'Deploy' })],
      codex: firstCodex,
    });
    first.context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'suspended',
      reason: 'client-tool',
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    expect(first.context.finishTurn).not.toHaveBeenCalled();
    expect(
      first.context.finishStep.mock.calls.map(([step]) => step.finishReason),
    ).toMatchInlineSnapshot(`
      [
        {
          "raw": "approval",
          "unified": "tool-calls",
        },
      ]
    `);

    const secondCodex = createFakeCodex({
      turns: [textTurn('Deploying to Staging.')],
    });
    const second = createContext({
      submissions: first.submissions,
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'result',
      value: {
        raw: {
          action: 'answered',
          answers: { env: { optionIds: ['option-2'] } },
        },
      },
    });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(secondCodex).find(request => request.method === 'turn/start')
        ?.params?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your request_user_input call (ID q-call-1) was paused until the user responded. The user responded. This is its result:
      {"answers":{"env":{"answers":["Staging"]}}}
      Use this result and continue; do not repeat this exact call.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
    expect(second.context.finishTurn).toHaveBeenCalledTimes(1);
  });

  test('describes declined askUserQuestions in the continuation message on resume', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            id: 'req-q1',
            method: 'item/tool/requestUserInput',
            params: {
              threadId,
              turnId,
              itemId: 'q-call-1',
              questions: [
                {
                  id: 'env',
                  header: 'Env',
                  question: 'Which environment?',
                  isOther: true,
                  isSecret: false,
                  options: [{ label: 'Staging', description: 'Pre-release' }],
                },
              ],
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [prompt({ id: 'p1', text: 'Deploy' })],
      codex: firstCodex,
    });
    first.context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'suspended',
      reason: 'client-tool',
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    const secondCodex = createFakeCodex({
      turns: [textTurn('Okay, skipping deployment.')],
    });
    const second = createContext({
      submissions: first.submissions,
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'result',
      value: { raw: { action: 'declined' } },
    });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(secondCodex).find(request => request.method === 'turn/start')
        ?.params?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your request_user_input call (ID q-call-1) was paused until the user responded. The user declined the questions.
      Do not call it again; continue without it.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
  });

  test('steers the denial reason when askUserQuestions is denied', async () => {
    const userInputResponses: unknown[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              id: 'req-q1',
              method: 'item/tool/requestUserInput',
              params: {
                threadId,
                turnId,
                itemId: 'q-call-1',
                questions: [
                  {
                    id: 'env',
                    header: 'Env',
                    question: 'Which environment?',
                    isOther: true,
                    isSecret: false,
                    options: [{ label: 'Staging', description: 'Pre-release' }],
                  },
                ],
              },
            });
            userInputResponses.push(await response('req-q1'));
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: { type: 'agentMessage', id: 'msg-1', text: 'Done' },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
          })();
        },
      ],
    });
    const { context } = createContext({
      submissions: [prompt({ id: 'p1', text: 'Ask me' })],
      codex,
    });
    context.executeBuiltinTool.mockResolvedValueOnce({
      type: 'denied',
      reason: "Tool 'askUserQuestions' is disabled by tool filtering.",
    });

    await new CodexDrive({ context, sessionId: 'session-1' }).run();

    expect(userInputResponses).toMatchInlineSnapshot(`
      [
        {
          "id": "req-q1",
          "result": {
            "answers": {},
          },
        },
      ]
    `);
    expect(
      requests(codex)
        .filter(request => request.method === 'turn/steer')
        .map(request => request.params?.input),
    ).toMatchInlineSnapshot(`
      [
        [
          {
            "text": "Your request_user_input call (ID q-call-1) was not run. Tool 'askUserQuestions' is disabled by tool filtering.",
            "text_elements": [],
            "type": "text",
          },
        ],
      ]
    `);
  });

  test('closes an approved rerun gate when Codex suspends on a different built-in tool without repeating it', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'commandExecution',
                id: 'cmd-1',
                command: '/bin/bash -lc "cat readme.txt"',
                cwd: '/work',
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'req-1',
            method: 'item/commandExecution/requestApproval',
            params: {
              threadId,
              turnId,
              itemId: 'cmd-1',
              command: '/bin/bash -lc "cat readme.txt"',
              cwd: '/work',
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [prompt({ id: 'p1', text: 'Read both files' })],
      codex: firstCodex,
    });
    first.context.gateBuiltinTool.mockResolvedValueOnce({
      type: 'suspended',
      reason: 'approval',
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    const approvedGate = {
      type: 'approved' as const,
      partial: vi.fn(async () => {}),
      result: vi.fn(async () => {}),
      error: vi.fn(async () => {}),
    };
    const secondCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'commandExecution',
                id: 'cmd-2',
                command: '/bin/bash -lc "cat .env.local"',
                cwd: '/work',
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'req-2',
            method: 'item/commandExecution/requestApproval',
            params: {
              threadId,
              turnId,
              itemId: 'cmd-2',
              command: '/bin/bash -lc "cat .env.local"',
              cwd: '/work',
            },
          });
        },
      ],
    });
    const second = createContext({
      submissions: first.submissions,
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.gateBuiltinTool
      .mockResolvedValueOnce(approvedGate)
      .mockResolvedValueOnce({ type: 'suspended', reason: 'approval' });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(approvedGate.error.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "message": "The approved tool call was not repeated before the drive ended.",
          },
        ],
      ]
    `);
  });

  test('includes partial output of an interrupted host tool call in the continuation message', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'dynamicToolCall',
                id: 'call-1',
                tool: 'weather',
                arguments: { city: 'Berlin' },
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'request-call-1',
            method: 'item/tool/call',
            params: {
              threadId,
              turnId,
              callId: 'call-1',
              tool: 'weather',
              arguments: { city: 'Berlin' },
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [
        prompt({ id: 'p1', text: 'Weather?', turnSettings: toolSettings }),
      ],
      codex: firstCodex,
    });
    first.context.executeHostTool.mockImplementationOnce(async () => {
      first.stop();
      return { type: 'interrupted', retryable: false };
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    const secondCodex = createFakeCodex({
      turns: [textTurn('Noted the partial output.')],
    });
    const second = createContext({
      submissions: first.submissions,
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.executeHostTool.mockResolvedValueOnce({
      type: 'interrupted',
      retryable: false,
      partial: {
        raw: { status: 'in-progress', message: 'Do not call it again.' },
      },
    });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(secondCodex).find(request => request.method === 'turn/start')
        ?.params?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your weather call (ID call-1) was interrupted before its result reached you. It was not run again, so it may or may not have taken effect. Its last partial output before interruption was:
      {"status":"in-progress","message":"Do not call it again."}
      Check whether it took effect before you call the tool again.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
  });

  test('includes pending steering messages in the turn/start input when continuing a suspended turn', async () => {
    const firstCodex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'dynamicToolCall',
                id: 'call-1',
                tool: 'weather',
                arguments: { city: 'Paris' },
                status: 'inProgress',
              },
            },
          });
          send({
            id: 'request-call-1',
            method: 'item/tool/call',
            params: {
              threadId,
              turnId,
              callId: 'call-1',
              tool: 'weather',
              arguments: { city: 'Paris' },
            },
          });
        },
      ],
    });
    const first = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Weather in Paris?',
          turnSettings: toolSettings,
        }),
      ],
      codex: firstCodex,
    });
    first.context.executeHostTool.mockResolvedValueOnce({
      type: 'suspended',
      reason: 'approval',
    });

    await new CodexDrive({
      context: first.context,
      sessionId: 'session-1',
    }).run();

    const secondCodex = createFakeCodex({
      turns: [textTurn('Checking Paris, Texas.')],
    });
    const second = createContext({
      submissions: [
        ...first.submissions,
        steer({ id: 's1', text: 'Actually, I meant Paris, Texas.' }),
      ],
      turns: [first.context.log.getCurrentTurn()!],
      adapterEvents: first.adapterEvents,
      codex: secondCodex,
    });
    second.context.executeHostTool.mockResolvedValueOnce({
      type: 'result',
      value: { raw: { city: 'Paris', celsius: 12 } },
    });

    await new CodexDrive({
      context: second.context,
      sessionId: 'session-1',
    }).run();

    expect(
      requests(secondCodex).find(request => request.method === 'turn/start')
        ?.params?.input,
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "Your weather call (ID call-1) was paused until the user responded. It then ran. This is its result:
      {"city":"Paris","celsius":12}
      Use this result and continue; do not repeat this exact call.",
          "text_elements": [],
          "type": "text",
        },
        {
          "text": "Actually, I meant Paris, Texas.",
          "text_elements": [],
          "type": "text",
        },
      ]
    `);
    expect(
      requests(secondCodex).filter(request => request.method === 'turn/steer'),
    ).toEqual([]);
    expect(
      second.context.effect.mock.calls.some(
        ([effect]) =>
          effect.name === 'codex.steer' &&
          effect.deliveredSubmissionIds?.includes('s1'),
      ),
    ).toBe(true);
  });

  test('closes an approved gate if a cancel arrives while gateBuiltinTool is in flight', async () => {
    const answers: Message[] = [];
    const codex = createFakeCodex({
      turns: [
        ({ threadId, turnId, send, response }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'commandExecution',
                  id: 'cmd-1',
                  command: '/bin/bash -lc "ls"',
                  cwd: '/work',
                  status: 'inProgress',
                },
              },
            });
            send({
              id: 'req-1',
              method: 'item/commandExecution/requestApproval',
              params: {
                threadId,
                turnId,
                itemId: 'cmd-1',
                command: '/bin/bash -lc "ls"',
                cwd: '/work',
              },
            });
            answers.push(await response('req-1'));
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'interrupted' },
              },
            });
          })();
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'List files' })],
      codex,
    });
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(async () => {}),
      result: vi.fn(async () => {}),
      error: vi.fn(async () => {}),
    };
    harness.context.gateBuiltinTool.mockImplementationOnce(async () => {
      harness.submissions.push({
        type: 'submission',
        id: 'c1',
        data: { type: 'cancel' },
      });
      harness.notify();
      return gate;
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(answers.map(answer => answer.result)).toEqual([
      { decision: 'decline' },
    ]);
    expect(gate.error.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "message": "The user cancelled the turn.",
          },
        ],
      ]
    `);
  });

  test('rejects backgroundTerminals and subAgents unless allowUngatedBuiltinTools is true', async () => {
    const codex = createFakeCodex({ turns: [] });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run work' })],
      codex,
      allowUngatedBuiltinTools: false,
    });

    await expect(
      new CodexDrive({
        context: harness.context,
        sessionId: 'session-1',
        backgroundTerminals: true,
      }).run(),
    ).rejects.toThrow(
      "Harness 'codex' cannot enable `backgroundTerminals` unless `builtinToolApprovalPolicy` approves all built-in tools unconditionally.",
    );

    await expect(
      new CodexDrive({
        context: harness.context,
        sessionId: 'session-1',
        backgroundTerminals: true,
        subAgents: true,
      }).run(),
    ).rejects.toThrow(
      "Harness 'codex' cannot enable `backgroundTerminals` or `subAgents` unless `builtinToolApprovalPolicy` approves all built-in tools unconditionally.",
    );
  });

  test('rejects backgroundTerminals and subAgents when activeBuiltinToolNames restricts tools', async () => {
    const codex = createFakeCodex({ turns: [] });
    const harness = createContext({
      submissions: [
        prompt({
          id: 'p1',
          text: 'Run work',
          turnSettings: {
            ...settings,
            activeBuiltinToolNames: ['shell'],
          },
        }),
      ],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await expect(
      new CodexDrive({
        context: harness.context,
        sessionId: 'session-1',
        subAgents: true,
      }).run(),
    ).rejects.toThrow(
      "Harness 'codex' cannot enable `subAgents` when built-in tool filtering restricts `activeBuiltinToolNames`.",
    );
  });

  test('holds the turn for a background commandExecution, reports late tool-result, and prompts a follow-up turn', async () => {
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(async () => {}),
      result: vi.fn(async () => {}),
      error: vi.fn(async () => {}),
    };
    const codex = createFakeCodex({
      turns: [
        ({ send, response, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/agentMessage/delta',
              params: {
                threadId,
                turnId,
                itemId: 'msg-1',
                delta: 'Started suite in background.',
              },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'agentMessage',
                  id: 'msg-1',
                  text: 'Started suite in background.',
                },
              },
            });
            send({
              method: 'item/started',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'commandExecution',
                  id: 'cmd-bg-1',
                  command: 'pnpm test',
                  cwd: '/work',
                  status: 'inProgress',
                  processId: 'pty-1',
                },
              },
            });
            send({
              id: 'req-bg-1',
              method: 'item/commandExecution/requestApproval',
              params: {
                threadId,
                turnId,
                itemId: 'cmd-bg-1',
                command: 'pnpm test',
                cwd: '/work',
              },
            });
            await response('req-bg-1');
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 20));
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'commandExecution',
                  id: 'cmd-bg-1',
                  command: 'pnpm test',
                  cwd: '/work',
                  status: 'completed',
                  processId: 'pty-1',
                  exitCode: 0,
                  aggregatedOutput: 'BG_DONE\n',
                },
              },
            });
          })();
        },
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-2',
              delta: 'Tests passed: BG_DONE',
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'agentMessage',
                id: 'msg-2',
                text: 'Tests passed: BG_DONE',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run tests in background' })],
      codex,
      allowUngatedBuiltinTools: true,
    });
    harness.context.gateBuiltinTool.mockResolvedValueOnce(gate);

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      backgroundTerminals: true,
    }).run();

    const turnStarts = codex.received.filter(
      message => message.method === 'turn/start',
    );
    const injected = codex.received.filter(
      message => message.method === 'thread/inject_items',
    );
    expect(gate.result).toHaveBeenCalledWith({
      raw: { exitCode: 0, output: 'BG_DONE\n' },
      isError: false,
    });
    expect(injected).toHaveLength(1);
    const injectedItems = injected[0]?.params?.items as Array<
      Record<string, unknown>
    >;
    expect(injectedItems).toHaveLength(2);
    expect(injectedItems[0]?.type).toBe('function_call');
    expect(injectedItems[0]?.name).toBe('background_work');
    expect(injectedItems[1]?.type).toBe('function_call_output');
    expect(injectedItems[1]?.call_id).toBe(injectedItems[0]?.call_id);
    expect(String(injectedItems[1]?.output)).toContain('pnpm test');
    expect(String(injectedItems[1]?.output)).toContain('"exitCode": 0');
    expect(String(injectedItems[1]?.output)).toContain('BG_DONE');
    expect(turnStarts).toHaveLength(2);
    expect(JSON.stringify(turnStarts[1]?.params?.input)).not.toContain(
      'BG_DONE',
    );
    expect(JSON.stringify(turnStarts[1]?.params?.input)).not.toContain(
      'pnpm test',
    );
    expect(harness.context.finishStep).toHaveBeenCalledTimes(2);
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      harness.emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta),
    ).toEqual(['Started suite in background.', 'Tests passed: BG_DONE']);
  });

  test('holds the turn for spawned sub-agents until completion or failed sub-agent turn and coalesces completions', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'collabAgentToolCall',
                  id: 'collab-1',
                  tool: 'spawnAgent',
                  senderThreadId: threadId,
                  receiverThreadIds: ['sub-thread-1', 'sub-thread-2'],
                  status: 'inProgress',
                },
              },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'collabAgentToolCall',
                  id: 'collab-1',
                  tool: 'spawnAgent',
                  senderThreadId: threadId,
                  receiverThreadIds: ['sub-thread-1', 'sub-thread-2'],
                  status: 'completed',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 20));
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'subAgentActivity',
                  id: 'sub-act-1',
                  agentThreadId: 'sub-thread-1',
                  agentPath: 'root/worker-1',
                  kind: 'completed',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId: 'sub-thread-2',
                turn: {
                  id: 'sub-turn-2',
                  status: 'failed',
                  error: { message: 'worker crashed' },
                },
              },
            });
          })();
        },
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-final',
              delta: 'Sub-agents handled.',
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'agentMessage',
                id: 'msg-final',
                text: 'Sub-agents handled.',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Spawn workers' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    const turnStarts = codex.received.filter(
      message => message.method === 'turn/start',
    );
    const injected = codex.received.filter(
      message => message.method === 'thread/inject_items',
    );
    expect(injected).toHaveLength(1);
    const injectedItems = injected[0]?.params?.items as Array<
      Record<string, unknown>
    >;
    expect(String(injectedItems[1]?.output)).toContain('root/worker-1');
    expect(String(injectedItems[1]?.output)).toContain('sub-thread-1');
    expect(String(injectedItems[1]?.output)).toContain('sub-thread-2');
    expect(String(injectedItems[1]?.output)).toContain('worker crashed');
    expect(turnStarts).toHaveLength(2);
    expect(JSON.stringify(turnStarts[1]?.params?.input)).not.toContain(
      'worker crashed',
    );
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      harness.emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta),
    ).toEqual(['Sub-agents handled.']);
  });

  test('cancels cleanly while idle waiting for background work', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'collabAgentToolCall',
                id: 'collab-cancel',
                tool: 'spawnAgent',
                senderThreadId: threadId,
                receiverThreadIds: ['sub-cancel-1'],
                status: 'inProgress',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Spawn worker' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    const runPromise = new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    await new Promise(resolve => setTimeout(resolve, 25));
    harness.submissions.push({
      type: 'submission',
      id: 'c1',
      data: { type: 'cancel' },
    });
    harness.notify();

    await runPromise;

    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('finishes the turn when background idle wait times out', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'collabAgentToolCall',
                id: 'collab-timeout',
                tool: 'spawnAgent',
                senderThreadId: threadId,
                receiverThreadIds: ['sub-timeout-1'],
                status: 'inProgress',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Spawn worker' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
      backgroundIdleTimeoutMs: 25,
    }).run();

    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'stop', raw: 'completed' },
      }),
    );
  });

  test('completes a pending sub-agent when its own thread emits turn/completed with status completed', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'collabAgentToolCall',
                  id: 'collab-complete-1',
                  tool: 'spawnAgent',
                  senderThreadId: threadId,
                  receiverThreadIds: ['sub-thread-completed'],
                  status: 'completed',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 20));
            send({
              method: 'turn/completed',
              params: {
                threadId: 'sub-thread-completed',
                turn: {
                  id: 'sub-turn-1',
                  status: 'completed',
                  error: null,
                },
              },
            });
          })();
        },
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-sub-done',
              delta: 'Sub-agent finished.',
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'agentMessage',
                id: 'msg-sub-done',
                text: 'Sub-agent finished.',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Spawn worker' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    const turnStarts = codex.received.filter(
      message => message.method === 'turn/start',
    );
    const injected = codex.received.filter(
      message => message.method === 'thread/inject_items',
    );
    expect(injected).toHaveLength(1);
    const injectedItems = injected[0]?.params?.items as Array<
      Record<string, unknown>
    >;
    expect(String(injectedItems[1]?.output)).toContain('sub-thread-completed');
    expect(turnStarts).toHaveLength(2);
    expect(JSON.stringify(turnStarts[1]?.params?.input)).not.toContain(
      'sub-thread-completed',
    );
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      harness.emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta),
    ).toEqual(['Sub-agent finished.']);
  });

  test('re-tracks a completed sub-agent when sendInput assigns it a follow-up task', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'collabAgentToolCall',
                  id: 'collab-spawn',
                  tool: 'spawnAgent',
                  senderThreadId: threadId,
                  receiverThreadIds: ['sub-reuse-1'],
                  status: 'completed',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 15));
            send({
              method: 'turn/completed',
              params: {
                threadId: 'sub-reuse-1',
                turn: { id: 'sub-turn-1', status: 'completed', error: null },
              },
            });
          })();
        },
        ({ send, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'collabAgentToolCall',
                  id: 'collab-send-input',
                  tool: 'sendInput',
                  senderThreadId: threadId,
                  receiverThreadIds: ['sub-reuse-1'],
                  status: 'completed',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 15));
            send({
              method: 'turn/completed',
              params: {
                threadId: 'sub-reuse-1',
                turn: { id: 'sub-turn-2', status: 'completed', error: null },
              },
            });
          })();
        },
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-reuse-done',
              delta: 'Second sub-agent task finished.',
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'agentMessage',
                id: 'msg-reuse-done',
                text: 'Second sub-agent task finished.',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run two tasks on sub-agent' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    const turnStarts = codex.received.filter(
      message => message.method === 'turn/start',
    );
    expect(turnStarts).toHaveLength(3);
    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(
      harness.emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta),
    ).toEqual(['Second sub-agent task finished.']);
  });

  test('does not mark an idle steering message delivered when follow-up turn/start fails', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'collabAgentToolCall',
                id: 'collab-steer',
                tool: 'spawnAgent',
                senderThreadId: threadId,
                receiverThreadIds: ['sub-steer-1'],
                status: 'completed',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const origSpawn = codex.spawn;
    codex.spawn = vi.fn(async opts => {
      const proc = await origSpawn(opts);
      let turnStartCount = 0;
      const origWriter = proc.stdin.getWriter();
      const decoder = new TextDecoder();
      const stdin = new WritableStream<Uint8Array>({
        async write(chunk) {
          const text = decoder.decode(chunk, { stream: true });
          if (text.includes('"method":"turn/start"')) {
            turnStartCount += 1;
            if (turnStartCount === 2) {
              await proc.kill();
              return;
            }
          }
          await origWriter.write(chunk);
        },
      });
      return { ...proc, stdin };
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Spawn worker' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    const runPromise = new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    await new Promise(resolve => setTimeout(resolve, 25));
    harness.submissions.push(steer({ id: 's1', text: 'Also check logs' }));
    harness.notify();

    await expect(runPromise).rejects.toThrow();

    const steerEffects = harness.context.effect.mock.calls.filter(
      ([arg]) => arg.name === 'codex.steer',
    );
    expect(steerEffects).toHaveLength(0);
    expect(
      harness.context.log
        .getUndeliveredSubmissions()
        .some(submission => submission.id === 's1'),
    ).toBe(true);
  });

  test('evaluates stopWhen before continuing a host turn for background work', async () => {
    const gate = {
      type: 'approved' as const,
      partial: vi.fn(async () => {}),
      result: vi.fn(async () => {}),
      error: vi.fn(async () => {}),
    };
    const codex = createFakeCodex({
      turns: [
        ({ send, response, threadId, turnId }) => {
          void (async () => {
            send({
              method: 'turn/started',
              params: { threadId, turn: started(turnId) },
            });
            send({
              method: 'item/started',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'commandExecution',
                  id: 'cmd-stop-1',
                  command: 'pnpm test',
                  cwd: '/work',
                  status: 'inProgress',
                  processId: 'pty-1',
                },
              },
            });
            send({
              id: 'req-stop-1',
              method: 'item/commandExecution/requestApproval',
              params: {
                threadId,
                turnId,
                itemId: 'cmd-stop-1',
                command: 'pnpm test',
                cwd: '/work',
              },
            });
            await response('req-stop-1');
            send({
              method: 'thread/tokenUsage/updated',
              params: { threadId, turnId, tokenUsage: { last: usage } },
            });
            send({
              method: 'item/agentMessage/delta',
              params: {
                threadId,
                turnId,
                itemId: 'msg-stop-1',
                delta: 'Running in background.',
              },
            });
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'agentMessage',
                  id: 'msg-stop-1',
                  text: 'Running in background.',
                },
              },
            });
            send({
              method: 'turn/completed',
              params: {
                threadId,
                turn: { ...started(turnId), status: 'completed' },
              },
            });
            await new Promise(resolve => setTimeout(resolve, 20));
            send({
              method: 'item/completed',
              params: {
                threadId,
                turnId,
                item: {
                  type: 'commandExecution',
                  id: 'cmd-stop-1',
                  command: 'pnpm test',
                  cwd: '/work',
                  status: 'completed',
                  processId: 'pty-1',
                  exitCode: 0,
                  aggregatedOutput: 'LATE_DONE\n',
                },
              },
            });
          })();
        },
      ],
    });
    const yieldController = new AbortController();
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run tests in background' })],
      codex,
      allowUngatedBuiltinTools: true,
    });
    harness.context.yieldAbortSignal = yieldController.signal;
    harness.context.gateBuiltinTool.mockResolvedValueOnce(gate);

    const stepFinishReasons: Array<{ unified: string; raw?: string }> = [];
    harness.context.finishStep.mockImplementation(async step => {
      stepFinishReasons.push(step.finishReason);
      if (
        stepFinishReasons.length === 2 &&
        step.finishReason.unified === 'tool-calls'
      ) {
        yieldController.abort();
      }
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      backgroundTerminals: true,
    }).run();

    const turnStarts = codex.received.filter(
      message => message.method === 'turn/start',
    );
    expect(stepFinishReasons).toEqual([
      { unified: 'tool-calls', raw: undefined },
      { unified: 'tool-calls', raw: 'background-work' },
    ]);
    expect(turnStarts).toHaveLength(1);
    expect(harness.context.finishTurn).not.toHaveBeenCalled();
  });

  test('settles and finishes as cancelled when cancel arrives while finishOpenStep is awaiting', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-cancel-step',
              delta: 'Almost done.',
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'agentMessage',
                id: 'msg-cancel-step',
                text: 'Almost done.',
              },
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Say hello' })],
      codex,
    });
    harness.context.finishStep.mockImplementationOnce(async () => {
      harness.submissions.push({
        type: 'submission',
        id: 'c1',
        data: { type: 'cancel' },
      });
      harness.notify();
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
    }).run();

    expect(harness.context.finishTurn).toHaveBeenCalledTimes(1);
    expect(harness.context.finishTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        finishReason: { unified: 'cancelled', raw: undefined },
      }),
    );
  });

  test('forwards sub-agent activity and thread notifications as raw parts when subAgents is enabled', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'collabAgentToolCall',
                id: 'collab-1',
                tool: 'spawnAgent',
                senderThreadId: threadId,
                receiverThreadIds: ['subagent-1'],
                status: 'inProgress',
              },
            },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'subAgentActivity',
                id: 'act-1',
                agentThreadId: 'subagent-1',
                agentPath: '/root/helper',
                kind: 'started',
              },
            },
          });
          send({
            method: 'turn/started',
            params: {
              threadId: 'subagent-1',
              turn: started('sub-turn-1'),
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId: 'subagent-1',
              turnId: 'sub-turn-1',
              item: {
                type: 'commandExecution',
                id: 'sub-cmd-1',
                command: 'wc -l sample.txt',
                cwd: '/work',
                status: 'completed',
                aggregatedOutput: '7\n',
                exitCode: 0,
              },
            },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId: 'subagent-1',
              turnId: 'sub-turn-1',
              itemId: 'sub-msg-1',
              delta: 'subagent delta text',
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId: 'subagent-1',
              turn: { ...started('sub-turn-1'), status: 'completed' },
            },
          });
          send({
            method: 'item/completed',
            params: {
              threadId,
              turnId,
              item: {
                type: 'subAgentActivity',
                id: 'act-2',
                agentThreadId: 'subagent-1',
                agentPath: '/root/helper',
                kind: 'completed',
              },
            },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'collabAgentToolCall',
                id: 'collab-2',
                tool: 'wait',
                senderThreadId: threadId,
                receiverThreadIds: ['subagent-1'],
                status: 'completed',
              },
            },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId,
              turnId,
              itemId: 'msg-1',
              delta: 'Main answer: 7 lines.',
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Count lines using a subagent' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
    }).run();

    const rawParts = harness.emitted
      .filter(part => part.type === 'raw')
      .map(part => {
        const value = part.rawValue as {
          method: string;
          params: Record<string, unknown>;
        };
        return {
          method: value.method,
          threadId: value.params.threadId,
          itemType: (value.params.item as { type?: string } | undefined)?.type,
        };
      });

    expect(rawParts).toEqual([
      {
        method: 'item/started',
        threadId: 'thread-1',
        itemType: 'collabAgentToolCall',
      },
      {
        method: 'item/started',
        threadId: 'thread-1',
        itemType: 'subAgentActivity',
      },
      {
        method: 'turn/started',
        threadId: 'subagent-1',
        itemType: undefined,
      },
      {
        method: 'item/completed',
        threadId: 'subagent-1',
        itemType: 'commandExecution',
      },
      {
        method: 'turn/completed',
        threadId: 'subagent-1',
        itemType: undefined,
      },
      {
        method: 'item/completed',
        threadId: 'thread-1',
        itemType: 'subAgentActivity',
      },
      {
        method: 'item/started',
        threadId: 'thread-1',
        itemType: 'collabAgentToolCall',
      },
    ]);
    expect(
      harness.emitted
        .filter(part => part.type === 'text-delta')
        .map(part => part.delta),
    ).toEqual(['Main answer: 7 lines.']);
  });

  test('forwards sub-agent text and reasoning deltas as raw parts when forwardSubagentText is true', async () => {
    const codex = createFakeCodex({
      turns: [
        ({ send, threadId, turnId }) => {
          send({
            method: 'turn/started',
            params: { threadId, turn: started(turnId) },
          });
          send({
            method: 'item/started',
            params: {
              threadId,
              turnId,
              item: {
                type: 'subAgentActivity',
                id: 'act-1',
                agentThreadId: 'subagent-1',
                agentPath: '/root/helper',
                kind: 'started',
              },
            },
          });
          send({
            method: 'item/agentMessage/delta',
            params: {
              threadId: 'subagent-1',
              turnId: 'sub-turn-1',
              itemId: 'sub-msg-1',
              delta: 'hello from subagent',
            },
          });
          send({
            method: 'item/reasoning/summaryTextDelta',
            params: {
              threadId: 'subagent-1',
              turnId: 'sub-turn-1',
              itemId: 'sub-reason-1',
              delta: 'thinking in subagent',
            },
          });
          send({
            method: 'turn/completed',
            params: {
              threadId,
              turn: { ...started(turnId), status: 'completed' },
            },
          });
        },
      ],
    });
    const harness = createContext({
      submissions: [prompt({ id: 'p1', text: 'Run subagent' })],
      codex,
      allowUngatedBuiltinTools: true,
    });

    await new CodexDrive({
      context: harness.context,
      sessionId: 'session-1',
      subAgents: true,
      forwardSubagentText: true,
    }).run();

    const rawMethods = harness.emitted
      .filter(part => part.type === 'raw')
      .map(part => (part.rawValue as { method: string }).method);

    expect(rawMethods).toEqual([
      'item/started',
      'item/agentMessage/delta',
      'item/reasoning/summaryTextDelta',
    ]);
  });
});
