import { describe, expect, test } from 'vitest';
import { getCodexBootstrap, getCodexExecutablePath } from './codex-binary';

describe('getCodexBootstrap', () => {
  test('installs the official npm package and checks that the binary runs', () => {
    expect(getCodexBootstrap()).toMatchInlineSnapshot(`
      {
        "bootstrapDir": ".harness-bootstrap/codex-v2",
        "commands": [
          {
            "command": "npm install --no-audit --no-fund",
          },
          {
            "command": "./node_modules/.bin/codex --version",
          },
        ],
        "files": [
          {
            "content": "{"private":true,"dependencies":{"@openai/codex":"0.172.0"}}
      ",
            "path": ".harness-bootstrap/codex-v2/package.json",
          },
        ],
        "harnessId": "codex",
      }
    `);
  });
});

describe('getCodexExecutablePath', () => {
  test('points at the binary of the installed npm package', () => {
    expect(
      getCodexExecutablePath({ sandboxHomeDir: '/home/user' }),
    ).toMatchInlineSnapshot(
      `"/home/user/.ai-sdk-harness/.harness-bootstrap/codex-v2/node_modules/.bin/codex"`,
    );
  });
});
