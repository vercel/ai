import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import { readWorkDirInstructions } from './read-work-dir-instructions';

function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function parseArgs(command: string): string[] {
  const sep = command.indexOf(' -- ');
  if (sep === -1) return [];
  const rest = command.slice(sep + 4);
  const args: string[] = [];
  const regex = /'((?:[^']|'\\'')*)'/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rest)) !== null) {
    args.push(match[1].replace(/'\\''/g, "'"));
  }
  return args;
}

function createVirtualSandbox(options: {
  workDir: string;
  files: Record<string, string>;
  symlinks?: Record<string, string>;
}) {
  const { workDir, files, symlinks = {} } = options;

  function resolvePath(target: string): string | null {
    const start = posix.isAbsolute(target)
      ? posix.normalize(target)
      : posix.join(workDir, target);
    const segments = start.split('/').filter(Boolean);
    let current = '/';
    const seen = new Set<string>();
    while (segments.length > 0) {
      const next = segments.shift()!;
      current = current === '/' ? `/${next}` : `${current}/${next}`;
      if (Object.hasOwn(symlinks, current)) {
        if (seen.has(current)) return null;
        seen.add(current);
        const linkTarget = symlinks[current];
        const expanded = posix.isAbsolute(linkTarget)
          ? posix.normalize(linkTarget)
          : posix.join(posix.dirname(current), linkTarget);
        segments.unshift(...expanded.split('/').filter(Boolean));
        current = '/';
      }
    }
    return Object.hasOwn(files, current) ? current : null;
  }

  const run = vi.fn(async ({ command }: { command: string }) => {
    const paths = parseArgs(command);
    const prefix = workDir === '/' ? '/' : `${workDir}/`;
    const lines: string[] = [];
    for (const rel of paths) {
      const resolved = resolvePath(rel);
      if (resolved == null) continue;
      if (resolved !== workDir && !resolved.startsWith(prefix)) continue;
      lines.push(`${encodeBase64(rel)}\t${encodeBase64(files[resolved])}`);
    }
    return {
      exitCode: 0,
      stdout: lines.length > 0 ? `${lines.join('\n')}\n` : '',
      stderr: '',
    };
  });

  const sandboxSession: SandboxSession = {
    description: 'virtual sandbox',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async () => null,
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile: async () => {},
    stat: async () => null,
    listDirectory: async () => null,
    deleteFile: async () => false,
    spawn: async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    }),
    run,
  };

  return { sandboxSession, run };
}

describe('readWorkDirInstructions', () => {
  test('reads existing relative instruction files in a single sandbox call and omits missing ones', async () => {
    const { sandboxSession, run } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/AGENTS.md': 'Follow repo rules.',
        '/workspace/project/docs/GUIDE.md': 'Guide content.',
      },
    });

    const result = await readWorkDirInstructions({
      sandboxSession,
      filePaths: ['AGENTS.md', 'MISSING.md', 'docs/GUIDE.md'],
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      'AGENTS.md': 'Follow repo rules.',
      'docs/GUIDE.md': 'Guide content.',
    });
  });

  test('follows symlinks inside workDir and skips symlinks escaping workDir', async () => {
    const { sandboxSession } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/docs/REAL_AGENTS.md': 'Inside workDir.',
        '/etc/secret.md': 'Outside workDir.',
      },
      symlinks: {
        '/workspace/project/AGENTS.md': 'docs/REAL_AGENTS.md',
        '/workspace/project/ESCAPE.md': '/etc/secret.md',
        '/workspace/project/BROKEN.md': 'docs/missing.md',
      },
    });

    const result = await readWorkDirInstructions({
      sandboxSession,
      filePaths: ['AGENTS.md', 'ESCAPE.md', 'BROKEN.md'],
    });

    expect(result).toEqual({
      'AGENTS.md': 'Inside workDir.',
    });
  });

  test('rejects absolute, escaping, empty, or backslash paths', async () => {
    const { sandboxSession } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {},
    });

    await expect(
      readWorkDirInstructions({
        sandboxSession,
        filePaths: ['/etc/passwd'],
      }),
    ).rejects.toThrow('must be relative to workDir');
    await expect(
      readWorkDirInstructions({
        sandboxSession,
        filePaths: ['../AGENTS.md'],
      }),
    ).rejects.toThrow('must stay inside workDir');
    await expect(
      readWorkDirInstructions({
        sandboxSession,
        filePaths: [''],
      }),
    ).rejects.toThrow('must not be empty');
    await expect(
      readWorkDirInstructions({
        sandboxSession,
        filePaths: ['dir\\AGENTS.md'],
      }),
    ).rejects.toThrow('POSIX path separators');
  });

  test('passes bounded maxOutputLength and embeds file/total byte limits in the script', async () => {
    const { sandboxSession, run } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: { '/workspace/project/AGENTS.md': 'hello' },
    });

    await readWorkDirInstructions({
      sandboxSession,
      filePaths: ['AGENTS.md'],
      maxFileBytes: 1024,
      maxTotalBytes: 4096,
    });

    expect(run).toHaveBeenCalledTimes(1);
    const call = run.mock.calls[0][0] as {
      command: string;
      maxOutputLength?: number;
    };
    expect(call.maxOutputLength).toBe(Math.ceil(4096 / 3) * 4 + 64 * 1024);
    expect(call.command).toContain('MAX_FILE_BYTES=1024');
    expect(call.command).toContain('MAX_TOTAL_BYTES=4096');
    expect(call.command).toContain('encode_b64_file_bounded');
  });

  test('skips truncated or malformed base64 lines without throwing', async () => {
    const { sandboxSession, run } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {},
    });
    run.mockResolvedValueOnce({
      exitCode: 0,
      stdout: `${encodeBase64('AGENTS.md')}\t${encodeBase64('ok')}\n${encodeBase64('BROKEN.md')}\t!!!not-base64!!!\n`,
      stderr: '',
    });

    expect(
      await readWorkDirInstructions({
        sandboxSession,
        filePaths: ['AGENTS.md', 'BROKEN.md'],
      }),
    ).toEqual({
      'AGENTS.md': 'ok',
    });
  });
});
