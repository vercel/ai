---
fileMatcher:
  - 'packages/harness-*/package.json'
  - 'packages/harness-*/tsdown.config.ts'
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

# Harness Browser Support Guidelines

Requirements for `HarnessV2` adapters that declare `capabilities.browserRuntime: true` in `src/*-harness.ts` (excluding legacy `HarnessV1` adapters).

## HBS-1: In-sandbox harnesses cannot declare `browserRuntime: true`

- **Severity**: blocker
- **Applies to**: Adapters with `browserRuntime: true`

A harness adapter that installs or runs a CLI/SDK binary inside a sandbox (for example, declaring `bootstrap` in `src/*-harness.ts` or shipping a `src/<harness-id>-binary.ts` file) can never be browser-compatible and must set `browserRuntime: false`.

## HBS-2: Do not import non-browser `node:*` built-ins in runtime code

- **Severity**: blocker
- **Applies to**: Non-test `src/**/*.ts` of `browserRuntime: true` adapters (excluding `src/*-auth.ts` and Node-only modules aliased to `*.browser.ts` in `tsdown.config.ts`)

Runtime code executed during browser drives must not import Node-only built-in modules that have no browser equivalent:

- `node:fs`
- `node:fs/promises`
- `node:child_process`
- `node:os`
- `node:net`
- `node:http`
- `node:https`
- `node:tls`
- `node:dns`
- `node:worker_threads`
- `node:module`
- `node:readline`
- `node:tty`
- `node:v8`
- `node:vm`
- `node:cluster`
- `node:dgram`
- `node:inspector`

Host-only local OAuth login discovery in `src/*-auth.ts` is exempt because browser sessions authenticate via AI Gateway or explicit credentials.

## HBS-3: Expose a `"browser"` export condition when using `*.browser.ts` shims

- **Severity**: blocker
- **Applies to**: `browserRuntime: true` adapters that ship `src/*.browser.ts` replacements

When a browser-capable adapter wraps an upstream dependency that uses Node-only modules in Node mode, provide `src/*.browser.ts` replacements, build a dedicated browser entry in `tsdown.config.ts` via `alias`, and declare `"browser"` in `package.json` `exports["."]`.

**Example:**

```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "browser": "./dist/index.browser.js",
      "import": "./dist/index.js",
      "default": "./dist/index.js"
    }
  }
}
```

## HBS-4: Avoid Node-only globals (`Buffer`, unguarded `process`) in runtime code

- **Severity**: blocker
- **Applies to**: Non-test `src/**/*.ts` of `browserRuntime: true` adapters (excluding `src/*-auth.ts` and Node-only modules aliased to `*.browser.ts`)

Use standard Web APIs (`Uint8Array`, `TextEncoder`, `TextDecoder`, `convertBase64ToUint8Array` / `convertUint8ArrayToBase64` from `@ai-sdk/provider-utils`) instead of Node's global `Buffer`, and guard any `process.env` access with `typeof process !== 'undefined'`.

**Bad:**

```ts
const bytes = Buffer.from(text, 'utf8');
const key = process.env.AI_GATEWAY_API_KEY;
```

**Good:**

```ts
const bytes = new TextEncoder().encode(text);
const key =
  typeof process !== 'undefined' ? process.env.AI_GATEWAY_API_KEY : undefined;
```
