---
fileMatcher:
  - 'packages/alibaba/src/**/*.ts'
  - 'packages/baseten/src/**/*.ts'
  - 'packages/deepinfra/src/**/*.ts'
  - 'packages/fireworks/src/**/*.ts'
  - 'packages/open-responses/src/**/*.ts'
  - 'packages/openai-compatible/src/**/*.ts'
  - 'packages/perplexity/src/**/*.ts'
  - 'packages/togetherai/src/**/*.ts'
  - 'packages/xai/src/**/*.ts'
---

# Zod Tree-Shakeable Import Guidelines

Guidelines for how provider packages import Zod so that consumer bundles contain only the Zod factories a package uses.

## ZTS-1: Import `z` from the package's Zod helper, not from `zod/v4`

- **Severity**: blocker
- **Applies to**: runtime imports. Type-only imports such as `import type { z } from 'zod/v4'` are excluded.
- **Sources**: PR #18304, issue #26081

Do not import `z` from `zod/v4` at runtime (`import { z } from 'zod/v4'`). Import it from the package's helper module `src/zod.ts` instead. `z` is a re-exported namespace object and esbuild keeps every export behind it, so a single such import adds all of Zod, more than 340 KB minified including all 63 locale files, to every consumer bundle of the package.

The helper imports the individual classic Zod factories the package uses from `zod/v4` and exports them as a local `z` object, together with the types the package needs. When a schema needs a factory the helper does not list, add it there. List only factories the package uses, because each listed factory ends up in every consumer bundle.

These do not satisfy the rule:

- `import * as z from 'zod/v4'`. That form was reverted after consumer errors (PR #9382, issue #9388).
- Converting schemas to `zod/v4/mini`. Provider schemas stay on classic Zod.
