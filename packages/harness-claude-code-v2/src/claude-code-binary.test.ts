import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import {
  CLAUDE_CODE_BINARY_VERSION,
  getClaudeCodeBootstrap,
  getClaudeCodeExecutablePath,
} from './claude-code-binary';

describe('getClaudeCodeBootstrap', () => {
  test('installs the Claude Code release that the Claude Agent SDK bundles', async () => {
    const sdkPackage: { claudeCodeVersion?: string } = JSON.parse(
      await readFile(
        new URL(
          './package.json',
          import.meta.resolve('@anthropic-ai/claude-agent-sdk'),
        ),
        'utf8',
      ),
    );

    expect(CLAUDE_CODE_BINARY_VERSION).toBe(sdkPackage.claudeCodeVersion);
  });

  test('installs the official npm package and checks that the binary runs', () => {
    expect(getClaudeCodeBootstrap()).toMatchInlineSnapshot(`
      {
        "bootstrapDir": ".harness-bootstrap/claude-code-v2",
        "commands": [
          {
            "command": "npm install --no-audit --no-fund",
          },
          {
            "command": "./node_modules/.bin/claude --version",
          },
        ],
        "files": [
          {
            "content": "{"private":true,"dependencies":{"@anthropic-ai/claude-code":"2.1.319"}}
      ",
            "path": ".harness-bootstrap/claude-code-v2/package.json",
          },
        ],
        "harnessId": "claude-code",
      }
    `);
  });
});

describe('getClaudeCodeExecutablePath', () => {
  test('points at the binary of the installed npm package', () => {
    expect(
      getClaudeCodeExecutablePath({ sandboxHomeDir: '/home/user' }),
    ).toMatchInlineSnapshot(
      `"/home/user/.ai-sdk-harness/.harness-bootstrap/claude-code-v2/node_modules/.bin/claude"`,
    );
  });
});
