#!/usr/bin/env node

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

function getAdapterDir(file: string): string | undefined {
  const match = file.match(/^(packages\/harness-[^/]+)\//);
  return match?.[1];
}

function isInSandboxAdapter(adapterDir: string): boolean {
  const harnessFiles = globSync('src/*-harness.ts', { cwd: adapterDir });
  return harnessFiles.some(rel => {
    if (rel.endsWith('.test.ts') || rel.endsWith('.test-d.ts')) return false;
    const content = readFileSync(join(adapterDir, rel), 'utf8');
    return /\bbootstrap\s*:/.test(content);
  });
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

await runVerifier(async ({ files, reportViolation }) => {
  const inSandboxCache = new Map<string, boolean>();

  for (const file of files) {
    if (
      file.endsWith('.test.ts') ||
      file.endsWith('.test-d.ts') ||
      file.endsWith('/test-helpers.ts')
    ) {
      continue;
    }

    const adapterDir = getAdapterDir(file);
    if (adapterDir == null) continue;

    let inSandbox = inSandboxCache.get(adapterDir);
    if (inSandbox === undefined) {
      inSandbox = isInSandboxAdapter(adapterDir);
      inSandboxCache.set(adapterDir, inSandbox);
    }

    // HRS-2: Host-process harnesses must NEVER call `unsafeEmit()`.
    if (!inSandbox) {
      const code = stripComments(await readTextFile(file));
      if (/\bunsafeEmit\s*\(/.test(code)) {
        reportViolation({ file, violationCode: 'HRS-2' });
      }
    }
  }
});
