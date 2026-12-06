#!/usr/bin/env node

import { dirname } from 'node:path';
import { runVerifier } from '../../tools/verifiers/api.ts';
import { fileExists, readTextFile } from '../../tools/verifiers/utils.ts';

await runVerifier(async ({ files, reportViolation }) => {
  const workspaceDirectories = new Set(files.map(file => dirname(file)));

  for (const workspaceDirectory of workspaceDirectories) {
    const manifestFile = `${workspaceDirectory}/package.json`;

    if (
      !(await fileExists(`${workspaceDirectory}/tsconfig.json`)) ||
      !(await fileExists(manifestFile))
    ) {
      continue;
    }

    const manifest = JSON.parse(await readTextFile(manifestFile));
    const expectedScript = `cd ../.. && oxlint --type-aware ${workspaceDirectory}`;

    if (manifest.scripts?.['lint:types'] !== expectedScript) {
      reportViolation({ file: manifestFile, violationCode: 'TAL-1' });
    }
  }
});
