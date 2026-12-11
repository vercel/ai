import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pluginPath = resolve(repoRoot, 'tools/oxlint-plugin-ai-sdk/index.mjs');
const oxlintBin = resolve(repoRoot, 'node_modules/.bin/oxlint');

function lintCode(code, relativePath = 'packages/example/src/sample.ts') {
  const dir = mkdtempSync(join(tmpdir(), 'oxlint-no-dup-is-record-'));
  try {
    const configPath = join(dir, '.oxlintrc.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        jsPlugins: [pluginPath],
        categories: {
          correctness: 'off',
          suspicious: 'off',
          pedantic: 'off',
          perf: 'off',
          style: 'off',
          restriction: 'off',
          nursery: 'off',
        },
        rules: {
          'ai-sdk/no-duplicate-is-record': 'error',
        },
      }),
    );

    const filePath = join(dir, relativePath);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, code);

    let stdout = '';
    try {
      stdout = execFileSync(
        oxlintBin,
        ['--disable-nested-config', '-c', configPath, '--format', 'json', filePath],
        { encoding: 'utf8' },
      );
    } catch (error) {
      stdout = error.stdout ?? '';
    }

    const parsed = JSON.parse(stdout);
    return (parsed.diagnostics ?? []).filter(
      diagnostic => diagnostic.code === 'ai-sdk(no-duplicate-is-record)',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('ai-sdk/no-duplicate-is-record', () => {
  it('flags functions named isRecord (declaration and arrow)', () => {
    const decl = lintCode(
      'function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object"; }',
    );
    assert.equal(decl.length, 1);
    assert.match(decl[0].message, /Prefer parsing payloads with Zod/);
    assert.match(decl[0].message, /@ai-sdk\/provider-utils/);

    const arrow = lintCode(
      'const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === "object";',
    );
    assert.equal(arrow.length, 1);
  });

  it('flags renamed equivalent record guards and ternary asRecord wrappers', () => {
    const cases = [
      'function isObject(v: unknown): v is Record<string, unknown> { return v != null && typeof v === "object"; }',
      'function isDict(v: unknown) { return typeof v === "object" && v !== null && !Array.isArray(v); }',
      'const isPlain = (v: unknown) => Boolean(v) && typeof v === "object" && !Array.isArray(v);',
      'function asRecord(v: unknown) { return v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined; }',
      'function toRecord(v: unknown) { if (v == null || typeof v !== "object" || Array.isArray(v)) return undefined; return v as Record<string, unknown>; }',
      'function guard(v: unknown) { if (v == null || typeof v !== "object" || Array.isArray(v)) return false; return true; }',
    ];

    for (const source of cases) {
      const diagnostics = lintCode(source);
      assert.equal(
        diagnostics.length,
        1,
        `expected 1 diagnostic for: ${source}`,
      );
    }
  });

  it('points harness bridge files to @ai-sdk/harness/bridge', () => {
    const diagnostics = lintCode(
      'function asRecord(v: unknown) { return v != null && typeof v === "object" && !Array.isArray(v) ? v : undefined; }',
      'packages/harness-acp/src/v1/bridge/sample.ts',
    );
    assert.equal(diagnostics.length, 1);
    assert.match(diagnostics[0].message, /Prefer parsing payloads with Zod/);
    assert.match(diagnostics[0].message, /@ai-sdk\/harness\/bridge/);
  });

  it('allows domain type guards that check additional properties or delegate to isRecord', () => {
    const allowed = [
      'function isToolPart(v: unknown) { return v != null && typeof v === "object" && !Array.isArray(v) && "type" in v; }',
      'function isPlainObject(v: object) { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; }',
      'function asRecord(v: unknown) { return isRecord(v) ? v : undefined; }',
      'function isNonEmptyObject(v: unknown) { return v != null && typeof v === "object" && Object.keys(v).length > 0; }',
    ];

    for (const source of allowed) {
      const diagnostics = lintCode(source);
      assert.equal(
        diagnostics.length,
        0,
        `expected 0 diagnostics for: ${source}`,
      );
    }
  });
});
