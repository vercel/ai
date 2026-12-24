---
fileMatcher:
  - 'packages/harness-acp/package.json'
  - 'packages/harness-acp/src/**/*-bootstrap.ts'
  - 'packages/harness-acp/**/bridge/*.json'
  - 'packages/harness-acp/**/bridge/*.yaml'
  - 'packages/harness-acp/**/bridge/*.ts'
  - 'packages/harness-cline/package.json'
  - 'packages/harness-cline/src/**/*-bootstrap.ts'
  - 'packages/harness-cline/**/bridge/*.json'
  - 'packages/harness-cline/**/bridge/*.yaml'
  - 'packages/harness-cline/**/bridge/*.ts'
  - 'packages/harness-cursor/package.json'
  - 'packages/harness-cursor/src/**/*-bootstrap.ts'
  - 'packages/harness-cursor/**/bridge/*.json'
  - 'packages/harness-cursor/**/bridge/*.yaml'
  - 'packages/harness-cursor/**/bridge/*.ts'
  - 'packages/harness-deepagents/package.json'
  - 'packages/harness-deepagents/src/**/*-bootstrap.ts'
  - 'packages/harness-deepagents/**/bridge/*.json'
  - 'packages/harness-deepagents/**/bridge/*.yaml'
  - 'packages/harness-deepagents/**/bridge/*.ts'
  - 'packages/harness-github-copilot/package.json'
  - 'packages/harness-github-copilot/src/**/*-bootstrap.ts'
  - 'packages/harness-github-copilot/**/bridge/*.json'
  - 'packages/harness-github-copilot/**/bridge/*.yaml'
  - 'packages/harness-github-copilot/**/bridge/*.ts'
  - 'packages/harness-grok-build/package.json'
  - 'packages/harness-grok-build/src/**/*-bootstrap.ts'
  - 'packages/harness-grok-build/**/bridge/*.json'
  - 'packages/harness-grok-build/**/bridge/*.yaml'
  - 'packages/harness-grok-build/**/bridge/*.ts'
---

# Harness Bridge Assets Guidelines

Guidelines for ensuring a functional bridge build for bridge-backed harness adapters (only relevant for legacy `HarnessV1` adapters).

## HBA-1: Ensure a `package.json` script correctly copies all bridge assets

- **Severity**: blocker
- **Applies to**: root `package.json` files for harness adapter packages that have a bridge (e.g. `src/bridge/` or `src/*/bridge/`)
- **Sources**: PR #24162, PR #24177

Include a `copy-bridge-assets` script in the harness package's `package.json`. It must copy all relevant bridge assets under `src/bridge/` into `dist/bridge/`.

**Critical:** `src/bridge/pnpm-lock.yaml` must be copied as `dist/bridge/pnpm-lockfile.yaml`! It's necessary because PNPM 12's `pnpm pack` unconditionally excludes files named `pnpm-lock.yaml`.

Example for bridge with `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`:

```json
"copy-bridge-assets": "node -e \"import('node:fs/promises').then(async fs => { await fs.copyFile('src/bridge/package.json', 'dist/bridge/package.json'); await fs.copyFile('src/bridge/pnpm-lock.yaml', 'dist/bridge/pnpm-lockfile.yaml'); await fs.copyFile('src/bridge/pnpm-workspace.yaml', 'dist/bridge/pnpm-workspace.yaml'); })\""
```

Example for bridge with `package.json`, `pnpm-lock.yaml`:

```json
"copy-bridge-assets": "node -e \"import('node:fs/promises').then(async fs => { await fs.copyFile('src/bridge/package.json', 'dist/bridge/package.json'); await fs.copyFile('src/bridge/pnpm-lock.yaml', 'dist/bridge/pnpm-lockfile.yaml'); })\""
```

## HBA-2: Ensure the harness adapter's bootstrap code correctly uses `createReadBridgeAsset()`

- **Severity**: blocker
- **Applies to**: `src/*-bootstrap.ts` for harness adapter packages that have a bridge (e.g. `src/bridge/` or `src/*/bridge/`)
- **Sources**: PR #24162, PR #24177

Ensure the harness's bootstrap code defines `const readBridgeAsset = createReadBridgeAsset();`, using the `createReadBridgeAsset` function from `@ai-sdk/harness/utils`. In that function call, provide the map of bridge file names and where to read them from. The special case for reading `pnpm-lock.yaml` from the dist folder's `pnpm-lockfile.yaml` must be considered here as well.

Example for `package.json`:

```ts
'package.json': new URL('./bridge/package.json', import.meta.url)
```

Example for `pnpm-lock.yaml`:

```ts
'pnpm-lock.yaml': new URL('./bridge/pnpm-lockfile.yaml', import.meta.url)
```
