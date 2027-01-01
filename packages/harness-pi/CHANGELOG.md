# @ai-sdk/harness-pi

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

- Updated dependencies [7309a12]
- Updated dependencies [8dad01b]
  - @ai-sdk/harness@2.0.16

## 2.0.15

### Patch Changes

- 502094e: fix(harness-pi): fix unicode path substitution risk in `EditOperations` and `WriteOperations`
- Updated dependencies [b8fbc9d]
  - @ai-sdk/harness@2.0.15

## 2.0.14

### Patch Changes

- Updated dependencies [60bb696]
  - @ai-sdk/harness@2.0.14

## 2.0.13

### Patch Changes

- c8bde59: feat(harness): clean up `HarnessV2` spec to always use `harnessOptions` instead of `providerOptions` except for the case where it's actually referring to provider options
- Updated dependencies [b6942d3]
- Updated dependencies [c8bde59]
- Updated dependencies [8a7fb48]
- Updated dependencies [3698fd5]
- Updated dependencies [b6942d3]
- Updated dependencies [41acb58]
- Updated dependencies [314f47b]
  - @ai-sdk/provider-utils@5.0.99
  - @ai-sdk/harness@2.0.13

## 2.0.12

### Patch Changes

- Updated dependencies [d2f44df]
- Updated dependencies [c3e7b1f]
  - @ai-sdk/harness@2.0.12

## 2.0.11

### Patch Changes

- 7996f65: fix(harness): support `image-url` inputs in adapters where supported
- 35592d9: chore(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [7996f65]
  - @ai-sdk/harness@2.0.11

## 2.0.10

### Patch Changes

- 74a8e9c: fix(harness-pi): expand a leading `~` in `PI_CODING_AGENT_DIR` to the home directory when resolving Pi's `auth.json`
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

## 2.0.9

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [714111f]
- Updated dependencies [b3496db]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97
  - @ai-sdk/harness@2.0.9

## 2.0.8

### Patch Changes

- ac59468: fix(harness-pi): avoid turn start from being blocked by sandbox onSession processing
- Updated dependencies [8dd6b7c]
  - @ai-sdk/harness@2.0.8

## 2.0.7

### Patch Changes

- Updated dependencies [fd62755]
- Updated dependencies [86fbde9]
  - @ai-sdk/harness@2.0.7

## 2.0.6

### Patch Changes

- 8e2562c: feat(harness-pi): support deferred MCP server tools via tool search for `mcpServers` configured with `deferLoading`
- Updated dependencies [d4d07c1]
- Updated dependencies [13b0b61]
- Updated dependencies [38a108e]
- Updated dependencies [20df747]
  - @ai-sdk/provider-utils@5.0.96
  - @ai-sdk/harness@2.0.6

## 2.0.5

### Patch Changes

- Updated dependencies [4ed66cc]
  - @ai-sdk/harness@2.0.5

## 2.0.4

### Patch Changes

- Updated dependencies [af18c7a]
  - @ai-sdk/harness@2.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/harness@2.0.3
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

## 1.0.214

### Patch Changes

- @ai-sdk/harness@1.0.211

## 1.0.213

### Patch Changes

- Updated dependencies [8e609bb]
  - @ai-sdk/harness@1.0.210
  - @ai-sdk/provider-utils@5.0.93

## 1.0.212

### Patch Changes

- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92
  - @ai-sdk/harness@1.0.209

## 1.0.211

### Patch Changes

- Updated dependencies [35d69c3]
  - @ai-sdk/harness@1.0.208

## 1.0.210

### Patch Changes

- b38389c: fix(harness-pi): deliver host tool results submitted before Pi executes the tool call

  Pi announces every tool call of a parallel batch before it executes the first one. A host tool that answered at once delivered its result before Pi was waiting for it, so the result was dropped and the step never finished. The result is now kept until Pi executes the call.

- c1656f8: fix(harness-pi): match `fileToolPathPolicy.deniedRoots` using filesystem identity (`-ef` / `find -samefile`) and folded missing-path checks on case-insensitive and Unicode-normalizing filesystems
- ab967c7: fix(harness-pi): frame fallback grep filenames and bound output bytes to prevent quadratic host CPU work when filtering deniedRoots
- Updated dependencies [8bb09aa]
  - @ai-sdk/harness@1.0.207

## 1.0.209

### Patch Changes

- Updated dependencies [93b8ff6]
  - @ai-sdk/harness@1.0.206
  - @ai-sdk/provider-utils@5.0.91

## 1.0.208

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90
  - @ai-sdk/harness@1.0.205

## 1.0.207

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [c3bb1e4]
- Updated dependencies [4c55494]
  - @ai-sdk/harness@1.0.204
  - @ai-sdk/provider-utils@5.0.89

## 1.0.206

### Patch Changes

- @ai-sdk/harness@1.0.203

## 1.0.205

### Patch Changes

- @ai-sdk/harness@1.0.202

## 1.0.204

### Patch Changes

- 5d700b3: chore(harness): update underlying SDKs and CLIs to their latest versions
- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88
  - @ai-sdk/harness@1.0.201

## 1.0.203

### Patch Changes

- Updated dependencies [d085810]
- Updated dependencies [6adfd2d]
  - @ai-sdk/harness@1.0.200

## 1.0.202

### Patch Changes

- 8728f4d: fix(harness-pi): preserve literal header and environment values
- Updated dependencies [f958ef0]
- Updated dependencies [8c87146]
  - @ai-sdk/provider-utils@5.0.87
  - @ai-sdk/harness@1.0.199

## 1.0.201

### Patch Changes

- Updated dependencies [0f4f233]
  - @ai-sdk/harness@1.0.198

## 1.0.200

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - @ai-sdk/harness@1.0.197

## 1.0.199

### Patch Changes

- Updated dependencies [974e80e]
  - @ai-sdk/harness@1.0.196

## 1.0.198

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - @ai-sdk/harness@1.0.195

## 1.0.197

### Patch Changes

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84
  - @ai-sdk/harness@1.0.194

## 1.0.196

### Patch Changes

- 9c51030: fix(harness-pi): harden temporary configuration by using `mkdtemp`
- Updated dependencies [7fffff9]
- Updated dependencies [3334b4d]
- Updated dependencies [d84bf24]
  - @ai-sdk/harness@1.0.193

## 1.0.195

### Patch Changes

- @ai-sdk/harness@1.0.192

## 1.0.194

### Patch Changes

- @ai-sdk/harness@1.0.191

## 1.0.193

### Patch Changes

- @ai-sdk/harness@1.0.190

## 1.0.192

### Patch Changes

- Updated dependencies [1d2c2ff]
- Updated dependencies [04a8f38]
  - @ai-sdk/provider-utils@5.0.83
  - @ai-sdk/harness@1.0.189

## 1.0.191

### Patch Changes

- Updated dependencies [679b5b5]
  - @ai-sdk/harness@1.0.188

## 1.0.190

### Patch Changes

- @ai-sdk/harness@1.0.187

## 1.0.189

### Patch Changes

- @ai-sdk/harness@1.0.186

## 1.0.188

### Patch Changes

- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider-utils@5.0.82
  - @ai-sdk/harness@1.0.185

## 1.0.187

### Patch Changes

- @ai-sdk/harness@1.0.184

## 1.0.186

### Patch Changes

- 71bef69: feat(harness): require approval for sensitive workspace file changes in `allow-edits` permission mode
- Updated dependencies [6d50947]
- Updated dependencies [71bef69]
  - @ai-sdk/provider-utils@5.0.81
  - @ai-sdk/harness@1.0.183

## 1.0.185

### Patch Changes

- Updated dependencies [2ebc78b]
- Updated dependencies [1a94af3]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/harness@1.0.182

## 1.0.184

### Patch Changes

- @ai-sdk/harness@1.0.181

## 1.0.183

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79
  - @ai-sdk/harness@1.0.180

## 1.0.182

### Patch Changes

- 0fc1f13: chore(harness): update harness adapter underlying SDKs to their latest releases
- 7f1c01e: fix(harness-pi): ensure host session directories remain inside the base directory
- Updated dependencies [c849d37]
- Updated dependencies [7f1c01e]
- Updated dependencies [88b9575]
  - @ai-sdk/harness@1.0.179
  - @ai-sdk/provider-utils@5.0.78

## 1.0.181

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77
  - @ai-sdk/harness@1.0.178

## 1.0.180

### Patch Changes

- @ai-sdk/harness@1.0.177

## 1.0.179

### Patch Changes

- e4a6112: fix(harness): enforce workDir / project-level config isolation where possible and clearly document the gap otherwise
- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/harness@1.0.176

## 1.0.178

### Patch Changes

- Updated dependencies [8e8033a]
- Updated dependencies [a54f0fd]
  - @ai-sdk/harness@1.0.175

## 1.0.177

### Patch Changes

- c2ace23: fix(harness-pi): stream pending compaction parts on the next turn

  Emit compaction parts that occurred while no turn was active onto the next turn's stream so the compaction observation and summary are preserved.

- Updated dependencies [3bf70f8]
- Updated dependencies [89aff56]
  - @ai-sdk/harness@1.0.174
  - @ai-sdk/provider-utils@5.0.75

## 1.0.176

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74
  - @ai-sdk/harness@1.0.173

## 1.0.175

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [8a20b57]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73
  - @ai-sdk/harness@1.0.172

## 1.0.174

### Patch Changes

- @ai-sdk/harness@1.0.171

## 1.0.173

### Patch Changes

- @ai-sdk/harness@1.0.170

## 1.0.172

### Patch Changes

- 5c247e9: feat(sandbox): add `stat`, `listDirectory`, and `deleteFile` to `Experimental_SandboxSession`, and specify that relative paths in every method resolve against the directory `run` and `spawn` start in

  The just-bash and Vercel Sandbox adapters implement the new methods. Both now resolve a relative `workingDirectory` for `run` and `spawn` against the sandbox's working directory, and the just-bash adapter rejects writes to a directory instead of replacing it with a file.

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/harness@1.0.169

## 1.0.171

### Patch Changes

- Updated dependencies [033f8d9]
- Updated dependencies [e7a8988]
- Updated dependencies [2c12e25]
- Updated dependencies [61a315e]
- Updated dependencies [6eab0f7]
  - @ai-sdk/harness@1.0.168
  - @ai-sdk/provider-utils@5.0.71

## 1.0.170

### Patch Changes

- c85285b: refactor(harness-pi): resolve sandbox paths on first use so session start makes no sandbox calls

  Starting a Pi session no longer resolves the sandbox `HOME` or the `fileToolPathPolicy` denied roots. The harness resolves them the first time a native file tool runs or a turn has skills to write, and retries the resolution on the next use if it fails. Skills that an earlier process wrote and the current turn no longer passes are removed the first time a native file tool runs. A turn without skills or native file tool calls makes no sandbox calls.

  A denied root that cannot be resolved now fails the native file tool call that needs it instead of failing session start.

- c85285b: refactor(harness-pi): drop the workspace mirror and list sandbox skills from settings

  The harness no longer copies the sandbox workspace to the host or patches Node's `fs` module to serve that copy at the sandbox path. Pi used the copy only to discover `AGENTS.md`, `CLAUDE.md` and project skills, so Pi no longer reads those files from the sandbox workspace. Native file tools resolve relative paths against the sandbox work directory directly.

  Put project context in `instructions` instead. For skills that already exist in the sandbox, the new `resources.skills` setting lists them to the model; each must exist at `filePath`, and the model reads it with the `read` tool, which can read the skill's directory. Pi reads no project settings, context files or skills from the host.

  Inline extensions no longer see a host copy of the workspace, including when the sandbox shares the host filesystem. Read project files through `session.sandboxSession`.

- c85285b: feat(harness-pi): keep the Pi session in lifecycle data

  The `data` of both lifecycle states (`continue-turn` and `resume-session`) is now `{ entries, pendingToolBatch? }`: the Pi session header followed by its entries, plus the tool batch that was waiting on host input. Pi keeps the session in memory and restores it from those entries, migrating entries recorded under an older Pi session version. Nothing is written to or read from the sandbox for session state, so stopping, suspending and resuming a session make no sandbox calls. `sessionFileName` is gone from lifecycle data.

  A rebuild of the Pi session for a changed tool set now keeps the conversation. It used to start the rebuilt session with an empty history.

  Breaking: a state recorded before this version (`{ sessionFileName }`) still passes `lifecycleStateSchema` but resumes as a fresh session, so conversations suspended across the upgrade lose their history. A pending tool batch in such a state is dropped, because there is no journal to replay it against.

  Deferred MCP tools that `tool_search` loaded in an earlier turn are not re-activated when the session is rebuilt from entries, as before.

- c85285b: feat(harness-pi): keep the Pi session in an optional caller-provided append-only `sessionStorage`, so lifecycle state holds only the id of the entry the session ends at

  The harness appends each new Pi session entry with its `entryId`, `parentEntryId` and Pi session `version`, through the optional `appendMany` when the storage has it. A storage can ignore a retried append, and `read` can return only the entries that lead to `leafId`.

  - @ai-sdk/harness@1.0.167

## 1.0.169

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70
  - @ai-sdk/harness@1.0.166

## 1.0.168

### Patch Changes

- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69
  - @ai-sdk/harness@1.0.165

## 1.0.167

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [a9837eb]
- Updated dependencies [e729d58]
  - @ai-sdk/harness@1.0.164
  - @ai-sdk/provider-utils@5.0.68

## 1.0.166

### Patch Changes

- 893ade1: feat(harness): consistently use `harnessStateDirectoryPath()` for session storage of in-process harnesses

## 1.0.165

### Patch Changes

- @ai-sdk/harness@1.0.163

## 1.0.164

### Patch Changes

- @ai-sdk/harness@1.0.162

## 1.0.163

### Patch Changes

- Updated dependencies [8202f5b]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/harness@1.0.161

## 1.0.162

### Patch Changes

- 36e4ce7: fix(harness-pi): ensure `/skill` command reads skill file from sandbox
- 7fcc24e: fix(harness-pi): validate cold-resume tool calls against host state
- Updated dependencies [10026d1]
  - @ai-sdk/harness@1.0.160
  - @ai-sdk/provider-utils@5.0.66

## 1.0.161

### Patch Changes

- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65
  - @ai-sdk/harness@1.0.159

## 1.0.160

### Patch Changes

- @ai-sdk/harness@1.0.158

## 1.0.159

### Patch Changes

- 62b54a5: feat(harness-pi): add support for image input
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [ca2a9f7]
  - @ai-sdk/provider-utils@5.0.64
  - @ai-sdk/harness@1.0.157

## 1.0.158

### Patch Changes

- @ai-sdk/harness@1.0.156

## 1.0.157

### Patch Changes

- @ai-sdk/harness@1.0.155
- @ai-sdk/provider-utils@5.0.63

## 1.0.156

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider-utils@5.0.62
  - @ai-sdk/harness@1.0.154

## 1.0.155

### Patch Changes

- @ai-sdk/harness@1.0.153
- @ai-sdk/provider-utils@5.0.61

## 1.0.154

### Patch Changes

- 90983d7: feat(harness-pi): add configurable writable sandbox roots for Pi's native file tools
- d10fa3e: feat(harness-pi): pass the harness session to extension factories

  Each `extensionFactories` entry now receives a second argument, a `PiHarnessExtensionSession` with the restricted `sandboxSession`, the `sessionWorkDir` and an `instructions()` getter for the current turn's instructions. An extension can now run work against the session's sandbox with the session's instructions, such as a tool that delegates to a child Pi session. Existing `(pi) => void` factories keep working unchanged.

- 9323fdb: feat(harness-pi): serve mcpServers with Pi's native MCP and tool_search

  `mcpServers` is now served by Pi's built-in MCP extension and its `tool_search` tool instead of `pi-mcp-adapter`, which is no longer a dependency. Each entry is Pi's `McpServerConfig`: stdio `{ command, args, env, cwd }` or streamable HTTP `{ url, headers, timeout }`, plus `exposure`, `toolExposure`, `enabled` and `description`. The setting stays typed as `Record<string, unknown>` like the other harnesses; type entries with the exported `PiMcpServerConfig`. Fields that only the adapter understood, such as `lifecycle`, are no longer supported.

  Tool names are always `mcp__<server>__<tool>`, with `-` in either name replaced by `_`, so a server named `brand-ai` now yields `mcp__brand_ai__<tool>`. `exposure` defaults to `direct`, which declares a server's tools to the model. `deferred` tools stay undeclared until the model loads them through `tool_search` and then calls them by name. Pi's own default, `codemode`, is not supported because the harness does not load Pi's codemode extension; an entry that asks for it fails session start, as does an entry Pi rejects.

  `mcpSettings.toolPrefix` and `mcpSettings.outputGuard` are deprecated. A `toolPrefix` other than `'mcp'` or `outputGuard: false` now fails session start, since native MCP cannot honor either. Pi truncates text results over 20 KB and writes the full text to a file in the host temp directory.

  The harness has no sign-in flow, so an HTTP server that requires authentication must carry an `Authorization` header or `auth.provider`; with the header, OAuth never runs. The harness reads no `mcp.json` and neither reads nor writes `mcp.log` or `mcp-auth.json`, so a sign-in stored by the Pi CLI is never sent. `@earendil-works/pi-ai` is no longer a direct dependency.

- 286e0c7: fix(harness-pi): return images from the read tool as image blocks

  The `read` tool decoded every file as UTF-8, so the model received an image as unreadable text. The tool now runs Pi's own `createReadToolDefinition` over the sandbox: PNG, JPEG, GIF, WebP and BMP files come back as image blocks that Pi resizes, and text reads keep Pi's truncation and paging notices. The tool still takes `file_path`, and path mapping and `fileToolPathPolicy` apply as before.

- 8ae0804: fix(harness-pi): judge a turn by its last attempt and keep suspend errors out of the stream

  A turn that Pi recovered by retrying a failed request (rate limit, overload, context overflow after compaction) ended with an `error` part, because the first terminal error seen was kept for the whole turn. The last assistant message now decides the outcome, so a recovered turn ends with `finish`.

  Once `doSuspendTurn` has begun, every terminal or thrown error of the turn being cut belongs to the suspend and no longer emits an `error` part. Before, only errors that looked like an abort were kept silent, and a request Pi started on an already-aborted signal reports `stopReason: 'error'` ("This operation was aborted") while a provider can also fail during the cut. Reporting such an error ended the slice as failed with the unfinished turn nested in its resume state, and a session built from that state refused every later prompt.

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60
  - @ai-sdk/harness@1.0.152

## 1.0.153

### Patch Changes

- 6c65131: feat(harness): consistently support parallel and sequential tool approvals
- 1bebfcf: feat(harness): add support for tools with `toModelOutput()` transformation
- Updated dependencies [6c65131]
- Updated dependencies [1bebfcf]
  - @ai-sdk/harness@1.0.151

## 1.0.152

### Patch Changes

- Updated dependencies [6617f11]
- Updated dependencies [aae69cb]
- Updated dependencies [a7a66f5]
- Updated dependencies [52e3f53]
- Updated dependencies [6c0295c]
  - @ai-sdk/harness@1.0.150

## 1.0.151

### Patch Changes

- 1da6adb: fix(harness-pi): preserve meaningful tool result envelopes and emit JSON-safe empty text results
- Updated dependencies [9667bf2]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/harness@1.0.149

## 1.0.150

### Patch Changes

- @ai-sdk/harness@1.0.148

## 1.0.149

### Patch Changes

- c357e52: chore(harness): update primary harness SDKs to their latest versions
  - @ai-sdk/harness@1.0.147

## 1.0.148

### Patch Changes

- @ai-sdk/harness@1.0.146
- @ai-sdk/provider-utils@5.0.58

## 1.0.147

### Patch Changes

- @ai-sdk/harness@1.0.145

## 1.0.146

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider-utils@5.0.57
  - @ai-sdk/harness@1.0.144

## 1.0.145

### Patch Changes

- c371c00: feat(harness-pi): add a `cacheRetention` setting that is passed to every Pi model request, so Anthropic models can use the 1-hour prompt cache
- 5901911: fix(harness-pi): stream extension-registered tools as provider-executed dynamic tools, and close a compaction that arrives after the turn's last step in its own step
- d7dedf2: fix(harness-pi): shut down MCP servers on dispose without reloading the Pi session
- 10bc612: fix(harness-pi): report real step and turn usage

  `finish-step` usage was always zero, and `finish.totalUsage` was the running total of the whole Pi session, not the usage of the current turn. Each step now reports the usage of its assistant message. The turn reports the change in Pi's session stats across the prompt. `inputTokens.total` now includes cached input. `noCache` is set, and `outputTokens.text` and `reasoning` are set when the provider reports reasoning tokens.

- cadd7c1: fix(harness-pi): fail the turn when the requested model is not in Pi's model catalog instead of silently running on the previous model
- 21148df: feat(harness-pi): add `mcpSettings` to configure the MCP adapter's tool prefix and output guard
- d45e044: feat(harness-pi): add `fileToolPathPolicy` setting with readable and denied roots for native file tools
- Updated dependencies [c4a5c8d]
- Updated dependencies [50ac48b]
- Updated dependencies [e8af189]
  - @ai-sdk/harness@1.0.143

## 1.0.144

### Patch Changes

- @ai-sdk/harness@1.0.142

## 1.0.143

### Patch Changes

- @ai-sdk/harness@1.0.141
- @ai-sdk/provider-utils@5.0.56

## 1.0.142

### Patch Changes

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/harness@1.0.140

## 1.0.141

### Patch Changes

- Updated dependencies [2959d35]
- Updated dependencies [e7da240]
- Updated dependencies [59116e6]
  - @ai-sdk/provider-utils@5.0.54
  - @ai-sdk/harness@1.0.139

## 1.0.140

### Patch Changes

- @ai-sdk/harness@1.0.138

## 1.0.139

### Patch Changes

- @ai-sdk/harness@1.0.137

## 1.0.138

### Patch Changes

- @ai-sdk/harness@1.0.136

## 1.0.137

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [8182916]
- Updated dependencies [527a163]
  - @ai-sdk/provider-utils@5.0.53
  - @ai-sdk/harness@1.0.135

## 1.0.136

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/harness@1.0.134
  - @ai-sdk/provider-utils@5.0.52

## 1.0.135

### Patch Changes

- Updated dependencies [b2049fa]
- Updated dependencies [11f0e71]
- Updated dependencies [2b9195b]
- Updated dependencies [446725d]
  - @ai-sdk/harness@1.0.133

## 1.0.134

### Patch Changes

- @ai-sdk/harness@1.0.132

## 1.0.133

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51
  - @ai-sdk/harness@1.0.131

## 1.0.132

### Patch Changes

- @ai-sdk/harness@1.0.130

## 1.0.131

### Patch Changes

- Updated dependencies [e3605f6]
- Updated dependencies [e5aeb11]
- Updated dependencies [d99d6dc]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/harness@1.0.129

## 1.0.130

### Patch Changes

- @ai-sdk/harness@1.0.128

## 1.0.129

### Patch Changes

- @ai-sdk/harness@1.0.127

## 1.0.128

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- Updated dependencies [af9597b]
- Updated dependencies [31742b9]
- Updated dependencies [bc49f78]
  - @ai-sdk/harness@1.0.126
  - @ai-sdk/provider-utils@5.0.49

## 1.0.127

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48
  - @ai-sdk/harness@1.0.125

## 1.0.126

### Patch Changes

- e9c5e0f: fix(harness-pi): release suspended sessions when in-process reattachment is disabled
- 85f3ff6: fix(harness-pi): bound model-facing tool results and support paged file reads
- Updated dependencies [40231b6]
  - @ai-sdk/harness@1.0.124

## 1.0.125

### Patch Changes

- 771e74b: chore: enable dead code lint rules
- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [9c8c0c1]
- Updated dependencies [771e74b]
- Updated dependencies [7115a3f]
  - @ai-sdk/provider-utils@5.0.47
  - @ai-sdk/harness@1.0.123

## 1.0.124

### Patch Changes

- @ai-sdk/harness@1.0.122
- @ai-sdk/provider-utils@5.0.46

## 1.0.123

### Patch Changes

- Updated dependencies [3ea56bc]
  - @ai-sdk/harness@1.0.121

## 1.0.122

### Patch Changes

- @ai-sdk/harness@1.0.120

## 1.0.121

### Patch Changes

- 9e9f18f: fix(harness-pi): support stateless session restoration and injected credentials
- 2adbb77: feat(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [125f493]
  - @ai-sdk/harness@1.0.119

## 1.0.120

### Patch Changes

- f39733b: fix(sandbox-just-bash): seed `realpath` binary via `readlink` so that it is available to consumers that require it, such as the Pi harness
- a0f7700: fix(harness-pi): make grep compatible with just-bash sandboxes while preserving matches alongside bounded traversal diagnostics
- Updated dependencies [d975097]
- Updated dependencies [b2baeba]
  - @ai-sdk/harness@1.0.118

## 1.0.119

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45
  - @ai-sdk/harness@1.0.117

## 1.0.118

### Patch Changes

- e93dce0: fix(harness-pi): use compatible flags when listing sandbox directories
- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44
  - @ai-sdk/harness@1.0.116

## 1.0.117

### Patch Changes

- @ai-sdk/harness@1.0.115

## 1.0.116

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/harness@1.0.114

## 1.0.115

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/harness@1.0.113

## 1.0.114

### Patch Changes

- @ai-sdk/harness@1.0.112
- @ai-sdk/provider-utils@5.0.41

## 1.0.113

### Patch Changes

- @ai-sdk/harness@1.0.111

## 1.0.112

### Patch Changes

- @ai-sdk/harness@1.0.110

## 1.0.111

### Patch Changes

- @ai-sdk/harness@1.0.109

## 1.0.110

### Patch Changes

- 3df6dc6: fix(harness-pi): initialize cold resumed sessions before compaction
- 3cd6dd8: fix(harness-pi): surface terminal provider errors before successful step boundaries
- cdc12a1: feat(harness): add support for using adapter-native subscriptions where available
- c550630: fix(harness-pi): register explicit custom provider models and prefer authenticated providers during model resolution
- Updated dependencies [4d1bf28]
- Updated dependencies [cdc12a1]
- Updated dependencies [d70a334]
- Updated dependencies [81ba84c]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/harness@1.0.108
  - @ai-sdk/provider-utils@5.0.40

## 1.0.109

### Patch Changes

- @ai-sdk/harness@1.0.107
- @ai-sdk/provider-utils@5.0.39

## 1.0.108

### Patch Changes

- @ai-sdk/harness@1.0.106
- @ai-sdk/provider-utils@5.0.38

## 1.0.107

### Patch Changes

- @ai-sdk/harness@1.0.105

## 1.0.106

### Patch Changes

- c04ded8: chore(harness): remove formerly deprecated `model` and `modelId` config on harness adapter settings
- Updated dependencies [c04ded8]
  - @ai-sdk/harness@1.0.104

## 1.0.105

### Patch Changes

- a514695: fix(harness-pi): let extensions read host-backed session workspaces
- c359fc0: fix(harness-pi): expose tools registered by inline extensions to models
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider-utils@5.0.37
  - @ai-sdk/harness@1.0.103

## 1.0.104

### Patch Changes

- eeed977: feat(harness): allow passing arbitrary headers with inference requests via `headers` property in `HarnessAgentSettings`
- a39c8bf: chore(harness): clarify `writeSkills` helper intent to require materializing skills in HOME directory
- Updated dependencies [fe86f8f]
- Updated dependencies [255cccf]
- Updated dependencies [eeed977]
- Updated dependencies [a39c8bf]
  - @ai-sdk/harness@1.0.102

## 1.0.103

### Patch Changes

- 951c54d: feat(harness): support `askUserQuestions` tool including support for normalization across harness adapters
- Updated dependencies [951c54d]
  - @ai-sdk/harness@1.0.101

## 1.0.102

### Patch Changes

- 7c3211d: fix (harness-pi): transfer the workspace mirror as batched archives instead of one request per file
- Updated dependencies [0c37bf0]
  - @ai-sdk/harness@1.0.100

## 1.0.101

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36
  - @ai-sdk/harness@1.0.99

## 1.0.100

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider-utils@5.0.35
  - @ai-sdk/harness@1.0.98

## 1.0.99

### Patch Changes

- e115d16: fix(harness-pi): stream Pi tool input while it is generated
  - @ai-sdk/harness@1.0.97

## 1.0.98

### Patch Changes

- Updated dependencies [c0c7fac]
  - @ai-sdk/harness@1.0.96

## 1.0.97

### Patch Changes

- Updated dependencies [371e954]
- Updated dependencies [87b4858]
  - @ai-sdk/harness@1.0.95

## 1.0.96

### Patch Changes

- 8961fde: feat(harness): allow changing `model` between turns via call options
- Updated dependencies [8961fde]
- Updated dependencies [eb59f2a]
  - @ai-sdk/harness@1.0.94
  - @ai-sdk/provider-utils@5.0.34

## 1.0.95

### Patch Changes

- f7fa993: fix(harness-pi): allow configuring Pi sessions with the `max` thinking level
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

## 1.0.94

### Patch Changes

- e0d7cfb: feat(harness): allow harness sessions to optionally authenticate from an isolated environment supplied through the `auth` option, and remove support for the formerly deprecated legacy auth options types
- Updated dependencies [e0d7cfb]
  - @ai-sdk/harness@1.0.92

## 1.0.93

### Patch Changes

- @ai-sdk/harness@1.0.91

## 1.0.92

### Patch Changes

- Updated dependencies [3e125ba]
- Updated dependencies [0e590d2]
  - @ai-sdk/provider-utils@5.0.32
  - @ai-sdk/harness@1.0.90

## 1.0.91

### Patch Changes

- @ai-sdk/harness@1.0.89

## 1.0.90

### Patch Changes

- 32349cc: Surface every host tool approval request when a Pi step emits multiple tool calls.
- Updated dependencies [32349cc]
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/harness@1.0.88
  - @ai-sdk/provider-utils@5.0.31

## 1.0.89

### Patch Changes

- Updated dependencies [8a15038]
  - @ai-sdk/harness@1.0.87
  - @ai-sdk/provider-utils@5.0.30

## 1.0.88

### Patch Changes

- @ai-sdk/harness@1.0.86

## 1.0.87

### Patch Changes

- Updated dependencies [b74971f]
- Updated dependencies [fa6af57]
  - @ai-sdk/provider-utils@5.0.29
  - @ai-sdk/harness@1.0.85

## 1.0.86

### Patch Changes

- @ai-sdk/harness@1.0.84

## 1.0.85

### Patch Changes

- @ai-sdk/harness@1.0.83

## 1.0.84

### Patch Changes

- @ai-sdk/harness@1.0.82

## 1.0.83

### Patch Changes

- 00127df: fix(harness-pi): fix incorrect grep use
- Updated dependencies [7f50d28]
  - @ai-sdk/harness@1.0.81

## 1.0.82

### Patch Changes

- @ai-sdk/harness@1.0.80

## 1.0.81

### Patch Changes

- @ai-sdk/harness@1.0.79

## 1.0.80

### Patch Changes

- eace6fb: feat(harness): add experimental support for steering agent conversations mid-turn
- c0595b4: feat(harness): support passing a filesystem and process restricted sandbox session to `HarnessAgentSession`, using fallbacks in favor of the preferred network sandbox session methods
- Updated dependencies [eace6fb]
- Updated dependencies [c0595b4]
  - @ai-sdk/harness@1.0.78

## 1.0.79

### Patch Changes

- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28
  - @ai-sdk/harness@1.0.77

## 1.0.78

### Patch Changes

- Updated dependencies [fc1970b]
  - @ai-sdk/harness@1.0.76

## 1.0.77

### Patch Changes

- Updated dependencies [d300737]
  - @ai-sdk/harness@1.0.75

## 1.0.76

### Patch Changes

- @ai-sdk/harness@1.0.74

## 1.0.75

### Patch Changes

- 62a9c2a: feat(harness): add support for structured output to `HarnessAgent` via `output` property
- Updated dependencies [62a9c2a]
- Updated dependencies [d25cae2]
  - @ai-sdk/harness@1.0.73

## 1.0.74

### Patch Changes

- 61d2b84: Mirror Pi project configuration in sandboxes whose `find` command does not support symlink-following flags.
- 39bd17e: fix(harness-pi): deliver tool results submitted after cross-process resume instead of silently dropping them

## 1.0.73

### Patch Changes

- 52bc889: feat(harness): add `getPortEndpoint()` as more comprehensive replacement to `getPortUrl()` (now deprecated) in `HarnessV1NetworkSandboxSession`
- Updated dependencies [69bb613]
- Updated dependencies [52bc889]
- Updated dependencies [4cd4989]
  - @ai-sdk/harness@1.0.72

## 1.0.72

### Patch Changes

- 83fe754: chore(harness): simplify the `auth` param to be a simple string to choose the auth method
- 0f5de2d: fix(harness-pi): ensure Pi's `.sessions` infra directory does not pollute the agent's working directory
- Updated dependencies [8d717b3]
  - @ai-sdk/harness@1.0.71

## 1.0.71

### Patch Changes

- @ai-sdk/harness@1.0.70

## 1.0.70

### Patch Changes

- @ai-sdk/harness@1.0.69

## 1.0.69

### Patch Changes

- @ai-sdk/harness@1.0.68

## 1.0.68

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27
  - @ai-sdk/harness@1.0.67

## 1.0.67

### Patch Changes

- 9ee30bf: fix(harness): pass instructions appended to system / developer prompt instead of using the workaround of first user prompt
- Updated dependencies [9ee30bf]
  - @ai-sdk/harness@1.0.66

## 1.0.66

### Patch Changes

- b6642fa: fix(harness-pi): resolve compound provider/id model ids under their scoped provider

## 1.0.65

### Patch Changes

- c20a315: feat(harness-pi): support caller-supplied inline Pi extension factories
- a03ff6c: feat(harness): add support for per-harness MCP servers
- Updated dependencies [401a4ba]
- Updated dependencies [a03ff6c]
  - @ai-sdk/provider-utils@5.0.26
  - @ai-sdk/harness@1.0.65

## 1.0.64

### Patch Changes

- Updated dependencies [81cd026]
  - @ai-sdk/provider-utils@5.0.25
  - @ai-sdk/harness@1.0.64

## 1.0.63

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - @ai-sdk/harness@1.0.63

## 1.0.62

### Patch Changes

- Updated dependencies [25c9120]
  - @ai-sdk/harness@1.0.62

## 1.0.61

### Patch Changes

- @ai-sdk/harness@1.0.61
- @ai-sdk/provider-utils@5.0.23

## 1.0.60

### Patch Changes

- @ai-sdk/harness@1.0.60

## 1.0.59

### Patch Changes

- Updated dependencies [2b60826]
- Updated dependencies [81bcf2e]
  - @ai-sdk/provider-utils@5.0.22
  - @ai-sdk/harness@1.0.59

## 1.0.58

### Patch Changes

- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21
  - @ai-sdk/harness@1.0.58

## 1.0.57

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - @ai-sdk/harness@1.0.57

## 1.0.56

### Patch Changes

- @ai-sdk/harness@1.0.56
- @ai-sdk/provider-utils@5.0.19

## 1.0.55

### Patch Changes

- Updated dependencies [2c0a8aa]
- Updated dependencies [861d423]
- Updated dependencies [8f10600]
  - @ai-sdk/harness@1.0.55

## 1.0.54

### Patch Changes

- @ai-sdk/harness@1.0.54

## 1.0.53

### Patch Changes

- Updated dependencies [5fc7da5]
- Updated dependencies [bdde5d9]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - @ai-sdk/harness@1.0.53

## 1.0.52

### Patch Changes

- @ai-sdk/harness@1.0.52

## 1.0.51

### Patch Changes

- Updated dependencies [fa95504]
- Updated dependencies [226a679]
  - @ai-sdk/provider-utils@5.0.17
  - @ai-sdk/harness@1.0.51

## 1.0.50

### Patch Changes

- @ai-sdk/harness@1.0.50

## 1.0.49

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - @ai-sdk/harness@1.0.49

## 1.0.48

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15
  - @ai-sdk/harness@1.0.48

## 1.0.47

### Patch Changes

- @ai-sdk/harness@1.0.47

## 1.0.46

### Patch Changes

- @ai-sdk/harness@1.0.46

## 1.0.45

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - @ai-sdk/harness@1.0.45

## 1.0.44

### Patch Changes

- @ai-sdk/harness@1.0.44
- @ai-sdk/provider-utils@5.0.13

## 1.0.43

### Patch Changes

- Updated dependencies [a9a22e1]
- Updated dependencies [9e4e816]
- Updated dependencies [ea3063f]
  - @ai-sdk/harness@1.0.43

## 1.0.42

### Patch Changes

- @ai-sdk/harness@1.0.42

## 1.0.41

### Patch Changes

- Updated dependencies [a94425b]
- Updated dependencies [2de0611]
  - @ai-sdk/harness@1.0.41

## 1.0.40

### Patch Changes

- Updated dependencies [59a2306]
- Updated dependencies [5f65e61]
  - @ai-sdk/harness@1.0.40

## 1.0.39

### Patch Changes

- Updated dependencies [86a84c9]
  - @ai-sdk/harness@1.0.39

## 1.0.38

### Patch Changes

- f5cdb2d: chore(harness): update primary SDK dependencies
- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
  - @ai-sdk/provider-utils@5.0.12
  - @ai-sdk/harness@1.0.38

## 1.0.37

### Patch Changes

- 81c3aa5: feat(harness-pi): add `agentDir` option to `createPi` for reusing CLI config
- Updated dependencies [b460541]
- Updated dependencies [079591e]
  - @ai-sdk/harness@1.0.37

## 1.0.36

### Patch Changes

- cc3e121: fix(harness-pi): block workspace symlink escapes in file tools
- Updated dependencies [cd06458]
  - @ai-sdk/provider-utils@5.0.11
  - @ai-sdk/harness@1.0.36

## 1.0.35

### Patch Changes

- @ai-sdk/harness@1.0.35

## 1.0.34

### Patch Changes

- @ai-sdk/harness@1.0.34

## 1.0.33

### Patch Changes

- @ai-sdk/harness@1.0.33

## 1.0.32

### Patch Changes

- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10
  - @ai-sdk/harness@1.0.32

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

- 91fe6d8: fix(harness): emit `finish-step` stream parts correctly per the underlying model steps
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

- b6d0025: fix(harness-pi): fix potential path traversal issues in Pi harness adapter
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

- bc77265: chore(harness): enforce more structural conventions in harness adapters
- 0027d69: fix(harness-pi): fix client-side tool approval regression
- d77bed4: chore(harness): separate harness spec types (v1) from consumer-facing types
- b2ef8cf: chore(harness-pi): update Pi SDK
- 1ea15a3: fix(harness): fix various bugs with harness skills not being correctly processed by the harness adapters
- b8396f0: trigger initial beta release
- e551763: fix(harness): avoid using peer dependencies for underlying harness and sandbox SDKs
- 534dac6: fix(harness): fix incomplete OIDC token support for AI Gateway auth in harness adapters

## 1.0.0-beta.25

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.27

## 1.0.0-beta.24

### Patch Changes

- Updated dependencies [a83a367]
  - @ai-sdk/harness@1.0.0-beta.26

## 1.0.0-beta.23

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.25

## 1.0.0-beta.22

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.24

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [57e0a59]
  - @ai-sdk/harness@1.0.0-beta.23

## 1.0.0-beta.20

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.22
- @ai-sdk/provider-utils@5.0.0-beta.50

## 1.0.0-beta.19

### Patch Changes

- bc77265: chore(harness): enforce more structural conventions in harness adapters

## 1.0.0-beta.18

### Patch Changes

- @ai-sdk/harness@1.0.0-beta.21

## 1.0.0-beta.17

### Patch Changes

- 0027d69: fix(harness-pi): fix client-side tool approval regression

## 1.0.0-beta.16

### Patch Changes

- b2ef8cf: chore(harness-pi): update Pi SDK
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

- d77bed4: chore(harness): separate harness spec types (v1) from consumer-facing types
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
