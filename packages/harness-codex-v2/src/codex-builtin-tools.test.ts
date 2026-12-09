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
      canonicalTool.getCommand({
        command: "/bin/zsh -lc 'rm -rf build'",
        cwd: '/work',
      }),
    ).toMatchInlineSnapshot(`"rm -rf build"`);
  });
});
