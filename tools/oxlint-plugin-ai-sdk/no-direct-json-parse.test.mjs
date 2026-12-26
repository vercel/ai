import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function lintCode(code) {
  const dir = mkdtempSync(join(tmpdir(), 'no-direct-json-parse-'));
  try {
    writeFileSync(join(dir, 'code.ts'), code);
    writeFileSync(
      join(dir, '.oxlintrc.json'),
      JSON.stringify({
        jsPlugins: [join(root, 'tools/oxlint-plugin-ai-sdk/index.mjs')],
        categories: { correctness: 'off' },
        rules: { 'ai-sdk/no-direct-json-parse': 'error' },
      }),
    );
    let stdout;
    try {
      stdout = execFileSync(
        join(root, 'node_modules/.bin/oxlint'),
        ['-c', '.oxlintrc.json', '--format', 'json', 'code.ts'],
        { cwd: dir, encoding: 'utf8' },
      );
    } catch (error) {
      // oxlint exits with a non-zero code when it reports errors.
      stdout = error.stdout;
    }
    return JSON.parse(stdout).diagnostics;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('no-direct-json-parse', () => {
  it('reports direct JSON parsing', () => {
    for (const source of [
      'JSON.parse(text);',
      "JSON['parse'](text);",
      'text.then(JSON.parse);',
      'const data = await response.json();',
      'response.json().then(use);',
      'const data = await response.clone().json();',
    ]) {
      assert.equal(lintCode(source).length, 1, source);
    }
  });

  it('allows the helpers, schema builders, and response creation', () => {
    for (const source of [
      'await safeParseJSON({ text: await response.text() });',
      'JSON.stringify(value);',
      "import { z } from 'zod/v4'; z.json();",
      "import { Output } from 'ai'; Output.json();",
      'Response.json({ ok: true });',
    ]) {
      assert.equal(lintCode(source).length, 0, source);
    }
  });
});
