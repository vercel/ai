# @ai-sdk/harness-claude-code

## 2.0.18

### Patch Changes

- @ai-sdk/harness@2.0.18

## 2.0.17

### Patch Changes

- f403178: chore(harness): update HarnessV2 adapter SDK dependencies to latest minimum-release-age-compliant versions
- Updated dependencies [6e0b97f]
  - @ai-sdk/harness@2.0.17

## 2.0.16

### Patch Changes

- 1dff004: fix(harness-claude-code): forward `rate_limit_event` as raw stream part
- Updated dependencies [7309a12]
- Updated dependencies [8dad01b]
  - @ai-sdk/harness@2.0.16

## 2.0.15

### Patch Changes

- d772fe3: feat(harness-claude-code): add `backgroundTasks.waitMs` configurable ceiling and track `session_state_changed` idle
- fd41d96: chore(harness): update to latest underlying SDKs
- Updated dependencies [b8fbc9d]
  - @ai-sdk/harness@2.0.15

## 2.0.14

### Patch Changes

- Updated dependencies [60bb696]
  - @ai-sdk/harness@2.0.14

## 2.0.13

### Patch Changes

- c8bde59: feat(harness): clean up `HarnessV2` spec to always use `harnessOptions` instead of `providerOptions` except for the case where it's actually referring to provider options
- a98b71e: feat(harness-claude-code): support fallback model via `createClaudeCode({ fallbackModel })`
- f171a5c: feat(harness-claude-code): support passing custom managed settings via `createClaudeCode({ managedSettings })`
- d052a47: fix(harness-claude-code): disable builtin `PowerShell` tool because it cannot safely be governed given POSIX differences
- aceff90: feat(harness-claude-code): support custom agent definitions via `createClaudeCode({ agents })`
- 41acb58: feat(harness-claude-code): expose subagent tool call parent IDs on `harnessMetadata` (`providerMetadata` in consumer layer)
- Updated dependencies [b6942d3]
- Updated dependencies [c8bde59]
- Updated dependencies [8a7fb48]
- Updated dependencies [05831f1]
- Updated dependencies [3698fd5]
- Updated dependencies [b6942d3]
- Updated dependencies [41acb58]
- Updated dependencies [314f47b]
  - @ai-sdk/provider-utils@5.0.99
  - @ai-sdk/mcp@2.0.122
  - @ai-sdk/harness@2.0.13

## 2.0.12

### Patch Changes

- d2f44df: feat(harness-claude-code): support tools that end the agent turn via `providerOptions.claudeCode.endTurn`
- Updated dependencies [d2f44df]
- Updated dependencies [c3e7b1f]
  - @ai-sdk/harness@2.0.12

## 2.0.11

### Patch Changes

- 54e9a8e: fix(harness-claude-code): add opt-in adapter setting for background tasks, and keep the drive alive when waiting for background tasks
- 7996f65: fix(harness): support `image-url` inputs in adapters where supported
- 35592d9: chore(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [7996f65]
  - @ai-sdk/harness@2.0.11

## 2.0.10

### Patch Changes

- 724e42c: feat(harness): support passing `providerOptions` to `HarnessAgent` to control AI SDK provider-specific behavior where supported by the underlying harness
- Updated dependencies [03e8ce9]
- Updated dependencies [0bf00e9]
- Updated dependencies [e6fb597]
- Updated dependencies [9bd9af3]
- Updated dependencies [e933b34]
- Updated dependencies [724e42c]
- Updated dependencies [07cec96]
  - @ai-sdk/harness@2.0.10
  - @ai-sdk/provider-utils@5.0.98
  - @ai-sdk/mcp@2.0.121

## 2.0.9

### Patch Changes

- Updated dependencies [2e0941a]
- Updated dependencies [645ac88]
- Updated dependencies [714111f]
- Updated dependencies [b3496db]
- Updated dependencies [e281018]
  - @ai-sdk/mcp@2.0.120
  - @ai-sdk/provider-utils@5.0.97
  - @ai-sdk/harness@2.0.9

## 2.0.8

### Patch Changes

- 8dd6b7c: Quote skill descriptions when writing YAML frontmatter and disable Claude Code skill shell expansion so skills cannot bypass built-in tool approval policies.
- Updated dependencies [8dd6b7c]
  - @ai-sdk/harness@2.0.8

## 2.0.7

### Patch Changes

- fd62755: fix(harness-claude-code): harden credential brokering to only match specific routes
- Updated dependencies [fd62755]
- Updated dependencies [86fbde9]
  - @ai-sdk/harness@2.0.7

## 2.0.6

### Patch Changes

- f64dc5e: feat(harness-claude-code): support lazy-loading MCP server tools when the MCP server is configured with `deferLoading`
- Updated dependencies [d4d07c1]
- Updated dependencies [13b0b61]
- Updated dependencies [38a108e]
- Updated dependencies [20df747]
  - @ai-sdk/provider-utils@5.0.96
  - @ai-sdk/harness@2.0.6
  - @ai-sdk/mcp@2.0.119

## 2.0.5

### Patch Changes

- 4ed66cc: fix(harness-claude-code): restore support for `apiKeyHelper` and fix ignoring `CLAUDE_CONFIG_DIR`
- Updated dependencies [4ed66cc]
  - @ai-sdk/harness@2.0.5

## 2.0.4

### Patch Changes

- af9e86f: fix(harness-claude-code): finish interrupted step after recovering pending host tools
- 8a7d2c5: fix(harness-claude-code): support marking messages as synthetic and client-composed, and mark the adapter's own synthetic messages as such
- 9089f6f: fix(harness-claude-code): fix macOS Keychain credential lookup and write-back
- Updated dependencies [af18c7a]
  - @ai-sdk/harness@2.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/harness@2.0.3
  - @ai-sdk/mcp@2.0.118
  - @ai-sdk/provider-utils@5.0.95

## 2.0.2

### Patch Changes

- Updated dependencies [a31efcf]
- Updated dependencies [35f1d45]
- Updated dependencies [e531299]
  - @ai-sdk/harness@2.0.2

## 2.0.1

### Patch Changes

- @ai-sdk/harness@2.0.1

## 2.0.0

### Major Changes

- 759022f: feat(harness): migrate adapter to new `HarnessV2` specification and support durable execution

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42
  - @ai-sdk/harness@2.0.0
  - @ai-sdk/mcp@2.0.117

## 1.0.215

### Patch Changes

- @ai-sdk/harness@1.0.211

## 1.0.214

### Patch Changes

- 8e609bb: fix(harness-claude-code): a host tool call that the bridge's MCP server rejected was still executed by the host, so Claude's retry ran the tool a second time. The host is now only asked to execute calls the MCP server accepts. A host tool result that arrives after the runtime already settled the call no longer keeps later steps of the turn from ending.
- Updated dependencies [0aa9b3f]
- Updated dependencies [8e609bb]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/harness@1.0.210
  - @ai-sdk/provider-utils@5.0.93

## 1.0.213

### Patch Changes

- d18fcc9: refactor: replace remaining local record guards with shared `isRecord`
- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92
  - @ai-sdk/harness@1.0.209

## 1.0.212

### Patch Changes

- Updated dependencies [35d69c3]
  - @ai-sdk/harness@1.0.208

## 1.0.211

### Patch Changes

- Updated dependencies [8bb09aa]
  - @ai-sdk/harness@1.0.207

## 1.0.210

### Patch Changes

- Updated dependencies [93b8ff6]
  - @ai-sdk/harness@1.0.206
  - @ai-sdk/provider-utils@5.0.91

## 1.0.209

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90
  - @ai-sdk/harness@1.0.205

## 1.0.208

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [c3bb1e4]
- Updated dependencies [4c55494]
  - @ai-sdk/harness@1.0.204
  - @ai-sdk/provider-utils@5.0.89

## 1.0.207

### Patch Changes

- @ai-sdk/harness@1.0.203

## 1.0.206

### Patch Changes

- @ai-sdk/harness@1.0.202

## 1.0.205

### Patch Changes

- 5d700b3: chore(harness): update underlying SDKs and CLIs to their latest versions
- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88
  - @ai-sdk/harness@1.0.201

## 1.0.204

### Patch Changes

- Updated dependencies [d085810]
- Updated dependencies [6adfd2d]
  - @ai-sdk/harness@1.0.200

## 1.0.203

### Patch Changes

- 8c87146: chore(harness): move utility functions incorrectly included in `harness/v1` layer into appropriate `harness/utils` layer
- Updated dependencies [f958ef0]
- Updated dependencies [8c87146]
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87
  - @ai-sdk/harness@1.0.199

## 1.0.202

### Patch Changes

- Updated dependencies [0f4f233]
  - @ai-sdk/harness@1.0.198

## 1.0.201

### Patch Changes

- 3435be9: fix(harness-claude-code): route bare-name host tool calls through built-in tool aliases and classify them as host-executed calls throughout streaming and permission handling
- 4bd3cb2: fix(harness-claude-code): preserve selected `AskUserQuestion` options when an answer also includes free-form text by sending the text as per-question notes
- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - @ai-sdk/harness@1.0.197

## 1.0.200

### Patch Changes

- Updated dependencies [974e80e]
  - @ai-sdk/harness@1.0.196

## 1.0.199

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - @ai-sdk/harness@1.0.195

## 1.0.198

### Patch Changes

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84
  - @ai-sdk/harness@1.0.194

## 1.0.197

### Patch Changes

- d84bf24: fix(harness-claude-code): stop the recorded bridge before respawning on a failed attach
- d507814: fix(harness-claude-code): drop a subagent's host tool call record once its result passes
- Updated dependencies [7fffff9]
- Updated dependencies [3334b4d]
- Updated dependencies [d84bf24]
  - @ai-sdk/harness@1.0.193

## 1.0.196

### Patch Changes

- @ai-sdk/harness@1.0.192

## 1.0.195

### Patch Changes

- @ai-sdk/harness@1.0.191

## 1.0.194

### Patch Changes

- @ai-sdk/harness@1.0.190

## 1.0.193

### Patch Changes

- 31120c5: fix(harness-claude-code): preserve session ID from `init` events
- 04a8f38: fix(harness): keep silent sandbox bridge connections alive with WebSocket pings and reconnect when a peer stops responding, controllable via `keepAliveMs` option for bridge-backed harness adapters
- Updated dependencies [1d2c2ff]
- Updated dependencies [04a8f38]
  - @ai-sdk/provider-utils@5.0.83
  - @ai-sdk/harness@1.0.189

## 1.0.192

### Patch Changes

- Updated dependencies [679b5b5]
  - @ai-sdk/harness@1.0.188

## 1.0.191

### Patch Changes

- @ai-sdk/harness@1.0.187

## 1.0.190

### Patch Changes

- @ai-sdk/harness@1.0.186

## 1.0.189

### Patch Changes

- f630e0d: fix(harness): update bridge zod dependency to 4.6.7 to address GHSA-mrhx-c7xc-m3w5
- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82
  - @ai-sdk/harness@1.0.185

## 1.0.188

### Patch Changes

- @ai-sdk/harness@1.0.184

## 1.0.187

### Patch Changes

- 71bef69: feat(harness): require approval for sensitive workspace file changes in `allow-edits` permission mode
- Updated dependencies [6d50947]
- Updated dependencies [71bef69]
  - @ai-sdk/provider-utils@5.0.81
  - @ai-sdk/harness@1.0.183

## 1.0.186

### Patch Changes

- Updated dependencies [2ebc78b]
- Updated dependencies [1a94af3]
- Updated dependencies [cb4fa52]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/harness@1.0.182
  - @ai-sdk/provider@4.0.38

## 1.0.185

### Patch Changes

- @ai-sdk/harness@1.0.181

## 1.0.184

### Patch Changes

- 5c3842f: feat(harness-claude-code): add opt-in auto permission mode with host approval for classifier escalations and raw effective permission-mode reporting.
- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79
  - @ai-sdk/harness@1.0.180

## 1.0.183

### Patch Changes

- 0fc1f13: chore(harness): update harness adapter underlying SDKs to their latest releases
- c849d37: feat(harness): use public-key cryptography instead of token for sandbox bridge communication
- fcd763a: fix(harness-claude-code): fix incorrect low-level property being passed to Claude Agent SDK
- Updated dependencies [c849d37]
- Updated dependencies [7f1c01e]
- Updated dependencies [88b9575]
  - @ai-sdk/harness@1.0.179
  - @ai-sdk/provider-utils@5.0.78

## 1.0.182

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77
  - @ai-sdk/harness@1.0.178

## 1.0.181

### Patch Changes

- @ai-sdk/harness@1.0.177

## 1.0.180

### Patch Changes

- e4a6112: fix(harness): enforce workDir / project-level config isolation where possible and clearly document the gap otherwise
- 7a5a9c6: fix(harness-claude-code): run apiKeyHelper through the platform shell on Windows
- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/provider@4.0.37
  - @ai-sdk/harness@1.0.176

## 1.0.179

### Patch Changes

- ae4e236: add an additionalDirectories setting and trust those directories like the working directory in file approvals
- a54f0fd: fix(harness): abort a running turn when its host disconnects for good
- Updated dependencies [8e8033a]
- Updated dependencies [a54f0fd]
  - @ai-sdk/harness@1.0.175

## 1.0.178

### Patch Changes

- a9a6fe7: fix(harness-claude-code): map dotted AI Gateway model IDs in the `ANTHROPIC_DEFAULT_*_MODEL` variables to the ID shapes Claude Code expects
- c7ebb56: map dotted ids in `CLAUDE_CODE_SUBAGENT_MODEL` to the ids Claude Code expects
- 3bf70f8: Recover Claude Code turn starts lost on a dropped WebSocket connection using idempotent start identifiers. Bound the wait for the first turn event with `turnStartTimeoutMs` (120 seconds by default), and fail safely when reconnecting to an older bridge that has not accepted the start.

  Preserve first delivery of turns submitted during an idle reconnect, including on older bridges, without sending duplicate starts or treating an unsent start as lost.

  Clean up failed initial sends without leaving a delayed unhandled rejection, and replay pending steering only after the recovered start.

  `SandboxChannel.send` accepts `queueIfDisconnected: false` for callers that own reconnect replay; discarded frames do not invoke `onSent`. The default continues queueing frames.

- 5a05735: fix(harness-claude-code): isolate turn events after abort to prevent session reuse errors
- Updated dependencies [36802d4]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [892af4d]
- Updated dependencies [3bf70f8]
- Updated dependencies [89aff56]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/harness@1.0.174
  - @ai-sdk/provider-utils@5.0.75

## 1.0.177

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74
  - @ai-sdk/harness@1.0.173

## 1.0.176

### Patch Changes

- e3f24b6: fix(harness-claude-code): require approval when accessing files outside of workDir with permission modes `allow-reads` and `allow-edits`
- Updated dependencies [51ca5b7]
- Updated dependencies [8a20b57]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73
  - @ai-sdk/harness@1.0.172

## 1.0.175

### Patch Changes

- @ai-sdk/harness@1.0.171

## 1.0.174

### Patch Changes

- 31d83e2: feat(harness-claude-code): support `skillOverrides` adapter setting for selective skill overrides
  - @ai-sdk/harness@1.0.170

## 1.0.173

### Patch Changes

- edd4d4f: fix(harness-claude-code): correctly map dotted AI Gateway model IDs to the ID shapes Claude Code expects
- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35
  - @ai-sdk/harness@1.0.169

## 1.0.172

### Patch Changes

- 4ab93bb: feat(harness-claude-code): add `toolHints` to mark host tools read-only or always-loaded
- ede06e3: carry out an approval answered after a resume instead of asking again
- 0808bf4: fix(harness-claude-code): preserve host tool numeric bounds, string lengths, array item counts, and defaults in Zod schemas
- Updated dependencies [033f8d9]
- Updated dependencies [e7a8988]
- Updated dependencies [2c12e25]
- Updated dependencies [61a315e]
- Updated dependencies [6eab0f7]
  - @ai-sdk/harness@1.0.168
  - @ai-sdk/provider-utils@5.0.71

## 1.0.171

### Patch Changes

- 726a1cc: fix(harness): copy bridge lockfile as `pnpm-lockfile.yaml` in `dist/` so `pnpm pack` includes it in published tarballs
  - @ai-sdk/harness@1.0.167

## 1.0.170

### Patch Changes

- 09b3e1d: feat(harness-claude-code): add maxBudgetUsd and strictMcpConfig settings
- 6e3e999: add questionTimeoutMs and excludeDynamicSections settings
- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70
  - @ai-sdk/harness@1.0.166

## 1.0.169

### Patch Changes

- 39aae54: fix(harness): ensure harness adapters always resolve the model used
- a15b2a9: add onDebug setting to observe bridge connection events
- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69
  - @ai-sdk/harness@1.0.165

## 1.0.168

### Patch Changes

- a9837eb: feat(harness): provide shared utils for bridge-backed adapters to manage web socket connection and bridge handshake
- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [a9837eb]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/harness@1.0.164
  - @ai-sdk/provider-utils@5.0.68

## 1.0.167

### Patch Changes

- @ai-sdk/harness@1.0.163

## 1.0.166

### Patch Changes

- @ai-sdk/harness@1.0.162

## 1.0.165

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33
  - @ai-sdk/harness@1.0.161

## 1.0.164

### Patch Changes

- Updated dependencies [10026d1]
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/harness@1.0.160
  - @ai-sdk/provider-utils@5.0.66

## 1.0.163

### Patch Changes

- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65
  - @ai-sdk/harness@1.0.159

## 1.0.162

### Patch Changes

- @ai-sdk/harness@1.0.158

## 1.0.161

### Patch Changes

- ca2a9f7: feat(harness): add `extractHarnessPromptContent()` helper and use it for image prompt support
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [ca2a9f7]
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64
  - @ai-sdk/harness@1.0.157

## 1.0.160

### Patch Changes

- @ai-sdk/harness@1.0.156

## 1.0.159

### Patch Changes

- dc1d7a6: support inline images in user messages
- Updated dependencies [60cc252]
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/harness@1.0.155
  - @ai-sdk/provider-utils@5.0.63

## 1.0.158

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62
  - @ai-sdk/harness@1.0.154

## 1.0.157

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/harness@1.0.153
  - @ai-sdk/provider-utils@5.0.61

## 1.0.156

### Patch Changes

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60
  - @ai-sdk/harness@1.0.152

## 1.0.155

### Patch Changes

- 6c65131: feat(harness): consistently support parallel and sequential tool approvals
- 1bebfcf: feat(harness): add support for tools with `toModelOutput()` transformation
- 0291550: fix(harness-claude-code): wait for response completion before finishing tool steps
- Updated dependencies [6c65131]
- Updated dependencies [1bebfcf]
  - @ai-sdk/harness@1.0.151

## 1.0.154

### Patch Changes

- Updated dependencies [6617f11]
- Updated dependencies [aae69cb]
- Updated dependencies [a7a66f5]
- Updated dependencies [52e3f53]
- Updated dependencies [6c0295c]
  - @ai-sdk/harness@1.0.150

## 1.0.153

### Patch Changes

- bda96e8: fix(harness-claude-code): only restart recovered Claude Code turns once
- 40c10e0: fix(harness-claude-code): register the native ListAgents tool
- Updated dependencies [9667bf2]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27
  - @ai-sdk/harness@1.0.149

## 1.0.152

### Patch Changes

- @ai-sdk/harness@1.0.148

## 1.0.151

### Patch Changes

- c357e52: chore(harness): update primary harness SDKs to their latest versions
  - @ai-sdk/harness@1.0.147

## 1.0.150

### Patch Changes

- 0887035: fix(harness-claude-code): close compaction events emitted outside a model step
- 714f3fc: fix(harness-claude-code): report host tool calls rejected by MCP input validation
- Updated dependencies [4dbc902]
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/harness@1.0.146
  - @ai-sdk/provider-utils@5.0.58

## 1.0.149

### Patch Changes

- 18c2658: fix(harness-claude-code): forward Claude rate limit events through raw stream parts
  - @ai-sdk/harness@1.0.145

## 1.0.148

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57
  - @ai-sdk/harness@1.0.144

## 1.0.147

### Patch Changes

- 9d84fad: chore(harness): ensure ACP and MCP dependencies use the latest version and are aligned across adapters
- Updated dependencies [c4a5c8d]
- Updated dependencies [50ac48b]
- Updated dependencies [e8af189]
  - @ai-sdk/harness@1.0.143

## 1.0.146

### Patch Changes

- @ai-sdk/harness@1.0.142

## 1.0.145

### Patch Changes

- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/harness@1.0.141
  - @ai-sdk/provider-utils@5.0.56

## 1.0.144

### Patch Changes

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/provider@4.0.23
  - @ai-sdk/harness@1.0.140

## 1.0.143

### Patch Changes

- a470e0d: Fix over-reported `finish` metadata cost when Claude Code returns multiple results. `harnessMetadata['claude-code'].costUsd` now uses the latest cumulative `total_cost_usd` instead of adding running totals together, including costs carried forward by resumed sessions.
- 12d249f: fix(harness-claude-code): fix resumed turns ending with empty text when background-task notification result gets emitted before the host prompt is processed
- Updated dependencies [2959d35]
- Updated dependencies [e7da240]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54
  - @ai-sdk/harness@1.0.139

## 1.0.142

### Patch Changes

- @ai-sdk/harness@1.0.138

## 1.0.141

### Patch Changes

- @ai-sdk/harness@1.0.137

## 1.0.140

### Patch Changes

- @ai-sdk/harness@1.0.136

## 1.0.139

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [8182916]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53
  - @ai-sdk/harness@1.0.135

## 1.0.138

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- 91345da: fix(harness-claude-code): forward subagent and task activity as raw stream parts

  Expose `agentProgressSummaries` and `forwardSubagentText` through `createClaudeCode`.

- 0116f28: fix(harness-claude-code): forward tool progress and response boundaries as raw parts
- Updated dependencies [ede5b89]
  - @ai-sdk/harness@1.0.134
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 1.0.137

### Patch Changes

- b2049fa: fix(harness): expose `resolveSandboxCredentialEnvironment()` helper in favor of `createSandboxCredentialEnvironment()` and use it across bridge backed adapters
- Updated dependencies [b2049fa]
- Updated dependencies [11f0e71]
- Updated dependencies [2b9195b]
- Updated dependencies [446725d]
  - @ai-sdk/harness@1.0.133

## 1.0.136

### Patch Changes

- @ai-sdk/harness@1.0.132

## 1.0.135

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51
  - @ai-sdk/harness@1.0.131

## 1.0.134

### Patch Changes

- @ai-sdk/harness@1.0.130

## 1.0.133

### Patch Changes

- 34c989a: chore(harness-claude-code): update bundled Claude Code CLI to 2.1.281 and Claude Agent SDK to 0.3.281, adding support for Claude Opus 5.5
- Updated dependencies [e3605f6]
- Updated dependencies [e5aeb11]
- Updated dependencies [d99d6dc]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/harness@1.0.129

## 1.0.132

### Patch Changes

- @ai-sdk/harness@1.0.128

## 1.0.131

### Patch Changes

- @ai-sdk/harness@1.0.127

## 1.0.130

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- Updated dependencies [af9597b]
- Updated dependencies [31742b9]
- Updated dependencies [bc49f78]
  - @ai-sdk/harness@1.0.126
  - @ai-sdk/provider-utils@5.0.49

## 1.0.129

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48
  - @ai-sdk/harness@1.0.125

## 1.0.128

### Patch Changes

- Updated dependencies [40231b6]
  - @ai-sdk/harness@1.0.124

## 1.0.127

### Patch Changes

- 9c8c0c1: feat (harness): keep harness-generated state out of the sandbox workspace. The framework and every bridge adapter now resolve their generated state — bootstrap recipes and their dependencies (`.harness-bootstrap/…`) and per-session run state (`.agent-runs/…`) — through the new `harnessV1StateDirectory()` helper, which always resolves to a fixed directory (`~/.ai-sdk-harness`) under the sandbox's own HOME, never the sandbox's working directory. This is not configurable: every sandbox provider gets the same layout, so harness infrastructure never lands in a user-owned workspace. This changes the on-disk layout for every provider (a breaking change, acceptable given the experimental nature of this API) — sandboxes bootstrapped under the previous layout re-bootstrap once under the new path.
- 771e74b: chore: enable dead code lint rules
- 7115a3f: fix(harness): preserve buffered SandboxChannel event order without blocking selective listeners and forward Claude Code compaction events
- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [9c8c0c1]
- Updated dependencies [771e74b]
- Updated dependencies [7115a3f]
  - @ai-sdk/provider-utils@5.0.47
  - @ai-sdk/harness@1.0.123

## 1.0.126

### Patch Changes

- @ai-sdk/harness@1.0.122
- @ai-sdk/provider-utils@5.0.46

## 1.0.125

### Patch Changes

- 3ea56bc: fix(harness): make bridge asset resolution compatible with Turbopack (and thus Next.js 16)
- Updated dependencies [3ea56bc]
  - @ai-sdk/harness@1.0.121

## 1.0.124

### Patch Changes

- 7d81368: fix(harness-claude-code): avoid unnecessary warning about `canUseTool()` in combination with `bypassPermissions` flag
  - @ai-sdk/harness@1.0.120

## 1.0.123

### Patch Changes

- 2adbb77: feat(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [125f493]
  - @ai-sdk/harness@1.0.119

## 1.0.122

### Patch Changes

- d975097: feat(harness): add `AbortSignal` to `SandboxChannel.connect`, plus a `sleep()` helper function
- 44f860b: fix(harness-claude-code): preserve open-object tool parameters
- e3ff272: fix(harness-claude-code): ignore non-array user messages when converting tool results
- c0e5d1d: feat(harness): allow consumers of bridge backed harnesses to configure `reconnect` timeout
- Updated dependencies [d975097]
- Updated dependencies [b2baeba]
  - @ai-sdk/harness@1.0.118

## 1.0.121

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45
  - @ai-sdk/harness@1.0.117

## 1.0.120

### Patch Changes

- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44
  - @ai-sdk/harness@1.0.116

## 1.0.119

### Patch Changes

- @ai-sdk/harness@1.0.115

## 1.0.118

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/harness@1.0.114

## 1.0.117

### Patch Changes

- 5145174: fix(harness-claude-code): use message delta usage for per-step metering
- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/harness@1.0.113

## 1.0.116

### Patch Changes

- @ai-sdk/harness@1.0.112
- @ai-sdk/provider-utils@5.0.41

## 1.0.115

### Patch Changes

- @ai-sdk/harness@1.0.111

## 1.0.114

### Patch Changes

- @ai-sdk/harness@1.0.110

## 1.0.113

### Patch Changes

- @ai-sdk/harness@1.0.109

## 1.0.112

### Patch Changes

- cdc12a1: feat(harness): add support for using adapter-native subscriptions where available
- Updated dependencies [4d1bf28]
- Updated dependencies [cdc12a1]
- Updated dependencies [d70a334]
- Updated dependencies [81ba84c]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/harness@1.0.108
  - @ai-sdk/provider-utils@5.0.40

## 1.0.111

### Patch Changes

- @ai-sdk/harness@1.0.107
- @ai-sdk/provider-utils@5.0.39

## 1.0.110

### Patch Changes

- @ai-sdk/harness@1.0.106
- @ai-sdk/provider-utils@5.0.38

## 1.0.109

### Patch Changes

- @ai-sdk/harness@1.0.105

## 1.0.108

### Patch Changes

- c04ded8: chore(harness): remove formerly deprecated `model` and `modelId` config on harness adapter settings
- Updated dependencies [c04ded8]
  - @ai-sdk/harness@1.0.104

## 1.0.107

### Patch Changes

- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider-utils@5.0.37
  - @ai-sdk/harness@1.0.103

## 1.0.106

### Patch Changes

- eeed977: feat(harness): allow passing arbitrary headers with inference requests via `headers` property in `HarnessAgentSettings`
- a39c8bf: chore(harness): clarify `writeSkills` helper intent to require materializing skills in HOME directory
- Updated dependencies [fe86f8f]
- Updated dependencies [255cccf]
- Updated dependencies [eeed977]
- Updated dependencies [a39c8bf]
  - @ai-sdk/harness@1.0.102

## 1.0.105

### Patch Changes

- 951c54d: feat(harness): support `askUserQuestions` tool including support for normalization across harness adapters
- a554cc8: fix (harness-claude-code): treat a `result` message flagged `is_error` as a terminal error
- Updated dependencies [951c54d]
  - @ai-sdk/harness@1.0.101

## 1.0.104

### Patch Changes

- f21945b: fix(harness-claude-code): keep non-text tool result content and scalar MCP tool results intact instead of flattening them to a stringified or re-parsed value
- 0c37bf0: fix(harness): avoid warning about lack of credential brokering support when `credentialForwarding` callback is used to replace all credentials with ephemeral fake secrets
- Updated dependencies [0c37bf0]
  - @ai-sdk/harness@1.0.100

## 1.0.103

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36
  - @ai-sdk/harness@1.0.99

## 1.0.102

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider-utils@5.0.35
  - @ai-sdk/harness@1.0.98

## 1.0.101

### Patch Changes

- @ai-sdk/harness@1.0.97

## 1.0.100

### Patch Changes

- c0c7fac: feat(harness): add reusable `createReadBridgeAsset()` helper function
- ce6df5b: fix(harness-claude-code): use structured `tool_result` blocks when present for tool results instead of agent-facing response
- 7388399: fix(harness-claude-code): mark approval-gated external MCP tool calls as dynamic
- Updated dependencies [c0c7fac]
  - @ai-sdk/harness@1.0.96

## 1.0.99

### Patch Changes

- 371e954: feat(harness): add `createBridgeToken()` and `withBridgeToken()` helpers for bridge backed harness adapters
- 62f481f: fix(harness): fix bridge resolution to no longer look for an alternative path which could cause Turbopack errors
- Updated dependencies [371e954]
- Updated dependencies [87b4858]
  - @ai-sdk/harness@1.0.95

## 1.0.98

### Patch Changes

- e79bc7a: fix(harness-claude-code): resume the exact conversation instead of the most recent one in the working directory
- 8961fde: feat(harness): allow changing `model` between turns via call options
- eb59f2a: fix(harness): ensure harness adapters can stream tool input deltas before the complete tool call arrives
- Updated dependencies [8961fde]
- Updated dependencies [eb59f2a]
  - @ai-sdk/harness@1.0.94
  - @ai-sdk/provider-utils@5.0.34

## 1.0.97

### Patch Changes

- cc9f6ce: fix(harness): stop diagnosing caller-initiated aborts as bridge errors, and serialize bridge turns so a start racing an aborted turn's teardown no longer overlaps it (bounded by a teardown grace period, after which the start proceeds as before)
- 7608210: feat(harness): add `model` parameter to `HarnessAgent` instead of having each harness adapter support it on their own constructor functions
- f7bd978: chore(harness): update underlying adapter SDKs to their latest versions
- 14d4fc0: feat(harness): allow changing harness settings between turns via `prepareCall()` support on `HarnessAgent`
- Updated dependencies [cc9f6ce]
- Updated dependencies [7608210]
- Updated dependencies [6f8a2d7]
- Updated dependencies [14d4fc0]
- Updated dependencies [90192f1]
  - @ai-sdk/harness@1.0.93
  - @ai-sdk/provider-utils@5.0.33

## 1.0.96

### Patch Changes

- e0d7cfb: feat(harness): allow harness sessions to optionally authenticate from an isolated environment supplied through the `auth` option, and remove support for the formerly deprecated legacy auth options types
- Updated dependencies [e0d7cfb]
  - @ai-sdk/harness@1.0.92

## 1.0.95

### Patch Changes

- ab46c30: fix(harness-claude-code): prevent WebSocket cleanup errors from escaping when bridge startup times out while the socket is still connecting

## 1.0.94

### Patch Changes

- @ai-sdk/harness@1.0.91

## 1.0.93

### Patch Changes

- 0e590d2: feat(harness): harden credential brokering to only apply with correct ephemeral secret
- Updated dependencies [3e125ba]
- Updated dependencies [0e590d2]
  - @ai-sdk/provider-utils@5.0.32
  - @ai-sdk/harness@1.0.90

## 1.0.92

### Patch Changes

- @ai-sdk/harness@1.0.89

## 1.0.91

### Patch Changes

- Updated dependencies [32349cc]
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/harness@1.0.88
  - @ai-sdk/provider-utils@5.0.31

## 1.0.90

### Patch Changes

- 8a15038: feat(harness): add `credentialForwarding` setting to bridge backed harness adapters for granular control
- Updated dependencies [8a15038]
  - @ai-sdk/harness@1.0.87
  - @ai-sdk/provider-utils@5.0.30

## 1.0.89

### Patch Changes

- @ai-sdk/harness@1.0.86

## 1.0.88

### Patch Changes

- 999d92f: fix(harness-claude-code): report final model call usage for the final step
- Updated dependencies [b74971f]
- Updated dependencies [fa6af57]
  - @ai-sdk/provider-utils@5.0.29
  - @ai-sdk/harness@1.0.85

## 1.0.87

### Patch Changes

- @ai-sdk/harness@1.0.84

## 1.0.86

### Patch Changes

- @ai-sdk/harness@1.0.83

## 1.0.85

### Patch Changes

- @ai-sdk/harness@1.0.82

## 1.0.84

### Patch Changes

- Updated dependencies [7f50d28]
  - @ai-sdk/harness@1.0.81

## 1.0.83

### Patch Changes

- @ai-sdk/harness@1.0.80

## 1.0.82

### Patch Changes

- @ai-sdk/harness@1.0.79

## 1.0.81

### Patch Changes

- eace6fb: feat(harness): add experimental support for steering agent conversations mid-turn
- c0595b4: feat(harness): support passing a filesystem and process restricted sandbox session to `HarnessAgentSession`, using fallbacks in favor of the preferred network sandbox session methods
- Updated dependencies [eace6fb]
- Updated dependencies [c0595b4]
  - @ai-sdk/harness@1.0.78

## 1.0.80

### Patch Changes

- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28
  - @ai-sdk/harness@1.0.77

## 1.0.79

### Patch Changes

- 54686d6: fix(harness-claude-code): allow bootstrap in sandboxes that require explicit dependency build approval
- Updated dependencies [fc1970b]
  - @ai-sdk/harness@1.0.76

## 1.0.78

### Patch Changes

- Updated dependencies [d300737]
  - @ai-sdk/harness@1.0.75

## 1.0.77

### Patch Changes

- @ai-sdk/harness@1.0.74

## 1.0.76

### Patch Changes

- 62a9c2a: feat(harness): add support for structured output to `HarnessAgent` via `output` property
- a5ddbb0: fix(harness-claude-code): preserve general `anyOf` and `oneOf` constraints when registering custom tools with the MCP bridge
- Updated dependencies [62a9c2a]
- Updated dependencies [d25cae2]
  - @ai-sdk/harness@1.0.73

## 1.0.75

### Patch Changes

- 69bb613: feat(harness): support request transformations in network sandbox abstraction and use it to apply credential brokering when available
- 52bc889: feat(harness): add `getPortEndpoint()` as more comprehensive replacement to `getPortUrl()` (now deprecated) in `HarnessV1NetworkSandboxSession`
- 4cd4989: chore(harness): decouple bridge based harness bootstrap recipe logic from dynamic params and enforce unique harnesses in `prepareSandboxForHarness()` helper
- Updated dependencies [69bb613]
- Updated dependencies [52bc889]
- Updated dependencies [4cd4989]
  - @ai-sdk/harness@1.0.72

## 1.0.74

### Patch Changes

- 83fe754: chore(harness): simplify the `auth` param to be a simple string to choose the auth method
- Updated dependencies [8d717b3]
  - @ai-sdk/harness@1.0.71

## 1.0.73

### Patch Changes

- 616730a: fix(harness): fix missing reasoning controls

## 1.0.72

### Patch Changes

- @ai-sdk/harness@1.0.70

## 1.0.71

### Patch Changes

- @ai-sdk/harness@1.0.69

## 1.0.70

### Patch Changes

- 5cc654f: fix(harness-claude-code): fix bridge WebSocket startup so an immediate `bridge-hello` frame cannot be missed before the listener is attached
- f133c4c: fix(harness-claude-code): exclude subagent messages from parent step usage and tool-call tracking
  - @ai-sdk/harness@1.0.68

## 1.0.69

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27
  - @ai-sdk/harness@1.0.67

## 1.0.68

### Patch Changes

- 9ee30bf: fix(harness): pass instructions appended to system / developer prompt instead of using the workaround of first user prompt
- Updated dependencies [9ee30bf]
  - @ai-sdk/harness@1.0.66

## 1.0.67

### Patch Changes

- a03ff6c: feat(harness): add support for per-harness MCP servers
- fc3baaf: feat(harness): add optional `mintBridgeToken(sandboxId)` to harness settings to control the bridge token value
- cfc587b: fix(harness-claude-code): add missing Claude Code built-in tools
- Updated dependencies [401a4ba]
- Updated dependencies [a03ff6c]
  - @ai-sdk/provider-utils@5.0.26
  - @ai-sdk/harness@1.0.65

## 1.0.66

### Patch Changes

- 8c95b3f: fix(harness-claude-code): fix built-in tool filtering by using actual denylist when passing `inactiveTools`
- a65bbb2: feat(harness-claude-code): add optional `env` property to `createClaudeCode()` for custom env vars

## 1.0.65

### Patch Changes

- Updated dependencies [81cd026]
  - @ai-sdk/provider-utils@5.0.25
  - @ai-sdk/harness@1.0.64

## 1.0.64

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - @ai-sdk/harness@1.0.63

## 1.0.63

### Patch Changes

- Updated dependencies [25c9120]
  - @ai-sdk/harness@1.0.62

## 1.0.62

### Patch Changes

- @ai-sdk/harness@1.0.61
- @ai-sdk/provider-utils@5.0.23

## 1.0.61

### Patch Changes

- 64a0ff2: fix(harness-claude-code): avoid sending custom user-agent for non-AI Gateway requests
  - @ai-sdk/harness@1.0.60

## 1.0.60

### Patch Changes

- Updated dependencies [2b60826]
- Updated dependencies [81bcf2e]
  - @ai-sdk/provider-utils@5.0.22
  - @ai-sdk/harness@1.0.59

## 1.0.59

### Patch Changes

- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21
  - @ai-sdk/harness@1.0.58

## 1.0.58

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - @ai-sdk/harness@1.0.57

## 1.0.57

### Patch Changes

- @ai-sdk/harness@1.0.56
- @ai-sdk/provider-utils@5.0.19

## 1.0.56

### Patch Changes

- 8f10600: fix(harness): rename harness bridge `detach` to `stop` and `shutdown` to `destroy` for clarity
- Updated dependencies [2c0a8aa]
- Updated dependencies [861d423]
- Updated dependencies [8f10600]
  - @ai-sdk/harness@1.0.55

## 1.0.55

### Patch Changes

- @ai-sdk/harness@1.0.54

## 1.0.54

### Patch Changes

- bdde5d9: fix(harness): avoid placing harness bootstrap files in `/tmp` and instead use sandbox working directory
- Updated dependencies [5fc7da5]
- Updated dependencies [bdde5d9]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - @ai-sdk/harness@1.0.53

## 1.0.53

### Patch Changes

- @ai-sdk/harness@1.0.52

## 1.0.52

### Patch Changes

- Updated dependencies [fa95504]
- Updated dependencies [226a679]
  - @ai-sdk/provider-utils@5.0.17
  - @ai-sdk/harness@1.0.51

## 1.0.51

### Patch Changes

- @ai-sdk/harness@1.0.50

## 1.0.50

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - @ai-sdk/harness@1.0.49

## 1.0.49

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15
  - @ai-sdk/harness@1.0.48

## 1.0.48

### Patch Changes

- @ai-sdk/harness@1.0.47

## 1.0.47

### Patch Changes

- @ai-sdk/harness@1.0.46

## 1.0.46

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - @ai-sdk/harness@1.0.45

## 1.0.45

### Patch Changes

- @ai-sdk/harness@1.0.44
- @ai-sdk/provider-utils@5.0.13

## 1.0.44

### Patch Changes

- ea3063f: fix(harness): remove broken bridge `channel.interrupt()` layer and its usage
- Updated dependencies [a9a22e1]
- Updated dependencies [9e4e816]
- Updated dependencies [ea3063f]
  - @ai-sdk/harness@1.0.43

## 1.0.43

### Patch Changes

- @ai-sdk/harness@1.0.42

## 1.0.42

### Patch Changes

- 07c977a: chore(harness): refactor bridge code to break out stream event emission from launcher to make it testable
- Updated dependencies [a94425b]
- Updated dependencies [2de0611]
  - @ai-sdk/harness@1.0.41

## 1.0.41

### Patch Changes

- Updated dependencies [59a2306]
- Updated dependencies [5f65e61]
  - @ai-sdk/harness@1.0.40

## 1.0.40

### Patch Changes

- Updated dependencies [86a84c9]
  - @ai-sdk/harness@1.0.39

## 1.0.39

### Patch Changes

- f5cdb2d: chore(harness): update primary SDK dependencies
- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
  - @ai-sdk/provider-utils@5.0.12
  - @ai-sdk/harness@1.0.38

## 1.0.38

### Patch Changes

- 6c3e639: fix(harness-claude-code): classify the Skill tool as readonly so `allow-reads` permission mode no longer requires approval for skill activations
- 0534507: fix(harness-claude-code): preserve nested user tool JSON schemas when exposing tools through the MCP bridge
- Updated dependencies [b460541]
- Updated dependencies [079591e]
  - @ai-sdk/harness@1.0.37

## 1.0.37

### Patch Changes

- Updated dependencies [cd06458]
  - @ai-sdk/provider-utils@5.0.11
  - @ai-sdk/harness@1.0.36

## 1.0.36

### Patch Changes

- @ai-sdk/harness@1.0.35

## 1.0.35

### Patch Changes

- @ai-sdk/harness@1.0.34

## 1.0.34

### Patch Changes

- @ai-sdk/harness@1.0.33

## 1.0.33

### Patch Changes

- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10
  - @ai-sdk/harness@1.0.32

## 1.0.32

### Patch Changes

- c93c87e: fix(harness-claude-code): add ToolSearch to claude code builtin tools

## 1.0.31

### Patch Changes

- @ai-sdk/harness@1.0.31

## 1.0.30

### Patch Changes

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9
  - @ai-sdk/harness@1.0.30

## 1.0.29

### Patch Changes

- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8
  - @ai-sdk/harness@1.0.29

## 1.0.28

### Patch Changes

- @ai-sdk/harness@1.0.28

## 1.0.27

### Patch Changes

- @ai-sdk/harness@1.0.27

## 1.0.26

### Patch Changes

- @ai-sdk/harness@1.0.26

## 1.0.25

### Patch Changes

- Updated dependencies [44e988a]
  - @ai-sdk/harness@1.0.25

## 1.0.24

### Patch Changes

- @ai-sdk/harness@1.0.24

## 1.0.23

### Patch Changes

- 39c8276: fix(harness): improve opaque sandbox bridge error handling
- 91fe6d8: fix(harness): emit `finish-step` stream parts correctly per the underlying model steps
- dcc7ecd: fix(harness-claude-code): fix Claude Code not displaying its reasoning by default
- Updated dependencies [39c8276]
- Updated dependencies [91fe6d8]
- Updated dependencies [0be5014]
  - @ai-sdk/harness@1.0.23

## 1.0.22

### Patch Changes

- @ai-sdk/harness@1.0.22
- @ai-sdk/provider-utils@5.0.7

## 1.0.21

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6
  - @ai-sdk/harness@1.0.21

## 1.0.20

### Patch Changes

- b2d0306: feat(harness): send `User-Agent` and `x-client-app` headers in harness adapters
- Updated dependencies [b7aa06a]
  - @ai-sdk/harness@1.0.20

## 1.0.19

### Patch Changes

- @ai-sdk/harness@1.0.19

## 1.0.18

### Patch Changes

- @ai-sdk/harness@1.0.18

## 1.0.17

### Patch Changes

- Updated dependencies [5c5c0f5]
  - @ai-sdk/provider-utils@5.0.5
  - @ai-sdk/harness@1.0.17

## 1.0.16

### Patch Changes

- @ai-sdk/harness@1.0.16

## 1.0.15

### Patch Changes

- Updated dependencies [c6f5e62]
  - @ai-sdk/provider-utils@5.0.4
  - @ai-sdk/harness@1.0.15

## 1.0.14

### Patch Changes

- @ai-sdk/harness@1.0.14

## 1.0.13

### Patch Changes

- Updated dependencies [8c616f0]
  - @ai-sdk/provider-utils@5.0.3
  - @ai-sdk/harness@1.0.13

## 1.0.12

### Patch Changes

- 7859cea: feat(harness): add tool filtering via `activeTools` and `inactiveTools`
- c857346: feat(harness): add utility functions for certain duplicated layers in harnesses
- 7a24276: fix(harness-claude-code): declare Claude Code's Monitor tool as built-in tool
- Updated dependencies [7859cea]
- Updated dependencies [c857346]
  - @ai-sdk/harness@1.0.12

## 1.0.11

### Patch Changes

- @ai-sdk/harness@1.0.11

## 1.0.10

### Patch Changes

- @ai-sdk/harness@1.0.10
- @ai-sdk/provider-utils@5.0.2

## 1.0.9

### Patch Changes

- @ai-sdk/harness@1.0.9

## 1.0.8

### Patch Changes

- @ai-sdk/harness@1.0.8

## 1.0.7

### Patch Changes

- @ai-sdk/harness@1.0.7

## 1.0.6

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1
  - @ai-sdk/harness@1.0.6

## 1.0.5

### Patch Changes

- 43a8c68: fix(harness): use `shellQuote` where appropriate in harness adapters
- ba6d510: chore: fix deprecated use of zod `.passthrough()`
  - @ai-sdk/harness@1.0.5

## 1.0.4

### Patch Changes

- c493634: fix(harness): fix harness Zod usage to be v3/v4 compatible
- Updated dependencies [c493634]
  - @ai-sdk/harness@1.0.4

## 1.0.3

### Patch Changes

- Updated dependencies [51d10a0]
  - @ai-sdk/harness@1.0.3

## 1.0.2

### Patch Changes

- @ai-sdk/harness@1.0.2

## 1.0.1

### Patch Changes

- @ai-sdk/harness@1.0.1

## 1.0.0

### Major Changes

- 3d9a50c: feat(harness): implement harness adapters for Claude Code, Codex, Pi

### Patch Changes

- e5d4a24: chore(harness): update ws package
- bc77265: chore(harness): enforce more structural conventions in harness adapters
- aae0138: fix(harness): make listening for sandbox bridge readiness compatible with Bun
- 6b81cfe: chore(harness-claude-code): update Claude Code SDK
- 1ea15a3: fix(harness): fix various bugs with harness skills not being correctly processed by the harness adapters
- b8396f0: trigger initial beta release
- e551763: fix(harness): avoid using peer dependencies for underlying harness and sandbox SDKs
- 534dac6: fix(harness): fix incomplete OIDC token support for AI Gateway auth in harness adapters

## 1.0.0-beta.24

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.27

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [a83a367]
  - @ai-sdk/harness@1.0.0-beta.26

## 1.0.0-beta.22

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.25

## 1.0.0-beta.21

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.24

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [57e0a59]
  - @ai-sdk/harness@1.0.0-beta.23

## 1.0.0-beta.19

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.22
- @ai-sdk/provider-utils@5.0.0-beta.50

## 1.0.0-beta.18

### Patch Changes

- bc77265: chore(harness): enforce more structural conventions in harness adapters

## 1.0.0-beta.17

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.21

## 1.0.0-beta.16

### Patch Changes

- e5d4a24: chore(harness): update ws package
- 6b81cfe: chore(harness-claude-code): update Claude Code SDK
- Updated dependencies [e5d4a24]
  - @ai-sdk/harness@1.0.0-beta.20

## 1.0.0-beta.15

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.19

## 1.0.0-beta.14

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.18

## 1.0.0-beta.13

### Patch Changes

- 534dac6: fix(harness): fix incomplete OIDC token support for AI Gateway auth in harness adapters
- Updated dependencies [534dac6]
  - @ai-sdk/harness@1.0.0-beta.17

## 1.0.0-beta.12

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.16

## 1.0.0-beta.11

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.15

## 1.0.0-beta.10

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/harness@1.0.0-beta.14
  - @ai-sdk/provider-utils@5.0.0-beta.49

## 1.0.0-canary.9

### Patch Changes

- @ai-sdk/harness@1.0.0-canary.13

## 1.0.0-canary.8

### Patch Changes

- @ai-sdk/harness@1.0.0-canary.12

## 1.0.0-canary.7

### Patch Changes

- Updated dependencies [be83911]
  - @ai-sdk/harness@1.0.0-canary.11

## 1.0.0-canary.6

### Patch Changes

- @ai-sdk/harness@1.0.0-canary.10

## 1.0.0-canary.5

### Patch Changes

- @ai-sdk/harness@1.0.0-canary.9

## 1.0.0-canary.4

### Patch Changes

- aae0138: fix(harness): make listening for sandbox bridge readiness compatible with Bun
- Updated dependencies [aae0138]
  - @ai-sdk/harness@1.0.0-canary.8

## 1.0.0-canary.3

### Patch Changes

- 1ea15a3: fix(harness): fix various bugs with harness skills not being correctly processed by the harness adapters
- e551763: fix(harness): avoid using peer dependencies for underlying harness and sandbox SDKs
- Updated dependencies [3d87086]
- Updated dependencies [aeda373]
- Updated dependencies [1ea15a3]
- Updated dependencies [375fdd7]
- Updated dependencies [b4507d5]
  - @ai-sdk/harness@1.0.0-canary.7
  - @ai-sdk/provider-utils@5.0.0-canary.48

## 1.0.0-canary.2

### Patch Changes

- @ai-sdk/harness@1.0.0-canary.6

## 1.0.0-canary.1

### Patch Changes

- Updated dependencies [d77bed4]
- Updated dependencies [bae5e2b]
  - @ai-sdk/harness@1.0.0-canary.5
  - @ai-sdk/provider-utils@5.0.0-canary.47

## 1.0.0-canary.0

### Major Changes

- 3d9a50c: feat(harness): implement harness adapters for Claude Code, Codex, Pi

### Patch Changes

- Updated dependencies [3d9a50c]
  - @ai-sdk/harness@1.0.0-canary.4
