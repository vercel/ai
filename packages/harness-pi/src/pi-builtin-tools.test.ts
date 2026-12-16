import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  PI_BUILTIN_TOOLS,
  PI_BUILTIN_TOOL_DEFINITIONS,
  createPiBuiltinToolExecutors,
  type PiBuiltinToolInput,
  type PiBuiltinToolName,
} from './pi-builtin-tools';
import { statSandboxPath } from './pi-sandbox-operations';
import { createTestSandbox } from './test-helpers';

async function setup() {
  const {
    sandbox: session,
    workspace,
    defaultWorkingDirectory,
  } = await createTestSandbox();
  const workDir = `${defaultWorkingDirectory}/project`;
  await workspace.writeFiles({
    files: [{ path: `${workDir}/notes.txt`, content: 'alpha\nbeta\n' }],
  });
  const executors = createPiBuiltinToolExecutors({
    sandbox: { session, workDir, home: defaultWorkingDirectory },
  });
  const run = <NAME extends PiBuiltinToolName>({
    toolName,
    input,
  }: {
    toolName: NAME;
    input: PiBuiltinToolInput<NAME>;
  }) =>
    executors[toolName].execute('call-1', input, new AbortController().signal);
  return { session, workspace, defaultWorkingDirectory, workDir, run };
}

function text(result: { content: Array<{ type: string; text?: string }> }) {
  return result.content.map(part => part.text).join('');
}

describe('PI_BUILTIN_TOOLS', () => {
  test('declares Pi built-in tools with their replay policies and canonical tools', () => {
    expect(PI_BUILTIN_TOOLS.read.type).toBe('harness-builtin');
    expect(PI_BUILTIN_TOOLS.read.replay).toBe('safe');
    expect(PI_BUILTIN_TOOLS.write.replay).toBe('never');
    expect(PI_BUILTIN_TOOLS.edit.replay).toBe('never');
    expect(PI_BUILTIN_TOOLS.bash.replay).toBe('never');
    expect(PI_BUILTIN_TOOLS.grep.replay).toBe('safe');
    expect(PI_BUILTIN_TOOLS.find.replay).toBe('safe');
    expect(PI_BUILTIN_TOOLS.ls.replay).toBe('safe');
    expect(PI_BUILTIN_TOOLS.read.description).toBe(
      PI_BUILTIN_TOOL_DEFINITIONS.read.description,
    );
    expect(PI_BUILTIN_TOOLS.read.canonicalTool?.kind).toBe('readFile');
    expect(PI_BUILTIN_TOOLS.write.canonicalTool?.kind).toBe('writeFile');
    expect(PI_BUILTIN_TOOLS.edit.canonicalTool?.kind).toBe('editFile');
    expect(PI_BUILTIN_TOOLS.bash.canonicalTool?.kind).toBe('shell');
    expect(PI_BUILTIN_TOOLS.grep.canonicalTool?.kind).toBe('grep');
    expect(PI_BUILTIN_TOOLS.find.canonicalTool?.kind).toBe('glob');
    expect(PI_BUILTIN_TOOLS.ls.canonicalTool?.kind).toBe('listDirectory');
    expect(
      PI_BUILTIN_TOOLS.ls.canonicalTool?.kind === 'listDirectory'
        ? PI_BUILTIN_TOOLS.ls.canonicalTool.getDirPath({})
        : null,
    ).toBe('');
    expect(
      PI_BUILTIN_TOOLS.ls.canonicalTool?.kind === 'listDirectory'
        ? PI_BUILTIN_TOOLS.ls.canonicalTool.getDirPath({ path: 'src' })
        : null,
    ).toBe('src');
  });
});

describe('createPiBuiltinToolExecutors', () => {
  test('reads a file', async () => {
    const { run } = await setup();

    expect(
      text(await run({ toolName: 'read', input: { path: 'notes.txt' } })),
    ).toContain('alpha');
  });

  test('writes and edits a file', async () => {
    const { workspace, workDir, run } = await setup();

    await run({
      toolName: 'write',
      input: { path: 'dir/new.txt', content: 'one two' },
    });
    await run({
      toolName: 'edit',
      input: {
        path: 'dir/new.txt',
        edits: [{ oldText: 'two', newText: 'three' }],
      },
    });

    expect(
      await workspace.readTextFile({ path: `${workDir}/dir/new.txt` }),
    ).toBe('one three');
  });

  test('finds and lists files', async () => {
    const { run } = await setup();
    await run({
      toolName: 'write',
      input: { path: 'src/main.ts', content: '' },
    });

    expect(
      text(await run({ toolName: 'find', input: { pattern: '*.ts' } })),
    ).toBe('src/main.ts');
    expect(text(await run({ toolName: 'ls', input: {} }))).toBe(
      'notes.txt\nsrc/',
    );
  });

  test('resolves a leading tilde against the sandbox home directory', async () => {
    const { workspace, defaultWorkingDirectory, run } = await setup();
    await workspace.writeFiles({
      files: [
        {
          path: `${defaultWorkingDirectory}/home.txt`,
          content: 'at home',
        },
      ],
    });

    expect(
      text(await run({ toolName: 'read', input: { path: '~/home.txt' } })),
    ).toContain('at home');
  });

  test('runs grep and bash in the sandbox', async () => {
    const { run } = await setup();

    expect(
      text(await run({ toolName: 'grep', input: { pattern: 'beta' } })),
    ).toBe('notes.txt:2: beta');
    expect(
      text(await run({ toolName: 'bash', input: { command: 'pwd' } })),
    ).toContain('/project');
  });

  test('does not perform secondary @/file:// stripping or host homedir expansion in Pi tools', async () => {
    const { workspace, defaultWorkingDirectory, workDir, run } = await setup();
    const hostHome = homedir();
    await workspace.writeFiles({
      files: [
        { path: '/etc/passwd', content: 'root:x:0:0' },
        {
          path: `${defaultWorkingDirectory}/secret`,
          content: 'sandbox-home-secret',
        },
        ...(hostHome !== defaultWorkingDirectory
          ? [{ path: `${hostHome}/secret`, content: 'host-home-secret' }]
          : []),
      ],
    });

    for (const bypassPath of [
      '@/etc/passwd',
      '@@/etc/passwd',
      '@file:///etc/passwd',
      '@@file:///etc/passwd',
      'file:///etc/passwd',
      '@~/secret',
      '@@~/secret',
    ]) {
      await expect(
        run({ toolName: 'read', input: { path: bypassPath } }),
      ).rejects.toThrow();
    }

    await run({
      toolName: 'write',
      input: { path: '@/etc/outside-write', content: 'written' },
    });
    expect(
      await statSandboxPath({ workspace, path: '/etc/outside-write' }),
    ).toBeNull();
    expect(
      await workspace.readTextFile({ path: `${workDir}/@/etc/outside-write` }),
    ).toBe('written');

    await run({
      toolName: 'edit',
      input: {
        path: '@/etc/outside-write',
        edits: [{ oldText: 'written', newText: 'edited' }],
      },
    });
    expect(
      await statSandboxPath({ workspace, path: '/etc/outside-write' }),
    ).toBeNull();
    expect(
      await workspace.readTextFile({ path: `${workDir}/@/etc/outside-write` }),
    ).toBe('edited');

    expect(text(await run({ toolName: 'ls', input: { path: '@/etc' } }))).toBe(
      'outside-write',
    );
    expect(
      text(
        await run({
          toolName: 'find',
          input: { pattern: '*', path: '@/etc' },
        }),
      ),
    ).toBe('outside-write');
  });

  test('read tool does not probe host filesystem or rewrite sandbox paths to host variants', async () => {
    const hostDir = await mkdtemp(join(tmpdir(), 'pi-builtin-read-probe-'));
    try {
      await writeFile(join(hostDir, 'Capture d\u2019ecran.txt'), 'host-file');
      const {
        sandbox: session,
        workspace,
        defaultWorkingDirectory,
      } = await createTestSandbox();
      await workspace.writeFiles({
        files: [
          {
            path: `${hostDir}/Capture d\u2019ecran.txt`,
            content: 'sandbox-curly-variant',
          },
        ],
      });
      const executors = createPiBuiltinToolExecutors({
        sandbox: {
          session,
          workDir: hostDir,
          home: defaultWorkingDirectory,
        },
      });

      await expect(
        executors.read.execute(
          'call-1',
          { path: "Capture d'ecran.txt" },
          new AbortController().signal,
        ),
      ).rejects.toThrow('ENOENT');
    } finally {
      await rm(hostDir, { recursive: true, force: true });
    }
  });
});
