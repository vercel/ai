#!/usr/bin/env node

import { runVerifier } from '../../tools/verifiers/api.ts';
import { readTextFile } from '../../tools/verifiers/utils.ts';

// Named import statements from 'zod/v4', for example
// `import { z, type ZodType } from 'zod/v4';`. The first group is set for
// `import type { ... }`, the second holds the import specifiers.
const ZOD_NAMED_IMPORT =
  /^import\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]zod\/v4['"]/gm;

await runVerifier(async ({ files, reportViolation }) => {
  for (const file of files) {
    if (importsZodNamespaceAtRuntime(await readTextFile(file))) {
      reportViolation({ file, violationCode: 'ZTS-1' });
    }
  }
});

function importsZodNamespaceAtRuntime(source: string): boolean {
  for (const [, typeOnly, specifiers] of source.matchAll(ZOD_NAMED_IMPORT)) {
    if (typeOnly != null) continue;

    for (const specifier of specifiers.split(',')) {
      // `type z` and `type z as zod` are type-only and do not match.
      const [imported] = specifier.trim().split(/\s+as\s+/);
      if (imported === 'z') return true;
    }
  }

  return false;
}
