import type {
  HarnessV1ContinueTurnState,
  HarnessV1ResumeSessionState,
  HarnessV1Session,
  HarnessV1ToolSpec,
} from '@ai-sdk/harness';
import type * as HarnessUtils from '@ai-sdk/harness/utils';
import { createBridgeAuthKeyPair } from '@ai-sdk/harness/utils';
import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The Codex adapter sends session instructions separately from user text. We
 * stub `SandboxChannel` so `send()` records messages instead of opening a real
 * WebSocket, then drive the session without standing up the in-sandbox bridge.
 */
const sentMessages: Array<Record<string, unknown>> = [];
const openCalls: Array<{ resume?: boolean } | undefined> = [];
const runCommands: Array<string> = [];
const spawnEnvs: Array<Record<string, string | undefined>> = [];
const writes: Array<{ path: string; content: string }> = [];

vi.mock('@ai-sdk/harness/utils', async importOriginal => {
  const actual = await importOriginal<typeof HarnessUtils>();
  class FakeSandboxChannel {
    async open(opts?: { resume?: boolean }): Promise<void> {
      openCalls.push(opts);
    }
    on(): () => void {
      return () => {};
    }
    onReconnect(): () => void {
      return () => {};
    }
    onClose(): void {}
    send(msg: Record<string, unknown>): void {
      sentMessages.push(msg);
    }
    beginClose(): void {}
    isClosed(): boolean {
      return false;
    }
    async suspend(): Promise<number> {
      return 7;
    }
    close(): void {}
  }
  return { ...actual, SandboxChannel: FakeSandboxChannel };
});

// eslint-disable-next-line import/first
import { createCodex } from './codex-harness';

function readyStream(port: number): ReadableStream<Uint8Array> {
  const line =
    JSON.stringify({
      type: 'bridge-ready',
      port,
    }) + '\n';
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(line));
      controller.close();
    },
  });
}

function emptyStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close();
    },
  });
}

function textStream(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (text.length > 0) {
        controller.enqueue(new TextEncoder().encode(text));
      }
      controller.close();
    },
  });
}

function fakeSandbox(): Sandbox {
  const port = 4317;
  const run = async (input: { command: string }) => {
    runCommands.push(input.command);
    if (input.command === 'printf "%s" "$HOME"') {
      return { exitCode: 0, stdout: '/home/vercel-sandbox', stderr: '' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  };
  return {
    id: 'sbx',
    workspace: {
      run,
      readFiles: async ({ paths }) =>
        paths.map(path => ({ path, content: null })),
      readFile: async () => null,
      readBinaryFile: async () => null,
      readTextFile: async () => null,
      writeFiles: async ({ files: filesToWrite }) => {
        for (const file of filesToWrite) {
          const content =
            typeof file.content === 'string'
              ? file.content
              : file.content instanceof Uint8Array
                ? new TextDecoder().decode(file.content)
                : await new Response(file.content).text();
          writes.push({ path: file.path, content });
        }
      },
      spawn: async input => {
        if (input.command.includes('bridge.mjs')) {
          spawnEnvs.push(input.env ?? {});
          return {
            stdout: readyStream(port),
            stderr: emptyStream(),
            stdin: new WritableStream<Uint8Array>(),
            kill: async () => {},
            exited: Promise.resolve({ exitCode: 0 }),
          };
        }
        const result = await run({ command: input.command });
        return {
          stdout: textStream(result.stdout),
          stderr: textStream(result.stderr),
          stdin: new WritableStream<Uint8Array>(),
          kill: async () => {},
          exited: Promise.resolve({ exitCode: result.exitCode }),
        };
      },
    },
    getStatus: async () => 'running',
    stop: async () => {},
    resume: async () => {},
    delete: async () => {},
    getPortEndpoint: async () => ({ url: `http://127.0.0.1:${port}` }),
    setNetworkPolicy: async () => {},
    addRequestTransformations: async () => {},
  };
}

async function startSession(options?: {
  resumeFrom?: HarnessV1ResumeSessionState;
  continueFrom?: HarnessV1ContinueTurnState;
}): Promise<HarnessV1Session> {
  const harness = createCodex();
  return harness.doStart({
    sessionId: 's1',
    sandbox: fakeSandbox(),
    sessionWorkDir: '/wd/codex-s1',
    ...(options?.resumeFrom ? { resumeFrom: options.resumeFrom } : {}),
    ...(options?.continueFrom ? { continueFrom: options.continueFrom } : {}),
  });
}

function lastStart(): Record<string, unknown> {
  const start = [...sentMessages].reverse().find(m => m.type === 'start');
  if (!start) throw new Error('no start message was sent');
  return start;
}

async function waitForStart({
  count,
}: {
  count: number;
}): Promise<Record<string, unknown>> {
  await vi.waitFor(() => {
    expect(sentMessages.filter(m => m.type === 'start')).toHaveLength(count);
  });
  return lastStart();
}

async function waitForDeferredStarts(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 10));
}

describe('codex adapter — instructions transport', () => {
  beforeEach(() => {
    sentMessages.length = 0;
    openCalls.length = 0;
    runCommands.length = 0;
    spawnEnvs.length = 0;
    writes.length = 0;
  });

  it('defers the start frame until after prompt control is returned', async () => {
    const session = await startSession();

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'first turn',
      emit: () => {},
    });

    expect(sentMessages.some(message => message.type === 'start')).toBe(false);
    await waitForStart({ count: 1 });
  });

  it('keeps instructions separate from every user message', async () => {
    const session = await startSession();

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'first turn',
      instructions: 'Use turbo build --concurrency=4.',
      emit: () => {},
    });
    const firstStart = await waitForStart({ count: 1 });
    expect(firstStart.prompt).toBe('first turn');
    expect(firstStart.instructions).toBe('Use turbo build --concurrency=4.');

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'second turn',
      instructions: 'Use turbo build --concurrency=4.',
      emit: () => {},
    });
    const lastStart = await waitForStart({ count: 2 });
    expect(lastStart.prompt).toBe('second turn');
    expect(lastStart.instructions).toBe('Use turbo build --concurrency=4.');
  });

  it('passes dynamic tools without changing user messages', async () => {
    const session = await startSession();
    const tools: ReadonlyArray<HarnessV1ToolSpec> = [
      {
        name: 'get_weather',
        description: 'Get weather',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ];

    await session.doPromptTurn({
      skills: [],
      prompt: 'use the weather tool',
      tools,
      emit: () => {},
    });
    const firstStart = await waitForStart({ count: 1 });
    expect(firstStart.prompt).toBe('use the weather tool');
    expect(firstStart.tools).toEqual(tools);

    await session.doPromptTurn({
      skills: [],
      prompt: 'use it again',
      tools,
      emit: () => {},
    });
    const secondStart = await waitForStart({ count: 2 });
    expect(secondStart.prompt).toBe('use it again');
    expect(secondStart.tools).toEqual(tools);
  });

  it('keeps instructions separate when resuming a session', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'resumed turn',
      instructions: 'Use turbo build --concurrency=4.',
      emit: () => {},
    });
    const start = await waitForStart({ count: 1 });
    expect(start.prompt).toBe('resumed turn');
    expect(start.instructions).toBe('Use turbo build --concurrency=4.');
    expect(start.resumeThreadId).toBe('thread-abc');
  });

  it('starts a fresh native thread when resumed turn configuration changes', async () => {
    const firstSession = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: {
          threadId: 'thread-abc',
        },
      },
    });

    await firstSession.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'first turn',
      instructions: 'Use the previous turn instructions.',
      emit: () => {},
    });
    await waitForStart({ count: 1 });
    const persistedState = await firstSession.doDetach();
    const resumedSession = await startSession({ resumeFrom: persistedState });

    await resumedSession.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'resumed turn',
      instructions: 'Use the current turn instructions.',
      emit: () => {},
    });

    const start = await waitForStart({ count: 2 });
    expect(start.restartThread).toBe(true);
    expect(start.resumeThreadId).toBeUndefined();
  });

  it('preserves the native thread when persisted tool keys are reordered', async () => {
    const firstSession = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });
    const toolsBefore: ReadonlyArray<HarnessV1ToolSpec> = [
      {
        name: 'get_weather',
        description: 'Get weather',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ];

    await firstSession.doPromptTurn({
      skills: [],
      tools: toolsBefore,
      prompt: 'first turn',
      instructions: 'Use the weather tool.',
      emit: () => {},
    });
    await waitForStart({ count: 1 });
    const persistedState = await firstSession.doDetach();
    const resumedSession = await startSession({ resumeFrom: persistedState });
    const toolsAfter: ReadonlyArray<HarnessV1ToolSpec> = [
      {
        inputSchema: {
          required: ['city'],
          properties: { city: { type: 'string' } },
          type: 'object',
        },
        description: 'Get weather',
        name: 'get_weather',
      },
    ];

    await resumedSession.doPromptTurn({
      skills: [],
      tools: toolsAfter,
      prompt: 'resumed turn',
      instructions: 'Use the weather tool.',
      emit: () => {},
    });

    const start = await waitForStart({ count: 2 });
    expect(start.restartThread).toBeUndefined();
  });

  it('preserves the native thread while replacing a legacy fingerprint', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: {
          threadId: 'thread-abc',
          turnConfigurationFingerprint: 'legacy-fingerprint',
        },
      },
    });

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'resumed turn',
      instructions: 'Use the current turn instructions.',
      emit: () => {},
    });

    const start = await waitForStart({ count: 1 });
    expect(start.restartThread).toBeUndefined();
    expect(start.resumeThreadId).toBe('thread-abc');
    const persistedState = await session.doDetach();
    expect(persistedState).toMatchObject({
      data: {
        turnConfigurationFingerprint: expect.stringMatching(/^v2:/),
      },
    });
  });

  it('forwards instructions when rerunning a suspended turn', async () => {
    const session = await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      instructions: 'Use turbo build --concurrency=4.',
      emit: () => {},
    });

    const start = await waitForStart({ count: 1 });
    expect(start.prompt).toBe('Continue.');
    expect(start.instructions).toBe('Use turbo build --concurrency=4.');
    expect(start.resumeThreadId).toBe('thread-abc');
  });

  it('reruns a recovered suspended turn only once', async () => {
    const session = await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });
    await waitForStart({ count: 1 });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });
    await waitForDeferredStarts();

    expect(sentMessages.filter(message => message.type === 'start')).toEqual([
      expect.objectContaining({
        prompt: 'Continue.',
        resumeThreadId: 'thread-abc',
      }),
    ]);
  });

  it('does not rerun a recovered session after its first prompt starts', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Recovered prompt',
      emit: () => {},
    });
    await waitForStart({ count: 1 });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });
    await waitForDeferredStarts();

    expect(sentMessages.filter(message => message.type === 'start')).toEqual([
      expect.objectContaining({
        prompt: 'Recovered prompt',
        resumeThreadId: 'thread-abc',
      }),
    ]);
  });
});

describe('codex adapter — attach replay mode', () => {
  beforeEach(() => {
    sentMessages.length = 0;
    openCalls.length = 0;
    runCommands.length = 0;
    spawnEnvs.length = 0;
    writes.length = 0;
  });

  it('attaches a parked session without replaying old turn events', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: {
          threadId: 'thread-abc',
          bridge: {
            port: 4317,
            privateKey: createBridgeAuthKeyPair().privateKey,
            lastSeenEventId: 7,
          },
        },
      },
    });

    expect(openCalls.at(-1)).toBeUndefined();

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'next user turn',
      emit: () => {},
    });
    const start = await waitForStart({ count: 1 });
    expect(start).toMatchObject({
      type: 'start',
      prompt: 'next user turn',
    });
    expect(start.resumeThreadId).toBeUndefined();
  });

  it('attaches a suspended turn by requesting replay from the cursor', async () => {
    await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: {
          threadId: 'thread-abc',
          bridge: {
            port: 4317,
            privateKey: createBridgeAuthKeyPair().privateKey,
            lastSeenEventId: 7,
          },
        },
      },
    });

    expect(openCalls.at(-1)).toEqual({ resume: true });
  });

  it('marks detach as parked and suspend as replayable', async () => {
    const detached = await (await startSession()).doDetach();
    expect(detached.type).toBe('resume-session');
    expect(
      (
        detached.data as {
          bridge?: {
            lastSeenEventId?: number;
          };
        }
      ).bridge,
    ).toMatchObject({ lastSeenEventId: 7 });

    const suspended = await (await startSession()).doSuspendTurn();
    expect(suspended.type).toBe('continue-turn');
    expect(
      (
        suspended.data as {
          bridge?: {
            lastSeenEventId?: number;
          };
        }
      ).bridge,
    ).toMatchObject({ lastSeenEventId: 7 });
  });
});

describe('codex adapter — skills', () => {
  beforeEach(() => {
    sentMessages.length = 0;
    openCalls.length = 0;
    runCommands.length = 0;
    spawnEnvs.length = 0;
    writes.length = 0;
  });

  it('writes skills to sandbox HOME without sending skill metadata', async () => {
    const session = await startSession();

    await session.doPromptTurn({
      skills: [
        {
          name: 'demo',
          description: 'Demo skill.',
          content: 'Use reference.md.',
          files: [{ path: 'reference.md', content: '# Reference' }],
        },
      ],
      tools: [],
      prompt: 'use demo',
      emit: () => {},
    });

    expect(runCommands).not.toContain("mkdir -p '/home/vercel-sandbox/.codex'");
    expect(runCommands).toContain(
      "mkdir -p '/home/vercel-sandbox/.agents/skills'",
    );
    const skillWrites = writes.filter(write => write.path.includes('/demo/'));
    const bridgeMetaWrite = writes.find(write =>
      write.path.endsWith('/bridge-meta.json'),
    );
    expect(bridgeMetaWrite).toEqual({
      path: '/home/vercel-sandbox/.ai-sdk-harness/.agent-runs/s1/bridge/bridge-meta.json',
      content: JSON.stringify({ type: 'codex', state: 'starting' }),
    });
    expect(skillWrites).toEqual(
      expect.arrayContaining([
        {
          path: '/home/vercel-sandbox/.agents/skills/demo/SKILL.md',
          content:
            '---\nname: demo\ndescription: Demo skill.\n---\n\nUse reference.md.',
        },
        {
          path: '/home/vercel-sandbox/.agents/skills/demo/reference.md',
          content: '# Reference',
        },
      ]),
    );
    expect(skillWrites).toHaveLength(2);
    expect(spawnEnvs.at(-1)).not.toHaveProperty('HOME');
    expect(spawnEnvs.at(-1)).not.toHaveProperty('CODEX_HOME');
    const start = await waitForStart({ count: 1 });
    expect(start.skills).toBeUndefined();
    expect(JSON.stringify(start)).not.toContain('Demo skill.');
    expect(JSON.stringify(start)).not.toContain('Use reference.md.');
    expect(JSON.stringify(start)).not.toContain('# Reference');
  });

  it('starts a fresh native thread when skills change on a resumed session', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: { threadId: 'thread-abc' },
      },
    });

    await session.doPromptTurn({
      skills: [
        {
          name: 'demo',
          description: 'Demo skill.',
          content: 'Use the current skill.',
        },
      ],
      tools: [],
      prompt: 'use demo',
      emit: () => {},
    });

    const start = await waitForStart({ count: 1 });
    expect(start.restartThread).toBe(true);
    expect(start.resumeThreadId).toBeUndefined();
  });

  it('rejects unsafe skill file paths before writing files', async () => {
    const session = await startSession();
    await expect(
      session.doPromptTurn({
        skills: [
          {
            name: 'demo',
            description: 'Demo skill.',
            content: 'Use reference.md.',
            files: [{ path: '../reference.md', content: '# Reference' }],
          },
        ],
        tools: [],
        prompt: 'Use demo.',
        emit: () => {},
      }),
    ).rejects.toThrow('Invalid Codex skill file path');
    expect(writes.some(write => write.path.includes('../reference.md'))).toBe(
      false,
    );
    await session.doDestroy();
  });
});
