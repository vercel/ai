import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test } from 'vitest';
import { readWorkDirInstructions } from './read-work-dir-instructions';

const CANONICAL_FRAME = '__AI_SDK_CANONICAL_PATH_END__';

function createVirtualSandbox(options: {
  workDir: string;
  files: Record<string, string>;
  symlinks?: Record<string, string>;
}): SandboxSession {
  const { workDir, files, symlinks = {} } = options;

  function resolvePath(target: string): string | null {
    let current = posix.isAbsolute(target)
      ? posix.normalize(target)
      : posix.join(workDir, target);
    const seen = new Set<string>();
    while (Object.hasOwn(symlinks, current)) {
      if (seen.has(current)) return null;
      seen.add(current);
      const linkTarget = symlinks[current];
      current = posix.isAbsolute(linkTarget)
        ? posix.normalize(linkTarget)
        : posix.join(posix.dirname(current), linkTarget);
    }
    const exists =
      current === workDir ||
      Object.hasOwn(files, current) ||
      Object.keys(files).some(file => file.startsWith(`${current}/`));
    return exists ? current : null;
  }

  return {
    description: 'virtual sandbox',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async ({ path }) => {
      const resolved = resolvePath(path);
      return resolved != null && Object.hasOwn(files, resolved)
        ? files[resolved]
        : null;
    },
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile: async () => {},
    stat: async ({ path }) => {
      const resolved = resolvePath(path);
      if (resolved == null) return null;
      if (Object.hasOwn(files, resolved)) {
        return { type: 'file', size: files[resolved].length };
      }
      return { type: 'directory', size: 0 };
    },
    listDirectory: async () => null,
    deleteFile: async () => false,
    spawn: async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    }),
    run: async ({ command }) => {
      const match = / -- '([^']*)'$/.exec(command);
      const target = match?.[1] ?? '';
      const resolved = resolvePath(target);
      if (resolved == null) {
        return { exitCode: 2, stdout: '', stderr: 'not found' };
      }
      return {
        exitCode: 0,
        stdout: `${resolved}${CANONICAL_FRAME}`,
        stderr: '',
      };
    },
  };
}

describe('readWorkDirInstructions', () => {
  test('reads existing relative instruction files and omits missing ones', async () => {
    const sandboxSession = createVirtualSandbox({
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

    expect(result).toEqual({
      'AGENTS.md': 'Follow repo rules.',
      'docs/GUIDE.md': 'Guide content.',
    });
  });

  test('follows symlinks inside workDir and skips symlinks escaping workDir', async () => {
    const sandboxSession = createVirtualSandbox({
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
    const sandboxSession = createVirtualSandbox({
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
});
