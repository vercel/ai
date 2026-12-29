---
fileMatcher:
  - 'packages/harness-*/package.json'
  - 'packages/harness-*/src/*-binary.ts'
  - 'packages/harness-*/src/**/package.json'
  - 'examples/*harness*/package.json'
  - '!packages/harness-acp/**'
  - '!packages/harness-cline/**'
  - '!packages/harness-cursor/**'
  - '!packages/harness-deepagents/**'
  - '!packages/harness-github-copilot/**'
  - '!packages/harness-grok-build/**'
---

# Harness Adapter Dependency Guidelines

Guidelines for declaring, pinning, and updating third-party SDK and sandbox binary dependencies in harness adapter packages (`packages/harness-*`, excluding legacy `HarnessV1` adapters).

## HVD-1: Declare every sandbox-pinned npm package in devDependencies at the exact same version

- **Severity**: blocker
- **Applies to**: Any harness adapter that pins an npm package version in source code to install inside a sandbox (i.e. with a `src/<harnessId>-binary.ts` file).

When a harness adapter installs an npm package inside the sandbox via a bootstrap recipe with a hardcoded `*_BINARY_VERSION` constant, declare that same npm package in the adapter's `package.json` `devDependencies` at the exact same version (no `^` or `~` range drift). Keeping the package in `package.json` ensures workspace dependency tooling, security scanners, and `pnpm update` workflows surface the sandbox-installed package alongside host SDK dependencies.

When updating a harness adapter's dependencies:

1. Update the adapter's third-party SDK `dependencies` and sandbox-pinned `devDependencies` with `pnpm --filter @ai-sdk/<harness-package> update <packages...> --latest --lockfile-only` (respecting `minimumReleaseAge` from `pnpm-workspace.yaml`).
2. Sync any `*_BINARY_VERSION` constant in `src/*-binary.ts` (and its snapshot test in `src/*-binary.test.ts`) to match the updated `devDependencies` version.
3. For `@ai-sdk/harness-claude-code`, keep `@anthropic-ai/claude-code` (`CLAUDE_CODE_BINARY_VERSION` and `devDependencies`) aligned with the `claudeCodeVersion` bundled by `@anthropic-ai/claude-agent-sdk`.

## HVD-2: Keep interdependent third-party dependencies compatible

- **Severity**: blocker
- **Applies to**: Third-party packages in `dependencies` and `devDependencies` of `packages/harness-*/package.json`.

Whenever a harness adapter declares multiple third-party packages and one package declares another as a dependency or peer dependency, the adapter's declared versions must be compatible with each other. Specifically, every declared dependency `B` must satisfy the version range declared for `B` by any other dependency `A` in the same adapter manifest. Mismatched versions between interdependent SDK packages cause duplicate installs, peer warnings, and runtime or protocol incompatibilities.

## HVD-3: Do not add bridge manifests to harness adapters

- **Severity**: blocker
- **Applies to**: Harness adapter directories under `packages/harness-*` (excluding legacy `HarnessV1` adapters).

`HarnessV2` adapters run host-side without legacy `src/bridge/package.json` or `src/v1/bridge/package.json` manifests. Declare host-side SDKs in the adapter's `package.json` `dependencies` and any sandbox-installed CLI package in `devDependencies` paired with a typed `HarnessV2Bootstrap` recipe in `src/`.

## HVD-4: Keep harness example SDK versions aligned with harness adapters

- **Severity**: blocker
- **Applies to**: `examples/*harness*/package.json` and `packages/harness-*/package.json` (excluding legacy `HarnessV1` adapters).

Whenever a harness example manifest under `examples/*harness*/package.json` declares a third-party SDK dependency that is also declared by a `HarnessV2` adapter package, declare it at the exact same version specifier as the adapter package. Mismatched versions between adapters and examples cause duplicate installs and inconsistent behavior when testing adapters end-to-end.
