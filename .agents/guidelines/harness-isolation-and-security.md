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

## HIS-2: Never read or write the host filesystem or host services outside `hostUserStore`

- **Severity**: blocker
- **Applies to**: All harness adapter production source files (`packages/harness-*/src/**/*.ts`)

A harness adapter must NEVER read or write the host filesystem, host configuration, host state, or host OS services (such as macOS Keychain, Linux Secret Service, Windows Credential Manager, or local CLI subprocesses), so the adapter remains multitenant-compliant and does not leak host user data or credentials across concurrent sessions and processes.

- **Sole exception (`hostUserStore`)**: Reading and writing local OS user credentials is permitted exclusively inside `HarnessV2LoginProviderAuthentication.hostUserStore` (`read` and `write`) callbacks declared in `src/*-auth.ts`. `HarnessAgent` invokes `hostUserStore` only when the caller explicitly opts in via `auth: { readHostUserCredentials: true }` (`packages/harness/src/agent/v2/internal/resolve-authentication.ts`).
- Do not import or call `node:fs`, `node:fs/promises`, `node:child_process`, `node:os`, or OS keyring helpers (`readMacOSKeychainPassword`, `readLinuxSecretServicePassword`, `readWindowsCredentialManagerPassword`) outside `src/*-auth.ts`.
- Inside `src/*-auth.ts`, ensure all host filesystem and host service calls are reachable only from `hostUserStore.read` and `hostUserStore.write` (never from `decodeEnv`, `encodeEnv`, `oauth`, or drive-time helpers).
- Configure or wrap any underlying host-process harness SDK so it cannot probe or mutate the host filesystem or OS keyring directly (for example, overriding built-in file tools that probe the host via `node:fs`).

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
