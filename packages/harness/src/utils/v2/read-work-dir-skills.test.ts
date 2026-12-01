import { posix } from 'node:path';
import type {
  Experimental_SandboxDirectoryEntry as SandboxDirectoryEntry,
  Experimental_SandboxSession as SandboxSession,
} from '@ai-sdk/provider-utils';
import { describe, expect, test } from 'vitest';
import { readWorkDirSkills } from './read-work-dir-skills';

const CANONICAL_FRAME = '__AI_SDK_CANONICAL_PATH_END__';

function createVirtualSandbox(options: {
  workDir: string;
  files: Record<string, string>;
  symlinks?: Record<string, string>;
}): SandboxSession {
  const { workDir, files, symlinks = {} } = options;

  const allDirs = new Set<string>([workDir]);
  for (const filePath of [...Object.keys(files), ...Object.keys(symlinks)]) {
    let dir = posix.dirname(filePath);
    while (dir !== '/' && !allDirs.has(dir)) {
      allDirs.add(dir);
      dir = posix.dirname(dir);
    }
  }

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
        const remaining = expanded.split('/').filter(Boolean);
        segments.unshift(...remaining);
        current = '/';
      }
    }
    if (Object.hasOwn(files, current) || allDirs.has(current)) {
      return current;
    }
    return null;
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
      if (allDirs.has(resolved)) {
        return { type: 'directory', size: 0 };
      }
      return null;
    },
    listDirectory: async ({ path }) => {
      const resolved = resolvePath(path);
      if (resolved == null || !allDirs.has(resolved)) return null;
      const prefix = resolved === '/' ? '/' : `${resolved}/`;
      const entries = new Map<string, SandboxDirectoryEntry>();
      for (const linkPath of Object.keys(symlinks)) {
        if (linkPath.startsWith(prefix)) {
          const rest = linkPath.slice(prefix.length);
          const name = rest.split('/')[0];
          if (rest === name) {
            entries.set(name, { name, type: 'symlink' });
          } else if (!entries.has(name)) {
            entries.set(name, { name, type: 'directory' });
          }
        }
      }
      for (const filePath of Object.keys(files)) {
        if (filePath.startsWith(prefix)) {
          const rest = filePath.slice(prefix.length);
          const name = rest.split('/')[0];
          if (rest === name) {
            if (!entries.has(name)) {
              entries.set(name, { name, type: 'file' });
            }
          } else if (!entries.has(name)) {
            entries.set(name, { name, type: 'directory' });
          }
        }
      }
      return [...entries.values()];
    },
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

describe('readWorkDirSkills', () => {
  test('reads direct-subdirectory skills and their reference files', async () => {
    const sandboxSession = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/.agents/skills/stock-lookup/SKILL.md': [
          '---',
          'name: stock-lookup',
          'description: Look up stock prices.',
          '---',
          '',
          'Read prices/GOOG.txt.',
        ].join('\n'),
        '/workspace/project/.agents/skills/stock-lookup/prices/GOOG.txt':
          '123.45 USD',
        '/workspace/project/.agents/skills/no-name/SKILL.md': [
          '---',
          'description: Uses folder name by default.',
          '---',
          '',
          'Body text.',
        ].join('\n'),
        '/workspace/project/.agents/skills/mismatched/SKILL.md': [
          '---',
          'name: different-name',
          'description: Should be skipped.',
          '---',
          '',
          'Skipped.',
        ].join('\n'),
        '/workspace/project/.agents/skills/missing-desc/SKILL.md': [
          '---',
          'name: missing-desc',
          '---',
          '',
          'Skipped.',
        ].join('\n'),
        '/workspace/project/.agents/skills/nested/sub/SKILL.md': [
          '---',
          'name: sub',
          'description: Too deep.',
          '---',
          '',
          'Skipped.',
        ].join('\n'),
      },
    });

    const result = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills/'],
    });

    expect(result).toEqual({
      '.agents/skills': [
        {
          name: 'no-name',
          description: 'Uses folder name by default.',
          content: 'Body text.',
        },
        {
          name: 'stock-lookup',
          description: 'Look up stock prices.',
          content: 'Read prices/GOOG.txt.',
          files: [{ path: 'prices/GOOG.txt', content: '123.45 USD' }],
        },
      ],
    });
  });

  test('follows symlinks inside workDir and skips symlinks escaping workDir', async () => {
    const sandboxSession = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/shared-skills/internal/SKILL.md': [
          '---',
          'name: linked-skill',
          'description: Linked inside workDir.',
          '---',
          '',
          'Hello.',
        ].join('\n'),
        '/workspace/project/shared-skills/internal/ref.txt': 'ok',
        '/outside/evil/SKILL.md': [
          '---',
          'name: evil',
          'description: Outside workDir.',
          '---',
          '',
          'Nope.',
        ].join('\n'),
        '/outside/secret.txt': 'secret',
      },
      symlinks: {
        '/workspace/project/.agents/skills/linked-skill':
          '../../shared-skills/internal',
        '/workspace/project/.agents/skills/evil': '/outside/evil',
        '/workspace/project/shared-skills/internal/escape.txt':
          '/outside/secret.txt',
      },
    });

    const result = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills'],
    });

    expect(result).toEqual({
      '.agents/skills': [
        {
          name: 'linked-skill',
          description: 'Linked inside workDir.',
          content: 'Hello.',
          files: [{ path: 'ref.txt', content: 'ok' }],
        },
      ],
    });
  });

  test('rejects absolute or escaping directory paths', async () => {
    const sandboxSession = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {},
    });

    await expect(
      readWorkDirSkills({
        sandboxSession,
        directoryPaths: ['/etc/skills'],
      }),
    ).rejects.toThrow('must be relative to workDir');
    await expect(
      readWorkDirSkills({
        sandboxSession,
        directoryPaths: ['../skills'],
      }),
    ).rejects.toThrow('must stay inside workDir');
  });
});
