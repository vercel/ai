# AGENTS.md

This file provides context for AI coding assistants (Cursor, GitHub Copilot, Claude Code, etc.) working with the Vercel AI SDK repository.

## Project Overview

The **AI SDK** by Vercel is a TypeScript/JavaScript SDK for building AI-powered applications with Large Language Models (LLMs). It provides a unified interface for multiple AI providers and framework integrations.

- **Repository**: https://github.com/vercel/ai
- **Documentation**: https://ai-sdk.dev/docs
- **License**: Apache-2.0

## Repository Structure

This is a **monorepo** using pnpm workspaces and Turborepo.

### Key Directories

| Directory                 | Description                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `packages/ai`             | Main SDK package (`ai` on npm)                                                       |
| `packages/provider`       | Provider interface specifications (`@ai-sdk/provider`)                               |
| `packages/provider-utils` | Shared utilities for providers and core (`@ai-sdk/provider-utils`)                   |
| `packages/<provider>`     | AI provider implementations (openai, anthropic, google, azure, amazon-bedrock, etc.) |
| `packages/<framework>`    | UI framework integrations (react, vue, svelte, angular, rsc)                         |
| `packages/codemod`        | Automated migrations for major releases                                              |
| `examples/`               | Example applications (ai-functions, next-openai, etc.)                               |
| `content/`                | Documentation source files (MDX)                                                     |
| `contributing/`           | Contributor guides and documentation                                                 |
| `tools/`                  | Internal tooling (tsconfig)                                                          |

### Core Package Dependencies

```
ai ─────────────────┬──▶ @ai-sdk/provider-utils ──▶ @ai-sdk/provider
                    │
@ai-sdk/<provider> ─┴──▶ @ai-sdk/provider-utils ──▶ @ai-sdk/provider
```

## Development Setup

### Requirements

- **Node.js**: v22.13+, v24, or v26 (v22.13 recommended for development)
- **pnpm**: v12+ (`npm install -g pnpm@12`)

### Initial Setup

```bash
pnpm install        # Install all dependencies
pnpm build          # Build all packages
```

## Development Commands

### Root-Level Commands

| Command              | Description                                        |
| -------------------- | -------------------------------------------------- |
| `pnpm install`       | Install dependencies                               |
| `pnpm build`         | Build all packages                                 |
| `pnpm test`          | Run all tests (excludes examples)                  |
| `pnpm check`         | Run linting (oxlint) and formatting (oxfmt) checks |
| `pnpm lint:types`    | Run type-aware lint rules (builds packages first)  |
| `pnpm fix`           | Fix linting and formatting issues                  |
| `pnpm konsistent`    | Run code consistency validation and checks         |
| `pnpm run-verifiers` | Run agent verifier checks                          |
| `pnpm type-check`    | TypeScript type checking (includes examples)       |
| `pnpm changeset`     | Add a changeset for your PR                        |

### Package-Level Commands

Run these from within a package directory (e.g., `packages/ai`):

| Command            | Description                 |
| ------------------ | --------------------------- |
| `pnpm build`       | Build the package           |
| `pnpm build:watch` | Build with watch mode       |
| `pnpm test`        | Run all tests (node + edge) |
| `pnpm test:node`   | Run Node.js tests only      |
| `pnpm test:edge`   | Run Edge runtime tests only |
| `pnpm test:watch`  | Run tests in watch mode     |

### Guidelines And Verifiers

Individual domain-scoped guideline Markdown files are found in `.agents/guidelines`. As you make code changes, you can run `pnpm discover-guidelines --modified` to get a list of all matching guidelines for the current set of added/modified files in the git diff.

Many guideline files are accompanied by matching verifier scripts in `.agents/verifiers`. You can run `pnpm run-verifiers --modified` to deterministically check whether the given files satisfy the guidelines. Verifiers aren't necessarily comprehensive; but when they flag something, it is a clear guideline violation.

### Running Examples

```bash
cd examples/ai-functions
pnpm tsx src/stream-text/openai/basic.ts    # Run a specific example
```

### AI Functions Example Layout

- Place examples under `examples/ai-functions/src/<function>/<provider>/`
- Use `basic.ts` for the provider entry example file
- Place all other examples in the same provider folder using descriptive `kebab-case` file names
- Do not create flat top-level provider files like `src/stream-text/openai.ts`

## Core APIs

| Function                   | Purpose                    | Package |
| -------------------------- | -------------------------- | ------- |
| `generateText`             | Generate text completion   | `ai`    |
| `streamText`               | Stream text completion     | `ai`    |
| `generateObject`           | Generate structured output | `ai`    |
| `streamObject`             | Stream structured output   | `ai`    |
| `embed` / `embedMany`      | Generate embeddings        | `ai`    |
| `generateImage`            | Generate images            | `ai`    |
| `tool`                     | Define a tool              | `ai`    |
| `jsonSchema` / `zodSchema` | Define schemas             | `ai`    |

## Import Patterns

| What                                          | Import From                                                         |
| --------------------------------------------- | ------------------------------------------------------------------- |
| Core functions (`generateText`, `streamText`) | `ai`                                                                |
| Client-side UI utilities, transports & types  | `ai/ui` (e.g., `DefaultChatTransport`, `UIMessage`, `isToolUIPart`) |
| Tool/schema utilities (`tool`, `jsonSchema`)  | `ai`                                                                |
| Provider implementations                      | `@ai-sdk/<provider>` (e.g., `@ai-sdk/openai`)                       |
| Error classes                                 | `ai` (re-exports from `@ai-sdk/provider`)                           |
| Provider type interfaces (`LanguageModelV4`)  | `@ai-sdk/provider`                                                  |
| Provider implementation utilities             | `@ai-sdk/provider-utils`                                            |

## Coding Standards

### Formatting

- **Formatter**: oxfmt (via `pnpm fix` or `ultracite fix`)
- **Linter**: oxlint (via `pnpm check` or `ultracite check`). Type-aware rules (e.g. `typescript/no-unnecessary-type-assertion`) need built packages, so they only run in the per-package `lint:types` task (`pnpm lint:types` from the root)
- **Config**: `.oxfmtrc.jsonc` (formatter) and `.oxlintrc.json` (linter)
- **Pre-commit hook**: Runs `pnpm install` if `package.json` changes are staged

### Testing

- **Framework**: Vitest
- **Test files**: `*.test.ts` alongside source files
- **Type tests**: `*.test-d.ts` for type-level tests
- **Fixtures**: Store in `__fixtures__` subfolders
- **Snapshots**: Store in `__snapshots__` subfolders

### Documentation

- Use the `technical-writer` skill (`skills/technical-writer/SKILL.md`) when writing or editing documentation under `content/`, package READMEs, or other user-facing prose.

### Zod Usage

The SDK supports both Zod 3 and Zod 4. Use correct imports:

```typescript
// For Zod 3 (compatibility code only)
import * as z3 from 'zod/v3';

// For Zod 4
import * as z4 from 'zod/v4';
// Use z4.core.$ZodType for type references
```

Installed versions are a separate matter: every first-party `package.json` (packages, harness bridges, examples, tools) must declare `zod` in `dependencies` or `devDependencies` at exactly the version used in `packages/ai/package.json` (Zod 4, optionally with `^`), never Zod 3. Only published `peerDependencies` keep the Zod 3 and Zod 4 compatibility range. See `.agents/guidelines/zod-dependency-version.md`. `pnpm run-verifiers` enforces this.

### JSON parsing

Never use `JSON.parse` directly in production code to prevent security risks.
Instead use `parseJSON` or `safeParseJSON` from `@ai-sdk/provider-utils`.

### Type Checking

Always run type checking after making code changes:

```bash
pnpm type-check    # Run from workspace root
```

This ensures your changes don't introduce type errors across the codebase, including examples. Each package type-checks against the built type declarations of its dependencies, so Turborepo builds those first.

### File Naming Conventions

- Source files: `kebab-case.ts`
- Test files: `kebab-case.test.ts`
- Type test files: `kebab-case.test-d.ts`
- React/UI components: `kebab-case.tsx`

## Error Pattern

Errors extend `AISDKError` from `@ai-sdk/provider` and use a marker pattern for `instanceof` checks:

```typescript
import { AISDKError } from '@ai-sdk/provider';

const name = 'AI_MyError';
const marker = `vercel.ai.error.${name}`;
const symbol = Symbol.for(marker);

export class MyError extends AISDKError {
  private readonly [symbol] = true; // used in isInstance

  constructor({ message, cause }: { message: string; cause?: unknown }) {
    super({ name, message, cause });
  }

  static isInstance(error: unknown): error is MyError {
    return AISDKError.hasMarker(error, marker);
  }
}
```

## Architecture Decision Records (ADRs)

This repo uses ADRs in `contributing/decisions/` to capture important architecture decisions. Before making changes that touch architecture (new dependencies, new patterns, API design, infrastructure), check existing ADRs:

1. Read `contributing/decisions/README.md` for the index of decisions.
2. Read any accepted ADRs relevant to your area of work. Follow the decisions and implementation patterns they specify.
3. If you encounter a pattern in the code and wonder "why is it done this way?", check whether an ADR explains it.
4. If your work would contradict an existing accepted ADR, stop and discuss with the human before proceeding.

To propose or create a new ADR, use the ADR skill.

## Project Philosophies

For an overview of the project's key philosophies that guide decision making, see `contributing/project-philosophies.md`.

## Glossary

Developing and documenting AI SDK requires familiarity with several terms, some of which do not yet have industry-wide agreement on and are frequently used without clear meaning.

AI SDK relies on terminology documented in `contributing/glossary.md`. When explaining concepts or considering naming new symbols, stick to the terminology established there.

## Architecture

### Provider Pattern

The SDK uses a layered provider architecture following the adapter pattern:

1. **Specifications** (`@ai-sdk/provider`): Defines interfaces like `LanguageModelV4`
2. **Utilities** (`@ai-sdk/provider-utils`): Shared code for implementing providers
3. **Providers** (`@ai-sdk/<provider>`): Concrete implementations for each AI service
4. **Core** (`ai`): High-level functions like `generateText`, `streamText`, `generateObject`

For a focused conceptual walkthrough of AI functions, model specifications, and provider implementations, see `architecture/provider-abstraction.md`.

### Provider Development

**Model capabilities**:

- Declare model- and endpoint-specific support in the provider's [model catalog](architecture/model-capabilities.md).
- Derive provider option suggestions, runtime support checks, and public capability lookups from the catalog entries instead of checking model IDs directly or maintaining separate model lists. Preserve the catalog's existing fallback for unlisted model IDs.
- Test the exposed capability metadata and request behavior for supported and unsupported models, including rejection before an HTTP request when applicable.

**Provider Options Schemas** (user-facing):

- Use `.optional()` unless `null` is meaningful
- Be as restrictive as possible for future flexibility

**Response Schemas** (API responses):

- Use `.nullish()` instead of `.optional()`
- Keep minimal - only include properties you need
- Allow flexibility for provider API changes

**Fetching URLs from responses**:

- Every `getFromApi` call in this repository must set `validateUrl` explicitly
  (the option is optional for backwards compatibility with external callers, but
  omitting it skips validation — never rely on that; the
  `ai-sdk/require-validate-url` oxlint rule fails `pnpm check` otherwise). Use
  `true` when the URL comes from a provider response body (image/audio/video
  download or a polling URL); use `false` only for URLs built from a configured
  `baseURL`.
- Pass `credentialedOrigin` when a response URL may legitimately carry the API
  key on its first hop, so credentials are withheld off-origin.
- See [contributing/secure-url-handling.md](contributing/secure-url-handling.md).

### Adding New Packages

1. Create folder under `packages/<name>`
2. Add a `type-check` script (`tsc --noEmit`) to its `package.json`
3. Add a `lint:types` script (`cd ../.. && oxlint --type-aware packages/<name>`) to its `package.json`

## Contributing Guides

| Task                  | Guide                                   |
| --------------------- | --------------------------------------- |
| Add new provider      | `contributing/add-new-provider.md`      |
| Add new model         | `contributing/add-new-model.md`         |
| Testing & fixtures    | `contributing/testing.md`               |
| Provider architecture | `contributing/provider-architecture.md` |
| Building new features | `contributing/building-new-features.md` |
| Codemods              | `contributing/codemods.md`              |

## Changesets

- **Required**: Every PR modifying production code needs a changeset
- **Default**: Use `patch` (non-breaking changes)
- **Command**: `pnpm changeset` in workspace root
- **Note**: Don't select example packages - they're not published

## Task Completion Guidelines

These guidelines outline typical artifacts for different task types. Use judgment to adapt based on scope and context.

### Bug Fixes

Reproduce the reported bug end-to-end before changing production code, then rerun
the same reproduction against the fix to confirm the expected behavior. Exercise
the affected public API and the real provider or application flow where applicable.
Unit tests and mocked requests do not replace end-to-end verification. If either
run is blocked (for example, by missing credentials or an unavailable service),
record what could not be verified and why in the PR description.

Keep the reproduction as a single runnable script outside the checkout (for
example, in a temporary directory), using the issue's own snippet where possible.
Do not commit reproduction-only files anywhere in the repository, including
`examples/`. Do not add assertions or a test runner to the reproduction unless
requested. Regression tests and reusable examples (including for fixed behavior)
still belong in the repository.

Build the affected workspace packages for each run and ensure the reproduction
imports that checkout's local packages, rather than published registry versions.
For example, a temporary JavaScript script using `ai` and `@ai-sdk/openai` can run
via stdin from `examples/ai-functions` to resolve the workspace package links:

```bash
# From the workspace root, before each reproduction run:
pnpm exec turbo build --filter=ai... --filter=@ai-sdk/openai...
cd examples/ai-functions
node --input-type=module < /tmp/ai-sdk-bug.mjs
```

Adapt the build filters and execution method to the affected packages and runtime.

Follow `.github/pull_request_template.md`. Include the complete runnable
reproduction, setup and execution commands, prerequisites (without secrets), and
observed before/after results in the PR description's **End-to-End Verification**
section. Show how both runs use the relevant checkout's code. State which provider
or application flow was exercised and any verification limits. Report
unit/integration tests and linting elsewhere in the PR description.

A complete bug fix typically includes:

1. **End-to-end reproduction**: Run a temporary reproduction that demonstrates the bug before fixing
2. **Unit tests**: Add tests that would fail without the fix (regression tests)
3. **Implementation**: Fix the bug
4. **End-to-end verification**: Rerun the same reproduction to confirm the fix and include the complete script, commands, and before/after results in the PR description
5. **Changeset**: Describe what was broken and how it's fixed

### New Features

A complete feature typically includes:

1. **Implementation**: Build the feature
2. **Examples**: Add usage examples in `examples/` demonstrating the feature
3. **Unit tests**: Comprehensive test coverage for new functionality
4. **Documentation**: Update relevant docs in `content/` for public APIs
5. **Changeset**: Describe the feature for release notes

### Refactoring / Internal Changes

- Unit tests for any changed behavior
- No documentation needed for internal-only changes
- Changeset only if it affects published packages

### When to Deviate

These are guidelines, not rigid rules. Adjust based on:

- **Scope**: Trivial fixes (typos, comments) may not need examples
- **Visibility**: Internal changes may not need documentation
- **Context**: Some changes span multiple categories

When uncertain about expected artifacts, ask for clarification.

## Do Not

- Add minor/major changesets
- Change public APIs without updating documentation
- Use `require()` for imports
- Modify `content/docs/08-migration-guides` or `packages/codemod` as part of broader codebase changes
