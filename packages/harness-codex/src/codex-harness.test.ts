import {
  HarnessCapabilityUnsupportedError,
  type HarnessV1Prompt,
} from '@ai-sdk/harness';
import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import {
  convertBase64ToUint8Array,
  safeValidateTypes,
  type Experimental_Sandbox as Sandbox,
} from '@ai-sdk/provider-utils';
import type * as HarnessUtils from '@ai-sdk/harness/utils';
import type * as NodeFsPromises from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCodex } from './codex-harness';

const sentMessages: unknown[] = [];
const channelMocks = vi.hoisted(() => ({
  connectOnOpen: false,
  channels: [] as Array<{ emit(type: string, message: unknown): void }>,
  connects: [] as Array<
    (options: {
      abortSignal: AbortSignal;
      reason: 'open' | 'reconnect';
    }) => Promise<unknown>
  >,
  reconnects: [] as Array<unknown>,
  keepalives: [] as Array<number | undefined>,
}));
const webSocketMocks = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;
  const calls: Array<{
    url: string;
    headers: Record<string, string> | undefined;
  }> = [];
  class FakeWebSocket {
    private readonly listeners = new Map<string, Set<Listener>>();

    constructor(url: string, options?: { headers?: Record<string, string> }) {
      calls.push({ url, headers: options?.headers });
      queueMicrotask(() => {
        this.emit('open');
        this.emit(
          'message',
          JSON.stringify({
            type: 'bridge-auth-challenge',
            challenge: 'a'.repeat(64),
          }),
        );
      });
    }

    send(frame: string): void {
      if (JSON.parse(frame).type === 'bridge-auth-proof') {
        queueMicrotask(() =>
          this.emit('message', JSON.stringify({ type: 'bridge-hello' })),
        );
      }
    }

    on(type: string, listener: Listener): this {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
      return this;
    }

    once(type: string, listener: Listener): this {
      const onceListener: Listener = (...args) => {
        this.off(type, onceListener);
        listener(...args);
      };
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(onceListener);
      this.listeners.set(type, listeners);
      return this;
    }

    off(type: string, listener: Listener): this {
      this.listeners.get(type)?.delete(listener);
      return this;
    }

    private emit(type: string, ...args: unknown[]): void {
      for (const listener of [...(this.listeners.get(type) ?? [])]) {
        listener(...args);
      }
    }
  }

  return { calls, WebSocket: FakeWebSocket };
});

vi.mock('ws', () => ({ WebSocket: webSocketMocks.WebSocket }));

vi.mock('@ai-sdk/harness/utils', async importOriginal => {
  const actual = await importOriginal<typeof HarnessUtils>();
  class FakeSandboxChannel {
    private readonly listeners = new Map<
      string,
      Set<(message: unknown) => void>
    >();
    constructor({
      connect,
      reconnect,
      keepAliveMs,
    }: {
      connect: (options: {
        abortSignal: AbortSignal;
        reason: 'open' | 'reconnect';
      }) => Promise<unknown>;
      reconnect?: unknown;
      keepAliveMs?: number;
    }) {
      channelMocks.connects.push(connect);
      channelMocks.reconnects.push(reconnect);
      channelMocks.keepalives.push(keepAliveMs);
      channelMocks.channels.push(this);
    }
    async open(): Promise<void> {
      if (channelMocks.connectOnOpen) {
        await channelMocks.connects.at(-1)!({
          abortSignal: new AbortController().signal,
          reason: 'open',
        });
      }
    }
    on(type: string, listener: (message: unknown) => void): () => void {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
      return () => listeners.delete(listener);
    }
    onReconnect(): () => void {
      return () => {};
    }
    emit(type: string, message: unknown): void {
      for (const listener of this.listeners.get(type) ?? []) listener(message);
    }
    onClose(): void {}
    send(message: unknown): void {
      sentMessages.push(message);
    }
    beginClose(): void {}
    isClosed(): boolean {
      return false;
    }
    suspend(): Promise<number> {
      return Promise.resolve(0);
    }
    close(): void {}
  }
  return { ...actual, SandboxChannel: FakeSandboxChannel };
});

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof NodeFsPromises>();
  return {
    ...actual,
    readFile: vi.fn(async (input: unknown, ...rest: unknown[]) => {
      const path = typeof input === 'string' ? input : String(input);
      if (path.endsWith('/bridge/index.mjs')) return '// mock bridge\n';
      if (path.endsWith('/bridge/package.json')) return '{"name":"mock"}';
      if (path.endsWith('/bridge/pnpm-lockfile.yaml'))
        return 'lockfileVersion: "9.0"\n';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (actual.readFile as any)(input, ...rest);
    }),
  };
});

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

function fakeNetworkSandboxSessionForStartupSuccess(options: {
  id?: string | undefined;
  bridgePortUrl: string;
  bridgePortHeaders?: Readonly<Record<string, string>>;
  runs: string[];
  spawns: string[];
  spawnEnvs?: Array<Record<string, string | undefined>>;
  writes: Array<{ path: string; content: string }>;
  addRequestTransformations?: Sandbox['addRequestTransformations'];
  getPortEndpoint?: Sandbox['getPortEndpoint'];
}): Sandbox {
  const {
    bridgePortUrl,
    bridgePortHeaders,
    runs,
    spawns,
    spawnEnvs,
    writes,
    addRequestTransformations = async () => {},
    getPortEndpoint,
  } = options;
  const id = 'id' in options ? options.id : 'test-sandbox';
  const run = async ({ command }: { command: string }) => {
    runs.push(command);
    return {
      exitCode: 0,
      stdout:
        command === 'pwd'
          ? '/vercel/sandbox\n'
          : command === 'printf "%s" "$HOME"'
            ? '/home/vercel-sandbox'
            : '',
      stderr: '',
    };
  };
  return {
    id,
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
      spawn: async ({ command, env }) => {
        if (command.includes('bridge.mjs')) {
          spawns.push(command);
          if (env) spawnEnvs?.push(env);
          return {
            stdout: textStream('{"type":"bridge-ready","port":4319}\n'),
            stderr: textStream(''),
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
    getStatus: async () => (id == null ? 'not-created' : 'running'),
    stop: async () => {},
    resume: async () => {},
    delete: async () => {},
    getPortEndpoint:
      getPortEndpoint ??
      (async () => ({ url: bridgePortUrl, headers: bridgePortHeaders })),
    setNetworkPolicy: async () => {},
    addRequestTransformations,
  };
}

describe('createCodex adapter', () => {
  beforeEach(() => {
    sentMessages.length = 0;
    channelMocks.connectOnOpen = false;
    channelMocks.connects.length = 0;
    channelMocks.channels.length = 0;
    channelMocks.reconnects.length = 0;
    channelMocks.keepalives.length = 0;
    webSocketMocks.calls.length = 0;
  });

  it('declares the harness id and builtin tools', () => {
    const harness = createCodex();
    expect(harness.harnessId).toBe('codex');
    expect(harness.specificationVersion).toBe('harness-v1');
    expect(harness.supportsBuiltinToolApprovals).toBe(false);
    expect(Object.keys(harness.builtinTools)).toEqual([
      'bash',
      'webSearch',
      'apply_patch',
      'view_image',
    ]);
    expect(harness.builtinTools.bash.nativeName).toBe('shell');
    expect(harness.builtinTools.bash.commonName).toBe('bash');
    expect(harness.builtinTools.webSearch.nativeName).toBe('web_search');
    expect(harness.builtinTools.webSearch.commonName).toBe('webSearch');
    expect(harness.builtinTools.apply_patch.toolUseKind).toBe('edit');
    expect(harness.builtinTools.view_image.toolUseKind).toBe('readonly');
  });

  it('waits for Codex to accept steering and rejects messages after the turn finishes', async () => {
    const session = await createCodex().doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const control = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Weather in Paris?',
      emit: () => {},
    });
    const channel = channelMocks.channels.at(-1)!;
    const steering = control.submitUserMessage?.('Actually, Paris, Texas.');
    const request = sentMessages.find(
      (message): message is { type: string; messageId: string; text: string } =>
        typeof message === 'object' &&
        message != null &&
        Reflect.get(message, 'type') === 'user-message',
    );
    expect(request).toEqual({
      type: 'user-message',
      messageId: expect.any(String),
      text: 'Actually, Paris, Texas.',
    });
    channel.emit('user-message-response', {
      type: 'user-message-response',
      messageId: request!.messageId,
      accepted: true,
    });
    await expect(steering).resolves.toBeUndefined();

    channel.emit('finish', { type: 'finish' });
    await control.done;
    await expect(control.submitUserMessage?.('Too late.')).rejects.toThrow(
      'no longer accepting user messages',
    );
    await session.doDestroy();
  });

  it('rejects built-in permission modes other than allow-all', async () => {
    const harness = createCodex();
    await expect(
      harness.doStart({
        sessionId: 's1',
        sandbox: {} as Sandbox,
        sessionWorkDir: '/vercel/sandbox/codex-s1',
        permissionMode: 'allow-edits',
      }),
    ).rejects.toBeInstanceOf(HarnessCapabilityUnsupportedError);
  });

  it('throws HarnessCapabilityUnsupportedError when the sandbox does not support exposing ports', async () => {
    const harness = createCodex();
    const sandbox = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:4319',
      runs: [],
      spawns: [],
      writes: [],
      getPortEndpoint: async () => {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox port endpoints',
        });
      },
    });
    await expect(
      harness.doStart({
        sessionId: 's1',
        sandbox,
        sessionWorkDir: '/vercel/sandbox/codex-s1',
      }),
    ).rejects.toSatisfy(HarnessCapabilityUnsupportedError.isInstance);
  });

  it('uses explicit bridge settings when the sandbox does not support exposing ports', async () => {
    channelMocks.connectOnOpen = true;
    const runs: string[] = [];
    const sandbox = fakeNetworkSandboxSessionForStartupSuccess({
      id: undefined,
      bridgePortUrl: 'ws://unused.example',
      runs,
      spawns: [],
      writes: [],
      getPortEndpoint: async () => {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox port endpoints',
        });
      },
    });
    const portEndpoint = {
      url: 'wss://sandbox.example/bridge',
      headers: { authorization: 'endpoint-token' },
    };
    const session = await createCodex({
      port: 4319,
      portEndpoint,
    }).doStart({
      sessionId: 's1',
      sandbox,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    expect(runs).toContain('printf "%s" "$HOME"');
    expect(webSocketMocks.calls.at(-1)).toEqual({
      url: expect.stringContaining('wss://sandbox.example/bridge'),
      headers: portEndpoint.headers,
    });
    const resumeFrom = await session.doDetach();
    expect(resumeFrom.data).toEqual({
      bridge: {
        port: 4319,
        privateKey: expect.any(String),
        lastSeenEventId: 0,
      },
    });
  });

  it('rejects lifecycle state with a legacy bridge token', async () => {
    const result = await safeValidateTypes({
      value: {
        bridge: { port: 4319, token: 'legacy-token', lastSeenEventId: 0 },
      },
      schema: createCodex().lifecycleStateSchema!,
    });

    expect(result.success).toBe(false);
  });

  it('ignores a mintBridgeToken callback and warns once at creation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mintBridgeToken = vi.fn((sandboxId: string) => sandboxId);
    const networkSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:4319',
      runs: [],
      spawns: [],
      writes: [],
    });

    try {
      const harness = createCodex({
        port: 4319,
        portEndpoint: { url: 'ws://127.0.0.1:4319' },
        mintBridgeToken,
      });
      const session = await harness.doStart({
        sessionId: 's1',
        sandbox: networkSession,
        sessionWorkDir: '/vercel/sandbox/codex-s1',
      });
      await session.doDestroy();

      expect(mintBridgeToken).not.toHaveBeenCalled();
      expect(
        warn.mock.calls.filter(([message]) =>
          String(message).includes('mintBridgeToken'),
        ),
      ).toEqual([
        [
          'The codex harness ignores the deprecated `mintBridgeToken` setting. Sandbox bridge authentication now uses an adapter-generated key pair.',
        ],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('quotes dynamic startup paths in shell commands', async () => {
    const runs: string[] = [];
    const spawns: string[] = [];
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const writes: Array<{ path: string; content: string }> = [];
    const harness = createCodex();
    const session = await harness.doStart({
      sessionId: 's1; env > /tmp/leak #',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs,
        spawns,
        spawnEnvs,
        writes,
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1; env > /tmp/workdir-leak #',
    });

    const sessionStateDir =
      '/home/vercel-sandbox/.ai-sdk-harness/.agent-runs/s1%3B%20env%20%3E%20%2Ftmp%2Fleak%20%23';
    expect(runs).toContain(
      `mkdir -p '/vercel/sandbox/codex-s1; env > /tmp/workdir-leak #' '${sessionStateDir}/bridge'`,
    );
    expect(spawns).toEqual([
      `node '/home/vercel-sandbox/.ai-sdk-harness/.harness-bootstrap/codex/bridge.mjs' --workdir '/vercel/sandbox/codex-s1; env > /tmp/workdir-leak #' --bridge-state-dir '${sessionStateDir}/bridge'`,
    ]);
    expect(spawnEnvs.at(0)?.AI_SDK_HARNESS_CLIENT_APP).toBe(
      'ai-sdk-harness-codex/0.0.0-test',
    );
    expect(spawnEnvs.at(0)?.BRIDGE_AUTH_PUBLIC_KEY).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    expect(spawnEnvs.at(0)).not.toHaveProperty('BRIDGE_CHANNEL_TOKEN');
    await session.doDestroy();
  });

  it.each([
    [60_000, '60000'],
    [undefined, undefined],
  ])(
    'passes hostDisconnectTimeoutMs %s to the bridge',
    async (hostDisconnectTimeoutMs, expected) => {
      const spawns: string[] = [];
      const session = await createCodex({ hostDisconnectTimeoutMs }).doStart({
        sessionId: 's1',
        sandbox: fakeNetworkSandboxSessionForStartupSuccess({
          bridgePortUrl: 'ws://127.0.0.1:1',
          runs: [],
          spawns,
          writes: [],
        }),
        sessionWorkDir: '/vercel/sandbox/codex-s1',
      });

      expect(
        spawns.at(0)?.match(/--host-disconnect-timeout-ms '?(\d+)'?/)?.[1],
      ).toBe(expected);
      await session.doDestroy();
    },
  );

  it('falls back to the default model, overridden by the per-turn model', async () => {
    const session = await createCodex().doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const firstControl = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Hello',
      emit: () => {},
    });
    void Promise.resolve(firstControl.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        model: 'gpt-5.5',
      });
    });

    const secondControl = await session.doPromptTurn({
      model: 'agent-model',
      skills: [],
      tools: [],
      prompt: 'Hello again',
      emit: () => {},
    });
    void Promise.resolve(secondControl.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        model: 'agent-model',
      });
    });
    await session.doDestroy();
  });

  it('forwards inline image content to the bridge', async () => {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const session = await createCodex().doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const prompt: HarnessV1Prompt = {
      role: 'user',
      content: [
        { type: 'text', text: 'What is in this image?' },
        {
          type: 'file',
          mediaType: 'image/png',
          data: convertBase64ToUint8Array(png),
        },
      ],
    };

    const control = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt,
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        prompt: [
          { type: 'text', text: 'What is in this image?' },
          { type: 'image', mediaType: 'image/png', data: png },
        ],
      });
    });
    await session.doDestroy();
  });

  it('forwards built-in tool filtering to the bridge', async () => {
    const builtinToolFiltering = {
      mode: 'deny' as const,
      toolNames: ['bash'],
    };
    const session = await createCodex().doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
      builtinToolFiltering,
    });
    const control = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Hello',
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});
    await vi.waitFor(() => {
      expect(
        (sentMessages.at(-1) as { builtinToolFiltering?: unknown })
          .builtinToolFiltering,
      ).toEqual(builtinToolFiltering);
    });
    await session.doDestroy();
  });

  it('forwards deferLoading on tools to the bridge', async () => {
    const session = await createCodex().doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const control = await session.doPromptTurn({
      skills: [],
      tools: [
        { name: 'lookup', inputSchema: { type: 'object' }, deferLoading: true },
        { name: 'echo', inputSchema: { type: 'object' } },
      ],
      prompt: 'Hello',
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});
    await vi.waitFor(() => {
      expect((sentMessages.at(-1) as { tools?: unknown }).tools).toEqual([
        {
          name: 'lookup',
          description: undefined,
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
        {
          name: 'echo',
          description: undefined,
          inputSchema: { type: 'object' },
        },
      ]);
    });
    await session.doDestroy();
  });

  it('passes headers to the bridge for Gateway and direct auth', async () => {
    const gatewaySession = await createCodex({
      auth: { AI_GATEWAY_API_KEY: 'gateway-key' },
    }).doStart({
      sessionId: 'gateway',
      headers: { 'x-tenant': 'acme' },
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-gateway',
    });
    const gatewayControl = await gatewaySession.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Hello',
      emit: () => {},
    });
    void Promise.resolve(gatewayControl.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        headers: { 'x-tenant': 'acme' },
      });
    });
    await gatewaySession.doDestroy();

    const directSession = await createCodex({
      auth: { OPENAI_API_KEY: 'openai-key' },
    }).doStart({
      sessionId: 'direct',
      headers: { 'x-tenant': 'acme' },
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-direct',
    });
    const directControl = await directSession.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Hello',
      emit: () => {},
    });
    void Promise.resolve(directControl.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        headers: { 'x-tenant': 'acme' },
      });
    });
    await directSession.doDestroy();
  });

  it('brokers credentials when the sandbox supports additive request transformations', async () => {
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const forwardedCredentials: Array<{
      credential: string;
      environmentVariableName: string;
    }> = [];
    const addRequestTransformations = vi.fn(async () => {});
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs: [],
      spawns: [],
      spawnEnvs,
      writes: [],
      addRequestTransformations,
    });
    const harness = createCodex({
      auth: {
        OPENAI_API_KEY: 'openai-secret',
        OPENAI_BASE_URL: 'https://openai.example/v1',
      },
      credentialForwarding: async options => {
        forwardedCredentials.push(options);
        return `ephemeral-${options.environmentVariableName}`;
      },
    });

    const session = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'openai.example',
            path: { startsWith: '/v1' },
            headers: [
              {
                key: { exact: 'Authorization' },
                value: { exact: 'Bearer ephemeral-CODEX_API_KEY' },
              },
            ],
          },
          transform: {
            headers: { Authorization: 'Bearer openai-secret' },
          },
        },
      ],
      abortSignal: undefined,
    });
    expect(forwardedCredentials).toEqual([
      {
        credential: expect.stringMatching(/^aisdkhc_[A-Za-z0-9_-]{43}$/),
        environmentVariableName: 'CODEX_API_KEY',
      },
    ]);
    expect(spawnEnvs.at(0)?.CODEX_API_KEY).toBe('ephemeral-CODEX_API_KEY');
    expect(JSON.stringify(spawnEnvs.at(0))).not.toContain('openai-secret');

    await session.doDestroy();
  });

  it('customizes real credentials when request transformations are unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const forwardedCredentials: Array<{
      credential: string;
      environmentVariableName: string;
    }> = [];
    const unsupportedAddRequestTransformations = async () => {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox request transformations',
      });
    };
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs: [],
      spawns: [],
      spawnEnvs,
      writes: [],
      addRequestTransformations: unsupportedAddRequestTransformations,
    });
    const harness = createCodex({
      auth: { OPENAI_API_KEY: 'openai-secret' },
      credentialForwarding: options => {
        forwardedCredentials.push(options);
        return 'caller-managed-credential';
      },
    });

    const session = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    expect(forwardedCredentials).toEqual([
      {
        credential: expect.stringMatching(/^aisdkhc_[A-Za-z0-9_-]{43}$/),
        environmentVariableName: 'CODEX_API_KEY',
      },
      {
        credential: 'openai-secret',
        environmentVariableName: 'CODEX_API_KEY',
      },
    ]);
    expect(spawnEnvs.at(0)?.CODEX_API_KEY).toBe('caller-managed-credential');
    expect(JSON.stringify(spawnEnvs.at(0))).not.toContain('openai-secret');
    expect(warn).not.toHaveBeenCalled();

    await session.doDestroy();

    const identityHarness = createCodex({
      auth: { OPENAI_API_KEY: 'openai-secret' },
      credentialForwarding: ({ credential }) => credential,
    });
    const identitySandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs: [],
      spawns: [],
      spawnEnvs: [],
      writes: [],
      addRequestTransformations: unsupportedAddRequestTransformations,
    });
    const identitySession = await identityHarness.doStart({
      sessionId: 's2',
      sandbox: identitySandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s2',
    });

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'The sandbox implementation does not support configuring request transformations, so credential brokering does not work. Falling back to less secure credential forwarding.',
    );

    await identitySession.doDestroy();
    warn.mockRestore();
  });

  it('adds a Gateway placeholder when resuming direct authentication', async () => {
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const addRequestTransformations = vi.fn(async () => {});
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs: [],
      spawns: [],
      spawnEnvs,
      writes: [],
      addRequestTransformations,
    });
    const session = await createCodex({
      auth: { AI_GATEWAY_API_KEY: 'current-gateway-secret' },
    }).doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
      resumeFrom: {
        type: 'resume-session',
        harnessId: 'codex',
        specificationVersion: 'harness-v1',
        data: {
          sandboxCredentialEnvironment: {
            CODEX_API_KEY: 'saved-codex-placeholder',
          },
        },
      },
    });

    expect(spawnEnvs[0]?.CODEX_API_KEY).toBe('saved-codex-placeholder');
    expect(spawnEnvs[0]?.AI_GATEWAY_API_KEY).toMatch(
      /^aisdkhc_[A-Za-z0-9_-]{43}$/,
    );
    expect(JSON.stringify(spawnEnvs[0])).not.toContain(
      'current-gateway-secret',
    );
    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'ai-gateway.vercel.sh',
            path: { startsWith: '/v1' },
            headers: [
              {
                key: { exact: 'Authorization' },
                value: { exact: 'Bearer saved-codex-placeholder' },
              },
            ],
          },
          transform: {
            headers: { Authorization: 'Bearer current-gateway-secret' },
          },
        },
      ],
      abortSignal: undefined,
    });
    await session.doDestroy();
  });

  it('configures the standard OpenAI URL for brokered direct auth', async () => {
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const addRequestTransformations = vi.fn(async () => {});
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs: [],
      spawns: [],
      spawnEnvs,
      writes: [],
      addRequestTransformations,
    });
    const harness = createCodex({
      auth: { OPENAI_API_KEY: 'openai-secret' },
    });

    const session = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    const sandboxCredential = spawnEnvs.at(0)?.CODEX_API_KEY;
    expect(sandboxCredential).toMatch(/^aisdkhc_[A-Za-z0-9_-]{43}$/);

    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'api.openai.com',
            path: { startsWith: '/v1' },
            headers: [
              {
                key: { exact: 'Authorization' },
                value: { exact: `Bearer ${sandboxCredential}` },
              },
            ],
          },
          transform: {
            headers: { Authorization: 'Bearer openai-secret' },
          },
        },
      ],
      abortSignal: undefined,
    });
    expect(spawnEnvs.at(0)?.CODEX_API_KEY).toBe(sandboxCredential);
    expect(spawnEnvs.at(0)?.OPENAI_BASE_URL).toBe('https://api.openai.com/v1');

    await session.doDestroy();
  });

  it('sends configured MCP servers to the bridge', async () => {
    const mcpServers = {
      context7: { url: 'https://mcp.context7.com/mcp' },
    };
    const session = await createCodex({ mcpServers }).doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const control = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Use Context7.',
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        mcpServers,
      });
    });

    await session.doDestroy();
  });

  it('sends configured Codex config to the bridge', async () => {
    const codexConfig = {
      model_verbosity: 'low',
      features: { multi_agent: false },
    };
    const session = await createCodex({ codexConfig }).doStart({
      sessionId: 's1',
      sandbox: fakeNetworkSandboxSessionForStartupSuccess({
        bridgePortUrl: 'ws://127.0.0.1:1',
        runs: [],
        spawns: [],
        writes: [],
      }),
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });
    const control = await session.doPromptTurn({
      skills: [],
      tools: [],
      prompt: 'Be concise.',
      emit: () => {},
    });
    void Promise.resolve(control.done).catch(() => {});

    await vi.waitFor(() => {
      expect(sentMessages.at(-1)).toMatchObject({
        type: 'start',
        codexConfig,
      });
    });

    await session.doDestroy();
  });

  it('keeps the bridge private key on the host and reuses it when attaching', async () => {
    const runs: string[] = [];
    const spawns: string[] = [];
    const spawnEnvs: Array<Record<string, string | undefined>> = [];
    const writes: Array<{ path: string; content: string }> = [];
    const reconnect = {
      maxElapsedMs: 120_000,
      initialDelayMs: 100,
      maxDelayMs: 5_000,
    };
    const harness = createCodex({ reconnect, keepAliveMs: 100 });
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'ws://127.0.0.1:1',
      runs,
      spawns,
      spawnEnvs,
      writes,
    });
    const session = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    const resumeFrom = await session.doDetach();
    const { privateKey } = (
      resumeFrom.data as { bridge: { privateKey: string } }
    ).bridge;
    expect(privateKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(resumeFrom.data).not.toHaveProperty('bridge.token');
    expect(JSON.stringify({ runs, spawns, spawnEnvs, writes })).not.toContain(
      privateKey,
    );

    const attachedSession = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
      resumeFrom,
    });
    expect(channelMocks.reconnects).toEqual([reconnect, reconnect]);
    expect(channelMocks.keepalives).toEqual([100, 100]);
    const attachedResumeFrom = await attachedSession.doDetach();
    expect(attachedResumeFrom.data).toMatchObject({ bridge: { privateKey } });
  });

  it('passes port endpoint headers to fresh and attached WebSocket connections', async () => {
    channelMocks.connectOnOpen = true;
    const headers = { 'E2B-Traffic-Access-Token': 'traffic-token' };
    const harness = createCodex();
    const sandboxSession = fakeNetworkSandboxSessionForStartupSuccess({
      bridgePortUrl: 'wss://sandbox.example/bridge?existing=value',
      bridgePortHeaders: headers,
      runs: [],
      spawns: [],
      writes: [],
    });
    const session = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
    });

    const resumeFrom = await session.doDetach();
    const attachedSession = await harness.doStart({
      sessionId: 's1',
      sandbox: sandboxSession,
      sessionWorkDir: '/vercel/sandbox/codex-s1',
      resumeFrom,
    });

    expect(webSocketMocks.calls).toHaveLength(2);
    for (const call of webSocketMocks.calls) {
      expect(call.headers).toEqual(headers);
      expect(call.url).toContain('existing=value');
      expect(call.url).not.toContain('agent_bridge_token');
    }
    await attachedSession.doDetach();
  });

  describe('getBootstrap', () => {
    it('returns a recipe with the expected harnessId and bootstrapDir', async () => {
      const harness = createCodex();
      expect(harness.getBootstrap).toBeDefined();
      const recipe = await harness.getBootstrap!();
      expect(recipe.harnessId).toBe('codex');
      expect(recipe.bootstrapDir).toBe('.harness-bootstrap/codex');
    });

    it('includes bridge.mjs, package.json, and pnpm-lock.yaml under the bootstrap dir', async () => {
      const harness = createCodex();
      const recipe = await harness.getBootstrap!();
      const paths = recipe.files.map(f => f.path).sort();
      expect(paths).toEqual([
        '.harness-bootstrap/codex/bridge.mjs',
        '.harness-bootstrap/codex/package.json',
        '.harness-bootstrap/codex/pnpm-lock.yaml',
      ]);
      for (const file of recipe.files) {
        expect(file.content.length).toBeGreaterThan(0);
      }
    });

    it('declares a pnpm install command for the bootstrap cwd', async () => {
      const harness = createCodex();
      const recipe = await harness.getBootstrap!();
      const commands = recipe.commands.map(c => c.command);
      expect(commands).toEqual([
        'pnpm install --frozen-lockfile --store-dir .pnpm-store',
      ]);
    });

    it('caches the recipe across calls', async () => {
      const harness = createCodex();
      const a = await harness.getBootstrap!();
      const b = await harness.getBootstrap!();
      expect(a).toBe(b);
    });

    it('shares the getter across configured harness instances', () => {
      const first = createCodex({ reasoningEffort: 'low' });
      const second = createCodex({
        reasoningEffort: 'high',
        webSearch: true,
      });

      expect(first.getBootstrap).toBe(second.getBootstrap);
    });
  });
});
