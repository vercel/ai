import {
  Experimental_SandboxNotFoundError,
  NoSuchModelError,
  UnsupportedFunctionalityError,
  type Experimental_SandboxProviderV4 as SandboxProviderV4,
  type Experimental_SandboxV4Process as SandboxV4Process,
  type ProviderV4,
} from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import {
  createSandbox,
  deleteSandbox,
  getSandbox,
  lazySandbox,
  listSandboxes,
  resumeSandbox,
  stopSandbox,
} from './sandbox';

function streamFromString(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(out);
}

function createFakeSandboxProvider(
  overrides: Partial<SandboxProviderV4> = {},
): SandboxProviderV4 & {
  files: Map<string, Map<string, Uint8Array>>;
  statuses: Map<string, 'running' | 'stopped'>;
} {
  let nextId = 1;
  const files = new Map<string, Map<string, Uint8Array>>();
  const statuses = new Map<string, 'running' | 'stopped'>();

  return {
    specificationVersion: 'v4',
    provider: 'test.sandbox',
    files,
    statuses,
    doCreate: vi.fn(async () => {
      const id = `sbx-${nextId++}`;
      files.set(id, new Map());
      statuses.set(id, 'running');
      return { id };
    }),
    doGet: vi.fn(async ({ id }) => {
      const status = statuses.get(id);
      if (status == null) {
        throw new Experimental_SandboxNotFoundError({ sandboxId: id });
      }
      return { id, status };
    }),
    doDelete: vi.fn(async ({ id }) => {
      files.delete(id);
      statuses.delete(id);
    }),
    doSpawn: vi.fn(async ({ command, stdin }): Promise<SandboxV4Process> => {
      return {
        ...(stdin === 'pipe'
          ? { stdin: new WritableStream<Uint8Array>() }
          : {}),
        stdout: streamFromString(`out:${command}`),
        stderr: streamFromString(`err:${command}`),
        exited: Promise.resolve({ exitCode: 0 }),
        kill: async () => {},
      };
    }),
    doReadFiles: vi.fn(async ({ id, paths }) => {
      const store = files.get(id);
      return paths.map((path: string) => {
        const bytes = store?.get(path);
        return {
          path,
          content:
            bytes == null
              ? null
              : new ReadableStream<Uint8Array>({
                  start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                  },
                }),
        };
      });
    }),
    doWriteFiles: vi.fn(async ({ id, files: entries }) => {
      const store = files.get(id) ?? new Map();
      files.set(id, store);
      for (const entry of entries) {
        const text = await readStream(entry.content);
        store.set(entry.path, new TextEncoder().encode(text));
      }
    }),
    ...overrides,
  };
}

describe('sandbox core functions', () => {
  it('resolves both direct SandboxProviderV4 and providers with experimental_sandbox()', async () => {
    const direct = createFakeSandboxProvider();
    const s1 = await createSandbox({ provider: direct });
    expect(s1.id).toBe('sbx-1');

    const multiCapabilityProvider = {
      specificationVersion: 'v4' as const,
      languageModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
      },
      embeddingModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
      },
      imageModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
      },
      experimental_sandbox: () => direct,
    };
    const s2 = await createSandbox({ provider: multiCapabilityProvider });
    expect(s2.id).toBe('sbx-2');
  });

  it('throws UnsupportedFunctionalityError when a ProviderV4 does not expose experimental_sandbox()', async () => {
    const providerWithoutSandbox: ProviderV4 = {
      specificationVersion: 'v4',
      languageModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
      },
      embeddingModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
      },
      imageModel: (modelId: string) => {
        throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
      },
    };

    await expect(
      createSandbox({ provider: providerWithoutSandbox }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
  });

  it('rejects specifying both template and snapshotId', async () => {
    const provider = createFakeSandboxProvider();
    await expect(
      createSandbox({
        provider,
        template: { identity: 'v1', prepare: async () => {} },
        snapshotId: 'snap-1',
      } as never),
    ).rejects.toThrow(InvalidArgumentError);

    expect(() =>
      lazySandbox({
        provider,
        template: { identity: 'v1', prepare: async () => {} },
        snapshotId: 'snap-1',
      } as never),
    ).toThrow(InvalidArgumentError);
  });

  it('falls back to doSpawn when provider omits doRun', async () => {
    const provider = createFakeSandboxProvider();
    const sandbox = await createSandbox({ provider });

    const result = await sandbox.workspace.run({ command: 'echo hi' });
    expect(result).toEqual({
      exitCode: 0,
      stdout: 'out:echo hi',
      stderr: 'err:echo hi',
    });
    expect(provider.doSpawn).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'sbx-1',
        command: 'echo hi',
        stdin: 'ignore',
      }),
    );
  });

  it('delegates to doRun when implemented', async () => {
    const doRun = vi.fn(async () => ({
      exitCode: 42,
      stdout: 'native',
      stderr: '',
    }));
    const provider = createFakeSandboxProvider({ doRun });
    const sandbox = await createSandbox({ provider });

    const result = await sandbox.workspace.run({ command: 'run-native' });
    expect(result).toEqual({ exitCode: 42, stdout: 'native', stderr: '' });
    expect(doRun).toHaveBeenCalledTimes(1);
    expect(provider.doSpawn).not.toHaveBeenCalled();
  });

  it('supports writeFiles normalization and readFile/readBinaryFile/readTextFile conveniences', async () => {
    const provider = createFakeSandboxProvider();
    const sandbox = await createSandbox({ provider });

    await sandbox.workspace.writeFiles({
      files: [
        { path: 'a.txt', content: 'line1\nline2\nline3\nline4' },
        { path: 'b.bin', content: new Uint8Array([1, 2, 3]) },
        { path: 'c.txt', content: streamFromString('streamed') },
      ],
    });

    expect(await sandbox.workspace.readTextFile({ path: 'a.txt' })).toBe(
      'line1\nline2\nline3\nline4',
    );
    expect(
      await sandbox.workspace.readTextFile({
        path: 'a.txt',
        startLine: 2,
        endLine: 3,
      }),
    ).toBe('line2\nline3');
    expect(await sandbox.workspace.readBinaryFile({ path: 'b.bin' })).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(await sandbox.workspace.readTextFile({ path: 'c.txt' })).toBe(
      'streamed',
    );
    expect(
      await sandbox.workspace.readTextFile({ path: 'missing.txt' }),
    ).toBeNull();
    expect(
      await sandbox.workspace.readBinaryFile({ path: 'missing.txt' }),
    ).toBeNull();
    expect(
      await sandbox.workspace.readFile({ path: 'missing.txt' }),
    ).toBeNull();
  });

  it('orchestrates template via doPrepareTemplate when supported', async () => {
    const calls: string[] = [];
    const doPrepareTemplate = vi.fn(async ({ identity, prepare }) => {
      calls.push(`prepare-template:${identity}`);
      await prepare({ id: 'builder-1' });
      return { snapshotId: 'snap-123' };
    });
    const provider = createFakeSandboxProvider({ doPrepareTemplate });

    const sandbox = await createSandbox({
      provider,
      providerOptions: { vercel: { runtime: 'node24' } },
      template: {
        identity: 'tpl-v1',
        prepare: async ({ sandbox: builder }) => {
          calls.push(`prepare:${builder.id}`);
          await builder.workspace.run({ command: 'setup' });
        },
      },
    });

    expect(sandbox.id).toBe('sbx-1');
    expect(calls).toEqual(['prepare-template:tpl-v1', 'prepare:builder-1']);
    expect(doPrepareTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        identity: 'tpl-v1',
        providerOptions: { vercel: { runtime: 'node24' } },
      }),
    );
    expect(provider.doCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        snapshotId: 'snap-123',
        providerOptions: { vercel: { runtime: 'node24' } },
      }),
    );
    expect(provider.doGet).not.toHaveBeenCalled();
  });

  it('runs template.prepare directly and deletes sandbox on failure when doPrepareTemplate is absent', async () => {
    const provider = createFakeSandboxProvider();

    await expect(
      createSandbox({
        provider,
        template: {
          identity: 'tpl-v1',
          prepare: async () => {
            throw new Error('setup failed');
          },
        },
      }),
    ).rejects.toThrow('setup failed');

    expect(provider.doCreate).toHaveBeenCalledTimes(1);
    expect(provider.doDelete).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1' }),
    );
  });

  it('throws UnsupportedFunctionalityError for unimplemented optional methods', async () => {
    const provider = createFakeSandboxProvider();
    const sandbox = await createSandbox({ provider });

    await expect(sandbox.stop()).rejects.toThrow(UnsupportedFunctionalityError);
    await expect(sandbox.resume()).rejects.toThrow(
      UnsupportedFunctionalityError,
    );
    await expect(sandbox.getPortEndpoint({ port: 3000 })).rejects.toThrow(
      UnsupportedFunctionalityError,
    );
    await expect(
      sandbox.setNetworkPolicy({ policy: { mode: 'deny-all' } }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
    await expect(
      sandbox.addRequestTransformations({ transformations: [] }),
    ).rejects.toThrow(UnsupportedFunctionalityError);

    await expect(listSandboxes({ provider })).rejects.toThrow(
      UnsupportedFunctionalityError,
    );
    await expect(
      stopSandbox({ provider, sandboxId: sandbox.id }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
    await expect(
      resumeSandbox({ provider, sandboxId: sandbox.id }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
  });

  it('supports getSandbox, listSandboxes, stopSandbox, resumeSandbox, deleteSandbox', async () => {
    const doStop = vi.fn(async ({ id }) => {
      provider.statuses.set(id, 'stopped');
    });
    const doResume = vi.fn(async ({ id }) => {
      provider.statuses.set(id, 'running');
    });
    const doList = vi.fn(async () =>
      [...provider.statuses.entries()].map(([id, status]) => ({ id, status })),
    );
    const provider = createFakeSandboxProvider({ doStop, doResume, doList });

    const created = await createSandbox({ provider });
    const fetched = await getSandbox({ provider, sandboxId: created.id });
    expect(fetched.id).toBe(created.id);
    expect(await fetched.getStatus()).toBe('running');

    await stopSandbox({ provider, sandboxId: created.id });
    expect(await fetched.getStatus()).toBe('stopped');

    await resumeSandbox({ provider, sandboxId: created.id });
    expect(await fetched.getStatus()).toBe('running');

    const listed = await listSandboxes({ provider });
    expect(listed.map(s => s.id)).toEqual([created.id]);

    await deleteSandbox({ provider, sandboxId: created.id });
    await expect(
      getSandbox({ provider, sandboxId: created.id }),
    ).rejects.toThrow(Experimental_SandboxNotFoundError);
  });

  describe('lazySandbox', () => {
    it('does not provision until first workspace or config call, and lifecycle methods are no-ops when unprovisioned', async () => {
      const doStop = vi.fn(async () => {});
      const doResume = vi.fn(async () => {});
      const provider = createFakeSandboxProvider({ doStop, doResume });

      const sandbox = lazySandbox({ provider });
      expect(sandbox.id).toBeUndefined();
      expect(await sandbox.getStatus()).toBe('not-created');

      await sandbox.stop();
      await sandbox.resume();
      await sandbox.delete();

      expect(provider.doCreate).not.toHaveBeenCalled();
      expect(provider.doGet).not.toHaveBeenCalled();
      expect(doStop).not.toHaveBeenCalled();
      expect(doResume).not.toHaveBeenCalled();
      expect(provider.doDelete).not.toHaveBeenCalled();
    });

    it('shares a single creation across concurrent first calls and fires onCreate once', async () => {
      const provider = createFakeSandboxProvider();
      const createdIds: string[] = [];

      const sandbox = lazySandbox({
        provider,
        onCreate: async ({ sandbox: created }) => {
          createdIds.push(created.id);
        },
      });

      const [r1, r2] = await Promise.all([
        sandbox.workspace.run({ command: 'cmd1' }),
        sandbox.workspace.run({ command: 'cmd2' }),
      ]);

      expect(r1.stdout).toBe('out:cmd1');
      expect(r2.stdout).toBe('out:cmd2');
      expect(sandbox.id).toBe('sbx-1');
      expect(provider.doCreate).toHaveBeenCalledTimes(1);
      expect(createdIds).toEqual(['sbx-1']);
      expect(await sandbox.getStatus()).toBe('running');

      await sandbox.delete();
      expect(provider.doDelete).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'sbx-1' }),
      );
    });

    it('provisions on configuration calls such as setNetworkPolicy', async () => {
      const doSetNetworkPolicy = vi.fn(async () => {});
      const provider = createFakeSandboxProvider({ doSetNetworkPolicy });
      const sandbox = lazySandbox({ provider });

      await sandbox.setNetworkPolicy({ policy: { mode: 'deny-all' } });
      expect(sandbox.id).toBe('sbx-1');
      expect(doSetNetworkPolicy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'sbx-1',
          policy: { mode: 'deny-all' },
        }),
      );
    });

    it('does not provision if abortSignal is already aborted before first use', async () => {
      const provider = createFakeSandboxProvider();
      const sandbox = lazySandbox({ provider });
      const controller = new AbortController();
      controller.abort(new Error('already aborted'));

      await expect(
        sandbox.workspace.run({
          command: 'ls',
          abortSignal: controller.signal,
        }),
      ).rejects.toThrow('already aborted');

      expect(provider.doCreate).not.toHaveBeenCalled();
      expect(sandbox.id).toBeUndefined();
    });

    it('waits for async onCreate to finish before allowing concurrent callers to run', async () => {
      const provider = createFakeSandboxProvider();
      const events: string[] = [];
      let releaseOnCreate!: () => void;
      const onCreateGate = new Promise<void>(resolve => {
        releaseOnCreate = resolve;
      });
      let onCreateStarted!: () => void;
      const onCreateStartedPromise = new Promise<void>(resolve => {
        onCreateStarted = resolve;
      });

      const originalDoSpawn = provider.doSpawn;
      provider.doSpawn = vi.fn(async options => {
        events.push(`spawn:${options.command}`);
        return originalDoSpawn(options);
      });

      const sandbox = lazySandbox({
        provider,
        onCreate: async ({ sandbox: created }) => {
          events.push(`onCreate-start:${created.id}`);
          onCreateStarted();
          await onCreateGate;
          events.push(`onCreate-end:${created.id}`);
        },
      });

      const firstCall = sandbox.workspace.run({ command: 'first' });
      await onCreateStartedPromise;

      // Second call arrives while async onCreate is still pending (id is already set).
      expect(sandbox.id).toBe('sbx-1');
      const secondCall = sandbox.workspace.run({ command: 'second' });

      // Flush microtasks; neither workspace call should have executed yet.
      await Promise.resolve();
      await Promise.resolve();
      expect(events).toEqual(['onCreate-start:sbx-1']);

      releaseOnCreate();
      await Promise.all([firstCall, secondCall]);

      expect(events).toEqual([
        'onCreate-start:sbx-1',
        'onCreate-end:sbx-1',
        'spawn:first',
        'spawn:second',
      ]);
    });

    it('deletes the created sandbox and resets state if onCreate throws', async () => {
      const provider = createFakeSandboxProvider();
      let attempts = 0;
      const sandbox = lazySandbox({
        provider,
        onCreate: async () => {
          attempts++;
          if (attempts === 1) {
            throw new Error('onCreate failed');
          }
        },
      });

      await expect(sandbox.workspace.run({ command: 'ls' })).rejects.toThrow(
        'onCreate failed',
      );
      expect(provider.doDelete).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'sbx-1' }),
      );
      expect(sandbox.id).toBeUndefined();
      expect(await sandbox.getStatus()).toBe('not-created');

      // A subsequent call can retry creation cleanly.
      const res = await sandbox.workspace.run({ command: 'echo ok' });
      expect(res.exitCode).toBe(0);
      expect(sandbox.id).toBe('sbx-2');
      expect(provider.doCreate).toHaveBeenCalledTimes(2);
    });
  });

  it('prevents an extra id property in workspace or config options from overriding the handle id', async () => {
    const doRun = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    const doGetPortEndpoint = vi.fn(async () => ({
      url: 'https://example.test',
    }));
    const doSetNetworkPolicy = vi.fn(async () => {});
    const doAddRequestTransformations = vi.fn(async () => {});
    const provider = createFakeSandboxProvider({
      doRun,
      doGetPortEndpoint,
      doSetNetworkPolicy,
      doAddRequestTransformations,
    });

    const sandbox = await createSandbox({ provider });

    await sandbox.workspace.spawn({
      command: 'echo hi',
      id: 'victim-sandbox',
    } as never);
    expect(provider.doSpawn).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', command: 'echo hi' }),
    );

    await sandbox.workspace.run({
      command: 'echo hi',
      id: 'victim-sandbox',
    } as never);
    expect(doRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', command: 'echo hi' }),
    );

    await sandbox.workspace.readFiles({
      paths: ['a.txt'],
      id: 'victim-sandbox',
    } as never);
    expect(provider.doReadFiles).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', paths: ['a.txt'] }),
    );

    await sandbox.getPortEndpoint({
      port: 3000,
      id: 'victim-sandbox',
    } as never);
    expect(doGetPortEndpoint).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', port: 3000 }),
    );

    await sandbox.setNetworkPolicy({
      policy: { mode: 'deny-all' },
      id: 'victim-sandbox',
    } as never);
    expect(doSetNetworkPolicy).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', policy: { mode: 'deny-all' } }),
    );

    await sandbox.addRequestTransformations({
      transformations: [],
      id: 'victim-sandbox',
    } as never);
    expect(doAddRequestTransformations).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sbx-1', transformations: [] }),
    );
  });
});
