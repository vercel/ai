import {
  APICallError,
  Experimental_SandboxNotFoundError,
  Experimental_SandboxNotRunningError,
  LoadAPIKeyError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createVercelSandbox,
  mapVercelStatus,
  vercelSandbox,
} from './vercel-sandbox-provider';

const { createMock, getMock, getOrCreateMock, listMock, snapshotListMock } =
  vi.hoisted(() => ({
    createMock: vi.fn(),
    getMock: vi.fn(),
    getOrCreateMock: vi.fn(),
    listMock: vi.fn(),
    snapshotListMock: vi.fn(),
  }));

vi.mock('@vercel/sandbox', () => ({
  Sandbox: {
    create: createMock,
    get: getMock,
    getOrCreate: getOrCreateMock,
    list: listMock,
  },
  Snapshot: {
    list: snapshotListMock,
  },
}));

function createMockNativeSandbox(overrides: Record<string, unknown> = {}) {
  return {
    name: 'sbx-1',
    status: 'running',
    routes: [{ port: 3000, url: 'https://sbx-1-3000.vercel.run' }],
    currentSession: vi.fn(() => ({ cwd: '/vercel/sandbox' })),
    domain: vi.fn((port: number) => `https://sbx-1-${port}.vercel.run`),
    runCommand: vi.fn(async () => ({
      exitCode: 0,
      stdout: async () => 'hello\n',
      stderr: async () => '',
    })),
    readFileToBuffer: vi.fn(async () => Buffer.from('file-data')),
    writeFiles: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    snapshot: vi.fn(async () => ({ snapshotId: 'snap-1' })),
    ...overrides,
  };
}

async function readStreamText(
  stream: ReadableStream<Uint8Array>,
): Promise<string> {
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

describe('createVercelSandbox', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('exposes v4 sandbox metadata and experimental_sandbox()', () => {
    expect(vercelSandbox.specificationVersion).toBe('v4');
    expect(vercelSandbox.provider).toBe('vercel.sandbox');
    expect(vercelSandbox.experimental_sandbox()).toBe(vercelSandbox);
  });

  it('maps Vercel statuses to SandboxV4Status', () => {
    expect(mapVercelStatus('pending')).toBe('starting');
    expect(mapVercelStatus('running')).toBe('running');
    expect(mapVercelStatus('stopping')).toBe('stopping');
    expect(mapVercelStatus('snapshotting')).toBe('stopping');
    expect(mapVercelStatus('stopped')).toBe('stopped');
    expect(mapVercelStatus('failed')).toBe('failed');
    expect(mapVercelStatus('aborted')).toBe('failed');
  });

  it('creates, gets, lists, stops, resumes, and deletes sandboxes', async () => {
    const native = createMockNativeSandbox();
    createMock.mockResolvedValue(native);
    getMock.mockResolvedValue(native);
    listMock.mockResolvedValue({
      async *[Symbol.asyncIterator]() {
        yield { name: 'sbx-1', status: 'pending' };
      },
    });

    const provider = createVercelSandbox({
      token: 'tok',
      teamId: 'team',
      projectId: 'proj',
    });

    const created = await provider.doCreate({
      env: { FOO: 'bar' },
      ports: [3000],
      providerOptions: { vercel: { runtime: 'node24' } },
    });
    expect(created).toEqual({ id: 'sbx-1' });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'tok',
        teamId: 'team',
        projectId: 'proj',
        env: { FOO: 'bar' },
        ports: [3000],
        runtime: 'node24',
      }),
    );

    expect(await provider.doGet({ id: 'sbx-1' })).toEqual({
      id: 'sbx-1',
      status: 'running',
      rawStatus: 'running',
    });

    expect(await provider.doList!({})).toEqual([
      { id: 'sbx-1', status: 'starting', rawStatus: 'pending' },
    ]);

    await provider.doStop!({ id: 'sbx-1' });
    expect(native.stop).toHaveBeenCalledTimes(1);

    await provider.doResume!({ id: 'sbx-1' });
    expect(getMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'sbx-1', resume: true }),
    );

    await provider.doDelete({ id: 'sbx-1' });
    expect(native.delete).toHaveBeenCalledTimes(1);
  });

  it('maps 404 to SandboxNotFoundError, 401/403 to APICallError, and missing credentials to LoadAPIKeyError', async () => {
    const provider = createVercelSandbox();

    getMock.mockRejectedValueOnce({
      message: 'Sandbox not found',
      response: { status: 404 },
    });
    await expect(provider.doGet({ id: 'missing' })).rejects.toThrow(
      Experimental_SandboxNotFoundError,
    );

    createMock.mockRejectedValueOnce({
      message: 'Unauthorized',
      response: { status: 401 },
    });
    await expect(provider.doCreate({})).rejects.toThrow(APICallError);

    createMock.mockRejectedValueOnce({
      name: 'AccessTokenMissingError',
      message: 'No authentication found',
    });
    await expect(provider.doCreate({})).rejects.toThrow(LoadAPIKeyError);
  });

  it('retries once on stopped error if another process resumed the sandbox, otherwise throws SandboxNotRunningError', async () => {
    const staleSandbox = createMockNativeSandbox({
      runCommand: vi.fn().mockRejectedValue({
        message: 'Sandbox is stopped',
        response: { status: 410 },
      }),
    });
    const resumedSandbox = createMockNativeSandbox({
      status: 'running',
      runCommand: vi.fn(async () => ({
        exitCode: 0,
        stdout: async () => 'resumed-ok',
        stderr: async () => '',
      })),
    });

    createMock.mockResolvedValue(staleSandbox);
    getMock.mockResolvedValueOnce(resumedSandbox);

    const provider = createVercelSandbox();
    const { id } = await provider.doCreate({});

    const result = await provider.doRun!({ id, command: 'echo hi' });
    expect(result).toEqual({ exitCode: 0, stdout: 'resumed-ok', stderr: '' });
    expect(getMock).toHaveBeenCalledTimes(1);

    // Now test when refreshed sandbox is still stopped
    resumedSandbox.runCommand.mockRejectedValueOnce({
      message: 'Sandbox is stopped',
      response: { status: 410 },
    });
    getMock.mockResolvedValueOnce(
      createMockNativeSandbox({ status: 'stopped' }),
    );
    await expect(provider.doRun!({ id, command: 'echo hi' })).rejects.toThrow(
      Experimental_SandboxNotRunningError,
    );
  });

  it('resolves port endpoints and throws UnsupportedFunctionalityError for unexposed ports', async () => {
    const native = createMockNativeSandbox();
    createMock.mockResolvedValue(native);
    getMock.mockResolvedValue(native);

    const provider = createVercelSandbox();
    const { id } = await provider.doCreate({ ports: [3000] });

    expect(await provider.doGetPortEndpoint!({ id, port: 3000 })).toEqual({
      url: 'https://sbx-1-3000.vercel.run',
    });

    await expect(
      provider.doGetPortEndpoint!({ id, port: 9999 }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
  });

  it('reads and writes files', async () => {
    const native = createMockNativeSandbox({
      readFileToBuffer: vi.fn(async ({ path }: { path: string }) => {
        if (path === 'missing.txt') return null;
        return Buffer.from(`content:${path}`);
      }),
    });
    createMock.mockResolvedValue(native);

    const provider = createVercelSandbox();
    const { id } = await provider.doCreate({});

    await provider.doWriteFiles({
      id,
      files: [
        {
          path: 'dir/file.txt',
          content: new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('hello'));
              controller.close();
            },
          }),
        },
      ],
    });
    expect(native.runCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        cmd: 'mkdir',
        args: ['-p', '--', 'dir'],
      }),
    );
    expect(native.writeFiles).toHaveBeenCalledTimes(1);

    const files = await provider.doReadFiles({
      id,
      paths: ['dir/file.txt', 'missing.txt'],
    });
    expect(files[0].path).toBe('dir/file.txt');
    expect(await readStreamText(files[0].content!)).toBe(
      'content:dir/file.txt',
    );
    expect(files[1]).toEqual({ path: 'missing.txt', content: null });
  });

  it('prepares templates via doPrepareTemplate and creates from snapshotId', async () => {
    const builder = createMockNativeSandbox({ name: 'builder-1' });
    const live = createMockNativeSandbox({ name: 'live-1' });

    getOrCreateMock.mockImplementation(async options => {
      await options.onCreate(builder);
      return builder;
    });
    createMock.mockResolvedValue(live);

    const provider = createVercelSandbox();
    const preparedIds: string[] = [];

    const { snapshotId } = await provider.doPrepareTemplate!({
      identity: 'tpl-1',
      prepare: async ({ id }) => {
        preparedIds.push(id);
        await provider.doRun!({ id, command: 'npm i' });
      },
    });

    expect(snapshotId).toBe('snap-1');
    expect(preparedIds).toEqual(['builder-1']);
    expect(builder.runCommand).toHaveBeenCalledWith(
      expect.objectContaining({ cmd: 'bash', args: ['-c', 'npm i'] }),
    );
    expect(builder.snapshot).toHaveBeenCalledTimes(1);

    const created = await provider.doCreate({ snapshotId });
    expect(created).toEqual({ id: 'live-1' });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: { type: 'snapshot', snapshotId: 'snap-1' },
      }),
    );
  });
});
