# Harness abstraction architecture

This document explains how harness agents, worlds, sandbox sessions, and harness adapters fit together in the AI SDK.
It covers both the current `HarnessV2` specification (durable, log-driven) and the legacy `HarnessV1` specification, and describes the main decisions involved in adding a new harness adapter. For critical adapter rules, capability checklists, and upstream feasibility criteria, see [harness adapter requirements](./harness-adapter-requirements.md).

## High-level architecture

- **Harness agent**: user-facing agent runtime wrapper (`HarnessAgent`), exported as a single unified API from `@ai-sdk/harness/agent`
- **Harness specification**: `HarnessV2` (current) and `HarnessV1` (legacy)
- **World** (only relevant for `HarnessV2`): durable storage and queue backend (e.g. `@workflow/world-local`, `@workflow/world-vercel`, or an internal in-memory fallback when omitted) that backs each session's append-only log (`HarnessV2Log`) and output stream
- **Sandbox template**: `HarnessSandboxTemplate`, prepared by a sandbox session creator before a live session starts
- **Sandbox session**: `HarnessV1NetworkSandboxSession` (recommended when request transformations or network capabilities are needed) or the narrower `Experimental_SandboxSession`
- **Harness implementations**: provider-specific coding-agent adapters that implement `HarnessV2` (or legacy `HarnessV1`)

```mermaid
classDiagram
    class HarnessAgent
    class HarnessV2 {
      <<interface>>
      drive(options)
    }
    class HarnessV1 {
      <<interface>>
      doStart(options)
    }
    class World {
      <<interface>>
    }
    class HarnessSandboxTemplate {
      identity
      prepare(options)
    }
    class HarnessV1NetworkSandboxSession {
      <<interface>>
    }
    class Experimental_SandboxSession {
      <<interface>>
    }
    class HarnessV2Adapter
    class HarnessV1Adapter

    HarnessAgent ..> HarnessV2 : uses (durable engine)
    HarnessAgent ..> HarnessV1 : uses (legacy engine)
    HarnessAgent ..> World : persists log & stream (V2)
    HarnessAgent ..> HarnessSandboxTemplate : resolves bootstrap
    HarnessSandboxTemplate ..> Experimental_SandboxSession : prepares
    HarnessV1NetworkSandboxSession --|> Experimental_SandboxSession : extends
    HarnessAgent ..> Experimental_SandboxSession : resolves via getSandboxSession (V2) or passes directly (V1)
    HarnessV2 ..> Experimental_SandboxSession : operates on
    HarnessV1 ..> Experimental_SandboxSession : operates on
    HarnessV2Adapter ..|> HarnessV2 : implements
    HarnessV1Adapter ..|> HarnessV1 : implements
```

In `HarnessV2`, the caller configures `getSandboxSession({ sandboxId, abortSignal, getSandboxTemplate })` on `HarnessAgent` and passes a serializable `sandboxId` to `HarnessAgent.createSession({ sandboxId })`. On each drive, the engine resolves the sandbox session lazily, ensures the per-session work directory exists, and calls `HarnessV2.drive({ sessionId, context })`.
In legacy `HarnessV1`, the caller creates or reattaches a live `sandboxSession`, passes it to `HarnessAgent.createSession({ sandboxSession })`, and the engine calls `HarnessV1.doStart({ sandboxSession, sessionWorkDir })`.

The adapter must operate on that provided sandbox.

If an underlying runtime cannot be made to work against the sandbox supplied by the AI SDK harness framework, it is not suitable to be implemented as an AI SDK harness.

The adapter is the translation boundary between the native coding-agent runtime and the harness protocol.
It should expose native runtime output, tool calls, approvals, completion, and usage through the harness stream and control surfaces without leaking runtime-specific protocol details into `HarnessAgent`.

## V1 and V2 engine isolation

`@ai-sdk/harness` intentionally keeps the `HarnessV1` and `HarnessV2` agent engines completely separate in source while presenting a single public API to consumers:

- **Single exported public surface**: `HarnessAgent` and `HarnessAgentSettings` are exported from `@ai-sdk/harness/agent` in only one version ([`packages/harness/src/agent/harness-agent.ts`](../packages/harness/src/agent/harness-agent.ts)). At construction time, `HarnessAgent` inspects `settings.harness.specificationVersion`: when given a `HarnessV2` adapter (`specificationVersion: 'harness-v2'`), it instantiates the internal v2 engine and proxies all method calls through to it; when given a `HarnessV1` adapter, it runs the v1 engine.
- **Strict internal code separation**:
  - `packages/harness/src/agent/` and `packages/harness/src/agent/internal/` hold the v1 engine and shared public settings types.
  - `packages/harness/src/agent/v2/` and `packages/harness/src/agent/v2/internal/` hold the self-contained v2 engine.
  - Keeping these two trees isolated ensures bug fixes or maintenance work for legacy v1 adapters never accidentally regress v2, and v2 features never break v1 adapters.
- **Planned cleanup**: Once all remaining `HarnessV1` adapters have been migrated to `HarnessV2`, the v1 engine and `HarnessV1` specification will be removed and `packages/harness/src/agent/v2/` will be promoted to become the sole `HarnessAgent` implementation and API surface.

## Harness specifications

### `HarnessV2` (current)

- `HarnessV2` - [`packages/harness/src/v2/harness-v2.ts`](../packages/harness/src/v2/harness-v2.ts)
  - Describes one durable harness adapter (`specificationVersion: 'harness-v2'`).
  - Exposes a stable `harnessId`, typed `builtinTools` (with `canonicalTool` metadata and replay policies), `capabilities`, `authentication` declaration, optional `bootstrap` recipe, and `drive({ sessionId, context })`.
- `HarnessV2DriveContext` - [`packages/harness/src/v2/harness-v2-drive-context.ts`](../packages/harness/src/v2/harness-v2-drive-context.ts)
  - Passed to `drive()` for each execution pass of a session.
  - Provides the durable `log` (`HarnessV2Log`), `effect()` for recorded/replayable work and stream emission, `executeBuiltinTool()` / `gateBuiltinTool()`, `executeHostTool()`, `executeMcpTool()`, `finishStep()`, `finishTurn()`, `sandboxSession`, `sessionWorkDir`, `authentication()`, `stopAbortSignal`, and `yieldAbortSignal`.
- `HarnessV2Log` - [`packages/harness/src/v2/harness-v2-log.ts`](../packages/harness/src/v2/harness-v2-log.ts)
  - Read/append view of the session's durable event log (`getCurrentTurn()`, `getLatestTurn()`, `getUndeliveredSubmissions()`, recorded effects, and adapter-private events).

### `HarnessV1` (legacy)

- `HarnessV1` - [`packages/harness/src/v1/harness-v1.ts`](../packages/harness/src/v1/harness-v1.ts)
  - Describes one legacy harness adapter (`specificationVersion: 'harness-v1'`).
  - Exposes a stable `harnessId`, built-in tool metadata, optional bootstrap recipe, optional lifecycle state schema, and `doStart()`.
- `HarnessV1Session` - [`packages/harness/src/v1/harness-v1-session.ts`](../packages/harness/src/v1/harness-v1-session.ts)
  - Represents one active legacy harness session.
  - Handles prompt turns, continued turns, compaction, suspension, detach, stop, and destroy.

`HarnessSandboxTemplate` is the agent-layer alias of the sandbox contract `HarnessV1SandboxTemplate`. It and `HarnessV1NetworkSandboxSession` are sandbox contracts rather than harness adapter contracts. To implement a sandbox that supports the harness layer, see the [sandbox abstraction architecture doc](./sandbox-abstraction.md).

A harness implementer consumes the `sandboxSession` supplied by `HarnessAgent` (via `context.sandboxSession` in V2 or `doStart()` in V1); they do not implement sandbox session interfaces.

## Sandbox ownership and lifecycle

In `HarnessV2`, `HarnessAgent` resolves sandboxes lazily via the constructor's `getSandboxSession({ sandboxId, abortSignal, getSandboxTemplate })` callback whenever a drive executes (including background queue drives in another process). Callers pass only a serializable `sandboxId` to `agent.createSession({ sandboxId })` and retain full ownership of creating, resuming, stopping, or destroying sandboxes.

In legacy `HarnessV1`, callers pass a live `HarnessV1NetworkSandboxSession` (or `Experimental_SandboxSession`) directly to `createSession({ sandboxSession })`. Passing `sandboxSession` directly likewise leaves its lifecycle with the caller: `session.detach()`, `session.stop()`, and `session.destroy()` call the corresponding adapter hooks and leave the sandbox unchanged.

In both V1 and V2, the adapter never owns the sandbox lifecycle and must never stop or destroy the sandbox session it receives.

```mermaid
flowchart TD
    Template["getSandboxTemplate() (passed to getSandboxSession / agent.getSandboxTemplate())"]
    GetSandbox["getSandboxSession({ sandboxId, abortSignal, getSandboxTemplate }) creates or resumes sandbox"]
    CreateSession["createSession({ sandboxId }) (V2) / createSession({ sandboxSession }) (V1)"]
    Setup["HarnessAgent ensures sessionWorkDir"]
    Adapter["HarnessV2.drive({ sessionId, context }) / HarnessV1.doStart(...)"]
    Runtime["Coding agent runtime"]

    Template --> GetSandbox
    GetSandbox --> CreateSession
    CreateSession --> Setup
    Setup --> Adapter
    Adapter --> Runtime

    style Template stroke:#66f,stroke-width:3px
    style CreateSession stroke:#6f6,stroke-width:3px
    style Setup stroke:#f9f,stroke-width:3px
```

## Adapter runtime placement

A harness adapter can be implemented in two broad shapes.

### Host-driven runtime (preferred)

The preferred shape is a host-resident adapter that runs in the host Node.js process (or browser, when `capabilities.browserRuntime` is `true`) and uses the sandbox only as the workspace, filesystem, and shell target:

- the agent runtime is created on the host,
- remote filesystem and shell operations are translated to `sandboxSession` calls,
- all session state and artifacts are persisted exclusively in `HarnessV2Log`,
- no binary or bridge process is installed in the sandbox,
- no sandbox port is required.

Running on the host keeps the sandbox smaller, avoids transport/port requirements, enables browser compatibility where dependencies allow, and keeps credentials exclusively on the host.

### In-sandbox runtime

Some runtimes must execute inside the sandbox because their SDK or CLI assumes local access to the working directory, local process state, or a runtime-specific home directory that cannot be adapted at the host boundary.

- **In `HarnessV2`**: the adapter declares a `bootstrap` recipe that installs the pinned CLI/runtime inside the sandbox and communicates with it directly from the host over sandbox command stdio (no WebSocket bridge server and no exposed sandbox ports are required).
- **In legacy `HarnessV1`**: bridge-backed adapters install a bridge process inside the sandbox that binds to a TCP port (`ports: [4000]`), and the host connects via `getPortEndpoint()` (or an explicit `port` + `portEndpoint`).

## Harness and sandbox interaction

Ideally, the harness runtime runs in the host environment and operates exclusively on the sandbox session passed to it by `HarnessAgent`.

```mermaid
flowchart LR
    Host["Host process (or browser)\nharness runtime"]
    Sandbox["Sandbox\nworkspace + shell"]

    Host -->|"Experimental_SandboxSession APIs"| Sandbox
```

When the runtime SDK or CLI requires local workspace access or local process state, it runs inside the sandbox:

```mermaid
flowchart LR
    Host["Host process\nharness adapter"]
    Runtime["In-sandbox CLI / runtime"]
    Sandbox["Sandbox filesystem/processes"]

    Host -->|"Sandbox stdio (V2) / bridge port (V1)"| Runtime
    Runtime --> Sandbox
```

In-sandbox harnesses must declare their sandbox installation steps as a bootstrap recipe (`HarnessV2Bootstrap` / `HarnessV1Bootstrap`) so `HarnessAgent` and sandbox templates can apply them consistently.

Call `agent.getSandboxTemplate()` for one adapter, or pass the same `sandboxConfig` you gave the `agent` to `createHarnessSandboxTemplate({ harnesses, sandboxConfig })`, to prepare a sandbox template for multiple harness adapters. Both resolve recipes and a deterministic aggregate identity before returning. A sandbox creator calls `template.prepare({ session, abortSignal })` on a basic session, then persists the prepared filesystem when its SDK supports snapshots. A creator with no snapshot support prepares every fresh sandbox.

The identity includes normalized `workDir`, `bootstrapHash`, and sorted harness recipe identities. The caller changes `bootstrapHash` when the bootstrap hook's side effects change. Recipe and successful-hook markers live under the sandbox's HOME, separate from the session work directory. `onSession` runs each time the agent acquires a session, not during template preparation.

## Filesystem boundaries

Treat `sessionWorkDir` as the user's session workspace.
Files that the user or runtime is expected to inspect, edit, or preserve as part of the working tree belong there.
Harness infrastructure does not.

Adapter-owned infrastructure should live in adapter-owned locations:

- installed binaries, bridge code, package installs, and marker files belong under the adapter bootstrap directory, such as `/tmp/harness/<harness-id>`;
- runtime discovery files belong under the runtime's home/config directory, such as `$HOME/.agents/skills`;
- adapter state should live in `HarnessV2Log` (or, for legacy V1 bridges, in a separate adapter state directory), never as user-visible project content.

Do not write harness infrastructure into `sessionWorkDir`. For example, do not put harness-provided skills in `workdir/.agents/skills`, but place them in `$HOME/.agents/skills` instead.

## Authentication

In `HarnessV2`, authentication is configured uniformly on `HarnessAgent` via `settings.auth` (`'auto'`, `'ai-gateway'`, `'direct'`, `'login'`, an isolated `{ mode, env }` config, or an async per-session resolver for durable multitenant apps). Each adapter declares its supported authentication modes in `harness.authentication` and reads the resolved credentials via `await context.authentication()`.

In legacy `HarnessV1`, authentication is configured per adapter via `create*({ auth })`.

Prefer auth that works with AI Gateway and OIDC tokens such as `VERCEL_OIDC_TOKEN` to avoid long-lived static secrets. Native host subscription/OAuth stores are used only when explicitly opted in or when no Gateway/direct credential is present in `'auto'` mode.

### Credential handling

Model and provider credentials must never enter the sandbox.

- **Host-driven adapters** keep model and provider credentials exclusively on the host.
- **In-sandbox `HarnessV2` adapters** must use credential brokering: the sandbox process receives only non-secret placeholders, and the adapter installs outbound HTTPS request transformations via `sandboxSession.addRequestTransformations()` (using `createCredentialRequestTransformation` from `@ai-sdk/harness/utils`) to inject the real credential on the host boundary. If the sandbox does not support `addRequestTransformations()`, the V2 adapter must throw `HarnessCapabilityUnsupportedError` rather than forwarding real credentials.
- **Legacy `HarnessV1` bridge-backed adapters** prefer `addRequestTransformations()` with `resolveSandboxCredentialEnvironment`, and only fall back to direct forwarding (with a warning unless replaced via `credentialForwarding`) when `addRequestTransformations()` is unavailable.

Never persist secrets in `sessionWorkDir` or in `HarnessV2Log`.

## Lifecycle, durability, and resume

### `HarnessV2` durable log and drive model

In `HarnessV2`, a session is identified by three serializable IDs (`sessionId`, `sandboxId`, `runId`) backed by a `World`:

- Every user prompt, steering message, pause/continue/cancel request, tool approval response, client tool result, recorded effect, step completion, and turn completion is appended to the session's durable `HarnessV2Log`.
- Each `drive()` pass reads the log, replays already-recorded effects without re-executing them, retracts partial output from any interrupted attempt, and advances the open turn until it finishes, suspends (`approval` or `client-tool`), pauses (`pause()` or `stopWhen`), or yields on a serverless deadline (`yieldAbortSignal`).
- When configured with a durable `World`, background queue drives automatically pick up yielded or queued work in any process.
- An in-sandbox runtime can outlive the drive that started it. If a drive yields while the runtime runs built-in tool calls that were gated with `gateBuiltinTool()`, the adapter can leave the runtime running and call `handOver()` on each call's gate. The next drive reconnects with `sandboxSession.attach()`, gates the same calls again, and reports their outcome. This never runs a call twice. An adapter that hands calls over must record what it needs to reconnect in the log first, and must end the calls with `error()` if it cannot reconnect.
- When `world` is omitted (non-durable mode), session state lives in memory and can be persisted manually across requests using `agent.exportCheckpoint({ session, evict: true })` and `agent.createSession({ ..., resumeFrom: checkpoint })`.

### `HarnessV1` lifecycle and resume (legacy)

In `HarnessV1`, a harness distinguishes between resuming a session and continuing a turn:

- **Resume a session** means re-opening an existing harness session from `resumeFrom`.
  The resume state may represent a between-turn handoff or include a nested `continueFrom` for an unfinished turn.
- **Continue a turn** means recovering an in-flight turn that was interrupted after work had already started.

The adapter's `doSuspendTurn()` returns `continueFrom`, which `session.suspendTurn()` exposes directly. When `session.detach()` or `session.stop()` ends an in-flight turn, `HarnessAgent` constructs and returns `resumeFrom` containing that `continueFrom` state.

In the harness abstraction layer, use `resume` only for sessions and `continue` only for turns.
