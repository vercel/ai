---
fileMatcher:
  - 'packages/harness-*/src/**/*.ts'
  - '!packages/harness-*/src/**/*.test.ts'
  - '!packages/harness-*/src/**/*.test-d.ts'
  - '!packages/harness-acp/**'
  - '!packages/harness-cline/**'
  - '!packages/harness-cursor/**'
  - '!packages/harness-deepagents/**'
  - '!packages/harness-github-copilot/**'
  - '!packages/harness-grok-build/**'
---

# Harness Isolation and Security Guidelines

Critical persistence, multitenancy, workspace trust, and credential isolation requirements for harness adapters under `packages/harness-*` (excluding legacy `HarnessV1` adapters). See `architecture/harness-adapter-requirements.md` for upstream feasibility policy.

## HIS-1: Store session state exclusively in `HarnessV2Log`

- **Severity**: blocker
- **Applies to**: All harness adapters (`packages/harness-*/src/**/*.ts`)

A harness adapter must store its sessions and other internal artifacts exclusively in its given `HarnessV2Log`.

- **Alternative**: If the underlying harness SDK or CLI cannot be configured to store its sessions and artifacts exclusively in `HarnessV2Log`, it must be run as an in-sandbox harness.

## HIS-2: Never store configuration or state on the host environment

- **Severity**: blocker
- **Applies to**: All harness adapter production source files outside `src/*-auth.ts`

A harness adapter must NEVER store any configuration or state on the host
environment, so the adapter remains multitenant-compliant across concurrent
sessions and processes.

- Do not import or call host filesystem write/mutation APIs (`writeFile`, `mkdir`, `mkdtemp`, `appendFile`, `open`, `createWriteStream`, `rename`, `rm`, `unlink`) from `node:fs` or `node:fs/promises` outside `src/*-auth.ts` (where opt-in local OAuth token rotation is explicitly permitted).

## HIS-3: Ignore untrusted sandbox `workDir` configuration files

- **Severity**: blocker
- **Applies to**: All harness adapters (`packages/harness-*/src/**/*.ts`)

A harness adapter must configure its underlying harness to ignore configuration files (e.g. JSON, YAML, TOML, hooks) present in the sandbox's `workDir` that would alter its behavior.

Markdown files in the sandbox's `workDir` that are purely instructions (e.g. `AGENTS.md`, skills) must only be processed when enabled via the given `sandboxConfig.trustPolicy`.

## HIS-4: Never forward real AI credentials into the sandbox

- **Severity**: blocker
- **Applies to**: All harness adapters, especially in-sandbox harnesses

A harness adapter must NEVER forward real AI credentials into the sandbox.

- If the underlying harness runs inside the sandbox and requires credentials, it must receive mock placeholder credentials that are replaced with real credentials on the host boundary via the sandbox's `addRequestTransformations` (or `createCredentialRequestTransformation` from `@ai-sdk/harness/utils`).
- If the sandbox does not support `addRequestTransformations`, credentials for the sandbox cannot be safely handled and the in-sandbox adapter must throw a `HarnessCapabilityUnsupportedError`.

**Bad:**

```ts
// Forwarding a real API key directly into the sandbox environment.
const env = { OPENAI_API_KEY: resolvedAuth.apiKey };
```

**Good:**

```ts
if (sandboxSession.addRequestTransformations == null) {
  throw new HarnessCapabilityUnsupportedError({
    harnessId,
    capability: 'sandboxRequestTransformations',
    message:
      'Sandbox must support addRequestTransformations for in-sandbox credentials.',
  });
}

const placeholder = generateSandboxCredentialPlaceholder({
  prefix: 'harness-placeholder-',
});
await sandboxSession.addRequestTransformations(
  createCredentialRequestTransformation({
    baseUrl,
    placeholder,
    credential: resolvedAuth.apiKey,
  }),
);
const env = { OPENAI_API_KEY: placeholder };
```
