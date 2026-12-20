---
name: add-harness-package
description: Guide for adding new AI SDK harness packages. Use when creating a new @ai-sdk/harness-<name> package that adapts a coding-agent runtime to HarnessV1.
metadata:
  internal: true
---

## Adding a New Harness Package

This guide covers creating a new `@ai-sdk/harness-<name>` package for an agent harness.

Before evaluating a runtime, read `architecture/harness-adapter-requirements.md` in the AI SDK monorepo for feasibility criteria and capability gaps to document. Follow the requirements while implementing the harness package.

A harness can be **host-driven**, where the runtime runs in the host process and uses the sandbox remotely, or **in-sandbox**, whre the underlying third-party SDK or CLI does not its tools operating on a different environment from where it is running.
Prefer host-driven when the runtime supports it.

## First-Party vs Third-Party Harnesses

- **Third-party packages**: Any runtime can publish an external harness package.
- **First-party `@ai-sdk/harness-<name>` packages**: Create an issue first to discuss whether the runtime belongs in this repo.

## Reference Example

See https://github.com/vercel/ai/pull/16255/changes for a complete example of adding a new harness.

## Harness Architecture

The AI SDK uses a layered harness architecture following the adapter pattern:

1. **Harness specification** (`@ai-sdk/harness`): Defines interfaces like `HarnessV2` and its related types. Always use exclusively the `HarnessV2` spec for new harness adapter packages.
2. **Utilities** (`@ai-sdk/harness/utils`): Shared code for implementing harnesses
3. **Harness implementations** (`@ai-sdk/harness-<name>`): Concrete adapters for harnesses
4. **Harness agent** (`@ai-sdk/harness/agent`): The high-level user-facing `HarnessAgent` API

## Step-by-Step Guide

### 1. Create Package Structure

Create `packages/harness-<name>` with this baseline structure:

```
packages/harness-<name>/
├── src/
│   ├── index.ts
│   ├── <name>-drive.ts
│   ├── <name>-drive.test.ts
│   ├── <name>-harness.ts
│   ├── <name>-harness.test.ts
│   └── <name>-auth.ts              # if the runtime needs auth resolution
├── package.json
├── tsconfig.json
├── tsdown.config.ts
├── turbo.json
├── vitest.node.config.js
├── CHANGELOG.md
└── README.md
```

If the runtime must execute inside the sandbox, also include a `src/<name>-binary.ts` file and relevant wiring, and expose `bootstrap` configuration in `src/<name>-harness.ts`.

The `CHANGELOG.md` must contain just the package heading (`# @ai-sdk/harness-<name>`).

### 2. Configure package.json

Use existing harness packages as the source of truth for scripts, exports, repository metadata, and publish settings.

Required package basics:

- `"name": "@ai-sdk/harness-<name>"`
- `"type": "module"`
- `"version": "0.0.0"` (starting point for new packages)
- `"license": "Apache-2.0"`
- `"sideEffects": false`
- dependency on `@ai-sdk/harness` via `workspace:*`
- dependency on `@ai-sdk/provider-utils` via `workspace:*` when using sandbox/auth/schema utilities
- runtime SDK/CLI dependencies required by the harness
- dev dependencies matching existing harness packages
- `zod` in `devDependencies` (and in `src/bridge/package.json` when the bridge uses it) at exactly the version used in `packages/ai/package.json`, never a Zod 3 version. See `.agents/guidelines/zod-dependency-version.md`

Generally, follow the configuration used by existing harness adapters built on `HarnessV2`.

### 3. Implement the Harness Adapter

Export a factory from `<name>-harness.ts` and re-export it from `src/index.ts`.

Use the architecture doc for contract details. At implementation time, verify:

- return a `HarnessV2` with `specificationVersion: 'harness-v2'`;
- use a stable kebab-case `harnessId`;
- expose adapter-native built-in tools through `builtinTools`;
- keep construction synchronous and side-effect free;
- don't hardcode a default model unless the runtime technically requires one — some underlying SDKs have no default of their own. Otherwise pass the model only when the consumer configured one and leave the original SDK's default untouched; keep the session's `modelId` consistent with what's actually sent (don't report a model the bridge silently overrode);
- handle all top-level properties that come from `HarnessAgent`; for anything the adapter cannot or does not support, throw `HarnessCapabilityUnsupportedError` from the method that needs an unsupported runtime capability;
- define a versioned client app value such as `ai-sdk/harness-<name>/${VERSION}` and use it for AI Gateway requests. Configure both `User-Agent` and `x-client-app` headers when the underlying runtime/SDK supports both; at least one of those two headers is required. If the runtime cannot set arbitrary headers directly, use the runtime-supported equivalent that produces one of those headers (e.g. an SDK client-app environment variable);
- quote interpolated paths (`workDir`, bridge-state dir, …) when building shell commands for `sandbox.run`/`sandbox.spawn` — they can contain spaces.

Certain structural conventions for harness adapters are being enforced via the `konsistent` CLI.
Run `pnpm konsistent` once you're done to check for those. Fix any violations flagged before proceeding.

### 4. Write Tests

Add focused Node tests for:

- factory metadata and settings;
- auth resolution;
- sandbox usage and path placement;
- host-driven remote operations or in-sandbox runtime behavior;
- prompt/control event translation;
- unsupported capability errors;
- skill materialization.

Use mocked sandbox sessions and bridge/runtime boundaries where possible. Do not require live provider credentials in unit tests.

### 5. Add README

Keep README short:

- package purpose;
- setup command;
- minimal `HarnessAgent` usage;
- required sandbox capabilities, such as ports for bridge-backed runtimes;
- notable auth configuration.

Link to the main harness docs for broader concepts.

### 6. Add Examples

Add relevant examples for the new harness:

- API/function examples under `examples/ai-functions/src/harness-agent`
- Interactive non-durable examples under `examples/harness-e2e-next`
- Interactive durable examples under `examples/durable-harness-e2e-next`

### 7. Add Documentation

Create documentation in `content/providers/02-ai-sdk-harnesses/<next number>-<name>.mdx`.

Include:

- Setup instructions
- Basic usage example
- Harness-specific adapter settings
- Authentication configuration
- Sandbox usage
- Known limitations

Update `content/docs/03-ai-sdk-harnesses/05-harness-adapters.mdx` to list the new harness and include it in the capabilities table.

### 8. Validate

Run from the workspace root:

```bash
pnpm konsistent:check
pnpm --filter @ai-sdk/harness-<name> build
pnpm --filter @ai-sdk/harness-<name> test
pnpm type-check
```

Add a changeset with `pnpm changeset`. For a brand-new harness package's first release, use `major` (not the usual `patch`), matching the other harness packages.

Run relevant harness examples against a live sandbox **early** — don't rely on unit tests and `type-check` alone. Runtime API constraints (e.g. unexpected config-option rejections, the exact streaming event names the runtime emits, gateway base-URL format) surface only when the bridge actually drives the runtime, and they're far cheaper to find before the docs/examples are built on top.

## Checklist

- [ ] Package structure created in `packages/harness-<name>`
- [ ] `package.json` configured with correct dependencies
- [ ] `README.md` written
- [ ] `CHANGELOG.md` added
- [ ] Dev tooling files set up (`tsconfig.json`, `tsdown.config.ts`, `vitest.node.config.js`)
- [ ] Harness adapter supports every `HarnessAgent` feature received via `HarnessV2` spec or throws for unsupported ones
- [ ] Runtime placement handled without creating a hidden sandbox
- [ ] Auth resolution implemented, if needed
- [ ] AI Gateway requests include `User-Agent` and/or `x-client-app` client attribution
- [ ] Harness infra, skills, bridge code, and secrets kept out of `sessionWorkDir`
- [ ] Session resumption and turn continuation tested
- [ ] Unit tests written and passing
- [ ] Changeset added (`major` for a first release)
- [ ] Examples added in all three end-to-end testing surfaces
- [ ] Documentation added in `content/providers/02-ai-sdk-harnesses/`
- [ ] Harness adapter list updated
- [ ] Validated against a live sandbox (not just unit tests / type-check)
- [ ] Package build passing
- [ ] Package tests passing
- [ ] Code convention checking passing (`pnpm konsistent:check` from root)
- [ ] Type checking passing (`pnpm type-check` from root)
- [ ] Relevant examples run successfully

## Related Documentation

- [Harness Abstraction Architecture](../../architecture/harness-abstraction.md)
- [`@ai-sdk/harness` README](../../packages/harness/README.md)
- Existing harness packages with similar runtime placement
