import type {
  HarnessV1ContinueTurnState,
  HarnessV1ResumeSessionState,
  HarnessV1Session,
} from '@ai-sdk/harness';
import type * as HarnessUtils from '@ai-sdk/harness/utils';
import { createBridgeAuthKeyPair } from '@ai-sdk/harness/utils';
import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The claude-code adapter sends `instructions` separately from the user text
 * in each `start` message. We stub `SandboxChannel` so `send()` records the
 * messages instead of opening a real WebSocket, then drive the session against
 * a fake network sandbox without standing up the in-sandbox bridge.
 */
const sentMessages: Array<Record<string, unknown>> = [];
const openCalls: Array<{ resume?: boolean } | undefined> = [];
let listenerAttachmentsStarted = 0;
let listenerAttachmentsFinished = 0;

vi.mock('@ai-sdk/harness/utils', async importOriginal => {
  const actual = await importOriginal<typeof HarnessUtils>();
  class FakeSandboxChannel {
    async open(opts?: { resume?: boolean }): Promise<void> {
      openCalls.push(opts);
    }
    beginListenerAttachment(): () => void {
      listenerAttachmentsStarted++;
      return () => {
        listenerAttachmentsFinished++;
      };
    }
    on(): () => void {
      return () => {};
    }
    onClose(): void {}
    onReconnect(): () => void {
      return () => {};
    }
    send(
      msg: Record<string, unknown>,
      { onSent }: { onSent?: () => void } = {},
    ): void {
      sentMessages.push(msg);
      if (onSent) queueMicrotask(onSent);
    }
    beginClose(): void {}
    isClosed(): boolean {
      return false;
    }
    close(): void {}
  }
  return {
    ...actual,
    SandboxChannel: FakeSandboxChannel,
    readMacOSKeychainPassword: vi.fn(async () => undefined),
  };
});

// eslint-disable-next-line import/first
import { createClaudeCode } from './claude-code-harness';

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
  const port = 4319;
  const run = async ({ command }: { command: string }) => ({
    exitCode: 0,
    stdout: command === 'printf "%s" "$HOME"' ? '/home/vercel-sandbox' : '',
    stderr: '',
  });
  return {
    id: 'sbx',
    workspace: {
      run,
      readFiles: async ({ paths }) =>
        paths.map(path => ({ path, content: null })),
      readFile: async () => null,
      readBinaryFile: async () => null,
      readTextFile: async () => null,
      writeFiles: async () => {},
      spawn: async ({ command }) => {
        if (command.includes('bridge.mjs')) {
          return {
            stdout: readyStream(port),
            stderr: emptyStream(),
            stdin: new WritableStream<Uint8Array>(),
            kill: async () => {},
            exited: Promise.resolve({ exitCode: 0 }),
          };
        }
        const result = await run({ command });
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
  const harness = createClaudeCode();
  return harness.doStart({
    sessionId: 's1',
    sandbox: fakeSandbox(),
    sessionWorkDir: '/wd/claude-code-s1',
    ...(options?.resumeFrom ? { resumeFrom: options.resumeFrom } : {}),
    ...(options?.continueFrom ? { continueFrom: options.continueFrom } : {}),
  });
}

function lastStart(): Record<string, unknown> {
  const start = [...sentMessages].reverse().find(m => m.type === 'start');
  if (!start) throw new Error('no start message was sent');
  return start;
}

const INSTRUCTIONS = 'Use turbo build --concurrency=4.';

describe('claude-code adapter — instructions transport', () => {
  let homeDirectory: string;

  beforeEach(async () => {
    homeDirectory = await mkdtemp(join(tmpdir(), 'claude-code-instructions-'));
    vi.stubEnv('HOME', homeDirectory);
    vi.stubEnv('USERPROFILE', homeDirectory);
    vi.stubEnv('CLAUDE_CONFIG_DIR', homeDirectory);
    for (const name of [
      'AI_GATEWAY_API_KEY',
      'VERCEL_OIDC_TOKEN',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'ANTHROPIC_BASE_URL',
    ]) {
      vi.stubEnv(name, undefined);
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error(
          'Unexpected network request in Claude Code adapter test',
        );
      }),
    );
    sentMessages.length = 0;
    openCalls.length = 0;
    listenerAttachmentsStarted = 0;
    listenerAttachmentsFinished = 0;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(homeDirectory, { recursive: true, force: true });
  });

  it('keeps instructions separate from every user message', async () => {
    const session = await startSession();

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'first turn',
      instructions: INSTRUCTIONS,
      emit: () => {},
    });
    expect(lastStart().prompt).toBe('first turn');
    expect(lastStart().instructions).toBe(INSTRUCTIONS);

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'second turn',
      instructions: INSTRUCTIONS,
      emit: () => {},
    });
    expect(lastStart().prompt).toBe('second turn');
    expect(lastStart().instructions).toBe(INSTRUCTIONS);
  });

  it('keeps instructions separate when resuming a session', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {},
      },
    });

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'resumed turn',
      instructions: INSTRUCTIONS,
      emit: () => {},
    });
    expect(lastStart().prompt).toBe('resumed turn');
    expect(lastStart().instructions).toBe(INSTRUCTIONS);
  });

  it('forwards instructions when rerunning a suspended turn', async () => {
    const session = await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {},
      },
    });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      instructions: INSTRUCTIONS,
      emit: () => {},
    });

    expect(lastStart().prompt).toBe('Continue.');
    expect(lastStart().instructions).toBe(INSTRUCTIONS);
    expect(lastStart().continue).toBe(true);
  });

  it('reruns a recovered suspended turn only once', async () => {
    const session = await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {},
      },
    });

    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });
    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });

    expect(sentMessages.filter(message => message.type === 'start')).toEqual([
      expect.objectContaining({
        prompt: 'Continue.',
        continue: true,
      }),
    ]);
  });

  it('does not rerun a recovered session after its first prompt starts', async () => {
    const session = await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {},
      },
    });

    await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Recovered prompt',
      emit: () => {},
    });
    await session.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });

    expect(sentMessages.filter(message => message.type === 'start')).toEqual([
      expect.objectContaining({
        prompt: 'Recovered prompt',
        continue: true,
      }),
    ]);
  });

  it('distinguishes parked session resume from suspended turn continuation', async () => {
    await startSession({
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {
          bridge: {
            port: 4319,
            privateKey: createBridgeAuthKeyPair().privateKey,
            lastSeenEventId: 7,
          },
        },
      },
    });
    expect(openCalls.at(-1)).toBeUndefined();

    const continuedSession = await startSession({
      continueFrom: {
        type: 'continue-turn',
        harnessId: 'claude-code',
        specificationVersion: 'harness-v1',
        data: {
          bridge: {
            port: 4319,
            privateKey: createBridgeAuthKeyPair().privateKey,
            lastSeenEventId: 7,
          },
        },
      },
    });
    expect(openCalls.at(-1)).toEqual({ resume: true });
    expect(listenerAttachmentsStarted).toBe(1);
    expect(listenerAttachmentsFinished).toBe(0);

    const control = await continuedSession.doContinueTurn({
      skills: [],
      tools: [],
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});
    expect(listenerAttachmentsFinished).toBe(1);
  });
});
