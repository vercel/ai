#!/usr/bin/env node

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

const HOST_FS_WRITE_APIS = new Set([
  'writeFile',
  'writeFileSync',
  'appendFile',
  'appendFileSync',
  'mkdir',
  'mkdirSync',
  'mkdtemp',
  'mkdtempSync',
  'open',
  'openSync',
  'createWriteStream',
  'rename',
  'renameSync',
  'rm',
  'rmSync',
  'unlink',
  'unlinkSync',
]);

const FS_IMPORT_RE =
  /import\s*\{([^}]*)\}\s*from\s*['"]node:fs(?:\/promises)?['"]/g;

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
      const content = await readTextFile(file);
      let hasHostWriteImport = false;
      for (const match of content.matchAll(FS_IMPORT_RE)) {
        const importedNames = (match[1] ?? '')
          .split(',')
          .map(part =>
            part
              .trim()
              .replace(/^type\s+/, '')
              .split(/\s+as\s+/)[0]
              ?.trim(),
          )
          .filter((name): name is string => Boolean(name));
        if (importedNames.some(name => HOST_FS_WRITE_APIS.has(name))) {
          hasHostWriteImport = true;
          break;
        }
      }
      if (hasHostWriteImport) {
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
