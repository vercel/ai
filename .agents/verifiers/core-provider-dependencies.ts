#!/usr/bin/env node

import { runVerifier } from '../../tools/verifiers/api.ts';
import { fileExists, readTextFile } from '../../tools/verifiers/utils.ts';

// Provider entry points follow the naming convention in konsistent-provider.
async function isProvider(name: string) {
  if (!name.startsWith('@ai-sdk/')) return false;

  const id = name.slice('@ai-sdk/'.length);
  // @ai-sdk/azure exports its provider from azure-openai-provider.ts.
  const entry = id === 'azure' ? 'azure-openai' : id;
  return fileExists(`packages/${id}/src/${entry}-provider.ts`);
}

await runVerifier(async ({ files, reportViolation }) => {
  for (const file of files) {
    const manifest = JSON.parse(await readTextFile(file));
    const dependencies = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    };

    if (manifest.name === 'ai') {
      for (const dependency of Object.keys(dependencies)) {
        if (
          dependency !== '@ai-sdk/gateway' &&
          (await isProvider(dependency))
        ) {
          reportViolation({ file, violationCode: 'CPD-1' });
        }
      }
    } else if (dependencies.ai != null && (await isProvider(manifest.name))) {
      reportViolation({ file, violationCode: 'CPD-1' });
    }
  }
});
