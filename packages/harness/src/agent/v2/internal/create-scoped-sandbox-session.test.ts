import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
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
    ).toThrow('must be an absolute POSIX path');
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

    expect(base.readFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/a.txt',
      abortSignal,
    });
    expect(base.readBinaryFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/sub/b.bin',
    });
    expect(base.readTextFile).toHaveBeenCalledWith({
      path: '/workspace/pi-session-1/NOTE.md',
      encoding: 'utf-8',
      startLine: 1,
      endLine: 5,
    });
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
    });
    expect(base.run).toHaveBeenNthCalledWith(2, {
      command: 'ls',
      workingDirectory: '/workspace/pi-session-1/nested',
    });
    expect(base.run).toHaveBeenNthCalledWith(3, {
      command: 'ls',
      workingDirectory: '/tmp',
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
    expect('addRequestTransformations' in scoped).toBe(false);
  });

  test('forwards the request transformations of a network sandbox', async () => {
    const addRequestTransformations = vi.fn(async () => {});
    const base = { ...createMockSandboxSession(), addRequestTransformations };
    const scoped = createScopedSandboxSession({
      session: base,
      workDir: '/workspace/claude-code-session-1',
    });
    const transformations = [
      {
        match: {
          host: 'api.anthropic.com',
          headers: [{ name: 'x-api-key', value: { exact: 'placeholder' } }],
        },
        transform: { headers: { 'x-api-key': 'key' } },
      },
    ];

    await scoped.addRequestTransformations?.(transformations as never);

    expect(addRequestTransformations).toHaveBeenCalledWith(transformations);
  });
});
