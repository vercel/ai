# @ai-sdk/harness-acp

## 1.0.170

### Patch Changes

- @ai-sdk/harness@2.0.18

## 1.0.169

### Patch Changes

- Updated dependencies [6e0b97f]
  - @ai-sdk/harness@2.0.17

## 1.0.168

### Patch Changes

- Updated dependencies [7309a12]
- Updated dependencies [8dad01b]
  - @ai-sdk/harness@2.0.16

## 1.0.167

### Patch Changes

- Updated dependencies [b8fbc9d]
  - @ai-sdk/harness@2.0.15

## 1.0.166

### Patch Changes

- Updated dependencies [60bb696]
  - @ai-sdk/harness@2.0.14

## 1.0.165

### Patch Changes

- 58718c8: chore: fix declaration types for TypeScript 7.1 compatibility
- b6942d3: chore: annotate intentional direct JSON parsing for the new lint rule
- Updated dependencies [b6942d3]
- Updated dependencies [c8bde59]
- Updated dependencies [8a7fb48]
- Updated dependencies [3698fd5]
- Updated dependencies [b6942d3]
- Updated dependencies [41acb58]
- Updated dependencies [314f47b]
  - @ai-sdk/provider-utils@5.0.99
  - @ai-sdk/harness@2.0.13

## 1.0.164

### Patch Changes

- Updated dependencies [d2f44df]
- Updated dependencies [c3e7b1f]
  - @ai-sdk/harness@2.0.12

## 1.0.163

### Patch Changes

- 7996f65: fix(harness): support `image-url` inputs in adapters where supported
- 35592d9: chore(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [7996f65]
  - @ai-sdk/harness@2.0.11

## 1.0.162

### Patch Changes

- f66d127: feat(harness-acp): emit raw stream parts for unknown ACP adapter events
- 66c5ff2: fix(harness-acp): avoid excessive agent identity verification check
- Updated dependencies [03e8ce9]
- Updated dependencies [0bf00e9]
- Updated dependencies [e6fb597]
- Updated dependencies [9bd9af3]
- Updated dependencies [e933b34]
- Updated dependencies [724e42c]
- Updated dependencies [07cec96]
  - @ai-sdk/harness@2.0.10
  - @ai-sdk/provider-utils@5.0.98

## 1.0.161

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [714111f]
- Updated dependencies [b3496db]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97
  - @ai-sdk/harness@2.0.9

## 1.0.160

### Patch Changes

- Updated dependencies [8dd6b7c]
  - @ai-sdk/harness@2.0.8

## 1.0.159

### Patch Changes

- Updated dependencies [fd62755]
- Updated dependencies [86fbde9]
  - @ai-sdk/harness@2.0.7

## 1.0.158

### Patch Changes

- Updated dependencies [d4d07c1]
- Updated dependencies [13b0b61]
- Updated dependencies [38a108e]
- Updated dependencies [20df747]
  - @ai-sdk/provider-utils@5.0.96
  - @ai-sdk/harness@2.0.6

## 1.0.157

### Patch Changes

- Updated dependencies [4ed66cc]
  - @ai-sdk/harness@2.0.5

## 1.0.156

### Patch Changes

- Updated dependencies [af18c7a]
  - @ai-sdk/harness@2.0.4

## 1.0.155

### Patch Changes

- @ai-sdk/harness@2.0.3
- @ai-sdk/provider-utils@5.0.95

## 1.0.154

### Patch Changes

- Updated dependencies [a31efcf]
- Updated dependencies [35f1d45]
- Updated dependencies [e531299]
  - @ai-sdk/harness@2.0.2

## 1.0.153

### Patch Changes

- @ai-sdk/harness@2.0.1

## 1.0.152

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [759022f]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/harness@2.0.0

## 1.0.151

### Patch Changes

- @ai-sdk/harness@1.0.211

## 1.0.150

### Patch Changes

- Updated dependencies [8e609bb]
  - @ai-sdk/harness@1.0.210
  - @ai-sdk/provider-utils@5.0.93

## 1.0.149

### Patch Changes

- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92
  - @ai-sdk/harness@1.0.209

## 1.0.148

### Patch Changes

- 35d69c3: refactor(harness): centralize `isRecord` type guard across harness packages
- Updated dependencies [35d69c3]
  - @ai-sdk/harness@1.0.208

## 1.0.147

### Patch Changes

- 458ada9: fix(harness-acp): give the first prompt of a session more time to load the host tool catalog

  The first prompt of a session waited 10 seconds for the agent to load the host tools and then failed the turn. An agent that starts its MCP servers once it is prompted, such as Cursor, can take longer than that on a cold sandbox. The first prompt now waits up to 60 seconds. A refresh before a later prompt still waits 10 seconds. When the wait does time out, later turns of that bridge still fail, as before.

  An abort during that wait now reaches the agent at once and ends the turn. The next prompt then waits for the host tools like a first prompt.

- Updated dependencies [8bb09aa]
  - @ai-sdk/harness@1.0.207

## 1.0.146

### Patch Changes

- 93b8ff6: chore: remove unnecessary type arguments
- Updated dependencies [93b8ff6]
  - @ai-sdk/harness@1.0.206
  - @ai-sdk/provider-utils@5.0.91

## 1.0.145

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90
  - @ai-sdk/harness@1.0.205

## 1.0.144

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [c3bb1e4]
- Updated dependencies [4c55494]
  - @ai-sdk/harness@1.0.204
  - @ai-sdk/provider-utils@5.0.89

## 1.0.143

### Patch Changes

- @ai-sdk/harness@1.0.203

## 1.0.142

### Patch Changes

- @ai-sdk/harness@1.0.202

## 1.0.141

### Patch Changes

- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88
  - @ai-sdk/harness@1.0.201

## 1.0.140

### Patch Changes

- Updated dependencies [d085810]
- Updated dependencies [6adfd2d]
  - @ai-sdk/harness@1.0.200

## 1.0.139

### Patch Changes

- f234951: fix(harness-acp): support custom ACP extension methods where needed by an adapter
- 8c87146: chore(harness): move utility functions incorrectly included in `harness/v1` layer into appropriate `harness/utils` layer
- Updated dependencies [f958ef0]
- Updated dependencies [8c87146]
  - @ai-sdk/provider-utils@5.0.87
  - @ai-sdk/harness@1.0.199

## 1.0.138

### Patch Changes

- Updated dependencies [0f4f233]
  - @ai-sdk/harness@1.0.198

## 1.0.137

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - @ai-sdk/harness@1.0.197

## 1.0.136

### Patch Changes

- Updated dependencies [974e80e]
  - @ai-sdk/harness@1.0.196

## 1.0.135

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - @ai-sdk/harness@1.0.195

## 1.0.134

### Patch Changes

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84
  - @ai-sdk/harness@1.0.194

## 1.0.133

### Patch Changes

- Updated dependencies [7fffff9]
- Updated dependencies [3334b4d]
- Updated dependencies [d84bf24]
  - @ai-sdk/harness@1.0.193

## 1.0.132

### Patch Changes

- @ai-sdk/harness@1.0.192

## 1.0.131

### Patch Changes

- @ai-sdk/harness@1.0.191

## 1.0.130

### Patch Changes

- @ai-sdk/harness@1.0.190

## 1.0.129

### Patch Changes

- 04a8f38: fix(harness): keep silent sandbox bridge connections alive with WebSocket pings and reconnect when a peer stops responding, controllable via `keepAliveMs` option for bridge-backed harness adapters
- b5e2f7d: fix(harness-acp): prompt restored sessions before refreshing host tools
- Updated dependencies [1d2c2ff]
- Updated dependencies [04a8f38]
  - @ai-sdk/provider-utils@5.0.83
  - @ai-sdk/harness@1.0.189

## 1.0.128

### Patch Changes

- e845694: fix(harness-acp): validate alternate tool path interpretations
- Updated dependencies [679b5b5]
  - @ai-sdk/harness@1.0.188

## 1.0.127

### Patch Changes

- @ai-sdk/harness@1.0.187

## 1.0.126

### Patch Changes

- @ai-sdk/harness@1.0.186

## 1.0.125

### Patch Changes

- f630e0d: fix(harness): update bridge zod dependency to 4.6.7 to address GHSA-mrhx-c7xc-m3w5
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider-utils@5.0.82
  - @ai-sdk/harness@1.0.185

## 1.0.124

### Patch Changes

- @ai-sdk/harness@1.0.184

## 1.0.123

### Patch Changes

- 71bef69: feat(harness): require approval for sensitive workspace file changes in `allow-edits` permission mode
- Updated dependencies [6d50947]
- Updated dependencies [71bef69]
  - @ai-sdk/provider-utils@5.0.81
  - @ai-sdk/harness@1.0.183

## 1.0.122

### Patch Changes

- 6f9d73f: fix(harness-acp): require approval for sensitive workspace file changes in `allow-edits` permission mode
- Updated dependencies [2ebc78b]
- Updated dependencies [1a94af3]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/harness@1.0.182

## 1.0.121

### Patch Changes

- @ai-sdk/harness@1.0.181

## 1.0.120

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79
  - @ai-sdk/harness@1.0.180

## 1.0.119

### Patch Changes

- 0fc1f13: chore(harness): update harness adapter underlying SDKs to their latest releases
- c849d37: feat(harness): use public-key cryptography instead of token for sandbox bridge communication
- Updated dependencies [c849d37]
- Updated dependencies [7f1c01e]
- Updated dependencies [88b9575]
  - @ai-sdk/harness@1.0.179
  - @ai-sdk/provider-utils@5.0.78

## 1.0.118

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77
  - @ai-sdk/harness@1.0.178

## 1.0.117

### Patch Changes

- @ai-sdk/harness@1.0.177

## 1.0.116

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/harness@1.0.176

## 1.0.115

### Patch Changes

- a54f0fd: fix(harness): abort a running turn when its host disconnects for good
- Updated dependencies [8e8033a]
- Updated dependencies [a54f0fd]
  - @ai-sdk/harness@1.0.175

## 1.0.114

### Patch Changes

- deeb2bf: feat(harness-acp): add optional `prepareSandbox` callback support on `createACP()`
- Updated dependencies [3bf70f8]
- Updated dependencies [89aff56]
  - @ai-sdk/harness@1.0.174
  - @ai-sdk/provider-utils@5.0.75

## 1.0.113

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74
  - @ai-sdk/harness@1.0.173

## 1.0.112

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [8a20b57]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73
  - @ai-sdk/harness@1.0.172

## 1.0.111

### Patch Changes

- 5d20d90: fix(harness-acp): recover missing tool approval input from observed updates
- 5622bf1: Require host approval for native file operations outside the session workspace under restrictive permission modes. Automatic approvals now check every declared location, including symlinks and new-file destinations, and require approval when file locations are missing or cannot be resolved.
  - @ai-sdk/harness@1.0.171

## 1.0.110

### Patch Changes

- 03dac28: feat(harness-acp): require new `resolveHostToolCall()` callback and `isMcpToolCall()` callback for harness-owned control of these non-ACP details

## 1.0.109

### Patch Changes

- @ai-sdk/harness@1.0.170

## 1.0.108

### Patch Changes

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/harness@1.0.169

## 1.0.107

### Patch Changes

- Updated dependencies [033f8d9]
- Updated dependencies [e7a8988]
- Updated dependencies [2c12e25]
- Updated dependencies [61a315e]
- Updated dependencies [6eab0f7]
  - @ai-sdk/harness@1.0.168
  - @ai-sdk/provider-utils@5.0.71

## 1.0.106

### Patch Changes

- 726a1cc: fix(harness): copy bridge lockfile as `pnpm-lockfile.yaml` in `dist/` so `pnpm pack` includes it in published tarballs
  - @ai-sdk/harness@1.0.167

## 1.0.105

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70
  - @ai-sdk/harness@1.0.166

## 1.0.104

### Patch Changes

- 39aae54: fix(harness): ensure harness adapters always resolve the model used
- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69
  - @ai-sdk/harness@1.0.165

## 1.0.103

### Patch Changes

- a9837eb: feat(harness): provide shared utils for bridge-backed adapters to manage web socket connection and bridge handshake
- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [a9837eb]
- Updated dependencies [e729d58]
  - @ai-sdk/harness@1.0.164
  - @ai-sdk/provider-utils@5.0.68

## 1.0.102

### Patch Changes

- @ai-sdk/harness@1.0.163

## 1.0.101

### Patch Changes

- @ai-sdk/harness@1.0.162

## 1.0.100

### Patch Changes

- Updated dependencies [8202f5b]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/harness@1.0.161

## 1.0.99

### Patch Changes

- Updated dependencies [10026d1]
  - @ai-sdk/harness@1.0.160
  - @ai-sdk/provider-utils@5.0.66

## 1.0.98

### Patch Changes

- 1f68635: feat(harness-acp): remove implementation layer in favor of unifying as a single bridge `package.json` for concrete harness plus ACP foundation
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65
  - @ai-sdk/harness@1.0.159

## 1.0.97

### Patch Changes

- 6993e42: feat(harness-acp): add support for image input
  - @ai-sdk/harness@1.0.158

## 1.0.96

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [ca2a9f7]
  - @ai-sdk/provider-utils@5.0.64
  - @ai-sdk/harness@1.0.157

## 1.0.95

### Patch Changes

- @ai-sdk/harness@1.0.156

## 1.0.94

### Patch Changes

- @ai-sdk/harness@1.0.155
- @ai-sdk/provider-utils@5.0.63

## 1.0.93

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider-utils@5.0.62
  - @ai-sdk/harness@1.0.154

## 1.0.92

### Patch Changes

- @ai-sdk/harness@1.0.153
- @ai-sdk/provider-utils@5.0.61

## 1.0.91

### Patch Changes

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60
  - @ai-sdk/harness@1.0.152

## 1.0.90

### Patch Changes

- 6c65131: feat(harness): consistently support parallel and sequential tool approvals
- 1bebfcf: feat(harness): add support for tools with `toModelOutput()` transformation
- Updated dependencies [6c65131]
- Updated dependencies [1bebfcf]
  - @ai-sdk/harness@1.0.151

## 1.0.89

### Patch Changes

- Updated dependencies [6617f11]
- Updated dependencies [aae69cb]
- Updated dependencies [a7a66f5]
- Updated dependencies [52e3f53]
- Updated dependencies [6c0295c]
  - @ai-sdk/harness@1.0.150

## 1.0.88

### Patch Changes

- Updated dependencies [9667bf2]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/harness@1.0.149

## 1.0.87

### Patch Changes

- @ai-sdk/harness@1.0.148

## 1.0.86

### Patch Changes

- c357e52: chore(harness): update primary harness SDKs to their latest versions
  - @ai-sdk/harness@1.0.147

## 1.0.85

### Patch Changes

- 0637573: fix(harness-acp): improve tool call matching logic to fix cross-process tool approval errors for certain ACP backed harnesses
  - @ai-sdk/harness@1.0.146
  - @ai-sdk/provider-utils@5.0.58

## 1.0.84

### Patch Changes

- @ai-sdk/harness@1.0.145

## 1.0.83

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider-utils@5.0.57
  - @ai-sdk/harness@1.0.144

## 1.0.82

### Patch Changes

- 9d84fad: chore(harness): ensure ACP and MCP dependencies use the latest version and are aligned across adapters
- Updated dependencies [c4a5c8d]
- Updated dependencies [50ac48b]
- Updated dependencies [e8af189]
  - @ai-sdk/harness@1.0.143

## 1.0.81

### Patch Changes

- @ai-sdk/harness@1.0.142

## 1.0.80

### Patch Changes

- @ai-sdk/harness@1.0.141
- @ai-sdk/provider-utils@5.0.56

## 1.0.79

### Patch Changes

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/harness@1.0.140

## 1.0.78

### Patch Changes

- Updated dependencies [2959d35]
- Updated dependencies [e7da240]
- Updated dependencies [59116e6]
  - @ai-sdk/provider-utils@5.0.54
  - @ai-sdk/harness@1.0.139

## 1.0.77

### Patch Changes

- 58030b5: fix(harness-acp): enforce tool call match with host tool relay

## 1.0.76

### Patch Changes

- @ai-sdk/harness@1.0.138

## 1.0.75

### Patch Changes

- @ai-sdk/harness@1.0.137

## 1.0.74

### Patch Changes

- @ai-sdk/harness@1.0.136

## 1.0.73

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [8182916]
- Updated dependencies [527a163]
  - @ai-sdk/provider-utils@5.0.53
  - @ai-sdk/harness@1.0.135

## 1.0.72

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/harness@1.0.134
  - @ai-sdk/provider-utils@5.0.52

## 1.0.71

### Patch Changes

- b2049fa: fix(harness): expose `resolveSandboxCredentialEnvironment()` helper in favor of `createSandboxCredentialEnvironment()` and use it across bridge backed adapters
- Updated dependencies [b2049fa]
- Updated dependencies [11f0e71]
- Updated dependencies [2b9195b]
- Updated dependencies [446725d]
  - @ai-sdk/harness@1.0.133

## 1.0.70

### Patch Changes

- @ai-sdk/harness@1.0.132

## 1.0.69

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51
  - @ai-sdk/harness@1.0.131

## 1.0.68

### Patch Changes

- @ai-sdk/harness@1.0.130

## 1.0.67

### Patch Changes

- Updated dependencies [e3605f6]
- Updated dependencies [e5aeb11]
- Updated dependencies [d99d6dc]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/harness@1.0.129

## 1.0.66

### Patch Changes

- @ai-sdk/harness@1.0.128

## 1.0.65

### Patch Changes

- @ai-sdk/harness@1.0.127

## 1.0.64

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- be13602: feat(harness-acp): update to latest ACP SDK and use new `tool.name` field when present to determine tool identity
- Updated dependencies [af9597b]
- Updated dependencies [31742b9]
- Updated dependencies [bc49f78]
  - @ai-sdk/harness@1.0.126
  - @ai-sdk/provider-utils@5.0.49

## 1.0.63

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48
  - @ai-sdk/harness@1.0.125

## 1.0.62

### Patch Changes

- Updated dependencies [40231b6]
  - @ai-sdk/harness@1.0.124

## 1.0.61

### Patch Changes

- 9c8c0c1: feat (harness): keep harness-generated state out of the sandbox workspace. The framework and every bridge adapter now resolve their generated state — bootstrap recipes and their dependencies (`.harness-bootstrap/…`) and per-session run state (`.agent-runs/…`) — through the new `harnessV1StateDirectory()` helper, which always resolves to a fixed directory (`~/.ai-sdk-harness`) under the sandbox's own HOME, never the sandbox's working directory. This is not configurable: every sandbox provider gets the same layout, so harness infrastructure never lands in a user-owned workspace. This changes the on-disk layout for every provider (a breaking change, acceptable given the experimental nature of this API) — sandboxes bootstrapped under the previous layout re-bootstrap once under the new path.
- 771e74b: chore: enable dead code lint rules
- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [9c8c0c1]
- Updated dependencies [771e74b]
- Updated dependencies [7115a3f]
  - @ai-sdk/provider-utils@5.0.47
  - @ai-sdk/harness@1.0.123

## 1.0.60

### Patch Changes

- @ai-sdk/harness@1.0.122
- @ai-sdk/provider-utils@5.0.46

## 1.0.59

### Patch Changes

- 3ea56bc: fix(harness): make bridge asset resolution compatible with Turbopack (and thus Next.js 16)
- Updated dependencies [3ea56bc]
  - @ai-sdk/harness@1.0.121

## 1.0.58

### Patch Changes

- @ai-sdk/harness@1.0.120

## 1.0.57

### Patch Changes

- 2adbb77: feat(harness): update underlying harness SDKs to their latest versions
- Updated dependencies [125f493]
  - @ai-sdk/harness@1.0.119

## 1.0.56

### Patch Changes

- d975097: feat(harness): add `AbortSignal` to `SandboxChannel.connect`, plus a `sleep()` helper function
- c0e5d1d: feat(harness): allow consumers of bridge backed harnesses to configure `reconnect` timeout
- Updated dependencies [d975097]
- Updated dependencies [b2baeba]
  - @ai-sdk/harness@1.0.118

## 1.0.55

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45
  - @ai-sdk/harness@1.0.117

## 1.0.54

### Patch Changes

- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44
  - @ai-sdk/harness@1.0.116

## 1.0.53

### Patch Changes

- @ai-sdk/harness@1.0.115

## 1.0.52

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/harness@1.0.114

## 1.0.51

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/harness@1.0.113

## 1.0.50

### Patch Changes

- @ai-sdk/harness@1.0.112
- @ai-sdk/provider-utils@5.0.41

## 1.0.49

### Patch Changes

- @ai-sdk/harness@1.0.111

## 1.0.48

### Patch Changes

- @ai-sdk/harness@1.0.110

## 1.0.47

### Patch Changes

- @ai-sdk/harness@1.0.109

## 1.0.46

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

## 1.0.45

### Patch Changes

- @ai-sdk/harness@1.0.107
- @ai-sdk/provider-utils@5.0.39

## 1.0.44

### Patch Changes

- @ai-sdk/harness@1.0.106
- @ai-sdk/provider-utils@5.0.38

## 1.0.43

### Patch Changes

- @ai-sdk/harness@1.0.105

## 1.0.42

### Patch Changes

- c04ded8: chore(harness): remove formerly deprecated `model` and `modelId` config on harness adapter settings
- Updated dependencies [c04ded8]
  - @ai-sdk/harness@1.0.104

## 1.0.41

### Patch Changes

- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider-utils@5.0.37
  - @ai-sdk/harness@1.0.103

## 1.0.40

### Patch Changes

- ceb601c: fix(harness-acp): fix stream translator to match most appropriate tool based on input shape when no name is present and multiple candidates would match the required arguments
- 255cccf: feat(harness): add `writeInstructions` helper and support filesystem based `instructionsMapping` in ACP backed harness adapters
- 668b51d: fix(harness-acp): remove problematic condition that leads to errors when using `stopWhen`
- eeed977: feat(harness): allow passing arbitrary headers with inference requests via `headers` property in `HarnessAgentSettings`
- 1291df7: feat(harness-acp): support control over how host tools are exposed via `hostToolMcpTransport` config
- a39c8bf: chore(harness): clarify `writeSkills` helper intent to require materializing skills in HOME directory
- Updated dependencies [fe86f8f]
- Updated dependencies [255cccf]
- Updated dependencies [eeed977]
- Updated dependencies [a39c8bf]
  - @ai-sdk/harness@1.0.102

## 1.0.39

### Patch Changes

- 951c54d: feat(harness): support `askUserQuestions` tool including support for normalization across harness adapters
- Updated dependencies [951c54d]
  - @ai-sdk/harness@1.0.101

## 1.0.38

### Patch Changes

- 74d252a: fix(harness-acp): preserve terminal events replayed during ACP continuation startup
- 0c37bf0: fix(harness): avoid warning about lack of credential brokering support when `credentialForwarding` callback is used to replace all credentials with ephemeral fake secrets
- Updated dependencies [0c37bf0]
  - @ai-sdk/harness@1.0.100

## 1.0.37

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36
  - @ai-sdk/harness@1.0.99

## 1.0.36

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider-utils@5.0.35
  - @ai-sdk/harness@1.0.98

## 1.0.35

### Patch Changes

- @ai-sdk/harness@1.0.97

## 1.0.34

### Patch Changes

- c0c7fac: feat(harness): add reusable `createReadBridgeAsset()` helper function
- Updated dependencies [c0c7fac]
  - @ai-sdk/harness@1.0.96

## 1.0.33

### Patch Changes

- 371e954: feat(harness): add `createBridgeToken()` and `withBridgeToken()` helpers for bridge backed harness adapters
- 62f481f: fix(harness): fix bridge resolution to no longer look for an alternative path which could cause Turbopack errors
- Updated dependencies [371e954]
- Updated dependencies [87b4858]
  - @ai-sdk/harness@1.0.95

## 1.0.32

### Patch Changes

- 8961fde: feat(harness): allow changing `model` between turns via call options
- Updated dependencies [8961fde]
- Updated dependencies [eb59f2a]
  - @ai-sdk/harness@1.0.94
  - @ai-sdk/provider-utils@5.0.34

## 1.0.31

### Patch Changes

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

## 1.0.30

### Patch Changes

- e0d7cfb: feat(harness): allow harness sessions to optionally authenticate from an isolated environment supplied through the `auth` option, and remove support for the formerly deprecated legacy auth options types
- Updated dependencies [e0d7cfb]
  - @ai-sdk/harness@1.0.92

## 1.0.29

### Patch Changes

- 20312d6: fix(harness-acp): place skills in their harnesses' natively supported directory instead of applying a manual workaround
  - @ai-sdk/harness@1.0.91

## 1.0.28

### Patch Changes

- 0e590d2: feat(harness): harden credential brokering to only apply with correct ephemeral secret
- Updated dependencies [3e125ba]
- Updated dependencies [0e590d2]
  - @ai-sdk/provider-utils@5.0.32
  - @ai-sdk/harness@1.0.90

## 1.0.27

### Patch Changes

- @ai-sdk/harness@1.0.89

## 1.0.26

### Patch Changes

- Updated dependencies [32349cc]
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/harness@1.0.88
  - @ai-sdk/provider-utils@5.0.31

## 1.0.25

### Patch Changes

- 79186d1: Allow pinned OpenCode and Grok Build install scripts during pnpm 11 sandbox bootstrap.
- b6396ff: feat(harness-acp): support `title` and `toolUseKind` for ACP tools
- 8a15038: feat(harness): add `credentialForwarding` setting to bridge backed harness adapters for granular control
- Updated dependencies [8a15038]
  - @ai-sdk/harness@1.0.87
  - @ai-sdk/provider-utils@5.0.30

## 1.0.24

### Patch Changes

- @ai-sdk/harness@1.0.86

## 1.0.23

### Patch Changes

- 6352c2a: feat(harness-acp): support ACP harnesses that do not have an NPM package via new `install-command` source type
- Updated dependencies [b74971f]
- Updated dependencies [fa6af57]
  - @ai-sdk/provider-utils@5.0.29
  - @ai-sdk/harness@1.0.85

## 1.0.22

### Patch Changes

- @ai-sdk/harness@1.0.84

## 1.0.21

### Patch Changes

- @ai-sdk/harness@1.0.83

## 1.0.20

### Patch Changes

- @ai-sdk/harness@1.0.82

## 1.0.19

### Patch Changes

- Updated dependencies [7f50d28]
  - @ai-sdk/harness@1.0.81

## 1.0.18

### Patch Changes

- @ai-sdk/harness@1.0.80

## 1.0.17

### Patch Changes

- @ai-sdk/harness@1.0.79

## 1.0.16

### Patch Changes

- eace6fb: feat(harness): add experimental support for steering agent conversations mid-turn
- c0595b4: feat(harness): support passing a filesystem and process restricted sandbox session to `HarnessAgentSession`, using fallbacks in favor of the preferred network sandbox session methods
- Updated dependencies [eace6fb]
- Updated dependencies [c0595b4]
  - @ai-sdk/harness@1.0.78

## 1.0.15

### Patch Changes

- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28
  - @ai-sdk/harness@1.0.77

## 1.0.14

### Patch Changes

- Updated dependencies [fc1970b]
  - @ai-sdk/harness@1.0.76

## 1.0.13

### Patch Changes

- Updated dependencies [d300737]
  - @ai-sdk/harness@1.0.75

## 1.0.12

### Patch Changes

- @ai-sdk/harness@1.0.74

## 1.0.11

### Patch Changes

- 62a9c2a: feat(harness): add support for structured output to `HarnessAgent` via `output` property
- Updated dependencies [62a9c2a]
- Updated dependencies [d25cae2]
  - @ai-sdk/harness@1.0.73

## 1.0.10

### Patch Changes

- 8d05a55: fix(harness-acp): fix incorrect `finish-step` emission timing

## 1.0.9

### Patch Changes

- 69bb613: feat(harness): support request transformations in network sandbox abstraction and use it to apply credential brokering when available
- 52bc889: feat(harness): add `getPortEndpoint()` as more comprehensive replacement to `getPortUrl()` (now deprecated) in `HarnessV1NetworkSandboxSession`
- 4cd4989: chore(harness): decouple bridge based harness bootstrap recipe logic from dynamic params and enforce unique harnesses in `prepareSandboxForHarness()` helper
- Updated dependencies [69bb613]
- Updated dependencies [52bc889]
- Updated dependencies [4cd4989]
  - @ai-sdk/harness@1.0.72

## 1.0.8

### Patch Changes

- Updated dependencies [8d717b3]
  - @ai-sdk/harness@1.0.71

## 1.0.7

### Patch Changes

- @ai-sdk/harness@1.0.70

## 1.0.6

### Patch Changes

- @ai-sdk/harness@1.0.69

## 1.0.5

### Patch Changes

- @ai-sdk/harness@1.0.68

## 1.0.4

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27
  - @ai-sdk/harness@1.0.67

## 1.0.3

### Patch Changes

- 9ee30bf: fix(harness): pass instructions appended to system / developer prompt instead of using the workaround of first user prompt
- Updated dependencies [9ee30bf]
  - @ai-sdk/harness@1.0.66

## 1.0.2

### Patch Changes

- a03ff6c: feat(harness): add support for per-harness MCP servers
- fc3baaf: feat(harness): add optional `mintBridgeToken(sandboxId)` to harness settings to control the bridge token value
- Updated dependencies [401a4ba]
- Updated dependencies [a03ff6c]
  - @ai-sdk/provider-utils@5.0.26
  - @ai-sdk/harness@1.0.65

## 1.0.1

### Patch Changes

- 6f54e1d: feat(harness-acp): further simplify public `createACP()` API
- 15d0475: fix(harness-acp): defer auth resolution until session start to correctly recognize available credentials
- faaabb0: fix(harness-acp): improve bridge error handling to prevent infinite hang on certain errors
- Updated dependencies [81cd026]
  - @ai-sdk/provider-utils@5.0.25
  - @ai-sdk/harness@1.0.64

## 1.0.0

### Major Changes

- ff0f708: feat(harness-acp): introduce ACP harness adapter as a meta adapter to connect to any ACP compatible harness

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - @ai-sdk/harness@1.0.63
