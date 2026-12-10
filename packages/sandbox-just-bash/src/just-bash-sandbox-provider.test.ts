import {
  Experimental_SandboxNotFoundError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import {
  createJustBashSandbox,
  justBashSandbox,
} from './just-bash-sandbox-provider';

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

function textToStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe('createJustBashSandbox', () => {
  it('exposes v4 sandbox metadata and experimental_sandbox()', () => {
    expect(justBashSandbox.specificationVersion).toBe('v4');
    expect(justBashSandbox.provider).toBe('just-bash.sandbox');
    expect(justBashSandbox.experimental_sandbox()).toBe(justBashSandbox);
  });

  it('creates, gets, lists, and deletes sandboxes', async () => {
    const provider = createJustBashSandbox();
    const { id } = await provider.doCreate({});

    expect(await provider.doGet({ id })).toEqual({ id, status: 'running' });
    expect(await provider.doList!({})).toEqual([{ id, status: 'running' }]);

    await provider.doDelete({ id });
    expect(await provider.doList!({})).toEqual([]);
    await expect(provider.doGet({ id })).rejects.toThrow(
      Experimental_SandboxNotFoundError,
    );

    // Deleting an already-deleted sandbox is a no-op
    await expect(provider.doDelete({ id })).resolves.toBeUndefined();
  });

  it('rejects unsupported create options with UnsupportedFunctionalityError', async () => {
    const provider = createJustBashSandbox();

    await expect(provider.doCreate({ snapshotId: 'snap-1' })).rejects.toThrow(
      UnsupportedFunctionalityError,
    );

    await expect(provider.doCreate({ ports: [3000] })).rejects.toThrow(
      UnsupportedFunctionalityError,
    );

    await expect(
      provider.doCreate({ networkPolicy: { mode: 'deny-all' } }),
    ).rejects.toThrow(UnsupportedFunctionalityError);
  });

  it('merges create-time env and per-call env on doRun and doSpawn', async () => {
    const provider = createJustBashSandbox();
    const { id } = await provider.doCreate({
      env: { FOO: 'base', BAR: 'keep' },
    });

    const runResult = await provider.doRun!({
      id,
      command: 'echo "$FOO:$BAR:$BAZ"',
      env: { FOO: 'override', BAZ: 'extra' },
    });
    expect(runResult.exitCode).toBe(0);
    expect(runResult.stdout.trim()).toBe('override:keep:extra');

    const proc = await provider.doSpawn({
      id,
      command: 'echo "$FOO:$BAR" && echo "oops" >&2',
    });
    const [stdout, stderr, { exitCode }] = await Promise.all([
      readStreamText(proc.stdout),
      readStreamText(proc.stderr),
      proc.exited,
    ]);
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe('base:keep');
    expect(stderr.trim()).toBe('oops');

    await provider.doDelete({ id });
  });

  it('rejects stdin: pipe on doSpawn', async () => {
    const provider = createJustBashSandbox();
    const { id } = await provider.doCreate({});

    await expect(
      provider.doSpawn({ id, command: 'cat', stdin: 'pipe' }),
    ).rejects.toThrow(UnsupportedFunctionalityError);

    await provider.doDelete({ id });
  });

  it('reads and writes multiple files preserving order and returning null for missing files', async () => {
    const provider = createJustBashSandbox({ cwd: '/work' });
    const { id } = await provider.doCreate({});

    await provider.doWriteFiles({
      id,
      files: [
        { path: 'nested/hello.txt', content: textToStream('hello world') },
        { path: '/work/second.txt', content: textToStream('second') },
      ],
    });

    const entries = await provider.doReadFiles({
      id,
      paths: ['nested/hello.txt', 'missing.txt', '/work/second.txt'],
    });

    expect(entries.map(e => e.path)).toEqual([
      'nested/hello.txt',
      'missing.txt',
      '/work/second.txt',
    ]);
    expect(await readStreamText(entries[0].content!)).toBe('hello world');
    expect(entries[1].content).toBeNull();
    expect(await readStreamText(entries[2].content!)).toBe('second');

    await provider.doDelete({ id });
  });

  it('respects providerOptions.justBash', async () => {
    const provider = createJustBashSandbox();
    const { id } = await provider.doCreate({
      providerOptions: {
        justBash: {
          cwd: '/custom',
        },
      },
    });

    const result = await provider.doRun!({ id, command: 'pwd' });
    expect(result.stdout.trim()).toBe('/custom');

    await provider.doDelete({ id });
  });
});
