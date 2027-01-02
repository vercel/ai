import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import { createScopedSandboxSession } from './create-scoped-sandbox-session';

function createMockSandboxSession() {
  const session: SandboxSession & {
    stop: () => Promise<void>;
    destroy: () => Promise<void>;
    defaultWorkingDirectory: string;
  } = {
    description: 'mock sandbox',
    defaultWorkingDirectory: '/workspace',
    stop: vi.fn(async () => {}),
    destroy: vi.fn(async () => {}),
    readFile: vi.fn(async () => null),
    readBinaryFile: vi.fn(async () => null),
    readTextFile: vi.fn(async () => null),
    writeFile: vi.fn(async () => {}),
    writeBinaryFile: vi.fn(async () => {}),
    writeTextFile: vi.fn(async () => {}),
    stat: vi.fn(async () => null),
    listDirectory: vi.fn(async () => null),
    deleteFile: vi.fn(async () => false),
    spawn: vi.fn(async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    })),
    run: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
  };
  return session;
}

describe('createScopedSandboxSession', () => {
  test('rejects a non-absolute workDir', () => {
    const session = createMockSandboxSession();
    expect(() =>
      createScopedSandboxSession({ session, workDir: 'relative/dir' }),
    ).toThrow('must be an absolute path');
  });

  test('accepts a Windows drive-rooted workDir and resolves relative paths against it', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: 'D:\\Work\\session-1',
    });
    await scoped.stat({ path: 'notes.md' });
    expect(base.stat).toHaveBeenCalledWith({
      path: 'D:\\Work\\session-1\\notes.md',
    });
  });

  test('resolves drive-prefixed paths relative to workDir on a POSIX sandbox', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/session-1',
    });
    await scoped.stat({ path: 'C:/../sibling/file.txt' });
    expect(base.stat).toHaveBeenCalledWith({
      path: '/workspace/session-1/sibling/file.txt',
    });
  });

  test('rejects unsafe and ambiguous Windows path syntax on Windows sandboxes without calling the underlying sandbox', () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: 'D:\\Work\\session-1',
    });
    for (const path of [
      'AGENTS.md::$DATA',
      'D:\\Work\\session-1\\AGENTS.md:stream',
      'AGENTS.md.',
      'AGENTS.md ',
      '/tmp/notes.md',
      '\\tmp\\notes.md',
      'D:notes.md',
      '\\\\server\\share\\notes.md',
    ]) {
      expect(() => scoped.writeTextFile({ path, content: 'x' })).toThrow(
        /unsupported Windows path syntax/,
      );
    }
    expect(base.writeTextFile).not.toHaveBeenCalled();
  });

  test('rejects home-relative paths without calling the underlying sandbox', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/session-1',
    });
    for (const path of [
      '~',
      '~/',
      '~/../protected.txt',
      '~\\..\\protected.txt',
    ]) {
      expect(() => scoped.stat({ path })).toThrow(/home-relative paths/);
      expect(() => scoped.writeTextFile({ path, content: 'x' })).toThrow(
        /home-relative paths/,
      );
    }
    expect(base.stat).not.toHaveBeenCalled();
    expect(base.writeTextFile).not.toHaveBeenCalled();
  });

  test('resolves relative paths against workDir and preserves absolute paths on all file methods', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/pi-session-1',
    });
    const stream = new ReadableStream<Uint8Array>();
    const bytes = new Uint8Array([1, 2]);
    const abortSignal = new AbortController().signal;

    await scoped.readFile({ path: 'a.txt', abortSignal });
    await scoped.readBinaryFile({ path: 'sub/b.bin' });
    await scoped.readTextFile({
      path: 'NOTE.md',
      encoding: 'utf-8',
      startLine: 1,
      endLine: 5,
    });
    await scoped.writeFile({ path: 'out.bin', content: stream });
    await scoped.writeBinaryFile({ path: 'out2.bin', content: bytes });
    await scoped.writeTextFile({
      path: '/etc/abs.txt',
      content: 'hi',
      encoding: 'utf-8',
    });
    await scoped.stat({ path: '.' });
    await scoped.listDirectory({ path: '../sibling' });
    await scoped.deleteFile({ path: 'tmp.txt' });

    expect(base.readFile).toHaveBeenNthCalledWith(1, {
      path: '/workspace/pi-session-1/a.txt',
      abortSignal,
    });
    expect(base.readFile).toHaveBeenNthCalledWith(2, {
      path: '/workspace/pi-session-1/sub/b.bin',
    });
    expect(base.readFile).toHaveBeenNthCalledWith(3, {
      path: '/workspace/pi-session-1/NOTE.md',
    });
    expect(base.readBinaryFile).not.toHaveBeenCalled();
    expect(base.readTextFile).not.toHaveBeenCalled();
    expect(base.writeFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/out.bin',
      content: stream,
    });
    expect(base.writeBinaryFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/out2.bin',
      content: bytes,
    });
    expect(base.writeTextFile).toHaveBeenCalledWith({
      path: '/etc/abs.txt',
      content: 'hi',
      encoding: 'utf-8',
    });
    expect(base.stat).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1',
    });
    expect(base.listDirectory).toHaveBeenCalledWith({
      path: '/workspace/sibling',
    });
    expect(base.deleteFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/tmp.txt',
    });
  });

  test('reconnects to processes only if the underlying session can', async () => {
    const base = createMockSandboxSession();
    expect(
      createScopedSandboxSession({ session: base, workDir: '/workspace/a' }),
    ).not.toHaveProperty('attach');

    const attach = vi.fn(async () => null);
    const scoped = createScopedSandboxSession({
      session: { ...base, attach },
      workDir: '/workspace/a',
    });

    expect(await scoped.attach?.({ processId: 'process-1' })).toBeNull();
    expect(attach).toHaveBeenCalledExactlyOnceWith({ processId: 'process-1' });
  });

  test('defaults and resolves workingDirectory for run and spawn', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/pi-session-1',
    });

    await scoped.run({ command: 'pwd', env: { FOO: '1' } });
    await scoped.run({ command: 'ls', workingDirectory: 'nested' });
    await scoped.run({ command: 'ls', workingDirectory: '/tmp' });
    await scoped.spawn({ command: 'sleep 1' });
    await scoped.spawn({
      command: 'cat',
      workingDirectory: 'sub',
      stdin: true,
    });

    expect(base.run).toHaveBeenNthCalledWith(1, {
      command: 'pwd',
      env: { FOO: '1' },
      workingDirectory: '/workspace/pi-session-1',
      maxOutputLength: 8 * 1024 * 1024,
    });
    expect(base.run).toHaveBeenNthCalledWith(2, {
      command: 'ls',
      workingDirectory: '/workspace/pi-session-1/nested',
      maxOutputLength: 8 * 1024 * 1024,
    });
    expect(base.run).toHaveBeenNthCalledWith(3, {
      command: 'ls',
      workingDirectory: '/tmp',
      maxOutputLength: 8 * 1024 * 1024,
    });
    expect(base.spawn).toHaveBeenNthCalledWith(1, {
      command: 'sleep 1',
      workingDirectory: '/workspace/pi-session-1',
    });
    expect(base.spawn).toHaveBeenNthCalledWith(2, {
      command: 'cat',
      workingDirectory: '/workspace/pi-session-1/sub',
      stdin: true,
    });
  });

  test('exposes only the plain SandboxSession surface', () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/pi-session-1',
    });

    expect(scoped.description).toBe('mock sandbox');
    expect('stop' in scoped).toBe(false);
    expect('destroy' in scoped).toBe(false);
    expect('defaultWorkingDirectory' in scoped).toBe(false);
  });

  test('keeps a network sandbox a network sandbox scoped to workDir', async () => {
    const restrictedBase = createMockSandboxSession();
    const base: HarnessV2NetworkSandboxSession = {
      ...createMockSandboxSession(),
      id: 'sandbox-1',
      ports: [3000],
      getPortEndpoint: async ({ port }) => ({
        url: `https://${port}.sandbox.test`,
      }),
      getPortUrl: async ({ port }) => `https://${port}.sandbox.test`,
      setNetworkPolicy: vi.fn(async () => {}),
      addRequestTransformations: vi.fn(async () => {}),
      restricted: () => restrictedBase,
    };
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/claude-code-session-1',
    });
    const transformations = [
      {
        match: { host: 'api.anthropic.com' },
        transform: { headers: { 'x-api-key': 'key' } },
      },
    ];

    await scoped.writeTextFile({ path: 'a.txt', content: 'a' });
    await scoped.setNetworkPolicy?.({ mode: 'deny-all' });
    await scoped.addRequestTransformations?.(transformations);
    await scoped.stop();
    await scoped.destroy();
    const restricted = scoped.restricted();
    await restricted.writeTextFile({ path: 'b.txt', content: 'b' });

    expect({
      id: scoped.id,
      defaultWorkingDirectory: scoped.defaultWorkingDirectory,
      ports: scoped.ports,
      endpoint: await scoped.getPortEndpoint({ port: 3000 }),
      url: await scoped.getPortUrl({ port: 3000 }),
      optionalMembers: [
        'setNetworkPolicy',
        'setRequestTransformations',
        'addRequestTransformations',
        'setPorts',
      ].filter(name => Object.hasOwn(scoped, name)),
      restrictedMembers: [
        'restricted',
        'stop',
        'destroy',
        'addRequestTransformations',
        'defaultWorkingDirectory',
      ].filter(name => Object.hasOwn(restricted, name)),
    }).toMatchInlineSnapshot(`
      {
        "defaultWorkingDirectory": "/workspace/claude-code-session-1",
        "endpoint": {
          "url": "https://3000.sandbox.test",
        },
        "id": "sandbox-1",
        "optionalMembers": [
          "setNetworkPolicy",
          "addRequestTransformations",
        ],
        "ports": [
          3000,
        ],
        "restrictedMembers": [],
        "url": "https://3000.sandbox.test",
      }
    `);
    expect(base.writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/claude-code-session-1/a.txt',
      content: 'a',
    });
    expect(base.setNetworkPolicy).toHaveBeenCalledWith({ mode: 'deny-all' });
    expect(base.addRequestTransformations).toHaveBeenCalledWith(
      transformations,
    );
    expect(base.stop).toHaveBeenCalledTimes(1);
    expect(base.destroy).toHaveBeenCalledTimes(1);
    expect(restrictedBase.writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/claude-code-session-1/b.txt',
      content: 'b',
    });
  });

  test('enforces default and ceiling maxOutputLength on run()', async () => {
    const base = createMockSandboxSession();
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace',
      limits: { maxRunOutputLength: 1024 },
    });

    await scoped.run({ command: 'echo default' });
    await scoped.run({ command: 'echo small', maxOutputLength: 100 });
    await scoped.run({ command: 'echo huge', maxOutputLength: 10_000 });

    expect(base.run).toHaveBeenNthCalledWith(1, {
      command: 'echo default',
      workingDirectory: '/workspace',
      maxOutputLength: 1024,
    });
    expect(base.run).toHaveBeenNthCalledWith(2, {
      command: 'echo small',
      workingDirectory: '/workspace',
      maxOutputLength: 100,
    });
    expect(base.run).toHaveBeenNthCalledWith(3, {
      command: 'echo huge',
      workingDirectory: '/workspace',
      maxOutputLength: 1024,
    });
  });

  test('bounds readFile, readBinaryFile, and readTextFile via streaming readFile and cancels on overflow', async () => {
    const base = createMockSandboxSession();
    const cancelSpy = vi.fn();
    const encoder = new TextEncoder();
    const makeStream = (chunks: string[]) => {
      let index = 0;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (index < chunks.length) {
            controller.enqueue(encoder.encode(chunks[index++]));
          } else {
            controller.close();
          }
        },
        cancel() {
          cancelSpy();
        },
      });
    };

    vi.mocked(base.readFile)
      .mockResolvedValueOnce(makeStream(['a\nb\nc\nd']))
      .mockResolvedValueOnce(makeStream(['1234', '5678', '9012']))
      .mockResolvedValueOnce(makeStream(['1234', '5678', '9012']));

    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace',
      limits: { maxReadBytes: 7 },
    });

    const text = await scoped.readTextFile({
      path: 'ok.txt',
      startLine: 2,
      endLine: 3,
    });
    expect(text).toBe('b\nc');

    await expect(
      scoped.readBinaryFile({ path: 'too-big.bin' }),
    ).rejects.toThrow('exceeds the maximum readable size of 7 bytes');
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const stream = await scoped.readFile({ path: 'too-big-stream.bin' });
    expect(stream).not.toBeNull();
    const reader = stream!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('1234');
    await expect(reader.read()).rejects.toThrow(
      'exceeds the maximum readable size of 7 bytes',
    );
    expect(cancelSpy).toHaveBeenCalledTimes(2);
  });

  test('caps listDirectory entries to maxDirectoryEntries', async () => {
    const base = createMockSandboxSession();
    vi.mocked(base.listDirectory).mockResolvedValueOnce([
      { name: 'a', type: 'file' },
      { name: 'b', type: 'file' },
      { name: 'c', type: 'file' },
    ]);
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace',
      limits: { maxDirectoryEntries: 2 },
    });

    expect(await scoped.listDirectory({ path: '.' })).toEqual([
      { name: 'a', type: 'file' },
      { name: 'b', type: 'file' },
    ]);
  });
});
