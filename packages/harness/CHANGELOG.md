# @ai-sdk/harness

## 2.0.18

### Patch Changes

- ai@7.1.24

## 2.0.17

### Patch Changes

- 6e0b97f: Preserve trailing newlines in canonical work directory paths when loading repository instructions and skills, so containment checks and reads use the same pathname.
  - ai@7.1.23

## 2.0.16

### Patch Changes

- 7309a12: fix(harness): adopt fresher external login credentials over stale session-store tokens
- 8dad01b: fix(harness): preserve prompt context across steering-only turns
- Updated dependencies [fec9dbf]
  - ai@7.1.22

## 2.0.15

### Patch Changes

- b8fbc9d: chore(harness): clarify check for deprecated tool approval config and remove obsolete TODO comment
- Updated dependencies [5c62c90]
  - ai@7.1.21

## 2.0.14

### Patch Changes

- 60bb696: fix(harness): fix sandbox template DX so that the agent's templates can correctly be used in `getSandboxSession` callback
- Updated dependencies [a49fdd1]
  - ai@7.1.20

## 2.0.13

### Patch Changes

- c8bde59: feat(harness): clean up `HarnessV2` spec to always use `harnessOptions` instead of `providerOptions` except for the case where it's actually referring to provider options
- 8a7fb48: fix(harness): ensure `HarnessAgent` v2 captures performance telemetry durably
- 3698fd5: feat(harness): improve performance by combining sandbox bootstrap in a single command
- b6942d3: chore: annotate intentional direct JSON parsing for the new lint rule
- 41acb58: feat(harness): consistently use `harnessMetadata: HarnessV2Metadata` in spec instead of inaccurate `providerMetadata`
- 314f47b: feat(harness): improve performance by caching sandbox lookups during turn startup
- Updated dependencies [b6942d3]
- Updated dependencies [58718c8]
  - @ai-sdk/provider-utils@5.0.99
  - ai@7.1.19

## 2.0.12

### Patch Changes

- d2f44df: feat(harness): pass `providerOptions` on host tools through to the harness adapter
- c3e7b1f: fix(harness): fix clunky DX required in streaming API routes by fully supporting `reset-step` stream part
- Updated dependencies [b76cfed]
- Updated dependencies [f1338f1]
- Updated dependencies [c3e7b1f]
  - ai@7.1.18

## 2.0.11

### Patch Changes

- 7996f65: fix(harness): support `image-url` inputs in adapters where supported

## 2.0.10

### Patch Changes

- 03e8ce9: feat(harness): batch skill file writes into sandbox
- 0bf00e9: fix(harness): resolve an async tool input schema before sending it
- e6fb597: fix(harness): harden non-ASCII filesystem comparisons in the v2 layer
- e933b34: fix(harness): stop requiring approval for writes to non-ASCII names that cannot match a protected path
- 724e42c: feat(harness): support passing `providerOptions` to `HarnessAgent` to control AI SDK provider-specific behavior where supported by the underlying harness
- Updated dependencies [14e5a14]
- Updated dependencies [1e1b321]
- Updated dependencies [dd0b991]
- Updated dependencies [3297dfe]
- Updated dependencies [fdcbe05]
- Updated dependencies [9bd9af3]
- Updated dependencies [18f20c1]
- Updated dependencies [07cec96]
  - ai@7.1.17
  - @ai-sdk/provider-utils@5.0.98

## 2.0.9

### Patch Changes

- 714111f: Declare session starts and unfenced log writes as out of band so single-orchestrator Worlds accept them.
- b3496db: Resume interrupted World response streams after the last complete chunk so long-running turns continue without duplicate records.
- Updated dependencies [ea8c63b]
- Updated dependencies [94bffe0]
- Updated dependencies [ce6307f]
- Updated dependencies [0d9be52]
- Updated dependencies [645ac88]
- Updated dependencies [56d8d1e]
- Updated dependencies [61a6a13]
- Updated dependencies [e281018]
- Updated dependencies [9224ff8]
- Updated dependencies [4175d36]
  - ai@7.1.16
  - @ai-sdk/provider-utils@5.0.97

## 2.0.8

### Patch Changes

- 8dd6b7c: Quote skill descriptions when writing YAML frontmatter and disable Claude Code skill shell expansion so skills cannot bypass built-in tool approval policies.

## 2.0.7

### Patch Changes

- fd62755: feat(harness): expose new `createCredentialRequestTransformations()` helper for matching specific routes when credential brokering
- 86fbde9: Update `@vercel/oidc` to 6.0.4 to drop its bundled `zod` copy and reduce Node bundle size by ~90 KiB.
- Updated dependencies [824f1f5]
- Updated dependencies [bb46f0c]
  - ai@7.1.15

## 2.0.6

### Patch Changes

- 13b0b61: fix(harness): support Windows paths
- 20df747: feat(harness): support `deferLoading` on MCP servers config to ensure all its tools are not eagerly loaded where supported by the harness adapter
- Updated dependencies [808ed47]
- Updated dependencies [d4d07c1]
- Updated dependencies [85e5691]
- Updated dependencies [94e47c0]
- Updated dependencies [74b142e]
- Updated dependencies [81bdf5a]
- Updated dependencies [38a108e]
- Updated dependencies [298c5ff]
  - ai@7.1.14
  - @ai-sdk/provider-utils@5.0.96

## 2.0.5

### Patch Changes

- 4ed66cc: feat(harness): allow opting in to readonly host access for direct provider authentication too, e.g. to read API keys from a host credential store
- Updated dependencies [24f345b]
  - ai@7.1.13

## 2.0.4

### Patch Changes

- af18c7a: feat(harness): expose to harness adapters whether they are allowed to run ungated built-in tools
- Updated dependencies [56dde4b]
- Updated dependencies [56dde4b]
  - ai@7.1.12

## 2.0.3

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - ai@7.1.11
  - @ai-sdk/provider-utils@5.0.95

## 2.0.2

### Patch Changes

- a31efcf: fix(harness): bound local stream tap replay buffer
- 35f1d45: fix(harness): reduce World RPCs and add in-process stream tap for local drives
- e531299: Update `@vercel/oidc` to 6.0.3 so Gateway and Harness can refresh local project tokens through the Vercel CLI with a DPoP login.
  - ai@7.1.10

## 2.0.1

### Patch Changes

- Updated dependencies [105c6d3]
  - ai@7.1.9

## 2.0.0

### Major Changes

- 759022f: feat(harness): add `HarnessV2` specification focused on durable multitenant-friendly execution and update `HarnessAgent` around it

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [8f17ea9]
- Updated dependencies [96916f5]
- Updated dependencies [ea7d695]
- Updated dependencies [1a4307a]
- Updated dependencies [759022f]
- Updated dependencies [05fc2d1]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42
  - ai@7.1.8

## 1.0.211

### Patch Changes

- ai@7.1.7

## 1.0.210

### Patch Changes

- 8e609bb: fix(harness-claude-code): a host tool call that the bridge's MCP server rejected was still executed by the host, so Claude's retry ran the tool a second time. The host is now only asked to execute calls the MCP server accepts. A host tool result that arrives after the runtime already settled the call no longer keeps later steps of the turn from ending.
- Updated dependencies [0aa9b3f]
- Updated dependencies [f91a433]
  - ai@7.1.6
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 1.0.209

### Patch Changes

- Updated dependencies [958a7bf]
- Updated dependencies [9ac8756]
- Updated dependencies [d18fcc9]
- Updated dependencies [8f41d40]
- Updated dependencies [2a7964a]
  - ai@7.1.5
  - @ai-sdk/provider-utils@5.0.92

## 1.0.208

### Patch Changes

- 35d69c3: refactor(harness): centralize `isRecord` type guard across harness packages

## 1.0.207

### Patch Changes

- 8bb09aa: fix(harness-codex): forward `deferLoading` on host tools so Codex can load them through tool search
  - ai@7.1.4

## 1.0.206

### Patch Changes

- 93b8ff6: chore: remove unnecessary type arguments
- Updated dependencies [c1966ec]
- Updated dependencies [93b8ff6]
  - ai@7.1.4
  - @ai-sdk/provider-utils@5.0.91

## 1.0.205

### Patch Changes

- Updated dependencies [8706855]
- Updated dependencies [f4b9fb9]
- Updated dependencies [654dd0d]
- Updated dependencies [bbcb309]
- Updated dependencies [c7e6ee8]
  - ai@7.1.3
  - @ai-sdk/provider-utils@5.0.90

## 1.0.204

### Patch Changes

- c3bb1e4: Bound sandbox output that the harness reads during automatic setup

  `@ai-sdk/harness` setup now passes `maxOutputLength` to every sandbox command it runs on its own behalf and rejects truncated path output. Bootstrap marker checks probe for a marker's existence instead of reading its contents, so a reused or resumed sandbox cannot make the host buffer arbitrary shell output or file sizes.

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [f6c4ee4]
- Updated dependencies [4c55494]
  - ai@7.1.2
  - @ai-sdk/provider-utils@5.0.89

## 1.0.203

### Patch Changes

- Updated dependencies [b039b9a]
  - ai@7.1.1

## 1.0.202

### Patch Changes

- Updated dependencies [0a479ef]
- Updated dependencies [38fc845]
  - ai@7.1.0

## 1.0.201

### Patch Changes

- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88
  - ai@7.0.189

## 1.0.200

### Patch Changes

- d085810: chore(harness): remove deprecated harness sandbox API surfaces
- 6adfd2d: Use the sandbox supplied through `experimental_sandbox` for bash tool execution and descriptions. `createBashTool()` now returns synchronously without requiring a sandbox, and creates custom working directories during execution in the current sandbox.

  Resolve dynamic tool descriptions in `HarnessAgent` using the current tool context and sandbox before sending them to the runtime.

  - ai@7.0.188

## 1.0.199

### Patch Changes

- 8c87146: chore(harness): move utility functions incorrectly included in `harness/v1` layer into appropriate `harness/utils` layer
- Updated dependencies [db4d3bd]
- Updated dependencies [8246e9a]
- Updated dependencies [f958ef0]
- Updated dependencies [317a048]
- Updated dependencies [a13a1da]
  - ai@7.0.187
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 1.0.198

### Patch Changes

- 0f4f233: fix(harness): compare existing protected path components by filesystem identity in both bridge and sandbox checks. Require approval for case-variant creations and ambiguous missing Unicode names when filesystem equivalence cannot be established.
  - ai@7.0.186

## 1.0.197

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - ai@7.0.185

## 1.0.196

### Patch Changes

- 974e80e: fix(harness): harden `stopPreviousBridge` process listing and tree traversal
  - ai@7.0.184

## 1.0.195

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - ai@7.0.183

## 1.0.194

### Patch Changes

- Updated dependencies [aa7cb79]
- Updated dependencies [ac22e59]
  - @ai-sdk/provider-utils@5.0.84
  - ai@7.0.182

## 1.0.193

### Patch Changes

- 7fffff9: fix(harness): stream a host tool call that throws as a `tool-error` instead of a successful `tool-result` whose output is the error
- 3334b4d: fix(harness): stop the sandbox channel heartbeat from terminating a connection that is still receiving data, which trapped large bridge events on slow links in a reconnect-and-replay loop
- d84bf24: fix(harness-claude-code): stop the recorded bridge before respawning on a failed attach
  - ai@7.0.181

## 1.0.192

### Patch Changes

- Updated dependencies [d834c5b]
- Updated dependencies [7760e33]
- Updated dependencies [28d17e6]
- Updated dependencies [797dc02]
  - ai@7.0.181

## 1.0.191

### Patch Changes

- ai@7.0.180

## 1.0.190

### Patch Changes

- Updated dependencies [7e55599]
  - ai@7.0.179

## 1.0.189

### Patch Changes

- 04a8f38: fix(harness): keep silent sandbox bridge connections alive with WebSocket pings and reconnect when a peer stops responding, controllable via `keepAliveMs` option for bridge-backed harness adapters
- Updated dependencies [0b8cbfa]
- Updated dependencies [1d2c2ff]
- Updated dependencies [6815153]
- Updated dependencies [15bfd6b]
- Updated dependencies [15bfd6b]
- Updated dependencies [2613bb4]
- Updated dependencies [63593a7]
  - ai@7.0.178
  - @ai-sdk/provider-utils@5.0.83

## 1.0.188

### Patch Changes

- 679b5b5: Honor globally registered telemetry in HarnessAgent when no per-call telemetry settings are supplied.
- Updated dependencies [e403988]
- Updated dependencies [b792b56]
  - ai@7.0.177

## 1.0.187

### Patch Changes

- ai@7.0.176

## 1.0.186

### Patch Changes

- ai@7.0.175

## 1.0.185

### Patch Changes

- Updated dependencies [3bea041]
- Updated dependencies [30d35eb]
- Updated dependencies [fab7478]
- Updated dependencies [10ff0b1]
- Updated dependencies [718824c]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - ai@7.0.174
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 1.0.184

### Patch Changes

- Updated dependencies [3c09e00]
- Updated dependencies [f43ee39]
- Updated dependencies [7ce7ffc]
- Updated dependencies [f6809e3]
- Updated dependencies [2559173]
- Updated dependencies [f1de9cb]
  - ai@7.0.173

## 1.0.183

### Patch Changes

- 71bef69: feat(harness): require approval for sensitive workspace file changes in `allow-edits` permission mode
- Updated dependencies [6d50947]
- Updated dependencies [79d2004]
  - @ai-sdk/provider-utils@5.0.81
  - ai@7.0.172

## 1.0.182

### Patch Changes

- 1a94af3: Forward the `redactToolErrors` option in `toUIMessageStream` and `toUIMessageStreamResponse`.

  When the context validation of a host tool fails, the `tool-error` stream part now carries an error with the message that the runtime receives (`Tool context validation failed.`). Previously it carried the detailed validation error, which includes the context value. The detailed error is still passed to `onToolExecutionEnd`.

  When a host tool throws a value that is not an `Error` or a string, the `tool-error` stream part now carries the text that the runtime receives (`String(value)`), not the thrown value.

  Both changes apply to every consumer of the stream part: `fullStream`, step content, and the `onError` callback of a UI message stream, also when `redactToolErrors` is `true`.

- Updated dependencies [11323f9]
- Updated dependencies [2ebc78b]
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
- Updated dependencies [ceeee29]
- Updated dependencies [1a94af3]
  - ai@7.0.171
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 1.0.181

### Patch Changes

- Updated dependencies [91a67c2]
- Updated dependencies [84b1cb0]
  - ai@7.0.170

## 1.0.180

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
- Updated dependencies [d9dd2b7]
  - @ai-sdk/provider-utils@5.0.79
  - ai@7.0.169

## 1.0.179

### Patch Changes

- c849d37: feat(harness): use public-key cryptography instead of token for sandbox bridge communication
- 7f1c01e: feat(harness): export `encodeHarnessPathSegment` helper
- Updated dependencies [65aa669]
- Updated dependencies [8585d7e]
- Updated dependencies [88b9575]
  - ai@7.0.168
  - @ai-sdk/provider-utils@5.0.78

## 1.0.178

### Patch Changes

- Updated dependencies [9f37b45]
- Updated dependencies [404ce3b]
  - @ai-sdk/provider-utils@5.0.77
  - ai@7.0.167

## 1.0.177

### Patch Changes

- ai@7.0.166

## 1.0.176

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [883fcde]
- Updated dependencies [cab9c1f]
- Updated dependencies [6d21e8e]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - ai@7.0.165
  - @ai-sdk/provider@4.0.37

## 1.0.175

### Patch Changes

- 8e8033a: fix(harness): avoid deadlock on host tool approval pauses
- a54f0fd: fix(harness): abort a running turn when its host disconnects for good
  - ai@7.0.164

## 1.0.174

### Patch Changes

- 3bf70f8: Recover Claude Code turn starts lost on a dropped WebSocket connection using idempotent start identifiers. Bound the wait for the first turn event with `turnStartTimeoutMs` (120 seconds by default), and fail safely when reconnecting to an older bridge that has not accepted the start.

  Preserve first delivery of turns submitted during an idle reconnect, including on older bridges, without sending duplicate starts or treating an unsent start as lost.

  Clean up failed initial sends without leaving a delayed unhandled rejection, and replay pending steering only after the recovered start.

  `SandboxChannel.send` accepts `queueIfDisconnected: false` for callers that own reconnect replay; discarded frames do not invoke `onSent`. The default continues queueing frames.

- Updated dependencies [5d18351]
- Updated dependencies [8da48db]
- Updated dependencies [fd7e8a7]
- Updated dependencies [36802d4]
- Updated dependencies [933dae3]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [c389374]
- Updated dependencies [892af4d]
- Updated dependencies [892af4d]
- Updated dependencies [89aff56]
- Updated dependencies [1a1da8d]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - ai@7.0.163
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/provider-utils@5.0.75

## 1.0.173

### Patch Changes

- Updated dependencies [fa15312]
- Updated dependencies [857ca45]
- Updated dependencies [4d6d830]
  - @ai-sdk/provider-utils@5.0.74
  - ai@7.0.162

## 1.0.172

### Patch Changes

- 8a20b57: feat(harness): defer sandbox setup, and optionally sandbox creation, to first use for harnesses without a bootstrap recipe

  For a harness adapter that declares no sandbox bootstrap recipe (such as Pi), `HarnessAgent.createSession()` no longer runs the session's sandbox setup (`onBootstrap` when its marker is missing, the session work directory, and `onSession`) before the adapter starts. The setup runs on the first file, exec or spawn operation on the sandbox, and a failed setup is retried on the next one. Adapters with a recipe, such as Claude Code and Codex, keep setting up the sandbox in `createSession()`.

  `sandboxSession` also accepts a `HarnessAgentSandboxCreator`, `{ defaultWorkingDirectory, createSandboxSession }`, to defer creating the sandbox itself. For an adapter without a recipe, `createSandboxSession` runs on the first file, exec or spawn operation, so a session whose turns never touch the sandbox never creates it. For any other adapter, `createSession()` calls it right away.

- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - ai@7.0.161
  - @ai-sdk/provider-utils@5.0.73

## 1.0.171

### Patch Changes

- Updated dependencies [a71172d]
- Updated dependencies [cf27969]
- Updated dependencies [17b6923]
  - ai@7.0.160

## 1.0.170

### Patch Changes

- ai@7.0.159

## 1.0.169

### Patch Changes

- Updated dependencies [7716e18]
- Updated dependencies [8ba3a5c]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - ai@7.0.158
  - @ai-sdk/provider@4.0.35

## 1.0.168

### Patch Changes

- 033f8d9: fix(harness): preserve execution-denied outputs for denied host tool calls without invoking the tool's `toModelOutput` converter
- e7a8988: fix(harness): preserve differing runtime-native tool names in `providerMetadata[harnessId].nativeToolName` on tool calls and their approval requests
- 2c12e25: fix(harness): fix completed host tool results being silently lost when a WebSocket enters CLOSING before the channel detects the disconnect
- 6eab0f7: Fix turns hanging when a built-in tool approval and a host tool call share an assistant message. Pause for the approval without waiting for runtime echoes of completed host tools, preserving their results and original call metadata across consecutive approval pauses and session resumes until the runtime echo arrives, without executing them again or emitting duplicate results.
- Updated dependencies [0cc4921]
- Updated dependencies [61a315e]
- Updated dependencies [077cfb3]
- Updated dependencies [eb768e2]
  - ai@7.0.157
  - @ai-sdk/provider-utils@5.0.71

## 1.0.167

### Patch Changes

- ai@7.0.156

## 1.0.166

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [b6b9dca]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70
  - ai@7.0.155

## 1.0.165

### Patch Changes

- Updated dependencies [47236dd]
- Updated dependencies [c8e8866]
- Updated dependencies [e64ed82]
- Updated dependencies [1cf95c6]
  - ai@7.0.154
  - @ai-sdk/provider-utils@5.0.69

## 1.0.164

### Patch Changes

- a9837eb: feat(harness): provide shared utils for bridge-backed adapters to manage web socket connection and bridge handshake
- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - ai@7.0.153
  - @ai-sdk/provider-utils@5.0.68

## 1.0.163

### Patch Changes

- ai@7.0.152

## 1.0.162

### Patch Changes

- ai@7.0.151

## 1.0.161

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [8e18d59]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - ai@7.0.150
  - @ai-sdk/provider@4.0.33

## 1.0.160

### Patch Changes

- 10026d1: Add the `interrupted` finish reason for provider streams that end without a completion signal. Preserve partial output without introducing an error solely for interruption, and stop tool execution, agent continuation, and automatic UI follow-ups for interrupted responses, including late tool results and approvals. Provider detection and emission will be added separately.

  **Compatibility notice:** Adding `interrupted` to the public finish-reason types can break type checking after upgrading, even though this is a patch release. Exhaustive switches (for example, using an `assertNever` fallback) and mappings such as `Record<FinishReason, string>` must handle the new value. Update any custom validation or application logic that assumes the existing set of finish reasons is exhaustive.

  When providers begin emitting `interrupted`, a stream ending without a completion signal will preserve partial output and report this finish reason without emitting an error solely for the interruption. Applications that need to detect incomplete responses should check `finishReason === 'interrupted'` as well as their existing error handling.

- Updated dependencies [1727442]
- Updated dependencies [0a5d0e7]
- Updated dependencies [10026d1]
  - ai@7.0.149
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 1.0.159

### Patch Changes

- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65
  - ai@7.0.148

## 1.0.158

### Patch Changes

- Updated dependencies [66e74dc]
  - ai@7.0.147

## 1.0.157

### Patch Changes

- ca2a9f7: feat(harness): add `extractHarnessPromptContent()` helper and use it for image prompt support
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [3785b2e]
- Updated dependencies [ab8eb61]
  - ai@7.0.146
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 1.0.156

### Patch Changes

- ai@7.0.145

## 1.0.155

### Patch Changes

- Updated dependencies [60cc252]
- Updated dependencies [0ed59e2]
  - @ai-sdk/provider@4.0.30
  - ai@7.0.144
  - @ai-sdk/provider-utils@5.0.63

## 1.0.154

### Patch Changes

- Updated dependencies [8a5233b]
- Updated dependencies [894e130]
- Updated dependencies [0957554]
  - ai@7.0.143
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 1.0.153

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - ai@7.0.142
  - @ai-sdk/provider-utils@5.0.61

## 1.0.152

### Patch Changes

- Updated dependencies [2e89fa4]
- Updated dependencies [88ea0d7]
  - @ai-sdk/provider-utils@5.0.60
  - ai@7.0.141

## 1.0.151

### Patch Changes

- 6c65131: feat(harness): consistently support parallel and sequential tool approvals
- 1bebfcf: feat(harness): add support for tools with `toModelOutput()` transformation
- Updated dependencies [9523eb0]
  - ai@7.0.140

## 1.0.150

### Patch Changes

- 6617f11: fix(harness): preserve interleaved text and reasoning blocks by stream ID
- aae69cb: fix(harness): invoke UI stream step callbacks for HarnessAgent results
- a7a66f5: fix(harness): expose final-step reasoning through stream result accessors
- 52e3f53: fix(harness): preserve response message order across steps
- 6c0295c: fix(harness): preserve native tool result input and execution origin
  - ai@7.0.139

## 1.0.149

### Patch Changes

- Updated dependencies [eab278a]
- Updated dependencies [26d64e9]
- Updated dependencies [9667bf2]
- Updated dependencies [75b3ea2]
- Updated dependencies [69f4b82]
- Updated dependencies [e57803c]
- Updated dependencies [4c705d9]
- Updated dependencies [81663cc]
- Updated dependencies [5150d50]
- Updated dependencies [9aef724]
- Updated dependencies [7d0458b]
  - ai@7.0.138
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 1.0.148

### Patch Changes

- Updated dependencies [e27cc64]
  - ai@7.0.137

## 1.0.147

### Patch Changes

- Updated dependencies [7b5497c]
  - ai@7.0.136

## 1.0.146

### Patch Changes

- Updated dependencies [5ddbb70]
- Updated dependencies [7c40a09]
- Updated dependencies [4dbc902]
- Updated dependencies [ff18b73]
- Updated dependencies [9be846c]
  - ai@7.0.135
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 1.0.145

### Patch Changes

- Updated dependencies [8281ec4]
- Updated dependencies [46c2b05]
  - ai@7.0.134

## 1.0.144

### Patch Changes

- Updated dependencies [9184a35]
  - ai@7.0.133
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 1.0.143

### Patch Changes

- c4a5c8d: fix(harness): fix calculation for total turn token usage so that it is not just the last step usage
- 50ac48b: fix(harness): fix `raw` chunk emission to not start a step
- e8af189: fix(harness): ensure a dynamic tool with the same name as a currently inactive built-in tool can pass validation
- Updated dependencies [3ebefff]
  - ai@7.0.132

## 1.0.142

### Patch Changes

- ai@7.0.131

## 1.0.141

### Patch Changes

- Updated dependencies [6f6b9c0]
- Updated dependencies [d3bcad9]
  - ai@7.0.130
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 1.0.140

### Patch Changes

- 0af2f7c: chore: upgrade to TypeScript 6
- 4c6979c: fix(harness): preserve adapter warnings in agent stream results and declare
  their compatibility warning shapes
- Updated dependencies [fc1e19e]
- Updated dependencies [e37d213]
- Updated dependencies [5094ebd]
- Updated dependencies [73d8343]
- Updated dependencies [268225c]
- Updated dependencies [d83366e]
- Updated dependencies [34905a2]
- Updated dependencies [16ab882]
- Updated dependencies [f810ea3]
- Updated dependencies [19a127b]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - @ai-sdk/provider-utils@5.0.55
  - ai@7.0.129
  - @ai-sdk/provider@4.0.23

## 1.0.139

### Patch Changes

- e7da240: fix(harness): settle turn telemetry for errors and aborts
- Updated dependencies [0fe8c67]
- Updated dependencies [2959d35]
- Updated dependencies [0ca1ab9]
- Updated dependencies [d6b42fd]
- Updated dependencies [ed6e72d]
- Updated dependencies [59116e6]
- Updated dependencies [2136151]
  - ai@7.0.128
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 1.0.138

### Patch Changes

- Updated dependencies [158a718]
- Updated dependencies [bb8d33e]
- Updated dependencies [284dc11]
- Updated dependencies [ba8afe9]
  - ai@7.0.127

## 1.0.137

### Patch Changes

- Updated dependencies [4f3d236]
  - ai@7.0.126

## 1.0.136

### Patch Changes

- Updated dependencies [ff3dcef]
  - ai@7.0.125

## 1.0.135

### Patch Changes

- 8182916: chore(harness): minor code consistency cleanup without functional changes
- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - ai@7.0.124
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 1.0.134

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [05cdac6]
- Updated dependencies [4514fc1]
- Updated dependencies [ede5b89]
- Updated dependencies [2a625cf]
- Updated dependencies [50a26d5]
  - ai@7.0.123
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 1.0.133

### Patch Changes

- b2049fa: fix(harness): expose `resolveSandboxCredentialEnvironment()` helper in favor of `createSandboxCredentialEnvironment()` and use it across bridge backed adapters
- 11f0e71: feat (harness): add `HarnessAgentSession.readHistory({ since })` contract to return normalized session history, to implement per individual harness adapter
- 2b9195b: fix(harness): emit tool lifecycle events and results as each tool runs
- 446725d: fix(harness): surface detach failures and keep session handles usable
  - ai@7.0.122

## 1.0.132

### Patch Changes

- Updated dependencies [f3575f8]
- Updated dependencies [27ab8d4]
  - ai@7.0.122

## 1.0.131

### Patch Changes

- Updated dependencies [c5e90bb]
- Updated dependencies [c2511c1]
- Updated dependencies [868c475]
- Updated dependencies [119536f]
- Updated dependencies [9941f32]
  - ai@7.0.121
  - @ai-sdk/provider-utils@5.0.51

## 1.0.130

### Patch Changes

- Updated dependencies [b032d70]
- Updated dependencies [e21b98b]
  - ai@7.0.120

## 1.0.129

### Patch Changes

- e5aeb11: feat(harness): allow setting `HarnessAgent`'s `workDir` to "." to use the sandbox's default working directory
- d99d6dc: fix(harness): forward configured runtime context to callbacks and telemetry
- Updated dependencies [33e94ba]
- Updated dependencies [34d869e]
- Updated dependencies [e3605f6]
- Updated dependencies [def4df8]
- Updated dependencies [525efc5]
  - ai@7.0.119
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 1.0.128

### Patch Changes

- ai@7.0.118

## 1.0.127

### Patch Changes

- ai@7.0.117

## 1.0.126

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- 31742b9: feat(harness): refactor sandbox APIs for cleaner separation of concerns from harness layer, more intuitive DX regardless of how your sandbox is configured, and streamlined handling of sandbox templates/snapshots
- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - ai@7.0.116
  - @ai-sdk/provider-utils@5.0.49

## 1.0.125

### Patch Changes

- Updated dependencies [be877ff]
- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48
  - ai@7.0.115

## 1.0.124

### Patch Changes

- 40231b6: fix(harness): enforce tool input schemas at execution and consistently reject invalid inputs
- Updated dependencies [b5679a7]
- Updated dependencies [ca31b89]
  - ai@7.0.114

## 1.0.123

### Patch Changes

- 9c8c0c1: feat (harness): keep harness-generated state out of the sandbox workspace. The framework and every bridge adapter now resolve their generated state — bootstrap recipes and their dependencies (`.harness-bootstrap/…`) and per-session run state (`.agent-runs/…`) — through the new `harnessV1StateDirectory()` helper, which always resolves to a fixed directory (`~/.ai-sdk-harness`) under the sandbox's own HOME, never the sandbox's working directory. This is not configurable: every sandbox provider gets the same layout, so harness infrastructure never lands in a user-owned workspace. This changes the on-disk layout for every provider (a breaking change, acceptable given the experimental nature of this API) — sandboxes bootstrapped under the previous layout re-bootstrap once under the new path.
- 771e74b: chore: enable dead code lint rules
- 7115a3f: fix(harness): preserve buffered SandboxChannel event order without blocking selective listeners and forward Claude Code compaction events
- Updated dependencies [dcdb011]
- Updated dependencies [8f72832]
- Updated dependencies [fe07867]
- Updated dependencies [b74c0cb]
- Updated dependencies [a4b0940]
- Updated dependencies [2693319]
- Updated dependencies [c93ee90]
- Updated dependencies [771e74b]
  - ai@7.0.113
  - @ai-sdk/provider-utils@5.0.47

## 1.0.122

### Patch Changes

- Updated dependencies [9a98fd9]
- Updated dependencies [a0553d6]
- Updated dependencies [ffb0e76]
- Updated dependencies [fde0d66]
  - ai@7.0.112
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 1.0.121

### Patch Changes

- 3ea56bc: fix(harness): make bridge asset resolution compatible with Turbopack (and thus Next.js 16)
- Updated dependencies [31d24ce]
- Updated dependencies [a65bfd9]
  - ai@7.0.111

## 1.0.120

### Patch Changes

- ai@7.0.110

## 1.0.119

### Patch Changes

- 125f493: fix(harness): forward validated `toolsContext` to host-executed tools in alignment with `ToolLoopAgent`
- Updated dependencies [0343bb1]
- Updated dependencies [2b105fa]
- Updated dependencies [125f493]
  - ai@7.0.109

## 1.0.118

### Patch Changes

- d975097: feat(harness): add `AbortSignal` to `SandboxChannel.connect`, plus a `sleep()` helper function
- b2baeba: fix(harness): preserve work directory text inside longer path segments
- Updated dependencies [3f6852a]
- Updated dependencies [6317504]
- Updated dependencies [3cb2dcd]
- Updated dependencies [ccf98e7]
  - ai@7.0.108

## 1.0.117

### Patch Changes

- Updated dependencies [79681c4]
- Updated dependencies [98c7275]
- Updated dependencies [2973485]
- Updated dependencies [a105059]
- Updated dependencies [31532f3]
- Updated dependencies [e61cbd8]
- Updated dependencies [8ade040]
- Updated dependencies [970a01e]
- Updated dependencies [85539c5]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
- Updated dependencies [611d301]
- Updated dependencies [c415657]
  - ai@7.0.107
  - @ai-sdk/provider-utils@5.0.45

## 1.0.116

### Patch Changes

- Updated dependencies [4775577]
- Updated dependencies [6696728]
- Updated dependencies [09516a1]
- Updated dependencies [1aef01e]
- Updated dependencies [9c1ea74]
- Updated dependencies [107343a]
- Updated dependencies [03c3e33]
- Updated dependencies [5d42ebd]
- Updated dependencies [4a67783]
- Updated dependencies [1058ed5]
- Updated dependencies [84f5d1b]
- Updated dependencies [2d53a5d]
- Updated dependencies [2a5ed55]
- Updated dependencies [0455398]
  - ai@7.0.106
  - @ai-sdk/provider-utils@5.0.44

## 1.0.115

### Patch Changes

- Updated dependencies [6982e9d]
  - ai@7.0.105

## 1.0.114

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [227f3b0]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - ai@7.0.104
  - @ai-sdk/provider@4.0.17

## 1.0.113

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [25a0447]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - ai@7.0.103
  - @ai-sdk/provider@4.0.16

## 1.0.112

### Patch Changes

- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
- Updated dependencies [8b92ba9]
- Updated dependencies [4b306c2]
- Updated dependencies [4b306c2]
  - @ai-sdk/provider@4.0.15
  - ai@7.0.102
  - @ai-sdk/provider-utils@5.0.41

## 1.0.111

### Patch Changes

- Updated dependencies [6aa7c54]
  - ai@7.0.101

## 1.0.110

### Patch Changes

- Updated dependencies [6431635]
  - ai@7.0.100

## 1.0.109

### Patch Changes

- Updated dependencies [615ac89]
  - ai@7.0.99

## 1.0.108

### Patch Changes

- 4d1bf28: feat(harness): support `instructions` on `HarnessAgent` to be a `SystemModelMessage` for parity with `ToolLoopAgent`
- cdc12a1: feat(harness): add support for using adapter-native subscriptions where available
- d70a334: feat(workflow-harness): automatically persist validated `HarnessAgent` output in workflow results
- 81ba84c: fix(harness): preserve completed host tool results across turn suspension and session finalization
- Updated dependencies [5ec21a6]
- Updated dependencies [db59d78]
- Updated dependencies [7469a3b]
- Updated dependencies [f87bf07]
- Updated dependencies [bc5cb7a]
- Updated dependencies [a5f449a]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/provider@4.0.14
  - ai@7.0.98
  - @ai-sdk/provider-utils@5.0.40

## 1.0.107

### Patch Changes

- Updated dependencies [ef3bac4]
- Updated dependencies [9942196]
  - ai@7.0.97
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/provider-utils@5.0.39

## 1.0.106

### Patch Changes

- Updated dependencies [912fb01]
- Updated dependencies [c595e6e]
  - @ai-sdk/provider@4.0.12
  - ai@7.0.96
  - @ai-sdk/provider-utils@5.0.38

## 1.0.105

### Patch Changes

- Updated dependencies [27f6d7a]
  - ai@7.0.95

## 1.0.104

### Patch Changes

- c04ded8: chore(harness): remove formerly deprecated `model` and `modelId` config on harness adapter settings
  - ai@7.0.94

## 1.0.103

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [36b3364]
- Updated dependencies [45099da]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - ai@7.0.94
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/provider-utils@5.0.37

## 1.0.102

### Patch Changes

- fe86f8f: feat(harness): support established lifecycle callbacks from `ToolLoopAgent` on `HarnessAgent` too
- 255cccf: feat(harness): add `writeInstructions` helper and support filesystem based `instructionsMapping` in ACP backed harness adapters
- eeed977: feat(harness): allow passing arbitrary headers with inference requests via `headers` property in `HarnessAgentSettings`
- a39c8bf: chore(harness): clarify `writeSkills` helper intent to require materializing skills in HOME directory
- Updated dependencies [df6c009]
- Updated dependencies [6ee74a3]
- Updated dependencies [f13d371]
- Updated dependencies [d4485fe]
- Updated dependencies [4f201cc]
- Updated dependencies [8cdb2a7]
- Updated dependencies [0f2281e]
- Updated dependencies [fc8e8ac]
- Updated dependencies [ee8391e]
  - ai@7.0.93

## 1.0.101

### Patch Changes

- 951c54d: feat(harness): support `askUserQuestions` tool including support for normalization across harness adapters
- Updated dependencies [a51cc94]
- Updated dependencies [d1904d3]
- Updated dependencies [84e5a79]
- Updated dependencies [a8e8ad0]
  - ai@7.0.92

## 1.0.100

### Patch Changes

- 0c37bf0: fix(harness): avoid warning about lack of credential brokering support when `credentialForwarding` callback is used to replace all credentials with ephemeral fake secrets
- Updated dependencies [802af1e]
  - ai@7.0.91

## 1.0.99

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36
  - ai@7.0.90

## 1.0.98

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35
  - ai@7.0.89

## 1.0.97

### Patch Changes

- Updated dependencies [8b6b756]
- Updated dependencies [e07b577]
  - ai@7.0.88

## 1.0.96

### Patch Changes

- c0c7fac: feat(harness): add reusable `createReadBridgeAsset()` helper function
- Updated dependencies [850d863]
  - ai@7.0.87

## 1.0.95

### Patch Changes

- 371e954: feat(harness): add `createBridgeToken()` and `withBridgeToken()` helpers for bridge backed harness adapters
- 87b4858: feat(harness): enhance per-turn telemetry with recently added per-turn configuration data
- Updated dependencies [11109ae]
  - ai@7.0.86

## 1.0.94

### Patch Changes

- 8961fde: feat(harness): allow changing `model` between turns via call options
- eb59f2a: fix(harness): ensure harness adapters can stream tool input deltas before the complete tool call arrives
- Updated dependencies [55a9981]
- Updated dependencies [dd32de2]
- Updated dependencies [aa45741]
- Updated dependencies [cc29073]
  - ai@7.0.85
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 1.0.93

### Patch Changes

- cc9f6ce: fix(harness): stop diagnosing caller-initiated aborts as bridge errors, and serialize bridge turns so a start racing an aborted turn's teardown no longer overlaps it (bounded by a teardown grace period, after which the start proceeds as before)
- 7608210: feat(harness): add `model` parameter to `HarnessAgent` instead of having each harness adapter support it on their own constructor functions
- 6f8a2d7: fix (harness): ensure the harness bootstrap recipe on resumed sessions too. The marker is keyed by recipe identity, so a resume whose bootstrap is already current costs one file read, while a resume into a sandbox bootstrapped by an older adapter build — a snapshot that outlived the harness version that made it — is re-bootstrapped instead of running a stale bridge against a newer host.
- 14d4fc0: feat(harness): allow changing harness settings between turns via `prepareCall()` support on `HarnessAgent`
- Updated dependencies [6669d69]
- Updated dependencies [a6463ca]
- Updated dependencies [e604532]
- Updated dependencies [90192f1]
  - ai@7.0.84
  - @ai-sdk/provider-utils@5.0.33

## 1.0.92

### Patch Changes

- e0d7cfb: feat(harness): allow harness sessions to optionally authenticate from an isolated environment supplied through the `auth` option, and remove support for the formerly deprecated legacy auth options types
  - ai@7.0.83

## 1.0.91

### Patch Changes

- Updated dependencies [8dd86a9]
- Updated dependencies [fda13b3]
- Updated dependencies [957146c]
- Updated dependencies [ce6849a]
  - ai@7.0.83

## 1.0.90

### Patch Changes

- 0e590d2: feat(harness): harden credential brokering to only apply with correct ephemeral secret
- Updated dependencies [3e125ba]
  - ai@7.0.82
  - @ai-sdk/provider-utils@5.0.32

## 1.0.89

### Patch Changes

- ai@7.0.81

## 1.0.88

### Patch Changes

- 32349cc: Surface every host tool approval request when a Pi step emits multiple tool calls.
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
- Updated dependencies [eed7950]
  - @ai-sdk/provider-utils@5.0.31
  - ai@7.0.80

## 1.0.87

### Patch Changes

- 8a15038: feat(harness): add `credentialForwarding` setting to bridge backed harness adapters for granular control
- Updated dependencies [b251584]
- Updated dependencies [591d25b]
- Updated dependencies [9de0baf]
  - ai@7.0.79
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 1.0.86

### Patch Changes

- Updated dependencies [96970bb]
  - ai@7.0.78

## 1.0.85

### Patch Changes

- fa6af57: fix(harness): emit builtin tool results after approval continuations
- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29
  - ai@7.0.77

## 1.0.84

### Patch Changes

- Updated dependencies [c6d57f3]
- Updated dependencies [677a707]
  - ai@7.0.76

## 1.0.83

### Patch Changes

- Updated dependencies [8978ad8]
  - ai@7.0.75

## 1.0.82

### Patch Changes

- ai@7.0.74

## 1.0.81

### Patch Changes

- 7f50d28: feat(harness): make `destroy` on `HarnessV1NetworkSandboxSession` mandatory
  - ai@7.0.73

## 1.0.80

### Patch Changes

- ai@7.0.72

## 1.0.79

### Patch Changes

- Updated dependencies [9a37469]
  - ai@7.0.71

## 1.0.78

### Patch Changes

- eace6fb: feat(harness): add experimental support for steering agent conversations mid-turn
- c0595b4: feat(harness): support passing a filesystem and process restricted sandbox session to `HarnessAgentSession`, using fallbacks in favor of the preferred network sandbox session methods

## 1.0.77

### Patch Changes

- Updated dependencies [e6087c9]
- Updated dependencies [9566914]
- Updated dependencies [b181020]
- Updated dependencies [7054073]
- Updated dependencies [a828527]
- Updated dependencies [d3cc3fe]
  - @ai-sdk/provider-utils@5.0.28
  - ai@7.0.70

## 1.0.76

### Patch Changes

- fc1970b: feat(harness): allow passing caller-owned `sandboxSession` to `HarnessAgent.createSession()` and in that case allow omitting the then unnecessary `sandbox` arg from `HarnessAgent` constructor
  - ai@7.0.69

## 1.0.75

### Patch Changes

- d300737: fix(harness): keep the runtime's error message on failed provider-executed tool results
  - ai@7.0.68

## 1.0.74

### Patch Changes

- ai@7.0.67

## 1.0.73

### Patch Changes

- 62a9c2a: feat(harness): add support for structured output to `HarnessAgent` via `output` property
- d25cae2: fix(harness): claim the bridge event stream on start/resume instead of on connect

## 1.0.72

### Patch Changes

- 69bb613: feat(harness): support request transformations in network sandbox abstraction and use it to apply credential brokering when available
- 52bc889: feat(harness): add `getPortEndpoint()` as more comprehensive replacement to `getPortUrl()` (now deprecated) in `HarnessV1NetworkSandboxSession`
- 4cd4989: chore(harness): decouple bridge based harness bootstrap recipe logic from dynamic params and enforce unique harnesses in `prepareSandboxForHarness()` helper
- Updated dependencies [0782259]
- Updated dependencies [2fd1214]
  - ai@7.0.66

## 1.0.71

### Patch Changes

- 8d717b3: Execute independent host tool calls concurrently within a harness step.
- Updated dependencies [dc8caae]
- Updated dependencies [72ec74f]
- Updated dependencies [c5b0515]
  - ai@7.0.65

## 1.0.70

### Patch Changes

- ai@7.0.64

## 1.0.69

### Patch Changes

- Updated dependencies [d0a5807]
- Updated dependencies [dcf33e8]
  - ai@7.0.63

## 1.0.68

### Patch Changes

- Updated dependencies [e0bcf52]
  - ai@7.0.62

## 1.0.67

### Patch Changes

- Updated dependencies [326054b]
- Updated dependencies [975bb28]
- Updated dependencies [7fbfc6d]
  - ai@7.0.61
  - @ai-sdk/provider-utils@5.0.27

## 1.0.66

### Patch Changes

- 9ee30bf: fix(harness): pass instructions appended to system / developer prompt instead of using the workaround of first user prompt
- Updated dependencies [79c52ef]
  - ai@7.0.60

## 1.0.65

### Patch Changes

- a03ff6c: feat(harness): add support for per-harness MCP servers
- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26
  - ai@7.0.59

## 1.0.64

### Patch Changes

- Updated dependencies [72ad23f]
- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - ai@7.0.58
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25

## 1.0.63

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - ai@7.0.57

## 1.0.62

### Patch Changes

- 25c9120: Expose provider metadata on language-model-call end callbacks and telemetry spans.
- Updated dependencies [25c9120]
- Updated dependencies [89080c8]
- Updated dependencies [79d6195]
  - ai@7.0.56

## 1.0.61

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - ai@7.0.55
  - @ai-sdk/provider-utils@5.0.23

## 1.0.60

### Patch Changes

- Updated dependencies [a6b17a2]
- Updated dependencies [5615eb7]
- Updated dependencies [36a3ff6]
  - ai@7.0.54

## 1.0.59

### Patch Changes

- 81bcf2e: feat(harness): add `HarnessBridgeCapabilityUnsupportedError` for bridge code that needs to flag missing capability
- Updated dependencies [cd0177b]
- Updated dependencies [2b60826]
- Updated dependencies [a09fdef]
  - ai@7.0.53
  - @ai-sdk/provider-utils@5.0.22

## 1.0.58

### Patch Changes

- Updated dependencies [3836a85]
- Updated dependencies [1bec07d]
  - ai@7.0.52
  - @ai-sdk/provider-utils@5.0.21

## 1.0.57

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - ai@7.0.51

## 1.0.56

### Patch Changes

- Updated dependencies [79e133c]
- Updated dependencies [da64b51]
  - @ai-sdk/provider@4.0.5
  - ai@7.0.50
  - @ai-sdk/provider-utils@5.0.19

## 1.0.55

### Patch Changes

- 2c0a8aa: fix(harness): remove unused and unnecessary `workingDirectory` property from `HarnessV1BootstrapCommand`
- 861d423: feat(harness): improve harness sandbox auth error handling and expose `getHarnessErrorMessage()` helper
- 8f10600: fix(harness): rename harness bridge `detach` to `stop` and `shutdown` to `destroy` for clarity
  - ai@7.0.49

## 1.0.54

### Patch Changes

- ai@7.0.48

## 1.0.53

### Patch Changes

- bdde5d9: fix(harness): avoid placing harness bootstrap files in `/tmp` and instead use sandbox working directory
- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - ai@7.0.47

## 1.0.52

### Patch Changes

- ai@7.0.46

## 1.0.51

### Patch Changes

- 226a679: fix(harness): emit the final result or error after an approved host tool continuation executes.
- Updated dependencies [d6ce0ee]
- Updated dependencies [fa95504]
- Updated dependencies [349afe7]
  - ai@7.0.45
  - @ai-sdk/provider-utils@5.0.17

## 1.0.50

### Patch Changes

- Updated dependencies [015acb4]
  - ai@7.0.44

## 1.0.49

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - ai@7.0.43

## 1.0.48

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [60f97f6]
- Updated dependencies [6a5bdff]
- Updated dependencies [6de2ec1]
  - @ai-sdk/provider-utils@5.0.15
  - ai@7.0.42

## 1.0.47

### Patch Changes

- Updated dependencies [2e2224b]
  - ai@7.0.41

## 1.0.46

### Patch Changes

- Updated dependencies [c3782a6]
  - ai@7.0.40

## 1.0.45

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [09a52cb]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - ai@7.0.39

## 1.0.44

### Patch Changes

- Updated dependencies [7bd6bdd]
- Updated dependencies [1e2f324]
  - ai@7.0.38
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/provider-utils@5.0.13

## 1.0.43

### Patch Changes

- a9a22e1: fix(harness): fix telemetry end events to report `final-step` text and reasoning for multi-step turns
- 9e4e816: fix(harness): avoid emitting `onTurnFinished` / `onTurnFailed` when turn is suspended mid-flight
- ea3063f: fix(harness): remove broken bridge `channel.interrupt()` layer and its usage

## 1.0.42

### Patch Changes

- ai@7.0.37

## 1.0.41

### Patch Changes

- a94425b: fix(harness): ensure harness telemetry hooks are awaited before stream processing continues
- 2de0611: fix(harness): avoid incorrectly marked invalid tool calls due to `dynamic` flag being dropped
- Updated dependencies [7fa85b2]
  - ai@7.0.36

## 1.0.40

### Patch Changes

- 59a2306: fix(harness): execute host tools through telemetry context wrappers
- 5f65e61: feat(harness): add support for `stopWhen` control to `HarnessAgent` (e.g. `isStepCount(1)`)
- Updated dependencies [7f6650b]
- Updated dependencies [106ea59]
  - ai@7.0.35

## 1.0.39

### Patch Changes

- 86a84c9: fix(harness): settle a turn aborted by the caller's abortSignal with an `abort` stream part instead of an AbortError `error` part, matching `streamText`'s abort contract
  - ai@7.0.34

## 1.0.38

### Patch Changes

- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
- Updated dependencies [e808fa5]
- Updated dependencies [33647d7]
  - @ai-sdk/provider-utils@5.0.12
  - ai@7.0.33

## 1.0.37

### Patch Changes

- b460541: fix(harness): properly support client-side / host-side tools and handle unfinished turn semantics
- 079591e: fix (harness): emit the message-level `start` part on HarnessAgent streams so `toUIMessageStream` persistence mode can inject the response message id
- Updated dependencies [6cd7c74]
- Updated dependencies [e35bcae]
- Updated dependencies [a4eb3f3]
  - ai@7.0.32

## 1.0.36

### Patch Changes

- Updated dependencies [70f18c3]
- Updated dependencies [cd06458]
  - ai@7.0.31
  - @ai-sdk/provider-utils@5.0.11

## 1.0.35

### Patch Changes

- ai@7.0.30

## 1.0.34

### Patch Changes

- ai@7.0.29

## 1.0.33

### Patch Changes

- Updated dependencies [0bc8d4f]
  - ai@7.0.28

## 1.0.32

### Patch Changes

- Updated dependencies [ac01b79]
- Updated dependencies [31c7be8]
- Updated dependencies [2696562]
  - ai@7.0.27
  - @ai-sdk/provider-utils@5.0.10

## 1.0.31

### Patch Changes

- Updated dependencies [27d294d]
  - ai@7.0.26

## 1.0.30

### Patch Changes

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [7805e4a]
- Updated dependencies [f8e82fd]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9
  - ai@7.0.25

## 1.0.29

### Patch Changes

- Updated dependencies [e193290]
- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8
  - ai@7.0.24

## 1.0.28

### Patch Changes

- Updated dependencies [930f949]
  - ai@7.0.23

## 1.0.27

### Patch Changes

- Updated dependencies [8f89c25]
  - ai@7.0.22

## 1.0.26

### Patch Changes

- Updated dependencies [308a519]
  - ai@7.0.21

## 1.0.25

### Patch Changes

- 44e988a: fix(harness): fix harness tool approval regression

## 1.0.24

### Patch Changes

- Updated dependencies [b9ac19f]
- Updated dependencies [a4186d6]
  - ai@7.0.20

## 1.0.23

### Patch Changes

- 39c8276: fix(harness): improve opaque sandbox bridge error handling
- 91fe6d8: fix(harness): emit `finish-step` stream parts correctly per the underlying model steps
- 0be5014: fix(harness): fix obsolete portions of harness package readme

## 1.0.22

### Patch Changes

- Updated dependencies [be7f05a]
- Updated dependencies [ee55a07]
- Updated dependencies [aad737d]
- Updated dependencies [0f93c57]
  - ai@7.0.19
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/provider-utils@5.0.7

## 1.0.21

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6
  - ai@7.0.18

## 1.0.20

### Patch Changes

- b7aa06a: fix(harness): include step numbers on harness step-end telemetry events.
  - ai@7.0.17

## 1.0.19

### Patch Changes

- Updated dependencies [a8f9b6d]
  - ai@7.0.16

## 1.0.18

### Patch Changes

- ai@7.0.15

## 1.0.17

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - ai@7.0.14
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5

## 1.0.16

### Patch Changes

- ai@7.0.13

## 1.0.15

### Patch Changes

- Updated dependencies [ecfeb6f]
- Updated dependencies [a193137]
- Updated dependencies [c6f5e62]
  - ai@7.0.12
  - @ai-sdk/provider-utils@5.0.4

## 1.0.14

### Patch Changes

- Updated dependencies [0a87626]
  - ai@7.0.11

## 1.0.13

### Patch Changes

- Updated dependencies [8c616f0]
  - ai@7.0.10
  - @ai-sdk/provider-utils@5.0.3

## 1.0.12

### Patch Changes

- 7859cea: feat(harness): add tool filtering via `activeTools` and `inactiveTools`
- c857346: feat(harness): add utility functions for certain duplicated layers in harnesses

## 1.0.11

### Patch Changes

- ai@7.0.9

## 1.0.10

### Patch Changes

- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - ai@7.0.8
  - @ai-sdk/provider-utils@5.0.2

## 1.0.9

### Patch Changes

- Updated dependencies [d598481]
  - ai@7.0.7

## 1.0.8

### Patch Changes

- Updated dependencies [989402d]
  - ai@7.0.6

## 1.0.7

### Patch Changes

- Updated dependencies [a2750db]
  - ai@7.0.5

## 1.0.6

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1
  - ai@7.0.4

## 1.0.5

### Patch Changes

- ai@7.0.3

## 1.0.4

### Patch Changes

- c493634: fix(harness): fix harness Zod usage to be v3/v4 compatible

## 1.0.3

### Patch Changes

- 51d10a0: feat(harness): add `prepareSandboxForHarness` utility to prepare a caller-owned sandbox for one or more harnesses

## 1.0.2

### Patch Changes

- ai@7.0.2

## 1.0.1

### Patch Changes

- ai@7.0.1

## 1.0.0

### Major Changes

- 9d6dbe0: feat(harness): add sandbox specific expansion for harness abstraction, add `sandbox-just-bash` and `sandbox-vercel`

### Patch Changes

- e5d4a24: chore(harness): update ws package
- aae0138: fix(harness): make listening for sandbox bridge readiness compatible with Bun
- be83911: fix(harness): reject bridge startup when the WebSocket port cannot be bound
- 3d87086: fix(harness): guard against invalid resuming a session vs continuing a turn
- d77bed4: chore(harness): separate harness spec types (v1) from consumer-facing types
- 21d3d60: feat(harness): implement harness specification
- 3d9a50c: feat(harness): implement harness adapters for Claude Code, Codex, Pi
- 57e0a59: fix(harness): ensure finish chunk's total usage is actually coming from total usage
- 6c7a3e5: Start the `1.0.0` canary release line for the experimental harness and sandbox packages. They were unintentionally published as `0.0.0-canary.*` because they were scaffolded with a `0.0.0-canary.0` premajor version, which semver could not advance past on a major bump.
- 1ea15a3: fix(harness): fix various bugs with harness skills not being correctly processed by the harness adapters
- a83a367: feat(harness): allow pre-snapshot `sandboxConfig.onBootstrap` callback in `HarnessAgent`
- b8396f0: trigger initial beta release
- 534dac6: fix(harness): fix incomplete OIDC token support for AI Gateway auth in harness adapters

## 1.0.0-beta.27

### Patch Changes

- ai@7.0.0-beta.187

## 1.0.0-beta.26

### Patch Changes

- a83a367: feat(harness): allow pre-snapshot `sandboxConfig.onBootstrap` callback in `HarnessAgent`

## 1.0.0-beta.25

### Patch Changes

- ai@7.0.0-beta.186

## 1.0.0-beta.24

### Patch Changes

- Updated dependencies [75763b0]
  - ai@7.0.0-beta.185

## 1.0.0-beta.23

### Patch Changes

- 57e0a59: fix(harness): ensure finish chunk's total usage is actually coming from total usage

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - ai@7.0.0-beta.184
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 1.0.0-beta.21

### Patch Changes

- ai@7.0.0-beta.183

## 1.0.0-beta.20

### Patch Changes

- e5d4a24: chore(harness): update ws package
- Updated dependencies [cc6ab90]
  - ai@7.0.0-beta.182

## 1.0.0-beta.19

### Patch Changes

- Updated dependencies [6a2caf9]
  - ai@7.0.0-beta.181

## 1.0.0-beta.18

### Patch Changes

- Updated dependencies [81a284b]
  - ai@7.0.0-beta.180

## 1.0.0-beta.17

### Patch Changes

- 534dac6: fix(harness): fix incomplete OIDC token support for AI Gateway auth in harness adapters

## 1.0.0-beta.16

### Patch Changes

- ai@7.0.0-beta.179

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [b097c52]
  - ai@7.0.0-beta.178

## 1.0.0-beta.14

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19
  - ai@7.0.0-beta.177

## 1.0.0-canary.13

### Patch Changes

- ai@7.0.0-canary.176

## 1.0.0-canary.12

### Patch Changes

- Updated dependencies [6ec57f5]
  - ai@7.0.0-canary.175

## 1.0.0-canary.11

### Patch Changes

- be83911: fix(harness): reject bridge startup when the WebSocket port cannot be bound

## 1.0.0-canary.10

### Patch Changes

- ai@7.0.0-canary.174

## 1.0.0-canary.9

### Patch Changes

- ai@7.0.0-canary.173

## 1.0.0-canary.8

### Patch Changes

- aae0138: fix(harness): make listening for sandbox bridge readiness compatible with Bun

## 1.0.0-canary.7

### Patch Changes

- 3d87086: fix(harness): guard against invalid resuming a session vs continuing a turn
- 1ea15a3: fix(harness): fix various bugs with harness skills not being correctly processed by the harness adapters
- Updated dependencies [aeda373]
- Updated dependencies [25a64f8]
- Updated dependencies [375fdd7]
- Updated dependencies [f18b08f]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48
  - ai@7.0.0-canary.172

## 1.0.0-canary.6

### Patch Changes

- Updated dependencies [89ad56f]
- Updated dependencies [f9a496f]
- Updated dependencies [3295831]
  - ai@7.0.0-canary.171

## 1.0.0-canary.5

### Patch Changes

- d77bed4: chore(harness): separate harness spec types (v1) from consumer-facing types
- Updated dependencies [bae5e2b]
- Updated dependencies [69d7128]
  - ai@7.0.0-canary.170
  - @ai-sdk/provider-utils@5.0.0-canary.47

## 1.0.0-canary.4

### Patch Changes

- 3d9a50c: feat(harness): implement harness adapters for Claude Code, Codex, Pi

## 1.0.0-canary.3

### Patch Changes

- 21d3d60: feat(harness): implement harness specification
- Updated dependencies [a5018ab]
- Updated dependencies [21d3d60]
- Updated dependencies [426dbbb]
- Updated dependencies [7fd3360]
  - ai@7.0.0-canary.169

## 1.0.0-canary.2

### Patch Changes

- 6c7a3e5: Start the `1.0.0` canary release line for the experimental harness and sandbox packages. They were unintentionally published as `0.0.0-canary.*` because they were scaffolded with a `0.0.0-canary.0` premajor version, which semver could not advance past on a major bump.

## 0.0.0-canary.1

### Major Changes

- 9d6dbe0: feat(harness): add sandbox specific expansion for harness abstraction, add `sandbox-just-bash` and `sandbox-vercel`
