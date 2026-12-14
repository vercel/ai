import { describe, expect, test } from 'vitest';
import { CODEX_BUILTIN_TOOLS, getShellScript } from './codex-builtin-tools';

describe('getShellScript', () => {
  test('returns the script of commands that Codex wrapped in a shell', () => {
    expect(
      [
        '/bin/bash -lc pwd',
        "/bin/zsh -lc 'cat .env'",
        `/bin/zsh -lc "bash -lc 'cat; sleep 5'"`,
        `/bin/bash -c 'echo '"'"'hi'"'"''`,
        String.raw`/usr/bin/sh -lc "echo \"\$HOME\" \\ done"`,
      ].map(getShellScript),
    ).toMatchInlineSnapshot(`
      [
        "pwd",
        "cat .env",
        "bash -lc 'cat; sleep 5'",
        "echo 'hi'",
        "echo "$HOME" \\ done",
      ]
    `);
  });

  test('keeps command lines that are not a standard shell wrapper', () => {
    const commands = [
      '/tmp/evil/bash -lc pwd',
      'bash -lc pwd',
      '/bin/bash -lc pwd; rm -rf /',
      "/bin/bash -lc 'pwd' extra",
      "/bin/bash -lc 'pwd",
      '/bin/bash -lc "echo $HOME"',
      '/bin/bash -x pwd',
    ];

    expect(commands.map(getShellScript)).toEqual(commands);
  });

  test('gives approval rules the script of a shell command', () => {
    const { canonicalTool } = CODEX_BUILTIN_TOOLS.shell;

    expect(
      canonicalTool?.kind === 'shell' &&
        canonicalTool.getCommand({
          command: "/bin/zsh -lc 'rm -rf build'",
          cwd: '/work',
        }),
    ).toMatchInlineSnapshot(`"rm -rf build"`);
  });
});

describe('apply_patch', () => {
  test('gives file rules the source and destination of a moved file', () => {
    const { canonicalTool } = CODEX_BUILTIN_TOOLS.apply_patch;

    expect(
      canonicalTool?.kind === 'patchFiles' &&
        canonicalTool.getFilePaths({
          changes: [
            { path: '/work/notes.md', kind: { type: 'add' } },
            {
              path: '/work/a.txt',
              kind: { type: 'update', move_path: '/work/.env' },
            },
            { path: '/work/b.txt', kind: { type: 'update', move_path: null } },
          ],
        }),
    ).toMatchInlineSnapshot(`
      [
        "/work/notes.md",
        "/work/a.txt",
        "/work/.env",
        "/work/b.txt",
      ]
    `);
  });
});
