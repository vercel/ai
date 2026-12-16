import { describe, expect, it } from 'vitest';
import type { Experimental_SandboxRunResult } from '@ai-sdk/provider-utils';
import { createMockWorkspace } from '../test/mock-sandbox';
import {
  MAX_DIAGNOSTIC_OUTPUT_LENGTH,
  MAX_EXISTENCE_CHECK_OUTPUT_LENGTH,
} from './sandbox-output-limits';
import { writeSkills } from './write-skills';

function makeSandbox({
  onRun,
}: {
  onRun?: (command: string) => Experimental_SandboxRunResult | undefined;
} = {}) {
  const files = new Map<string, string>();
  const directories = new Set<string>();
  const runs: string[] = [];
  const writes: Array<{ path: string; content: string }> = [];

  const sandbox = createMockWorkspace({
    run: async ({ command }) => {
      runs.push(command);
      const override = onRun?.(command);
      if (override != null) return override;
      if (command.startsWith('test ! -e ')) {
        const [target] = quotedValues(command);
        const exists =
          directories.has(target) ||
          Array.from(files).some(([filePath]) =>
            filePath.startsWith(`${target}/`),
          );
        return { exitCode: exists ? 1 : 0, stdout: '', stderr: '' };
      }
      if (command.startsWith('mv -f ')) {
        const [source, target] = quotedValues(command);
        files.set(target, files.get(source)!);
        files.delete(source);
      }
      if (command.startsWith('rm -rf -- ')) {
        for (const target of quotedValues(command)) {
          directories.delete(target);
          for (const filePath of files.keys()) {
            if (filePath === target || filePath.startsWith(`${target}/`)) {
              files.delete(filePath);
            }
          }
        }
      }
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    overrides: {
      readTextFile: async ({ path }) => files.get(path) ?? null,
      writeFiles: async ({ files: entries }) => {
        for (const entry of entries) {
          let content: string;
          if (typeof entry.content === 'string') {
            content = entry.content;
          } else if (entry.content instanceof Uint8Array) {
            content = new TextDecoder().decode(entry.content);
          } else {
            throw new Error('Unexpected stream content in test mock.');
          }
          writes.push({ path: entry.path, content });
          files.set(entry.path, content);
          const skillDirectory = entry.path.match(
            /^(.+\/skills\/[^/]+)\//,
          )?.[1];
          if (skillDirectory != null) directories.add(skillDirectory);
        }
      },
    },
  });

  return { sandbox, files, directories, runs, writes };
}

function quotedValues(command: string): string[] {
  return Array.from(command.matchAll(/'([^']*)'/g), match => match[1]);
}

const demoSkill = {
  name: 'demo',
  description: 'Demo skill.',
  content: 'Use reference.md.',
  files: [{ path: 'reference.md', content: '# Reference' }],
};

describe('writeSkills', () => {
  it('writes skills and a completed ownership manifest', async () => {
    const state = makeSandbox();
    const result = await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [demoSkill],
    });

    expect(result).toEqual({
      changed: true,
      written: ['demo'],
      removed: [],
      unchanged: [],
    });
    expect(state.files.get('/home/user/.agents/skills/demo/SKILL.md')).toBe(
      '---\nname: demo\ndescription: Demo skill.\n---\n\nUse reference.md.',
    );
    expect(state.files.get('/home/user/.agents/skills/demo/reference.md')).toBe(
      '# Reference',
    );
    expect(
      JSON.parse(
        state.files.get(
          '/home/user/.agents/skills/.ai-sdk-harness-skills.json',
        )!,
      ),
    ).toMatchInlineSnapshot(`
      {
        "skills": [
          {
            "hash": "c14ffcc71e9d9c39fb21765d4ac61acd2fc428e973a224e6f20d76f23aa3954b",
            "name": "demo",
          },
        ],
        "state": "complete",
        "version": 1,
      }
    `);
  });

  it('bounds the output of its bookkeeping commands', async () => {
    const oversizedProbeOutput = 'p'.repeat(
      MAX_EXISTENCE_CHECK_OUTPUT_LENGTH * 4,
    );
    const oversizedStderr = 'e'.repeat(MAX_DIAGNOSTIC_OUTPUT_LENGTH * 4);
    const state = makeSandbox({
      onRun: command => {
        if (command.startsWith('test ! -e ')) {
          return {
            exitCode: 0,
            stdout: oversizedProbeOutput,
            stderr: oversizedProbeOutput,
          };
        }
        if (command.startsWith('mkdir -p ')) {
          return { exitCode: 1, stdout: '', stderr: oversizedStderr };
        }
      },
    });

    let caught: unknown;
    try {
      await writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [demoSkill],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(Error);
    const message = (caught as Error).message;
    expect(message).toContain(
      'Failed to create skills directory: /home/user/.agents/skills (exit 1): ',
    );
    expect(message).toContain('e'.repeat(MAX_DIAGNOSTIC_OUTPUT_LENGTH));
    expect(message).not.toContain('e'.repeat(MAX_DIAGNOSTIC_OUTPUT_LENGTH + 1));
  });

  it('does not write or delete anything when all skill hashes match', async () => {
    const state = makeSandbox();
    await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [demoSkill],
    });
    const writeCount = state.writes.length;
    const runCount = state.runs.length;

    const result = await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [demoSkill],
    });

    expect(result).toEqual({
      changed: false,
      written: [],
      removed: [],
      unchanged: ['demo'],
    });
    expect(state.writes).toHaveLength(writeCount);
    expect(state.runs.slice(runCount)).toEqual([]);
  });

  it('replaces changed skills and removes only manifest-owned skills', async () => {
    const state = makeSandbox();
    state.directories.add('/home/user/.agents/skills/external');
    state.files.set('/home/user/.agents/skills/external/SKILL.md', 'external');
    await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [
        demoSkill,
        { name: 'old', description: 'Old.', content: 'Old.' },
      ],
    });

    const result = await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [{ ...demoSkill, content: 'Changed.' }],
    });

    expect(result).toEqual({
      changed: true,
      written: ['demo'],
      removed: ['old'],
      unchanged: [],
    });
    expect(
      state.files.get('/home/user/.agents/skills/demo/SKILL.md'),
    ).toContain('Changed.');
    expect(state.files.has('/home/user/.agents/skills/old/SKILL.md')).toBe(
      false,
    );
    expect(state.files.get('/home/user/.agents/skills/external/SKILL.md')).toBe(
      'external',
    );
  });

  it('sorts result and manifest entries by skill name', async () => {
    const state = makeSandbox();
    const result = await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [
        { name: 'zeta', description: 'Z.', content: 'Z.' },
        { name: 'alpha', description: 'A.', content: 'A.' },
      ],
    });

    expect(result.written).toEqual(['alpha', 'zeta']);
    const manifest = JSON.parse(
      state.files.get('/home/user/.agents/skills/.ai-sdk-harness-skills.json')!,
    );
    expect(
      manifest.skills.map((skill: { name: string }) => skill.name),
    ).toEqual(['alpha', 'zeta']);
  });

  it('rejects collisions with skill directories not owned by the manifest', async () => {
    const state = makeSandbox();
    state.directories.add('/home/user/.agents/skills/demo');

    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [demoSkill],
      }),
    ).rejects.toThrow('already exists and is not owned');
    expect(
      state.files.has('/home/user/.agents/skills/.ai-sdk-harness-skills.json'),
    ).toBe(false);
  });

  it('recovers a pending update by clearing every recorded directory', async () => {
    const state = makeSandbox();
    state.files.set(
      '/home/user/.agents/skills/.ai-sdk-harness-skills.json',
      JSON.stringify({
        version: 1,
        state: 'pending',
        skills: [
          { name: 'demo', hash: 'a'.repeat(64) },
          { name: 'old', hash: 'b'.repeat(64) },
        ],
      }),
    );
    state.files.set('/home/user/.agents/skills/demo/partial.txt', 'partial');
    state.files.set('/home/user/.agents/skills/old/SKILL.md', 'old');

    const result = await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      skills: [demoSkill],
    });

    expect(result).toEqual({
      changed: true,
      written: ['demo'],
      removed: ['old'],
      unchanged: [],
    });
    expect(state.files.has('/home/user/.agents/skills/demo/partial.txt')).toBe(
      false,
    );
    expect(state.files.has('/home/user/.agents/skills/old/SKILL.md')).toBe(
      false,
    );
    expect(state.files.has('/home/user/.agents/skills/demo/SKILL.md')).toBe(
      true,
    );
  });

  it('validates all skill paths before writing', async () => {
    const state = makeSandbox();
    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [
          {
            ...demoSkill,
            files: [{ path: '../reference.md', content: '# Reference' }],
          },
        ],
      }),
    ).rejects.toThrow('Invalid skill file path');
    expect(state.runs).toEqual([]);
    expect(state.writes).toEqual([]);
  });

  it('supports stricter skill-name patterns', async () => {
    await expect(
      writeSkills({
        sandbox: makeSandbox().sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skillNamePattern: /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/,
        invalidSkillNameMessage: ({ name }) =>
          `Invalid deepagents skill name '${name}': must be lowercase alphanumeric with hyphens, 1-64 chars.`,
        skills: [{ name: 'Demo', description: 'Demo.', content: 'Demo.' }],
      }),
    ).rejects.toThrow("Invalid deepagents skill name 'Demo'");
  });

  it('can strip leading slashes from attached file paths', async () => {
    const state = makeSandbox();
    await writeSkills({
      sandbox: state.sandbox,
      homePath: '/home/user',
      skillsDir: '.agents/skills',
      filePathMode: 'strip-leading-slashes',
      skills: [
        {
          name: 'demo',
          description: 'Demo.',
          content: 'Demo.',
          files: [{ path: '/reference.md', content: '# Reference' }],
        },
      ],
    });
    expect(state.files.get('/home/user/.agents/skills/demo/reference.md')).toBe(
      '# Reference',
    );
  });
  it('rejects non-absolute or empty homePath', async () => {
    const state = makeSandbox();
    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: 'relative/home',
        skillsDir: '.agents/skills',
        skills: [demoSkill],
      }),
    ).rejects.toThrow(
      'Invalid homePath "relative/home": expected an absolute POSIX path.',
    );

    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '   ',
        skillsDir: '.agents/skills',
        skills: [demoSkill],
      }),
    ).rejects.toThrow('Invalid homePath: expected a non-empty string.');
  });

  it.each([
    { skillsDir: '/skills', reason: 'absolute POSIX path' },
    { skillsDir: 'C:\\skills', reason: 'Windows absolute path' },
    { skillsDir: 'skills\\sub', reason: 'Windows separator' },
    { skillsDir: '../skills', reason: 'parent traversal' },
    { skillsDir: 'foo/../../bar', reason: 'nested traversal' },
    { skillsDir: '', reason: 'empty path' },
    { skillsDir: '   ', reason: 'whitespace path' },
    { skillsDir: '.', reason: 'dot path' },
    { skillsDir: './', reason: 'dot-slash path' },
  ])(
    'rejects invalid skillsDir $skillsDir ($reason)',
    async ({ skillsDir }) => {
      const state = makeSandbox();
      await expect(
        writeSkills({
          sandbox: state.sandbox,
          homePath: '/home/user',
          skillsDir,
          skills: [demoSkill],
        }),
      ).rejects.toThrow('expected a relative POSIX path without traversal');
    },
  );

  it('rejects case-variant duplicate skill names and colliding skill files', async () => {
    const state = makeSandbox();
    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [
          demoSkill,
          { name: 'middle', description: 'Middle', content: 'Middle' },
          { name: 'DEMO', description: 'Duplicate', content: 'Duplicate' },
        ],
      }),
    ).rejects.toThrow('Duplicate skill name');

    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [
          {
            ...demoSkill,
            files: [{ path: 'skill.md', content: 'overwrite' }],
          },
        ],
      }),
    ).rejects.toThrow('Invalid skill file path');

    await expect(
      writeSkills({
        sandbox: state.sandbox,
        homePath: '/home/user',
        skillsDir: '.agents/skills',
        skills: [
          {
            ...demoSkill,
            files: [
              { path: 'refs/a.md', content: 'one' },
              { path: 'refs/A.md', content: 'two' },
            ],
          },
        ],
      }),
    ).rejects.toThrow('Invalid skill file path');
  });
});
