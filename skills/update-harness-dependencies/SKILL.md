---
name: update-harness-dependencies
description: Update the primary SDK dependencies of harness packages. Use when asked to update the harness SDKs or harness adapter dependencies.
metadata:
  internal: true
---

## Update the harness packages

The harness adapters are all the `packages/harness-*` packages. They each rely on one or more third-party packages for the respective harness's primary SDK. It is crucial to keep those dependencies up to date while adhering to the minimum release age defined in `pnpm-workspace.yaml`.

### HarnessV2 adapters

For `HarnessV2` adapters (`packages/harness-*` excluding the legacy `HarnessV1` adapters listed below), follow [`.agents/guidelines/harness-dependencies.md`](../../.agents/guidelines/harness-dependencies.md) and verify with:

```bash
pnpm run-verifiers --paths packages/harness-*
```

### Legacy HarnessV1 adapters

The instructions below apply only to the legacy `HarnessV1` adapters (`harness-acp`, `harness-cline`, `harness-cursor`, `harness-deepagents`, `harness-github-copilot`, and `harness-grok-build`).

#### Update the v1 harness dependency packages

- For bridge harnesses (e.g. Deep Agents), this updates the packages in `devDependencies`, while the actual runtime versions live in the bridge manifest.
- For non-bridge harnesses (e.g. Cline), this updates the packages in `dependencies`.

Run these commands exactly as below:

```bash
# ACP
pnpm --filter harness-acp update @agentclientprotocol/sdk @modelcontextprotocol/sdk --latest --lockfile-only
# Cline
pnpm --filter harness-cline update @cline/agents @cline/core --latest --lockfile-only
# Deep Agents
pnpm --filter harness-deepagents update @langchain/anthropic @langchain/core @langchain/langgraph deepagents langchain langsmith --latest --lockfile-only
# GitHub Copilot
pnpm --filter harness-github-copilot update @github/copilot --latest --lockfile-only
# Grok Build
pnpm --filter harness-grok-build update @xai-official/grok --latest --lockfile-only
```

For the bridge dependencies of v1 bridge harnesses, additionally run the following commands. Specify `config.minimumReleaseAge` to match `pnpm-workspace.yaml`, because `--ignore-workspace` is required here:

```bash
# ACP
pnpm --dir packages/harness-acp/src/v1/bridge update @agentclientprotocol/sdk @modelcontextprotocol/sdk --latest --ignore-workspace --config.minimumReleaseAge=4320
# Deep Agents
pnpm --dir packages/harness-deepagents/src/bridge update @langchain/anthropic @langchain/core @langchain/langgraph deepagents langchain langsmith --latest --ignore-workspace --config.minimumReleaseAge=4320
# GitHub Copilot
pnpm --dir packages/harness-github-copilot/src/bridge update @agentclientprotocol/sdk @github/copilot @modelcontextprotocol/sdk --latest --ignore-workspace --config.minimumReleaseAge=4320
# Grok Build
pnpm --dir packages/harness-grok-build/src/bridge update @agentclientprotocol/sdk @modelcontextprotocol/sdk @xai-official/grok --latest --ignore-workspace --config.minimumReleaseAge=4320
```

The following v1 harness adapter uses an unversioned installer script instead of an npm package for its CLI and can be ignored:

- `packages/harness-cursor`

#### Example dependencies

Check the `package.json` files in `examples/harness-e2e-next` and `examples/harness-e2e-tui` for any of the above SDKs they depend on. Update them to match the exact version used in the packages.

#### Align ACP npm-locked bridge manifests

ACP adapters that use an `npm-locked` source install their own bridge manifest instead of the `harness-acp` bridge manifest. `packages/harness-acp/src/v1/bridge/package.json` is the authoritative source for the bridge dependencies, and every `npm-locked` bridge manifest must declare each of its `dependencies` at the exact same version:

- `packages/harness-github-copilot/src/bridge/package.json`
- `packages/harness-grok-build/src/bridge/package.json`
- `examples/ai-functions/src/lib/codex-acp-bridge/package.json`
- `examples/harness-e2e-next/agent/harness/acp-codex/bridge/package.json`

After updating the `harness-acp` bridge manifest, copy its dependency versions into each of these manifests and regenerate their lockfiles:

```bash
pnpm --dir packages/harness-github-copilot/src/bridge install --lockfile-only --ignore-workspace --config.minimumReleaseAge=4320
pnpm --dir packages/harness-grok-build/src/bridge install --lockfile-only --ignore-workspace --config.minimumReleaseAge=4320
pnpm --dir examples/ai-functions/src/lib/codex-acp-bridge install --lockfile-only --ignore-workspace --config.minimumReleaseAge=4320
pnpm --dir examples/harness-e2e-next/agent/harness/acp-codex/bridge install --lockfile-only --ignore-workspace --config.minimumReleaseAge=4320
```

#### Verification (v1)

Run the v1 verification script to ensure all legacy v1 dependency versions are aligned:

```bash
./tools/verify-harness-adapter-deps.mjs
```

If this script shows errors, address them and rerun until it passes.
