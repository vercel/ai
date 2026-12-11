# Sandbox Abstraction Architecture

This document explains the layered sandbox abstraction in the AI SDK.
For how `HarnessAgent` and harness adapters use these contracts, see the [harness abstraction architecture](./harness-abstraction.md).

## High-Level Architecture

The sandbox abstraction follows the same v4 provider pattern as language models, files, and batches:

| Layer             | Package                                               | Contents                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider spec     | `@ai-sdk/provider`                                    | `Experimental_SandboxProviderV4`, `Experimental_SandboxNotFoundError`, `Experimental_SandboxNotRunningError`                                                                                              |
| Consumer types    | `@ai-sdk/provider-utils`                              | `Experimental_Sandbox`, `Experimental_SandboxWorkspace`, `Experimental_SandboxTemplate`, `Experimental_SandboxProcess`                                                                                    |
| Core runtime      | `ai`                                                  | `experimental_createSandbox`, `experimental_lazySandbox`, `experimental_getSandbox`, `experimental_listSandboxes`, `experimental_stopSandbox`, `experimental_resumeSandbox`, `experimental_deleteSandbox` |
| Sandbox providers | `@ai-sdk/sandbox-vercel`, `@ai-sdk/sandbox-just-bash` | Concrete `Experimental_SandboxProviderV4` implementations                                                                                                                                                 |

## Provider Spec: `Experimental_SandboxProviderV4`

Providers implement `Experimental_SandboxProviderV4` directly (for sandbox-only packages like `@ai-sdk/sandbox-vercel` and `@ai-sdk/sandbox-just-bash`) or expose `experimental_sandbox(): Experimental_SandboxProviderV4` on a multi-capability provider. Core functions in `ai` accept both forms and resolve the `SandboxProviderV4` automatically.

- **Required lifecycle methods:** `doCreate`, `doGet`, `doDelete`
- **Optional lifecycle methods:** `doStop`, `doResume`, `doList`, `doPrepareTemplate`
- **Required workspace methods:** `doSpawn`, `doReadFiles`, `doWriteFiles`
- **Optional workspace methods:** `doRun` (core falls back to `doSpawn` when omitted)
- **Optional configuration methods:** `doGetPortEndpoint`, `doSetNetworkPolicy`, `doAddRequestTransformations`

Unimplemented optional methods throw `UnsupportedFunctionalityError` from `ai` Core.

## Consumer Surface: `Sandbox` vs. `SandboxWorkspace`

Core wraps `SandboxProviderV4` into two nested surfaces:

- **`Experimental_Sandbox`**: Full handle with `id: string | undefined`, lifecycle (`getStatus`, `stop`, `resume`, `delete`), configuration (`getPortEndpoint`, `setNetworkPolicy`, `addRequestTransformations`), and `workspace`.
- **`Experimental_SandboxWorkspace`**: Shell and filesystem surface (`spawn`, `run`, `readFiles`, `readFile`, `readTextFile`, `readBinaryFile`, `writeFiles`) without sandbox id, lifecycle, or network configuration.

When `experimental_sandbox` is passed to `generateText`, `streamText`, `ToolLoopAgent`, `WorkflowAgent`, or `HarnessAgent`, tools receive only `sandbox.workspace` via `experimental_sandboxWorkspace`.

## Lazy Provisioning

`experimental_lazySandbox` returns a normal `Experimental_Sandbox` synchronously with `id: undefined` until its first workspace or configuration call. Concurrent first calls share one creation. `stop()`, `resume()`, and `delete()` are no-ops if never provisioned, and `getStatus()` returns `'not-created'` without a network call. `onCreate({ sandbox })` fires once after provisioning with `sandbox.id` populated.

## Templates vs. Snapshots

- A **template** (`Experimental_SandboxTemplate`) is a provider-agnostic recipe (`{ identity, prepare }`).
- A **snapshot** (`snapshotId: string`) is an opaque, provider-specific artifact id.

`experimental_createSandbox` and `experimental_lazySandbox` accept either `template` or `snapshotId`, not both:

- If the provider implements `doPrepareTemplate`, core delegates template preparation to it (wrapping the builder id in a `Sandbox` before calling `template.prepare`) and then calls `doCreate({ ..., snapshotId })`.
- Otherwise, core calls `doCreate`, runs `template.prepare({ sandbox, abortSignal })`, and deletes the sandbox if preparation fails or aborts.

## Network Policy & Request Transformations

Network policy and request transformations are independent capabilities:

- **`setNetworkPolicy`** is set-only (`allow-all`, `deny-all`, or `custom` hosts/CIDRs).
- **`addRequestTransformations`** is additive so multiple callers (such as an application and a harness adapter) can inject credentials independently without clobbering each other's rules.

## Harness Integration

`HarnessAgent.createSession({ sandbox })` accepts any `Experimental_Sandbox` (eager or lazy):

- Harnesses with a bootstrap recipe resolve the session work directory and apply the bootstrap recipe eagerly in `createSession()`.
- Harnesses without a bootstrap recipe defer setup (and lazy provisioning / `defaultWorkingDirectory` resolution) until the first workspace operation.
- `createHarnessSandboxTemplate` produces an `Experimental_SandboxTemplate` that can be passed directly to `experimental_createSandbox` or `experimental_lazySandbox`.
- Bridge-backed harnesses default to port `4319` when `port` is omitted and convert `http(s):` port endpoint URLs to `ws(s):` in `resolveBridgeEndpoint`.
