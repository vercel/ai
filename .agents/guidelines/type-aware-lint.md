---
fileMatcher:
  - 'apps/*/package.json'
  - 'apps/*/tsconfig.json'
  - 'examples/*/package.json'
  - 'examples/*/tsconfig.json'
  - 'packages/*/package.json'
  - 'packages/*/tsconfig.json'
  - 'tools/*/package.json'
  - 'tools/*/tsconfig.json'
---

# Type-Aware Lint Guidelines

Guidelines for running the type-aware oxlint rules in each workspace package.

## TAL-1: Define a `lint:types` script in every workspace package with a `tsconfig.json`

- **Severity**: blocker
- **Applies to**: workspace packages under `apps/`, `examples/`, `packages/`, and `tools/` that contain a `tsconfig.json`

Set the `lint:types` script in the package's `package.json` to exactly `cd ../.. && oxlint --type-aware <workspace path>`, for example `cd ../.. && oxlint --type-aware packages/openai`.

Type-aware rules such as `typescript/no-unnecessary-type-assertion` read the built `.d.ts` files of workspace dependencies. They only run in the per-package `lint:types` Turborepo task, which runs after `^build`. The root `check` task runs every other rule without type information. A package without the script silently skips type-aware linting in CI. The script must run oxlint from the repository root so that the paths in the root `.oxlintrc.json` (its `overrides` and `ignorePatterns`) resolve the same way as in `check`.
