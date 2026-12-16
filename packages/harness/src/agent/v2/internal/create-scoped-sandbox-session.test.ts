import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxRunOptions as SandboxRunOptions,
  Experimental_SandboxRunResult as SandboxRunResult,
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  createMockProcess,
  createMockSandbox,
  createMockWorkspace,
  textToStream,
} from '../../../test/mock-sandbox';
import { createScopedSandboxSession } from './create-scoped-sandbox-session';

function createSpiedSandbox({
  runImpl,
}: {
  runImpl?: (options: SandboxRunOptions) => Promise<SandboxRunResult>;
} = {}) {
  const run = vi.fn(
    runImpl ?? (async () => ({ exitCode: 0, stdout: '', stderr: '' })),
  );
  const baseWorkspace = createMockWorkspace({ run });
  const spawn = vi.fn(baseWorkspace.spawn);
  const readFiles = vi.fn(baseWorkspace.readFiles);
  const readFile = vi.fn(baseWorkspace.readFile);
  const readBinaryFile = vi.fn(baseWorkspace.readBinaryFile);
  const readTextFile = vi.fn(baseWorkspace.readTextFile);
  const writeFiles = vi.fn(baseWorkspace.writeFiles);

  const workspace: SandboxWorkspace = {
    run,
    spawn: spawn as SandboxWorkspace['spawn'],
    readFiles,
    readFile,
    readBinaryFile,
    readTextFile,
    writeFiles,
  };

  const getStatus = vi.fn(async () => 'running' as const);
  const stop = vi.fn(async () => {});
  const resume = vi.fn(async () => {});
  const del = vi.fn(async () => {});
  const getPortEndpoint = vi.fn(async ({ port }: { port: number }) => ({
    url: `https://${port}.sandbox.test`,
  }));
  const setNetworkPolicy = vi.fn(async () => {});
  const addRequestTransformations = vi.fn(async () => {});

  const sandbox: Sandbox = createMockSandbox({
    id: 'sandbox-1',
    workspace,
    overrides: {
      getStatus,
      stop,
      resume,
      delete: del,
      getPortEndpoint,
      setNetworkPolicy,
      addRequestTransformations,
    },
  });

  return {
    sandbox,
    workspace,
    spies: {
      run,
      spawn,
      readFiles,
      readFile,
      readBinaryFile,
      readTextFile,
      writeFiles,
      getStatus,
      stop,
      resume,
      delete: del,
      getPortEndpoint,
      setNetworkPolicy,
      addRequestTransformations,
    },
  };
}

describe('createScopedSandboxSession', () => {
  test('rejects a non-absolute workDir', () => {
    const { sandbox } = createSpiedSandbox();
    expect(() =>
      createScopedSandboxSession({ sandbox, workDir: 'relative/dir' }),
    ).toThrow('must be an absolute POSIX path');
  });

  test('resolves relative paths against workDir and preserves absolute paths on all file methods', async () => {
    const { sandbox, spies } = createSpiedSandbox();
    const scoped = createScopedSandboxSession({
      sandbox,
      workDir: '/workspace/pi-session-1',
    });
    const stream = new ReadableStream<Uint8Array>();
    const bytes = new Uint8Array([1, 2]);
    const abortSignal = new AbortController().signal;

    await scoped.workspace.readFiles({
      paths: ['a.txt', '/etc/b.txt'],
      abortSignal,
    });
    await scoped.workspace.readFile({ path: 'a.txt', abortSignal });
    await scoped.workspace.readBinaryFile({ path: 'sub/b.bin' });
    await scoped.workspace.readTextFile({
      path: 'NOTE.md',
      encoding: 'utf-8',
      startLine: 1,
      endLine: 5,
    });
    await scoped.workspace.writeFiles({
      files: [
        { path: 'out.bin', content: stream },
        { path: 'out2.bin', content: bytes },
        { path: '/etc/abs.txt', content: 'hi' },
      ],
      abortSignal,
    });

    expect(spies.readFiles).toHaveBeenCalledWith({
      paths: ['/workspace/pi-session-1/a.txt', '/etc/b.txt'],
      abortSignal,
    });
    expect(spies.readFile).toHaveBeenNthCalledWith(1, {
      path: '/workspace/pi-session-1/a.txt',
      abortSignal,
    });
    expect(spies.readFile).toHaveBeenNthCalledWith(2, {
      path: '/workspace/pi-session-1/sub/b.bin',
    });
    expect(spies.readFile).toHaveBeenNthCalledWith(3, {
      path: '/workspace/pi-session-1/NOTE.md',
    });
    expect(spies.readBinaryFile).not.toHaveBeenCalled();
    expect(spies.readTextFile).not.toHaveBeenCalled();
    expect(spies.writeFiles).toHaveBeenCalledWith({
      files: [
        { path: '/workspace/pi-session-1/out.bin', content: stream },
        { path: '/workspace/pi-session-1/out2.bin', content: bytes },
        { path: '/etc/abs.txt', content: 'hi' },
      ],
      abortSignal,
    });
  });

  test('defaults and resolves workingDirectory for run and spawn', async () => {
    const { sandbox, spies } = createSpiedSandbox();
    const scoped = createScopedSandboxSession({
      sandbox,
      workDir: '/workspace/pi-session-1',
    });

    await scoped.workspace.run({ command: 'pwd', env: { FOO: '1' } });
    await scoped.workspace.run({ command: 'ls', workingDirectory: 'nested' });
    await scoped.workspace.run({ command: 'ls', workingDirectory: '/tmp' });
    await scoped.workspace.spawn({ command: 'sleep 1' });
    await scoped.workspace.spawn({
      command: 'cat',
      workingDirectory: 'sub',
      stdin: 'pipe',
    });

    expect(spies.spawn).toHaveBeenNthCalledWith(1, {
      command: 'pwd',
      env: { FOO: '1' },
      workingDirectory: '/workspace/pi-session-1',
      stdin: 'ignore',
      abortSignal: undefined,
    });
    expect(spies.spawn).toHaveBeenNthCalledWith(2, {
      command: 'ls',
      workingDirectory: '/workspace/pi-session-1/nested',
      stdin: 'ignore',
      abortSignal: undefined,
    });
    expect(spies.spawn).toHaveBeenNthCalledWith(3, {
      command: 'ls',
      workingDirectory: '/tmp',
      stdin: 'ignore',
      abortSignal: undefined,
    });
    expect(spies.spawn).toHaveBeenNthCalledWith(4, {
      command: 'sleep 1',
      workingDirectory: '/workspace/pi-session-1',
    });
    expect(spies.spawn).toHaveBeenNthCalledWith(5, {
      command: 'cat',
      workingDirectory: '/workspace/pi-session-1/sub',
      stdin: 'pipe',
    });
  });

  test('delegates id, lifecycle, and network configuration methods while keeping workspace restricted', async () => {
    const { sandbox, spies } = createSpiedSandbox();
    const scoped = createScopedSandboxSession({
      sandbox,
      workDir: '/workspace/claude-code-session-1',
    });
    const transformations = [
      {
        match: { host: 'api.anthropic.com' },
        transform: { headers: { 'x-api-key': 'key' } },
      },
    ];

    await scoped.workspace.writeFiles({
      files: [{ path: 'a.txt', content: 'a' }],
    });
    const status = await scoped.getStatus();
    const endpoint = await scoped.getPortEndpoint({ port: 3000 });
    await scoped.setNetworkPolicy({ policy: { mode: 'deny-all' } });
    await scoped.addRequestTransformations({ transformations });
    await scoped.stop();
    await scoped.resume();
    await scoped.delete();

    expect(scoped.id).toBe('sandbox-1');
    expect(status).toBe('running');
    expect(endpoint).toEqual({ url: 'https://3000.sandbox.test' });
    expect(spies.writeFiles).toHaveBeenCalledWith({
      files: [{ path: '/workspace/claude-code-session-1/a.txt', content: 'a' }],
    });
    expect(spies.setNetworkPolicy).toHaveBeenCalledWith({
      policy: { mode: 'deny-all' },
    });
    expect(spies.addRequestTransformations).toHaveBeenCalledWith({
      transformations,
    });
    expect(spies.stop).toHaveBeenCalledTimes(1);
    expect(spies.resume).toHaveBeenCalledTimes(1);
    expect(spies.delete).toHaveBeenCalledTimes(1);

    expect('stop' in scoped.workspace).toBe(false);
    expect('delete' in scoped.workspace).toBe(false);
    expect('setNetworkPolicy' in scoped.workspace).toBe(false);
    expect('addRequestTransformations' in scoped.workspace).toBe(false);
    expect('id' in scoped.workspace).toBe(false);
  });

  test('bounds run() stdout and stderr length via spawn()', async () => {
    const { sandbox, spies } = createSpiedSandbox();
    spies.spawn.mockImplementation(async (_opts: SandboxSpawnOptions) =>
      createMockProcess({
        stdout: 'a'.repeat(50),
        stderr: 'b'.repeat(50),
        exitCode: 0,
      }),
    );

    const scoped = createScopedSandboxSession({
      sandbox,
      workDir: '/workspace',
      limits: { maxRunOutputLength: 10 },
    });

    const result = await scoped.workspace.run({ command: 'echo big' });
    expect(result).toEqual({
      exitCode: 0,
      stdout: 'a'.repeat(10),
      stderr: 'b'.repeat(10),
    });
  });

  test('bounds readFiles, readFile, readBinaryFile, and readTextFile via streaming and cancels on overflow', async () => {
    const { sandbox, spies } = createSpiedSandbox();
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

    spies.readFile
      .mockResolvedValueOnce(makeStream(['a\nb\nc\nd']))
      .mockResolvedValueOnce(makeStream(['1234', '5678', '9012']))
      .mockResolvedValueOnce(makeStream(['1234', '5678', '9012']));

    spies.readFiles.mockResolvedValueOnce([
      { path: '/workspace/small.txt', content: textToStream('ok') },
      {
        path: '/workspace/big.bin',
        content: makeStream(['1234', '5678', '9012']),
      },
      { path: '/workspace/missing.txt', content: null },
    ]);

    const scoped = createScopedSandboxSession({
      sandbox,
      workDir: '/workspace',
      limits: { maxReadBytes: 7 },
    });

    const text = await scoped.workspace.readTextFile({
      path: 'ok.txt',
      startLine: 2,
      endLine: 3,
    });
    expect(text).toBe('b\nc');

    await expect(
      scoped.workspace.readBinaryFile({ path: 'too-big.bin' }),
    ).rejects.toThrow('exceeds the maximum readable size of 7 bytes');
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const stream = await scoped.workspace.readFile({
      path: 'too-big-stream.bin',
    });
    expect(stream).not.toBeNull();
    const reader = stream!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('1234');
    await expect(reader.read()).rejects.toThrow(
      'exceeds the maximum readable size of 7 bytes',
    );
    expect(cancelSpy).toHaveBeenCalledTimes(2);

    const entries = await scoped.workspace.readFiles({
      paths: ['small.txt', 'big.bin', 'missing.txt'],
    });
    expect(entries.map(e => e.path)).toEqual([
      'small.txt',
      'big.bin',
      'missing.txt',
    ]);
    expect(entries[2].content).toBeNull();
    const bigReader = entries[1].content!.getReader();
    expect(new TextDecoder().decode((await bigReader.read()).value)).toBe(
      '1234',
    );
    await expect(bigReader.read()).rejects.toThrow(
      'exceeds the maximum readable size of 7 bytes',
    );
    expect(cancelSpy).toHaveBeenCalledTimes(3);
  });
});
