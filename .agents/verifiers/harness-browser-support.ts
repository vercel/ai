#!/usr/bin/env node

import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

const NON_BROWSER_NODE_MODULES = new Set([
  'node:fs',
  'node:fs/promises',
  'node:child_process',
  'node:os',
  'node:net',
  'node:http',
  'node:https',
  'node:tls',
  'node:dns',
  'node:worker_threads',
  'node:module',
  'node:readline',
  'node:tty',
  'node:v8',
  'node:vm',
  'node:cluster',
  'node:dgram',
  'node:inspector',
]);

const NODE_IMPORT_RE =
  /(?:from|import)\s*\(?\s*['"](node:[a-z0-9_/-]+)['"]\s*\)?/g;

function getAdapterDir(file: string): string | undefined {
  const match = file.match(/^(packages\/harness-[^/]+)\//);
  return match?.[1];
}

function isTestOrHelperFile(file: string): boolean {
  return (
    file.endsWith('.test.ts') ||
    file.endsWith('.test-d.ts') ||
    file.endsWith('/test-helpers.ts')
  );
}

function hasBrowserRuntimeCapability(adapterDir: string): boolean {
  const harnessFiles = globSync('src/*-harness.ts', { cwd: adapterDir });
  return harnessFiles.some(rel => {
    if (rel.endsWith('.test.ts') || rel.endsWith('.test-d.ts')) return false;
    const content = readFileSync(join(adapterDir, rel), 'utf8');
    return /\bbrowserRuntime\s*:\s*true\b/.test(content);
  });
}

function isInSandboxAdapter(adapterDir: string): boolean {
  const binaryFiles = globSync('src/*-binary.ts', { cwd: adapterDir }).filter(
    rel => !rel.endsWith('.test.ts') && !rel.endsWith('.test-d.ts'),
  );
  if (binaryFiles.length > 0) return true;

  const harnessFiles = globSync('src/*-harness.ts', { cwd: adapterDir });
  return harnessFiles.some(rel => {
    if (rel.endsWith('.test.ts') || rel.endsWith('.test-d.ts')) return false;
    const content = readFileSync(join(adapterDir, rel), 'utf8');
    return /\bbootstrap\s*:/.test(content);
  });
}

function getBrowserAliasedModules(adapterDir: string): Set<string> {
  const tsdownPath = join(adapterDir, 'tsdown.config.ts');
  const aliased = new Set<string>();
  if (!existsSync(tsdownPath)) return aliased;

  const content = readFileSync(tsdownPath, 'utf8');
  const aliasMatch = content.match(/\balias\s*:\s*\{([\s\S]*?)\}/);
  if (aliasMatch == null) return aliased;

  for (const entry of aliasMatch[1].matchAll(/['"]\.\/([^'"]+)['"]\s*:/g)) {
    const mod = entry[1];
    if (mod != null) {
      aliased.add(`${adapterDir}/src/${mod.replace(/\.ts$/, '')}.ts`);
    }
  }
  return aliased;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

await runVerifier(async ({ files, reportViolation }) => {
  const browserRuntimeCache = new Map<string, boolean>();
  const checkedAdapterMeta = new Set<string>();
  const aliasedModulesCache = new Map<string, Set<string>>();

  for (const file of files) {
    if (isTestOrHelperFile(file)) continue;
    const adapterDir = getAdapterDir(file);
    if (adapterDir == null) continue;

    let browserCapable = browserRuntimeCache.get(adapterDir);
    if (browserCapable === undefined) {
      browserCapable = hasBrowserRuntimeCapability(adapterDir);
      browserRuntimeCache.set(adapterDir, browserCapable);
    }
    if (!browserCapable) continue;

    // Adapter-level checks (HBS-1 and HBS-3) run once per matched adapter.
    if (!checkedAdapterMeta.has(adapterDir)) {
      checkedAdapterMeta.add(adapterDir);

      // HBS-1: In-sandbox harnesses cannot declare `browserRuntime: true`.
      if (isInSandboxAdapter(adapterDir)) {
        reportViolation({ file, violationCode: 'HBS-1' });
      }

      // HBS-3: Adapters shipping `src/*.browser.ts` shims must expose a
      // `"browser"` export condition in `package.json` and build it in `tsdown.config.ts`.
      const browserShims = globSync('src/**/*.browser.ts', { cwd: adapterDir });
      if (browserShims.length > 0) {
        const pkg = JSON.parse(
          readFileSync(join(adapterDir, 'package.json'), 'utf8'),
        ) as { exports?: { '.'?: { browser?: unknown } } };
        const hasBrowserExport =
          typeof pkg.exports?.['.']?.browser === 'string';
        const tsdownPath = join(adapterDir, 'tsdown.config.ts');
        const hasBrowserEntry =
          existsSync(tsdownPath) &&
          /\bindex\.browser\b/.test(readFileSync(tsdownPath, 'utf8'));
        if (!hasBrowserExport || !hasBrowserEntry) {
          reportViolation({ file, violationCode: 'HBS-3' });
        }
      }
    }

    if (!file.startsWith(`${adapterDir}/src/`)) continue;
    if (/\/src\/[^/]+-auth\.ts$/.test(file)) continue;

    let aliased = aliasedModulesCache.get(adapterDir);
    if (aliased == null) {
      aliased = getBrowserAliasedModules(adapterDir);
      aliasedModulesCache.set(adapterDir, aliased);
    }
    if (aliased.has(file)) continue;

    const code = stripComments(await readTextFile(file));

    // HBS-2: No non-browser `node:*` built-in imports in runtime code.
    let hasForbiddenNodeImport = false;
    for (const match of code.matchAll(NODE_IMPORT_RE)) {
      const specifier = match[1];
      if (specifier != null && NON_BROWSER_NODE_MODULES.has(specifier)) {
        hasForbiddenNodeImport = true;
        break;
      }
    }
    if (hasForbiddenNodeImport) {
      reportViolation({ file, violationCode: 'HBS-2' });
    }

    // HBS-4: Avoid Node-only `Buffer` global in browser runtime code.
    if (/\bBuffer\s*\./.test(code)) {
      reportViolation({ file, violationCode: 'HBS-4' });
    }
  }
});
