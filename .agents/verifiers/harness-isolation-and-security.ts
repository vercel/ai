#!/usr/bin/env node

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

const HOST_ACCESS_MODULES = new Set([
  'node:fs',
  'fs',
  'node:fs/promises',
  'fs/promises',
  'node:child_process',
  'child_process',
  'node:os',
  'os',
]);

const HOST_MODULE_IMPORT_RE =
  /(?:from|import|getBuiltinModule)\s*\(?\s*['"]((?:node:)?[a-z0-9_/-]+)['"]\s*\)?/g;

const HOST_KEYRING_HELPER_RE =
  /\b(?:readMacOSKeychainPassword|readLinuxSecretServicePassword|readWindowsCredentialManagerPassword)\b/;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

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

function isTestOrHelperFile(file: string): boolean {
  return (
    file.endsWith('.test.ts') ||
    file.endsWith('.test-d.ts') ||
    file.endsWith('/test-helpers.ts')
  );
}

await runVerifier(async ({ files, reportViolation }) => {
  const checkedInSandboxAdapters = new Set<string>();

  for (const file of files) {
    const adapterDir = getAdapterDir(file);
    if (adapterDir == null || isTestOrHelperFile(file)) continue;

    // HIS-2: Never store configuration or state on the host environment
    // (outside `src/*-auth.ts`, where opt-in OAuth token rotation is allowed).
    if (!/\/src\/[^/]+-auth\.ts$/.test(file)) {
      const code = stripComments(await readTextFile(file));
      let hasHostAccess = HOST_KEYRING_HELPER_RE.test(code);
      if (!hasHostAccess) {
        for (const match of code.matchAll(HOST_MODULE_IMPORT_RE)) {
          const specifier = match[1];
          if (specifier != null && HOST_ACCESS_MODULES.has(specifier)) {
            hasHostAccess = true;
            break;
          }
        }
      }
      if (hasHostAccess) {
        reportViolation({ file, violationCode: 'HIS-2' });
      }
    }

    // HIS-4: In-sandbox harnesses must inject real credentials via
    // `addRequestTransformations` rather than forwarding them into the sandbox.
    if (!checkedInSandboxAdapters.has(adapterDir)) {
      checkedInSandboxAdapters.add(adapterDir);
      if (isInSandboxAdapter(adapterDir)) {
        const srcFiles = globSync('src/**/*.ts', { cwd: adapterDir }).filter(
          rel => !isTestOrHelperFile(`${adapterDir}/${rel}`),
        );
        const usesRequestTransformations = srcFiles.some(rel => {
          const content = readFileSync(join(adapterDir, rel), 'utf8');
          return /\b(?:addRequestTransformations|createCredentialRequestTransformation)\b/.test(
            content,
          );
        });
        if (!usesRequestTransformations) {
          reportViolation({ file, violationCode: 'HIS-4' });
        }
      }
    }
  }
});
