#!/usr/bin/env node

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

const FILE_OR_SHELL_TOOL_NAMES = new Set([
  'read',
  'readFile',
  'read_file',
  'Read',
  'write',
  'writeFile',
  'write_file',
  'Write',
  'edit',
  'editFile',
  'edit_file',
  'Edit',
  'delete',
  'deleteFile',
  'delete_file',
  'apply_patch',
  'bash',
  'Bash',
  'shell',
  'Shell',
]);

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

await runVerifier(async ({ files, reportViolation }) => {
  const checkedAdapterRouting = new Set<string>();

  for (const file of files) {
    if (isTestOrHelperFile(file)) continue;
    const adapterDir = getAdapterDir(file);
    if (adapterDir == null) continue;

    const content = await readTextFile(file);

    // HBT-1 & HBT-3: Drive implementations must route built-in tools through
    // `executeBuiltinTool` or `gateBuiltinTool` and handle `'denied'` and
    // `'suspended'` outcomes.
    if (/\/src\/[^/]+-drive\.ts$/.test(file)) {
      if (!checkedAdapterRouting.has(adapterDir)) {
        checkedAdapterRouting.add(adapterDir);
        const srcContents = globSync('src/**/*.ts', { cwd: adapterDir })
          .filter(rel => !isTestOrHelperFile(`${adapterDir}/${rel}`))
          .map(rel => readFileSync(join(adapterDir, rel), 'utf8'));

        const routesBuiltins = srcContents.some(src =>
          /\b(?:executeBuiltinTool|gateBuiltinTool)\s*\(/.test(src),
        );
        if (!routesBuiltins) {
          reportViolation({ file, violationCode: 'HBT-1' });
        }

        const handlesDenied = srcContents.some(src =>
          /['"]denied['"]/.test(src),
        );
        const handlesSuspended = srcContents.some(src =>
          /['"]suspended['"]/.test(src),
        );
        if (!handlesDenied || !handlesSuspended) {
          reportViolation({ file, violationCode: 'HBT-3' });
        }
      }
    }

    // HBT-2: File/shell built-in tool definitions must declare `canonicalTool`.
    if (
      /\/src\/[^/]+-builtin-tools\.ts$/.test(file) ||
      /\/src\/builtin-tools\/[^/]+-tool\.ts$/.test(file)
    ) {
      const mentionsFileOrShellTool = Array.from(FILE_OR_SHELL_TOOL_NAMES).some(
        name => new RegExp(`\\b${name}\\b`).test(content),
      );
      if (mentionsFileOrShellTool && !/\bcanonicalTool\b/.test(content)) {
        reportViolation({ file, violationCode: 'HBT-2' });
      }
    }
  }
});
