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

# Harness Runtime and Streaming Guidelines

Critical runtime fidelity and durable stream emission requirements for harness adapters under `packages/harness-*` (excluding legacy `HarnessV1` adapters). See `architecture/harness-adapter-requirements.md` for upstream feasibility policy.

## HRS-1: Preserve native instructions, skills, and built-in tool definitions

- **Severity**: blocker
- **Applies to**: All harness adapters (`packages/harness-*/src/**/*.ts`)

A harness adapter must configure its underlying harness so that it adheres to the real system instructions, built-in skills, and built-in tool definitions from that harness.

- Do not disable built-in tools unless explicitly requested via `activeTools` or `inactiveTools`.
- NEVER replace built-in tools with custom tool definitions. Replacing a built-in tool's execution callback itself is acceptable only where the underlying harness naturally supports that via a dedicated API surface.

## HRS-2: Emit stream parts only inside `context.effect()` callbacks

- **Severity**: blocker
- **Applies to**: All harness adapters (`packages/harness-*/src/**/*.ts`)

A harness adapter must only ever emit stream parts from within a `context.effect(...)` callback function so interrupted attempts can be cleanly retracted and replayed across durable drives.

- **Exception (in-sandbox harnesses only)**: In-sandbox harnesses (adapters declaring a sandbox `bootstrap`) may use `context.unsafeEmit()` as a stopgap only when emitting from within an effect callback is impossible.
- **Host-process harnesses**: A harness adapter whose runtime runs on the host must NEVER call `unsafeEmit`.

**Bad (host-process adapter):**

```ts
context.unsafeEmit({ type: 'text-delta', id, delta });
```

**Good:**

```ts
await context.effect({
  key: `model:${turnIndex}:${stepOrdinal}`,
  name: 'model',
  replay: 'value',
  input: { stepOrdinal },
  fn: async ({ emit }) => {
    emit({ type: 'text-delta', id, delta });
    return response;
  },
});
```
