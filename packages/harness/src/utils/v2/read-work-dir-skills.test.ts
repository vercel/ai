import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import { readWorkDirSkills } from './read-work-dir-skills';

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
        segments.unshift(...expanded.split('/').filter(Boolean));
        current = '/';
      }
    }
    if (Object.hasOwn(files, current) || allDirs.has(current)) {
      return current;
    }
    return null;
  }

  function isConfined(canonicalPath: string): boolean {
    if (canonicalPath === workDir) return true;
    const prefix = workDir === '/' ? '/' : `${workDir}/`;
    return canonicalPath.startsWith(prefix);
  }

  function listChildNames(dir: string): string[] {
    const prefix = dir === '/' ? '/' : `${dir}/`;
    const names = new Set<string>();
    for (const candidate of [...Object.keys(files), ...Object.keys(symlinks)]) {
      if (candidate.startsWith(prefix)) {
        const rest = candidate.slice(prefix.length);
        const name = rest.split('/')[0];
        if (name && !name.startsWith('.')) {
          names.add(name);
        }
      }
    }
    return [...names].sort();
  }

  const run = vi.fn(async ({ command }: { command: string }) => {
    const [includeRefsFlag, ...dirs] = parseArgs(command);
    const includeRefs = includeRefsFlag === '1';
    const lines: string[] = [];

    function walkRefs(
      currentDir: string,
      relPrefix: string,
      skillBaseDir: string,
      folder: string,
      visited: Set<string>,
    ) {
      for (const name of listChildNames(currentDir)) {
        if (name === 'node_modules') continue;
        if (relPrefix === '' && name === 'SKILL.md') continue;
        const relItem = relPrefix ? `${relPrefix}/${name}` : name;
        const resolved = resolvePath(posix.join(currentDir, name));
        if (resolved == null || !isConfined(resolved)) continue;
        if (allDirs.has(resolved)) {
          if (visited.has(resolved)) continue;
          visited.add(resolved);
          walkRefs(resolved, relItem, skillBaseDir, folder, visited);
        } else if (Object.hasOwn(files, resolved)) {
          lines.push(
            `F\t${encodeBase64(skillBaseDir)}\t${encodeBase64(folder)}\t${encodeBase64(relItem)}\t${encodeBase64(files[resolved])}`,
          );
        }
      }
    }

    for (const dir of dirs) {
      const resolvedDir = resolvePath(dir);
      if (
        resolvedDir == null ||
        !isConfined(resolvedDir) ||
        !allDirs.has(resolvedDir)
      ) {
        continue;
      }
      for (const folder of listChildNames(resolvedDir)) {
        if (folder === 'node_modules') continue;
        const resolvedSkillDir = resolvePath(posix.join(resolvedDir, folder));
        if (
          resolvedSkillDir == null ||
          !isConfined(resolvedSkillDir) ||
          !allDirs.has(resolvedSkillDir)
        ) {
          continue;
        }
        const resolvedSkillMd = resolvePath(
          posix.join(resolvedSkillDir, 'SKILL.md'),
        );
        if (
          resolvedSkillMd == null ||
          !isConfined(resolvedSkillMd) ||
          !Object.hasOwn(files, resolvedSkillMd)
        ) {
          continue;
        }
        lines.push(
          `S\t${encodeBase64(dir)}\t${encodeBase64(folder)}\t${encodeBase64(files[resolvedSkillMd])}`,
        );
        if (includeRefs) {
          walkRefs(
            resolvedSkillDir,
            '',
            dir,
            folder,
            new Set([resolvedSkillDir]),
          );
        }
      }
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

describe('readWorkDirSkills', () => {
  test('omits reference files by default and reads them when includeReferenceFiles is true in a single sandbox call', async () => {
    const { sandboxSession, run } = createVirtualSandbox({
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

    const withoutRefs = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills/'],
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(withoutRefs).toEqual({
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
        },
      ],
    });

    const withRefs = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills/'],
      includeReferenceFiles: true,
    });
    expect(run).toHaveBeenCalledTimes(2);
    expect(withRefs).toEqual({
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
    const { sandboxSession } = createVirtualSandbox({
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
      includeReferenceFiles: true,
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

  test('deduplicates skills by name across directories with earlier directory winning', async () => {
    const { sandboxSession } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/.agents/skills/shared/SKILL.md': [
          '---',
          'name: shared',
          'description: From .agents/skills.',
          '---',
          '',
          'Agents body.',
        ].join('\n'),
        '/workspace/project/.agents/skills/agents-only/SKILL.md': [
          '---',
          'name: agents-only',
          'description: Only in .agents/skills.',
          '---',
          '',
          'Agents only body.',
        ].join('\n'),
        '/workspace/project/.agents/skills/fallback/SKILL.md': [
          '---',
          'name: fallback',
          '---',
          '',
          'Missing description so invalid.',
        ].join('\n'),
        '/workspace/project/.opencode/skills/shared/SKILL.md': [
          '---',
          'name: shared',
          'description: From .opencode/skills.',
          '---',
          '',
          'OpenCode body.',
        ].join('\n'),
        '/workspace/project/.opencode/skills/opencode-only/SKILL.md': [
          '---',
          'name: opencode-only',
          'description: Only in .opencode/skills.',
          '---',
          '',
          'OpenCode only body.',
        ].join('\n'),
        '/workspace/project/.opencode/skills/fallback/SKILL.md': [
          '---',
          'name: fallback',
          'description: Valid in later directory.',
          '---',
          '',
          'Fallback body.',
        ].join('\n'),
      },
    });

    const agentsFirst = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills', '.opencode/skills'],
    });
    expect(agentsFirst).toEqual({
      '.agents/skills': [
        {
          name: 'agents-only',
          description: 'Only in .agents/skills.',
          content: 'Agents only body.',
        },
        {
          name: 'shared',
          description: 'From .agents/skills.',
          content: 'Agents body.',
        },
      ],
      '.opencode/skills': [
        {
          name: 'fallback',
          description: 'Valid in later directory.',
          content: 'Fallback body.',
        },
        {
          name: 'opencode-only',
          description: 'Only in .opencode/skills.',
          content: 'OpenCode only body.',
        },
      ],
    });

    const openCodeFirst = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.opencode/skills', '.agents/skills'],
    });
    expect(openCodeFirst).toEqual({
      '.opencode/skills': [
        {
          name: 'fallback',
          description: 'Valid in later directory.',
          content: 'Fallback body.',
        },
        {
          name: 'opencode-only',
          description: 'Only in .opencode/skills.',
          content: 'OpenCode only body.',
        },
        {
          name: 'shared',
          description: 'From .opencode/skills.',
          content: 'OpenCode body.',
        },
      ],
      '.agents/skills': [
        {
          name: 'agents-only',
          description: 'Only in .agents/skills.',
          content: 'Agents only body.',
        },
      ],
    });
  });

  test('rejects absolute or escaping directory paths', async () => {
    const { sandboxSession } = createVirtualSandbox({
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

  test('passes bounded maxOutputLength and embeds file, total, count, and depth limits in the script', async () => {
    const { sandboxSession, run } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {},
    });

    await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills'],
      includeReferenceFiles: true,
      maxFileBytes: 2048,
      maxTotalBytes: 8192,
      maxFiles: 25,
      maxDepth: 3,
    });

    expect(run).toHaveBeenCalledTimes(1);
    const call = run.mock.calls[0][0] as {
      command: string;
      maxOutputLength?: number;
    };
    expect(call.maxOutputLength).toBe(Math.ceil(8192 / 3) * 4 + 128 * 1024);
    expect(call.command).toContain('MAX_FILE_BYTES=2048');
    expect(call.command).toContain('MAX_TOTAL_BYTES=8192');
    expect(call.command).toContain('MAX_FILES=25');
    expect(call.command).toContain('MAX_DEPTH=3');
    expect(call.command).toContain('encode_b64_file_bounded');
  });

  test('deduplicates case-variant skill names across directories with earlier directory winning', async () => {
    const { sandboxSession } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/.agents/skills/deploy/SKILL.md': [
          '---',
          'name: deploy',
          'description: From .agents/skills.',
          '---',
          '',
          'Agents deploy.',
        ].join('\n'),
        '/workspace/project/.claude/skills/DEPLOY/SKILL.md': [
          '---',
          'name: DEPLOY',
          'description: From .claude/skills.',
          '---',
          '',
          'Claude deploy.',
        ].join('\n'),
      },
    });

    const skills = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills', '.claude/skills'],
    });

    expect(skills).toEqual({
      '.agents/skills': [
        {
          name: 'deploy',
          description: 'From .agents/skills.',
          content: 'Agents deploy.',
        },
      ],
    });
  });

  test('matches NFD skill directory names against NFC frontmatter names while rejecting case mismatches', async () => {
    const { sandboxSession } = createVirtualSandbox({
      workDir: '/workspace/project',
      files: {
        '/workspace/project/.agents/skills/cafe\u0301/SKILL.md': [
          '---',
          'name: caf\u00e9',
          'description: NFC frontmatter in NFD directory.',
          '---',
          '',
          'Serve coffee.',
        ].join('\n'),
        '/workspace/project/.agents/skills/Deploy/SKILL.md': [
          '---',
          'name: deploy',
          'description: Case mismatch should still be skipped.',
          '---',
          '',
          'Skipped.',
        ].join('\n'),
        '/workspace/project/.agents/skills/blank-name/SKILL.md': [
          '---',
          'name: ""',
          'description: Blank name falls back to folder name.',
          '---',
          '',
          'Blank name body.',
        ].join('\n'),
      },
    });

    const skills = await readWorkDirSkills({
      sandboxSession,
      directoryPaths: ['.agents/skills'],
    });

    expect(skills).toEqual({
      '.agents/skills': [
        {
          name: 'blank-name',
          description: 'Blank name falls back to folder name.',
          content: 'Blank name body.',
        },
        {
          name: 'cafe\u0301',
          description: 'NFC frontmatter in NFD directory.',
          content: 'Serve coffee.',
        },
      ],
    });
  });
});
