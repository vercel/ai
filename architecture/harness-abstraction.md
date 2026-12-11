# Harness abstraction architecture

This document explains how harness agents, sandboxes, and harness adapters fit together in the AI SDK.
It starts with a high-level view and then describes the main decisions involved in adding a new harness adapter.

## High-level architecture

- **Harness agent**: user-facing agent runtime wrapper (`HarnessAgent`)
- **Harness specification**: `HarnessV1`
- **Sandbox template**: `HarnessSandboxTemplate` (alias of `Experimental_SandboxTemplate`), prepared by `experimental_createSandbox` or `experimental_lazySandbox` before a live session starts
- **Sandbox**: `Experimental_Sandbox` (created with `experimental_createSandbox`, lazily provisioned with `experimental_lazySandbox`, or attached via `experimental_getSandbox`)
- **Harness implementations**: provider-specific coding-agent adapters that implement `HarnessV1`

```mermaid
classDiagram
    class HarnessAgent
    class HarnessV1 {
      <<interface>>
    }
    class Experimental_SandboxTemplate {
      identity
      prepare(options)
    }
    class Experimental_Sandbox {
      <<interface>>
    }
    class Experimental_SandboxWorkspace {
      <<interface>>
    }
    class HarnessImplementationA
    class HarnessImplementationB

    HarnessAgent ..> HarnessV1 : uses
    HarnessAgent ..> Experimental_SandboxTemplate : produces via createHarnessSandboxTemplate
    Experimental_SandboxTemplate ..> Experimental_Sandbox : prepares
    Experimental_Sandbox *-- Experimental_SandboxWorkspace : workspace
    HarnessAgent ..> Experimental_Sandbox : passes to adapter
    HarnessV1 ..> Experimental_Sandbox : operates on
    HarnessImplementationA ..|> HarnessV1 : implements
    HarnessImplementationB ..|> HarnessV1 : implements
```

The caller creates, lazily configures, or reattaches a sandbox and passes it to `HarnessAgent.createSession({ sandbox })`.
It then prepares the per-session work directory and calls `HarnessV1.doStart()` with both the `sandbox` and `sessionWorkDir`.
Sandbox provisioning and lifecycle behavior are described in [Sandbox ownership and lifecycle](#sandbox-ownership-and-lifecycle).

The adapter must operate on that provided sandbox.

If an underlying runtime cannot be made to work against the sandbox supplied by the AI SDK harness framework, it is not suitable to be implemented as an AI SDK harness.

The adapter is the translation boundary between the native coding-agent runtime and the harness protocol.
It should expose native runtime output, tool calls, approvals, completion, and usage through the harness stream and control surfaces without leaking runtime-specific protocol details into `HarnessAgent`.

## Harness interfaces

- `HarnessV1` - [`packages/harness/src/v1/harness-v1.ts`](../packages/harness/src/v1/harness-v1.ts)
  - Describes one harness adapter.
  - Exposes a stable `harnessId`, built-in tool metadata, optional bootstrap recipe, optional lifecycle state schema, and `doStart()`.
- `HarnessV1Session` - [`packages/harness/src/v1/harness-v1-session.ts`](../packages/harness/src/v1/harness-v1-session.ts)
  - Represents one active harness session.
  - Handles prompt turns, continued turns, compaction, suspension, detach, stop, and destroy.

`HarnessSandboxTemplate` is the agent-layer alias of `Experimental_SandboxTemplate`. It and `Experimental_Sandbox` are sandbox contracts rather than harness adapter contracts. To implement a sandbox provider, see the [sandbox abstraction architecture doc](./sandbox-abstraction.md).

A harness implementer consumes the `sandbox` that `HarnessAgent` passes to `doStart()`; they do not implement sandbox interfaces.

## Sandbox ownership and lifecycle

Pass an `Experimental_Sandbox` to `createSession({ sandbox })` — either an eager handle from `experimental_createSandbox` / `experimental_getSandbox`, or a lazy handle from `experimental_lazySandbox`. When an adapter needs ports or outbound request transformations, use a sandbox provider that implements `doGetPortEndpoint` / `doAddRequestTransformations` (such as `@ai-sdk/sandbox-vercel`). Adapters that only need shell and filesystem access work with any `Experimental_Sandbox`. To resume, reattach the sandbox via `experimental_getSandbox` (resuming it first with `experimental_resumeSandbox` or `sandbox.resume()` if stopped) and supply it together with the harness lifecycle state.

Passing `sandbox` always leaves its lifecycle with the caller.
`HarnessAgent` does not stop or delete a caller-provided sandbox.

- Harnesses with a bootstrap recipe resolve the session work directory and apply the bootstrap recipe eagerly in `createSession()`.
- Harnesses without a bootstrap recipe defer setup (including lazy provisioning and default working directory resolution) until the first workspace operation.

### With a supplied sandbox

- `session.detach()`: Calls adapter `doDetach()`, or `doSuspendTurn()` for an unfinished turn; leaves the sandbox unchanged.
- `session.stop()`: Calls adapter `doStop()`, or `doSuspendTurn()` for an unfinished turn; leaves the sandbox unchanged.
- `session.destroy()`: Calls adapter `doDestroy()`; leaves the sandbox unchanged.

Explicit calls to `sandbox.stop()` or `sandbox.delete()` remain the caller's responsibility. These methods are not called by `HarnessAgentSession`, including when startup fails.

The adapter never owns the sandbox lifecycle.
It receives the `sandbox` through `HarnessV1.doStart()` and must not stop or delete it.

```mermaid
flowchart TD
    Template["HarnessAgent.getSandboxTemplate()"]
    Creator["experimental_createSandbox / experimental_lazySandbox applies template"]
    ProvidedCall["createSession({ sandbox }) with an eager or lazy Experimental_Sandbox"]
    Setup["HarnessAgent prepares sessionWorkDir and runs onSession"]
    Adapter["HarnessV1.doStart({ sandbox, sessionWorkDir })"]
    Runtime["Coding agent runtime"]

    Template --> Creator
    Creator --> ProvidedCall
    ProvidedCall --> Setup
    Setup --> Adapter
    Adapter --> Runtime

    style Template stroke:#66f,stroke-width:3px
    style ProvidedCall stroke:#6f6,stroke-width:3px
    style Setup stroke:#f9f,stroke-width:3px
```

## Adapter runtime placement

A harness adapter can be implemented in two broad shapes.

### Host-driven runtime

The preferred shape is a host-resident adapter that runs in the host Node.js process and uses the sandbox only as the workspace, filesystem, and shell target.
A host-driven harness implementation follows this approach:

- the agent runtime is created on the host,
- remote filesystem and shell operations are translated to `sandbox.workspace` calls,
- no bridge process is installed in the sandbox,
- no sandbox port is required.

If a harness adapter can be implemented so that it runs on the host and only operates on the sandbox, that is the preferable setup.
It keeps the sandbox smaller, avoids long-lived bridge transport, avoids port requirements, and makes credentials easier to keep on the host.

### Bridge-backed runtime

Some runtimes need to execute inside the sandbox because their SDK or CLI assumes local access to the working directory, local process state, or a runtime-specific home directory.
This is only necessary when those assumptions cannot be adapted at the host boundary.
A bridge-backed harness implementation follows this approach:

- the adapter declares or applies bootstrap files for an in-sandbox bridge,
- the bridge binds to a TCP port inside the sandbox (defaulting to port `4319` when `port` is not specified),
- the host connects to the bridge through an endpoint that routes to that port,
- the bridge drives the native SDK or CLI inside the sandbox,
- the adapter maps bridge messages to `HarnessV1StreamPart` events.

Bridge-backed adapters are valid when required by the underlying runtime. If so, the bridge must be installed in the sandbox and all interactions to the harness must happen through the bridge communication protocol.

Prefer using a sandbox provider that supports `ports` and `getPortEndpoint()` (such as `@ai-sdk/sandbox-vercel`).
Expose the bridge port (default `4319`) when creating the sandbox, and the adapter resolves the endpoint via `sandbox.getPortEndpoint({ port })`, converting `http(s):` URLs to `ws(s):`.

A bridge-backed adapter can alternatively work with a sandbox whose provider does not implement `doGetPortEndpoint` when both `port` and `portEndpoint` are passed to the harness adapter's constructor.
In that configuration, the caller is responsible for ensuring that `portEndpoint` routes to the bridge's in-sandbox `port`.
This setup is less preferable because the connection details live outside the sandbox contract, but it supports environments that cannot expose ports through the sandbox provider.

## Harness and sandbox interaction

Ideally, the harness runtime runs in the host environment and operates exclusively on the sandbox passed to it by `HarnessAgent`.

```mermaid
flowchart LR
    Host["Host process\nharness runtime"]
    Sandbox["Sandbox\nworkspace + shell"]

    Host -->|"Experimental_SandboxWorkspace APIs"| Sandbox
```

In practice, many coding-agent runtimes cannot run this way.
If the runtime SDK or CLI needs local workspace access, local process state, or a runtime-specific home directory, the harness must run inside the sandbox and use bridge mode for host communication.

```mermaid
flowchart LR
    Host["Host process\nharness adapter"]
    Bridge["Sandbox bridge"]
    Runtime["In-sandbox runtime"]
    Sandbox["Sandbox filesystem/processes"]

    Host -->|"sandbox.getPortEndpoint() or configured portEndpoint"| Bridge
    Bridge --> Runtime
    Runtime --> Sandbox
```

Bridge-backed harnesses must bootstrap the sandbox that is passed to them.
That bootstrap must be declared as a [`HarnessV1Bootstrap`](../packages/harness/src/v1/harness-v1-bootstrap.ts) recipe so the agent and sandbox templates can apply it consistently.

Call `agent.getSandboxTemplate()` for one adapter, or pass the same `sandboxConfig` you gave the `agent` to `createHarnessSandboxTemplate({ harnesses, sandboxConfig })`, to produce an `Experimental_SandboxTemplate` for one or more harness adapters. Both resolve recipes and a deterministic aggregate identity before returning. Pass that template to `experimental_createSandbox({ provider, template, ... })` or `experimental_lazySandbox({ provider, template, ... })`: if the provider implements `doPrepareTemplate`, core delegates template preparation so the provider can cache a snapshot; otherwise core creates a sandbox, runs `template.prepare({ sandbox, abortSignal })`, and deletes the sandbox if preparation fails.

The identity includes normalized `workDir`, `bootstrapHash`, and sorted harness recipe identities. The caller changes `bootstrapHash` when the bootstrap hook's side effects change. Recipe and successful-hook markers live under the sandbox's HOME, separate from the session work directory. `onSession` runs each time the agent acquires a session, not during template preparation.

## Filesystem boundaries

Treat `sessionWorkDir` as the user's session workspace.
Files that the user or runtime is expected to inspect, edit, or preserve as part of the working tree belong there.
Harness infrastructure does not.

Adapter-owned infrastructure should live in adapter-owned locations:

- bridge code, package installs, and marker files belong under the adapter bootstrap directory, such as `/tmp/harness/<harness-id>`;
- runtime discovery files belong under the runtime's home/config directory, such as `$HOME/.agents/skills`;
- bridge state should live in a separate adapter state directory, not as user-visible project content.

Do not write harness infrastructure into `sessionWorkDir`. For example, do not put harness-provided skills in `workdir/.agents/skills`, but place them in `$HOME/.agents/skills` instead.

## Authentication

Harness adapters should support flexible authentication options instead of assuming one provider-specific environment variable.
Prefer auth that can work with explicit adapter settings, host environment variables, AI Gateway, and OIDC tokens such as `VERCEL_OIDC_TOKEN`.
OIDC-backed auth is especially useful because it avoids long-lived static secrets.

Some adapters can resolve credentials from the runtime's native subscription on the host.
These adapters use native subscription credentials only when no applicable Gateway or direct credential is available. The `ai-gateway` mode and an `auth` environment object do not read native subscriptions.

### Credential handling

Model and provider credentials must not enter the sandbox.

- Host-driven adapters keep model and provider credentials on the host. Prefer this setup when the runtime can run on the host.
- Bridge-backed adapters should use credential brokering so the sandbox process receives only non-secret placeholders.

Bridge-backed adapters pass only a per-session public key into the sandbox for bridge authentication. The matching private key stays on the host.

Credential brokering requires a sandbox provider that implements `doAddRequestTransformations` (exposed as `sandbox.addRequestTransformations()`) and is strongly recommended. The adapter installs outbound HTTPS request transformations that match the placeholder and destination, then inject the real credential after the request leaves the sandbox security boundary.

On every brokered start or resume, bridge-backed adapters must call `resolveSandboxCredentialEnvironment` from `@ai-sdk/harness/utils`. It returns only currently present credential names, preserves sandbox-facing values for matching names, and generates placeholders for newly present names. Use that result in the sandbox environment and persist it in the next lifecycle state; build request transformations against the current host credentials.

When `addRequestTransformations()` is unavailable (throws `UnsupportedFunctionalityError`), adapters fall back to forwarding authentication values into the sandbox process. This is the only supported case in which real model or provider credentials may enter the sandbox. The adapter warns if a real credential remains in the forwarded environment. It does not warn if `credentialForwarding` replaces every real credential with a caller-managed value.

The optional `credentialForwarding` adapter setting provides advanced control over each value before it enters the sandbox. It receives a non-secret placeholder when credential brokering is available and the real credential otherwise; its return value is what the sandbox process receives. It does not restrict which credentials the adapter can discover or access on the host.

You can use the `credentialForwarding` setting if you handle credential brokering on your own, for example when using a sandbox provider that does not implement `addRequestTransformations()`:

- `credentialForwarding` allows you to inject custom placeholder credentials into the sandbox instead of the real credentials from environment variables.
- Alternatively, provide placeholder credentials in the environment variables themselves.

Never persist secrets in `sessionWorkDir`. Lifecycle state can contain bridge private keys or forwarded credentials, so callers must treat it as sensitive data and store and transmit it securely.

## Lifecycle and resume

A harness distinguishes between resuming a session and continuing a turn.

- **Resume a session** means re-opening an existing harness session from `resumeFrom`.
  The resume state may represent a between-turn handoff or include a nested `continueFrom` for an unfinished turn.
  When `continueFrom` is present, that turn must be continued before a new user turn can begin (see below).
- **Continue a turn** means recovering an in-flight turn that was interrupted after work had already started.
  The adapter must continue from a precise point in the active turn when possible.
  Bridge-backed adapters may be able to attach to a live runtime and replay buffered events; host-driven adapters may need to persist state and re-drive part of the work.

The adapter's `doSuspendTurn()` returns `continueFrom`, which `session.suspendTurn()` exposes directly. When `session.detach()` or `session.stop()` ends an in-flight turn, `HarnessAgent` constructs and returns `resumeFrom` containing that `continueFrom` state.

Adapters should return lifecycle payloads that are small, serializable, and specific to their `harnessId`.
If the payload has meaningful structure, expose `lifecycleStateSchema` so imported state can be validated before use.

In the harness abstraction layer, use `resume` only for sessions and `continue` only for turns.
