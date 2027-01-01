# @ai-sdk/otel

## 1.0.215

### Patch Changes

- ai@7.1.24

## 1.0.214

### Patch Changes

- ai@7.1.23

## 1.0.213

### Patch Changes

- Updated dependencies [fec9dbf]
  - ai@7.1.22

## 1.0.212

### Patch Changes

- Updated dependencies [5c62c90]
  - ai@7.1.21

## 1.0.211

### Patch Changes

- Updated dependencies [a49fdd1]
  - ai@7.1.20

## 1.0.210

### Patch Changes

- b6942d3: fix: parse API responses with the secure JSON helpers instead of `response.json()`
- Updated dependencies [b6942d3]
- Updated dependencies [58718c8]
  - ai@7.1.19

## 1.0.209

### Patch Changes

- Updated dependencies [b76cfed]
- Updated dependencies [f1338f1]
- Updated dependencies [c3e7b1f]
  - ai@7.1.18

## 1.0.208

### Patch Changes

- Updated dependencies [14e5a14]
- Updated dependencies [1e1b321]
- Updated dependencies [dd0b991]
- Updated dependencies [3297dfe]
- Updated dependencies [fdcbe05]
- Updated dependencies [9bd9af3]
- Updated dependencies [18f20c1]
  - ai@7.1.17

## 1.0.207

### Patch Changes

- 00eb4aa: Declare `ai` as a peer dependency so applications can share one compatible copy. Install `ai` alongside `@ai-sdk/otel` using the version range declared by the package.
- Updated dependencies [ea8c63b]
- Updated dependencies [94bffe0]
- Updated dependencies [ce6307f]
- Updated dependencies [0d9be52]
- Updated dependencies [56d8d1e]
- Updated dependencies [61a6a13]
- Updated dependencies [9224ff8]
- Updated dependencies [4175d36]
  - ai@7.1.16

## 1.0.206

### Patch Changes

- Updated dependencies [824f1f5]
- Updated dependencies [bb46f0c]
  - ai@7.1.15

## 1.0.205

### Patch Changes

- Updated dependencies [808ed47]
- Updated dependencies [d4d07c1]
- Updated dependencies [85e5691]
- Updated dependencies [94e47c0]
- Updated dependencies [74b142e]
- Updated dependencies [81bdf5a]
- Updated dependencies [38a108e]
- Updated dependencies [298c5ff]
  - ai@7.1.14

## 1.0.204

### Patch Changes

- Updated dependencies [24f345b]
  - ai@7.1.13

## 1.0.203

### Patch Changes

- Updated dependencies [56dde4b]
- Updated dependencies [56dde4b]
  - ai@7.1.12

## 1.0.202

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - ai@7.1.11

## 1.0.201

### Patch Changes

- ai@7.1.10

## 1.0.200

### Patch Changes

- Updated dependencies [105c6d3]
  - ai@7.1.9

## 1.0.199

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [8f17ea9]
- Updated dependencies [96916f5]
- Updated dependencies [ea7d695]
- Updated dependencies [1a4307a]
- Updated dependencies [05fc2d1]
  - @ai-sdk/provider@4.0.42
  - ai@7.1.8

## 1.0.198

### Patch Changes

- ai@7.1.7

## 1.0.197

### Patch Changes

- Updated dependencies [0aa9b3f]
- Updated dependencies [f91a433]
  - ai@7.1.6
  - @ai-sdk/provider@4.0.41

## 1.0.196

### Patch Changes

- 958a7bf: refactor: consolidate duplicate `isRecord` type guards
- bf24f76: fix(otel): record Anthropic compaction summaries as marked text parts

  `@ai-sdk/anthropic` returns a context-compaction block as a text part with `providerMetadata: { anthropic: { type: 'compaction' } }`. The OpenTelemetry integration dropped that marker, so `gen_ai.output.messages` and `gen_ai.input.messages` recorded the summary as an ordinary assistant reply and trace consumers could not tell where the context window was replaced.

  Text parts that carry the Anthropic compaction discriminator now keep their `{ type: 'text', content }` shape and gain `providerMetadata: { anthropic: { type: 'compaction' } }`. Only the discriminator is recorded; signatures, cache control, and other provider metadata remain excluded, and all other parts are unchanged.

- Updated dependencies [958a7bf]
- Updated dependencies [9ac8756]
- Updated dependencies [d18fcc9]
- Updated dependencies [8f41d40]
- Updated dependencies [2a7964a]
  - ai@7.1.5

## 1.0.195

### Patch Changes

- d367b8c: fix(otel): serialize binary file data in content tool results as base64
- 7889526: fix(otel): map `ai.harness` operationId to `invoke_agent` for `gen_ai.operation.name`
  - ai@7.1.4

## 1.0.194

### Patch Changes

- 93b8ff6: chore: remove unnecessary type arguments
- Updated dependencies [c1966ec]
- Updated dependencies [93b8ff6]
  - ai@7.1.4

## 1.0.193

### Patch Changes

- Updated dependencies [8706855]
- Updated dependencies [f4b9fb9]
- Updated dependencies [654dd0d]
- Updated dependencies [bbcb309]
- Updated dependencies [c7e6ee8]
  - ai@7.1.3

## 1.0.192

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [f6c4ee4]
- Updated dependencies [4c55494]
  - ai@7.1.2

## 1.0.191

### Patch Changes

- Updated dependencies [b039b9a]
  - ai@7.1.1

## 1.0.190

### Patch Changes

- Updated dependencies [0a479ef]
- Updated dependencies [38fc845]
  - ai@7.1.0

## 1.0.189

### Patch Changes

- ai@7.0.189

## 1.0.188

### Patch Changes

- ai@7.0.188

## 1.0.187

### Patch Changes

- Updated dependencies [db4d3bd]
- Updated dependencies [8246e9a]
- Updated dependencies [f958ef0]
- Updated dependencies [317a048]
- Updated dependencies [a13a1da]
  - ai@7.0.187
  - @ai-sdk/provider@4.0.40

## 1.0.186

### Patch Changes

- ai@7.0.186

## 1.0.185

### Patch Changes

- ai@7.0.185

## 1.0.184

### Patch Changes

- ai@7.0.184

## 1.0.183

### Patch Changes

- ai@7.0.183

## 1.0.182

### Patch Changes

- Updated dependencies [ac22e59]
  - ai@7.0.182

## 1.0.181

### Patch Changes

- Updated dependencies [d834c5b]
- Updated dependencies [7760e33]
- Updated dependencies [28d17e6]
- Updated dependencies [797dc02]
  - ai@7.0.181

## 1.0.180

### Patch Changes

- ai@7.0.180

## 1.0.179

### Patch Changes

- Updated dependencies [7e55599]
  - ai@7.0.179

## 1.0.178

### Patch Changes

- 15bfd6b: add telemetry, runtime context and lifecycle callbacks to `experimental_extract`
- Updated dependencies [0b8cbfa]
- Updated dependencies [6815153]
- Updated dependencies [15bfd6b]
- Updated dependencies [15bfd6b]
- Updated dependencies [2613bb4]
- Updated dependencies [63593a7]
  - ai@7.0.178

## 1.0.177

### Patch Changes

- e403988: fix(otel): end the span of a model call when a stream retry or a steering interrupt starts a new one
- Updated dependencies [e403988]
- Updated dependencies [b792b56]
  - ai@7.0.177

## 1.0.176

### Patch Changes

- ai@7.0.176

## 1.0.175

### Patch Changes

- ai@7.0.175

## 1.0.174

### Patch Changes

- 71410a4: fix(otel): record `gen_ai.output.messages` parts in the order the model produced them

  Output messages previously grouped parts by type (reasoning, then all text joined into one part, then tool calls), so they did not match the same assistant message in the next step's `gen_ai.input.messages`. Output parts now follow the content order, text blocks are no longer merged, and file, reasoning file, custom, tool error, and tool approval parts are emitted on both the output and input side. The root span records the content of all steps in order, including text from earlier steps. Adds `formatOutputContent` and deprecates `formatOutputMessages`.

- b0fccbd: fix(otel): redact Google MCP server credentials in tool definitions

  Plain `google.mcp_server` tool definitions do not carry a provider-owned
  telemetry redaction annotation, for example when they are built by hand or come
  from an older `@ai-sdk/google` version. Both OTel integrations now redact every
  `google.mcp_server` header value in telemetry-only copies, so MCP connector
  credentials no longer reach `ai.prompt.tools` or `gen_ai.tool.definitions`.

- Updated dependencies [3bea041]
- Updated dependencies [30d35eb]
- Updated dependencies [fab7478]
- Updated dependencies [10ff0b1]
- Updated dependencies [718824c]
- Updated dependencies [d99098a]
  - ai@7.0.174
  - @ai-sdk/provider@4.0.39

## 1.0.173

### Patch Changes

- Updated dependencies [3c09e00]
- Updated dependencies [f43ee39]
- Updated dependencies [7ce7ffc]
- Updated dependencies [f6809e3]
- Updated dependencies [2559173]
- Updated dependencies [f1de9cb]
  - ai@7.0.173

## 1.0.172

### Patch Changes

- Updated dependencies [79d2004]
  - ai@7.0.172

## 1.0.171

### Patch Changes

- Updated dependencies [11323f9]
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
- Updated dependencies [ceeee29]
- Updated dependencies [1a94af3]
  - ai@7.0.171
  - @ai-sdk/provider@4.0.38

## 1.0.170

### Patch Changes

- Updated dependencies [91a67c2]
- Updated dependencies [84b1cb0]
  - ai@7.0.170

## 1.0.169

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [d9dd2b7]
  - ai@7.0.169

## 1.0.168

### Patch Changes

- a41a6cf: Restore credential redaction for unannotated OpenAI MCP, Code Interpreter, and shell tool definitions in both OpenTelemetry integrations. This preserves protection for older providers and plain provider tool definitions without changing application or provider arguments.
- Updated dependencies [65aa669]
- Updated dependencies [8585d7e]
  - ai@7.0.168

## 1.0.167

### Patch Changes

- 9f37b45: refactor: separate provider-specific credential redaction from core telemetry
- Updated dependencies [9f37b45]
- Updated dependencies [404ce3b]
  - ai@7.0.167

## 1.0.166

### Patch Changes

- 382d0b8: Export the GenAI message and system instruction formatting helpers and their output types for reuse outside the telemetry integration.
  - ai@7.0.166

## 1.0.165

### Patch Changes

- Updated dependencies [883fcde]
- Updated dependencies [6d21e8e]
- Updated dependencies [c70adf6]
  - ai@7.0.165
  - @ai-sdk/provider@4.0.37

## 1.0.164

### Patch Changes

- ai@7.0.164

## 1.0.163

### Patch Changes

- 934100c: Report the actual OpenAI Chat HTTP endpoint (also used by Azure Chat and Bedrock Mantle Chat) through optional request metadata and model-call end events. Record its host and port on OpenTelemetry chat spans without exposing URL credentials, paths, queries, or fragments. Expose only the sanitized HTTP origin in text and object generation results and step/finish callbacks. Providers that do not report an endpoint leave these attributes unset.
- 7bb309d: Redact Code Interpreter and shell domain secret values, plus MCP authorization and header values, from tool definitions exported by both telemetry integrations, while preserving the credentials in provider requests. Azure tools that share these definitions receive the same redaction.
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
- Updated dependencies [1a1da8d]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - ai@7.0.163
  - @ai-sdk/provider@4.0.36

## 1.0.162

### Patch Changes

- 4d6d830: Support a single telemetry operation for durable `WorkflowAgent` runs, including the prompt, final output, steps, and tools. Events recorded in the workflow are reported on completion or suspension with their original timestamps. For OpenTelemetry, pass the same `OpenTelemetryIdGenerator` instance as the tracer provider's `idGenerator` and `sampler` and as `new OpenTelemetry({ durable })`. This explicit bridge carries parent trace context and sampling across steps, reports model spans live with provider requests nested beneath them, and reconstructs the enclosing `invoke_agent` tree when the run completes. Without the bridge, existing live per-model tracing is preserved. Add typed experimental durable context hooks for telemetry integrations; remove reliance on process-global ID-generator detection.
- Updated dependencies [857ca45]
- Updated dependencies [4d6d830]
  - ai@7.0.162

## 1.0.161

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
  - ai@7.0.161

## 1.0.160

### Patch Changes

- 5946558: Record the `gen_ai.client.inference.duration` OpenTelemetry histogram in seconds for `generateText` and `streamText` model calls, including errors, cancellation, and failed stream retry attempts, so configured metric exporters can report inference latency.
- Updated dependencies [a71172d]
- Updated dependencies [cf27969]
- Updated dependencies [17b6923]
  - ai@7.0.160

## 1.0.159

### Patch Changes

- ai@7.0.159

## 1.0.158

### Patch Changes

- Updated dependencies [8ba3a5c]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - ai@7.0.158
  - @ai-sdk/provider@4.0.35

## 1.0.157

### Patch Changes

- Updated dependencies [0cc4921]
- Updated dependencies [077cfb3]
- Updated dependencies [eb768e2]
  - ai@7.0.157

## 1.0.156

### Patch Changes

- ai@7.0.156

## 1.0.155

### Patch Changes

- Updated dependencies [b6b9dca]
  - ai@7.0.155

## 1.0.154

### Patch Changes

- 47236dd: add onStepError callback to generateText, streamText, ToolLoopAgent and telemetry integrations, and onError and onAbort to ToolLoopAgent
- Updated dependencies [47236dd]
- Updated dependencies [c8e8866]
- Updated dependencies [1cf95c6]
  - ai@7.0.154

## 1.0.153

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - ai@7.0.153

## 1.0.152

### Patch Changes

- ai@7.0.152

## 1.0.151

### Patch Changes

- ai@7.0.151

## 1.0.150

### Patch Changes

- Updated dependencies [8e18d59]
- Updated dependencies [85d84a1]
  - ai@7.0.150
  - @ai-sdk/provider@4.0.33

## 1.0.149

### Patch Changes

- e6a568d: Add an `agentSpanName` option to `OpenTelemetry` to name root agent spans using `functionId` or a custom callback. Preserve model-based span names by default.
- Updated dependencies [1727442]
- Updated dependencies [0a5d0e7]
- Updated dependencies [10026d1]
  - ai@7.0.149
  - @ai-sdk/provider@4.0.32

## 1.0.148

### Patch Changes

- ai@7.0.148

## 1.0.147

### Patch Changes

- Updated dependencies [66e74dc]
  - ai@7.0.147

## 1.0.146

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [3785b2e]
- Updated dependencies [ab8eb61]
  - ai@7.0.146
  - @ai-sdk/provider@4.0.31

## 1.0.145

### Patch Changes

- ai@7.0.145

## 1.0.144

### Patch Changes

- Updated dependencies [60cc252]
- Updated dependencies [0ed59e2]
  - @ai-sdk/provider@4.0.30
  - ai@7.0.144

## 1.0.143

### Patch Changes

- Updated dependencies [8a5233b]
- Updated dependencies [894e130]
- Updated dependencies [0957554]
  - ai@7.0.143
  - @ai-sdk/provider@4.0.29

## 1.0.142

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - ai@7.0.142

## 1.0.141

### Patch Changes

- Updated dependencies [88ea0d7]
  - ai@7.0.141

## 1.0.140

### Patch Changes

- Updated dependencies [9523eb0]
  - ai@7.0.140

## 1.0.139

### Patch Changes

- ai@7.0.139

## 1.0.138

### Patch Changes

- ba05943: fix(otel): record decision model response identifiers
- Updated dependencies [eab278a]
- Updated dependencies [26d64e9]
- Updated dependencies [75b3ea2]
- Updated dependencies [69f4b82]
- Updated dependencies [e57803c]
- Updated dependencies [4c705d9]
- Updated dependencies [5150d50]
- Updated dependencies [9aef724]
- Updated dependencies [7d0458b]
  - ai@7.0.138
  - @ai-sdk/provider@4.0.27

## 1.0.137

### Patch Changes

- Updated dependencies [e27cc64]
  - ai@7.0.137

## 1.0.136

### Patch Changes

- Updated dependencies [7b5497c]
  - ai@7.0.136

## 1.0.135

### Patch Changes

- Updated dependencies [5ddbb70]
- Updated dependencies [7c40a09]
- Updated dependencies [4dbc902]
- Updated dependencies [ff18b73]
- Updated dependencies [9be846c]
  - ai@7.0.135
  - @ai-sdk/provider@4.0.26

## 1.0.134

### Patch Changes

- Updated dependencies [8281ec4]
- Updated dependencies [46c2b05]
  - ai@7.0.134

## 1.0.133

### Patch Changes

- 9184a35: Add ordered text, file, and JSON parts to experimental decision state. Support image input in OpenAI Decisions and language model adapters. Gateway retains its existing string and JSON request format and rejects files, as does TypeSafe AI.

  Arrays passed directly as state now contain decision state parts. Wrap JSON arrays in an object or a json part.

  Normalize all public state forms into an array of parts before calling decision providers. Providers receive text and JSON objects as text and json parts.

  Serialize decision file bytes as base64 in OpenTelemetry state attributes. Model-call spans record normalized state parts, while outer spans retain public state inputs.

  Preserve native JSON state in TypeSafe AI when state contains one JSON part. Label shared state in language-model decision prompts.

- Updated dependencies [9184a35]
  - ai@7.0.133
  - @ai-sdk/provider@4.0.25

## 1.0.132

### Patch Changes

- Updated dependencies [3ebefff]
  - ai@7.0.132

## 1.0.131

### Patch Changes

- ai@7.0.131

## 1.0.130

### Patch Changes

- Updated dependencies [6f6b9c0]
- Updated dependencies [d3bcad9]
  - ai@7.0.130
  - @ai-sdk/provider@4.0.24

## 1.0.129

### Patch Changes

- Updated dependencies [e37d213]
- Updated dependencies [73d8343]
- Updated dependencies [268225c]
- Updated dependencies [d83366e]
- Updated dependencies [34905a2]
- Updated dependencies [16ab882]
- Updated dependencies [f810ea3]
- Updated dependencies [19a127b]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - ai@7.0.129
  - @ai-sdk/provider@4.0.23

## 1.0.128

### Patch Changes

- 2959d35: feat: rename `evaluate` to `decide`
- 51e1763: fix(otel): mark span status as `ERROR` when finish reason is `error`
- Updated dependencies [0fe8c67]
- Updated dependencies [2959d35]
- Updated dependencies [0ca1ab9]
- Updated dependencies [d6b42fd]
- Updated dependencies [ed6e72d]
- Updated dependencies [2136151]
  - ai@7.0.128
  - @ai-sdk/provider@4.0.22

## 1.0.127

### Patch Changes

- Updated dependencies [158a718]
- Updated dependencies [bb8d33e]
- Updated dependencies [284dc11]
- Updated dependencies [ba8afe9]
  - ai@7.0.127

## 1.0.126

### Patch Changes

- Updated dependencies [4f3d236]
  - ai@7.0.126

## 1.0.125

### Patch Changes

- Updated dependencies [ff3dcef]
  - ai@7.0.125

## 1.0.124

### Patch Changes

- 8c65988: feat(ai): add telemetry to speech generation and transcription, including
  provider usage propagation and experimental streaming lifecycle callbacks
- Updated dependencies [8c65988]
  - ai@7.0.124
  - @ai-sdk/provider@4.0.21

## 1.0.123

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [05cdac6]
- Updated dependencies [4514fc1]
- Updated dependencies [ede5b89]
- Updated dependencies [2a625cf]
- Updated dependencies [50a26d5]
  - ai@7.0.123
  - @ai-sdk/provider@4.0.20

## 1.0.122

### Patch Changes

- Updated dependencies [f3575f8]
- Updated dependencies [27ab8d4]
  - ai@7.0.122

## 1.0.121

### Patch Changes

- Updated dependencies [c5e90bb]
- Updated dependencies [868c475]
- Updated dependencies [119536f]
- Updated dependencies [9941f32]
  - ai@7.0.121

## 1.0.120

### Patch Changes

- Updated dependencies [b032d70]
- Updated dependencies [e21b98b]
  - ai@7.0.120

## 1.0.119

### Patch Changes

- Updated dependencies [33e94ba]
- Updated dependencies [34d869e]
- Updated dependencies [def4df8]
- Updated dependencies [525efc5]
  - ai@7.0.119
  - @ai-sdk/provider@4.0.19

## 1.0.118

### Patch Changes

- ai@7.0.118

## 1.0.117

### Patch Changes

- ai@7.0.117

## 1.0.116

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - ai@7.0.116

## 1.0.115

### Patch Changes

- Updated dependencies [be877ff]
  - ai@7.0.115

## 1.0.114

### Patch Changes

- Updated dependencies [b5679a7]
- Updated dependencies [ca31b89]
  - ai@7.0.114

## 1.0.113

### Patch Changes

- 771e74b: chore: enable dead code lint rules
- Updated dependencies [dcdb011]
- Updated dependencies [8f72832]
- Updated dependencies [fe07867]
- Updated dependencies [b74c0cb]
- Updated dependencies [a4b0940]
- Updated dependencies [2693319]
- Updated dependencies [c93ee90]
- Updated dependencies [771e74b]
  - ai@7.0.113

## 1.0.112

### Patch Changes

- Updated dependencies [9a98fd9]
- Updated dependencies [a0553d6]
- Updated dependencies [ffb0e76]
- Updated dependencies [fde0d66]
  - ai@7.0.112
  - @ai-sdk/provider@4.0.18

## 1.0.111

### Patch Changes

- 31d24ce: feat: add telemetry support to `experimental_evaluate`
- Updated dependencies [31d24ce]
- Updated dependencies [a65bfd9]
  - ai@7.0.111

## 1.0.110

### Patch Changes

- ai@7.0.110

## 1.0.109

### Patch Changes

- Updated dependencies [0343bb1]
- Updated dependencies [2b105fa]
- Updated dependencies [125f493]
  - ai@7.0.109

## 1.0.108

### Patch Changes

- Updated dependencies [3f6852a]
- Updated dependencies [6317504]
- Updated dependencies [3cb2dcd]
- Updated dependencies [ccf98e7]
  - ai@7.0.108

## 1.0.107

### Patch Changes

- Updated dependencies [79681c4]
- Updated dependencies [98c7275]
- Updated dependencies [a105059]
- Updated dependencies [31532f3]
- Updated dependencies [e61cbd8]
- Updated dependencies [8ade040]
- Updated dependencies [970a01e]
- Updated dependencies [85539c5]
- Updated dependencies [611d301]
- Updated dependencies [c415657]
  - ai@7.0.107

## 1.0.106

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
  - ai@7.0.106

## 1.0.105

### Patch Changes

- Updated dependencies [6982e9d]
  - ai@7.0.105

## 1.0.104

### Patch Changes

- Updated dependencies [a7dd893]
- Updated dependencies [227f3b0]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - ai@7.0.104
  - @ai-sdk/provider@4.0.17

## 1.0.103

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [25a0447]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
  - ai@7.0.103
  - @ai-sdk/provider@4.0.16

## 1.0.102

### Patch Changes

- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
- Updated dependencies [8b92ba9]
- Updated dependencies [4b306c2]
- Updated dependencies [4b306c2]
  - @ai-sdk/provider@4.0.15
  - ai@7.0.102

## 1.0.101

### Patch Changes

- Updated dependencies [6aa7c54]
  - ai@7.0.101

## 1.0.100

### Patch Changes

- Updated dependencies [6431635]
  - ai@7.0.100

## 1.0.99

### Patch Changes

- Updated dependencies [615ac89]
  - ai@7.0.99

## 1.0.98

### Patch Changes

- db59d78: feat(ai): add runtime context attribution to embed, embedMany and rerank
- eb70e72: fix(otel): attribute fallback spans to the successful provider
- 2dd0244: fix(otel): preserve HTTP status codes on API error spans
- Updated dependencies [5ec21a6]
- Updated dependencies [db59d78]
- Updated dependencies [7469a3b]
- Updated dependencies [f87bf07]
- Updated dependencies [bc5cb7a]
- Updated dependencies [a5f449a]
  - @ai-sdk/provider@4.0.14
  - ai@7.0.98

## 1.0.97

### Patch Changes

- Updated dependencies [ef3bac4]
- Updated dependencies [9942196]
  - ai@7.0.97
  - @ai-sdk/provider@4.0.13

## 1.0.96

### Patch Changes

- Updated dependencies [912fb01]
- Updated dependencies [c595e6e]
  - @ai-sdk/provider@4.0.12
  - ai@7.0.96

## 1.0.95

### Patch Changes

- Updated dependencies [27f6d7a]
  - ai@7.0.95

## 1.0.94

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [36b3364]
- Updated dependencies [45099da]
  - ai@7.0.94
  - @ai-sdk/provider@4.0.11

## 1.0.93

### Patch Changes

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

## 1.0.92

### Patch Changes

- Updated dependencies [a51cc94]
- Updated dependencies [d1904d3]
- Updated dependencies [84e5a79]
- Updated dependencies [a8e8ad0]
  - ai@7.0.92

## 1.0.91

### Patch Changes

- Updated dependencies [802af1e]
  - ai@7.0.91

## 1.0.90

### Patch Changes

- ai@7.0.90

## 1.0.89

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - ai@7.0.89

## 1.0.88

### Patch Changes

- Updated dependencies [8b6b756]
- Updated dependencies [e07b577]
  - ai@7.0.88

## 1.0.87

### Patch Changes

- Updated dependencies [850d863]
  - ai@7.0.87

## 1.0.86

### Patch Changes

- Updated dependencies [11109ae]
  - ai@7.0.86

## 1.0.85

### Patch Changes

- Updated dependencies [55a9981]
- Updated dependencies [dd32de2]
- Updated dependencies [aa45741]
- Updated dependencies [cc29073]
  - ai@7.0.85
  - @ai-sdk/provider@4.0.9

## 1.0.84

### Patch Changes

- Updated dependencies [6669d69]
- Updated dependencies [a6463ca]
- Updated dependencies [e604532]
  - ai@7.0.84

## 1.0.83

### Patch Changes

- Updated dependencies [8dd86a9]
- Updated dependencies [fda13b3]
- Updated dependencies [957146c]
- Updated dependencies [ce6849a]
  - ai@7.0.83

## 1.0.82

### Patch Changes

- Updated dependencies [3e125ba]
  - ai@7.0.82

## 1.0.81

### Patch Changes

- ai@7.0.81

## 1.0.80

### Patch Changes

- 0651c5f: Include configured runtime context attributes on legacy tool call spans.
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
- Updated dependencies [eed7950]
  - ai@7.0.80

## 1.0.79

### Patch Changes

- Updated dependencies [b251584]
- Updated dependencies [591d25b]
- Updated dependencies [9de0baf]
  - ai@7.0.79
  - @ai-sdk/provider@4.0.8

## 1.0.78

### Patch Changes

- Updated dependencies [96970bb]
  - ai@7.0.78

## 1.0.77

### Patch Changes

- ai@7.0.77

## 1.0.76

### Patch Changes

- Updated dependencies [c6d57f3]
- Updated dependencies [677a707]
  - ai@7.0.76

## 1.0.75

### Patch Changes

- c0a42bc: fix(otel): prevent embedding usage double counting by reporting usage only on provider request spans
- Updated dependencies [8978ad8]
  - ai@7.0.75

## 1.0.74

### Patch Changes

- ai@7.0.74

## 1.0.73

### Patch Changes

- ai@7.0.73

## 1.0.72

### Patch Changes

- ai@7.0.72

## 1.0.71

### Patch Changes

- Updated dependencies [9a37469]
  - ai@7.0.71

## 1.0.70

### Patch Changes

- 37b75e8: feat(otel): add spans for providerExecuted tools
- Updated dependencies [9566914]
- Updated dependencies [b181020]
- Updated dependencies [7054073]
- Updated dependencies [a828527]
- Updated dependencies [d3cc3fe]
  - ai@7.0.70

## 1.0.69

### Patch Changes

- 5ad6abf: fix(otel): record provider-executed tool results and defs
  - ai@7.0.69

## 1.0.68

### Patch Changes

- ai@7.0.68

## 1.0.67

### Patch Changes

- ai@7.0.67

## 1.0.66

### Patch Changes

- Updated dependencies [0782259]
- Updated dependencies [2fd1214]
  - ai@7.0.66

## 1.0.65

### Patch Changes

- 50ab016: fix(otel): omit non-finite numeric span attributes
- Updated dependencies [dc8caae]
- Updated dependencies [72ec74f]
- Updated dependencies [c5b0515]
  - ai@7.0.65

## 1.0.64

### Patch Changes

- ai@7.0.64

## 1.0.63

### Patch Changes

- Updated dependencies [d0a5807]
- Updated dependencies [dcf33e8]
  - ai@7.0.63

## 1.0.62

### Patch Changes

- Updated dependencies [e0bcf52]
  - ai@7.0.62

## 1.0.61

### Patch Changes

- Updated dependencies [326054b]
- Updated dependencies [975bb28]
  - ai@7.0.61

## 1.0.60

### Patch Changes

- Updated dependencies [79c52ef]
  - ai@7.0.60

## 1.0.59

### Patch Changes

- ai@7.0.59

## 1.0.58

### Patch Changes

- Updated dependencies [72ad23f]
- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - ai@7.0.58
  - @ai-sdk/provider@4.0.7

## 1.0.57

### Patch Changes

- ai@7.0.57

## 1.0.56

### Patch Changes

- 25c9120: Expose provider metadata on language-model-call end callbacks and telemetry spans.
- Updated dependencies [25c9120]
- Updated dependencies [89080c8]
- Updated dependencies [79d6195]
  - ai@7.0.56

## 1.0.55

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - ai@7.0.55

## 1.0.54

### Patch Changes

- 12cfe40: Record separately supplied system instructions on OpenTelemetry chat spans and preserve system messages in chat history order.
- Updated dependencies [a6b17a2]
- Updated dependencies [5615eb7]
- Updated dependencies [36a3ff6]
  - ai@7.0.54

## 1.0.53

### Patch Changes

- Updated dependencies [cd0177b]
- Updated dependencies [a09fdef]
  - ai@7.0.53

## 1.0.52

### Patch Changes

- Updated dependencies [3836a85]
  - ai@7.0.52

## 1.0.51

### Patch Changes

- ai@7.0.51

## 1.0.50

### Patch Changes

- Updated dependencies [79e133c]
- Updated dependencies [da64b51]
  - @ai-sdk/provider@4.0.5
  - ai@7.0.50

## 1.0.49

### Patch Changes

- ai@7.0.49

## 1.0.48

### Patch Changes

- ai@7.0.48

## 1.0.47

### Patch Changes

- ai@7.0.47

## 1.0.46

### Patch Changes

- ai@7.0.46

## 1.0.45

### Patch Changes

- Updated dependencies [d6ce0ee]
- Updated dependencies [fa95504]
- Updated dependencies [349afe7]
  - ai@7.0.45

## 1.0.44

### Patch Changes

- 015acb4: fix telemetry attribution for language model calls that resolve to a different response model
- Updated dependencies [015acb4]
  - ai@7.0.44

## 1.0.43

### Patch Changes

- Updated dependencies [b192878]
  - ai@7.0.43

## 1.0.42

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [60f97f6]
- Updated dependencies [6a5bdff]
- Updated dependencies [6de2ec1]
  - ai@7.0.42

## 1.0.41

### Patch Changes

- Updated dependencies [2e2224b]
  - ai@7.0.41

## 1.0.40

### Patch Changes

- Updated dependencies [c3782a6]
  - ai@7.0.40

## 1.0.39

### Patch Changes

- Updated dependencies [09a52cb]
  - ai@7.0.39

## 1.0.38

### Patch Changes

- Updated dependencies [7bd6bdd]
- Updated dependencies [1e2f324]
  - ai@7.0.38
  - @ai-sdk/provider@4.0.4

## 1.0.37

### Patch Changes

- ai@7.0.37

## 1.0.36

### Patch Changes

- Updated dependencies [7fa85b2]
  - ai@7.0.36

## 1.0.35

### Patch Changes

- Updated dependencies [7f6650b]
- Updated dependencies [106ea59]
  - ai@7.0.35

## 1.0.34

### Patch Changes

- ai@7.0.34

## 1.0.33

### Patch Changes

- Updated dependencies [76cb673]
- Updated dependencies [e808fa5]
- Updated dependencies [33647d7]
  - ai@7.0.33

## 1.0.32

### Patch Changes

- Updated dependencies [6cd7c74]
- Updated dependencies [e35bcae]
- Updated dependencies [a4eb3f3]
  - ai@7.0.32

## 1.0.31

### Patch Changes

- Updated dependencies [70f18c3]
- Updated dependencies [cd06458]
  - ai@7.0.31

## 1.0.30

### Patch Changes

- ai@7.0.30

## 1.0.29

### Patch Changes

- ai@7.0.29

## 1.0.28

### Patch Changes

- Updated dependencies [0bc8d4f]
  - ai@7.0.28

## 1.0.27

### Patch Changes

- Updated dependencies [ac01b79]
- Updated dependencies [2696562]
  - ai@7.0.27

## 1.0.26

### Patch Changes

- 27d294d: feat(ai): group orphaned tool calls after tool approvals under parent span
- Updated dependencies [27d294d]
  - ai@7.0.26

## 1.0.25

### Patch Changes

- Updated dependencies [7805e4a]
- Updated dependencies [f8e82fd]
  - ai@7.0.25

## 1.0.24

### Patch Changes

- Updated dependencies [e193290]
  - ai@7.0.24

## 1.0.23

### Patch Changes

- Updated dependencies [930f949]
  - ai@7.0.23

## 1.0.22

### Patch Changes

- Updated dependencies [8f89c25]
  - ai@7.0.22

## 1.0.21

### Patch Changes

- Updated dependencies [308a519]
  - ai@7.0.21

## 1.0.20

### Patch Changes

- Updated dependencies [b9ac19f]
- Updated dependencies [a4186d6]
  - ai@7.0.20

## 1.0.19

### Patch Changes

- Updated dependencies [be7f05a]
- Updated dependencies [ee55a07]
- Updated dependencies [aad737d]
- Updated dependencies [0f93c57]
  - ai@7.0.19
  - @ai-sdk/provider@4.0.3

## 1.0.18

### Patch Changes

- ai@7.0.18

## 1.0.17

### Patch Changes

- ai@7.0.17

## 1.0.16

### Patch Changes

- Updated dependencies [a8f9b6d]
  - ai@7.0.16

## 1.0.15

### Patch Changes

- ai@7.0.15

## 1.0.14

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - ai@7.0.14
  - @ai-sdk/provider@4.0.2

## 1.0.13

### Patch Changes

- ai@7.0.13

## 1.0.12

### Patch Changes

- Updated dependencies [ecfeb6f]
- Updated dependencies [a193137]
  - ai@7.0.12

## 1.0.11

### Patch Changes

- Updated dependencies [0a87626]
  - ai@7.0.11

## 1.0.10

### Patch Changes

- Updated dependencies [8c616f0]
  - ai@7.0.10

## 1.0.9

### Patch Changes

- ai@7.0.9

## 1.0.8

### Patch Changes

- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - ai@7.0.8

## 1.0.7

### Patch Changes

- Updated dependencies [d598481]
  - ai@7.0.7

## 1.0.6

### Patch Changes

- Updated dependencies [989402d]
  - ai@7.0.6

## 1.0.5

### Patch Changes

- Updated dependencies [a2750db]
  - ai@7.0.5

## 1.0.4

### Patch Changes

- ai@7.0.4

## 1.0.3

### Patch Changes

- ai@7.0.3

## 1.0.2

### Patch Changes

- ai@7.0.2

## 1.0.1

### Patch Changes

- ai@7.0.1

## 1.0.0

### Major Changes

- 6542d93: feat(ai): change naming nomenclature for `*TelemetryIntegration` to `*Telemetry`
- cf93359: feat(ai): remove/refactor event data sent via callbacks
- 8284dfa: feat(otel): rename OpenTelemetry to LegacyOpenTelemetry
- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.
- 116c89f: feat(ai): remove telemetry data from the user-facing event data
- b3c9f6a: feat(ai): create new opentelemetry package (@ai-sdk/otel)

### Patch Changes

- b94d22f: Sanitize OpenTelemetry span array attributes so they no longer emit invalid OTLP values (arrays containing `undefined`/`null`/objects, or arrays mixing primitive types). Such values previously failed telemetry ingestion with `deserializing message invalid value: map, expected map with a single key` and flooded function logs with errors.
- 19736ee: feat(ai): rename onStepFinish to onStepEnd
- 4757690: feat(ai): rename onObjectStepFinish to onObjectStepEnd
- 382d53b: refactoring: rename context to runtimeContext
- 7bf7d7f: feat(ai): enable:true for telemetry by default
- c025d60: feat(otel): add option for custom span attributes
- 1db29c8: feat(ai): break `CallSettings` apart into `LanguageModelCallOptions` and `RequestOptions`
- eea8d98: refactoring: rename tool execution events
- 5d0f18e: feat(ai): move opentelemetry to new package
- 1582efa: chore(ai): remove the metadata field from the telemetry settings
- 98627e5: feat(ai): remove onChunk event from telemetry
- 9f0e36c: trigger release for all packages after provenance setup
- 1e200eb: fix(otel): ensure nested context object creates separate attribute
- 29d8cf4: feat(ai): rename the core-event types
- 18651f6: feat(otel): add opt-in options for supplemental AI SDK attributes on OpenTelemetry spans
- e4182bd: chore: rm export of OutputInterface
- 1043274: feat(ai): add a ModelCall start/end event
- 476e1ca: feat(ai): remove telemetry dependency on onChunk callback
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- 594029e: feat(ai): wrap the model call in telemetry context
- eaf849f: Rename rerank telemetry finish callback to `onRerankEnd`.
- 0c4c275: trigger initial canary release
- fc15550: feat(otel): add the genAI semantic otel integration
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- 8565dcb: fix: rename onEmbedFinish to onEmbedEnd
- 152c67c: feat(otel): add a step level span
- e1bfb9c: feat(ai): remove unnecessary data from events
- 334ae5d: Update step performance metrics with explicit effective, input, output, and total token throughput fields.
- b8396f0: trigger initial beta release
- d5cac7c: feat(otel): emit performance metrics via gen ai semantics
- c3d4019: chore(ai): rename 'TelemetrySettings' to 'TelemetryOptions'
- e92fc45: feat(ai): introduce onAbort hook to close telemetry spans
- 083947b: feat(ai): separate toolsContext from context
- 64de016: feat(otel): rename GenAIOpenTelemetry to OpenTelemetry
- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling

## 1.0.0-beta.133

### Patch Changes

- ai@7.0.0-beta.187

## 1.0.0-beta.132

### Patch Changes

- ai@7.0.0-beta.186

## 1.0.0-beta.131

### Patch Changes

- Updated dependencies [75763b0]
  - ai@7.0.0-beta.185

## 1.0.0-beta.130

### Patch Changes

- b94d22f: Sanitize OpenTelemetry span array attributes so they no longer emit invalid OTLP values (arrays containing `undefined`/`null`/objects, or arrays mixing primitive types). Such values previously failed telemetry ingestion with `deserializing message invalid value: map, expected map with a single key` and flooded function logs with errors.
- d5cac7c: feat(otel): emit performance metrics via gen ai semantics
- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - ai@7.0.0-beta.184

## 1.0.0-beta.129

### Patch Changes

- ai@7.0.0-beta.183

## 1.0.0-beta.128

### Patch Changes

- Updated dependencies [cc6ab90]
  - ai@7.0.0-beta.182

## 1.0.0-beta.127

### Patch Changes

- Updated dependencies [6a2caf9]
  - ai@7.0.0-beta.181

## 1.0.0-beta.126

### Patch Changes

- Updated dependencies [81a284b]
  - ai@7.0.0-beta.180

## 1.0.0-beta.125

### Patch Changes

- ai@7.0.0-beta.179

## 1.0.0-beta.124

### Patch Changes

- Updated dependencies [b097c52]
  - ai@7.0.0-beta.178

## 1.0.0-beta.123

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/provider@4.0.0-beta.19
  - ai@7.0.0-beta.177

## 1.0.0-canary.122

### Patch Changes

- ai@7.0.0-canary.176

## 1.0.0-canary.121

### Patch Changes

- Updated dependencies [6ec57f5]
  - ai@7.0.0-canary.175

## 1.0.0-canary.120

### Patch Changes

- ai@7.0.0-canary.174

## 1.0.0-canary.119

### Patch Changes

- ai@7.0.0-canary.173

## 1.0.0-canary.118

### Patch Changes

- Updated dependencies [25a64f8]
- Updated dependencies [375fdd7]
- Updated dependencies [f18b08f]
- Updated dependencies [b4507d5]
  - ai@7.0.0-canary.172

## 1.0.0-canary.117

### Patch Changes

- Updated dependencies [89ad56f]
- Updated dependencies [f9a496f]
- Updated dependencies [3295831]
  - ai@7.0.0-canary.171

## 1.0.0-canary.116

### Patch Changes

- Updated dependencies [bae5e2b]
- Updated dependencies [69d7128]
  - ai@7.0.0-canary.170

## 1.0.0-canary.115

### Patch Changes

- Updated dependencies [a5018ab]
- Updated dependencies [21d3d60]
- Updated dependencies [426dbbb]
- Updated dependencies [7fd3360]
  - ai@7.0.0-canary.169

## 1.0.0-canary.114

### Patch Changes

- Updated dependencies [1e4b350]
  - ai@7.0.0-canary.168

## 1.0.0-canary.113

### Patch Changes

- 4757690: feat(ai): rename onObjectStepFinish to onObjectStepEnd
- Updated dependencies [4757690]
- Updated dependencies [eeefc3f]
- Updated dependencies [b79b6a8]
  - ai@7.0.0-canary.167

## 1.0.0-canary.112

### Patch Changes

- 19736ee: feat(ai): rename onStepFinish to onStepEnd
- e4182bd: chore: rm export of OutputInterface
- Updated dependencies [19736ee]
- Updated dependencies [d66ae02]
- Updated dependencies [e4182bd]
  - ai@7.0.0-canary.166

## 1.0.0-canary.111

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - ai@7.0.0-canary.165

## 1.0.0-canary.110

### Patch Changes

- ai@7.0.0-canary.164

## 1.0.0-canary.109

### Patch Changes

- Updated dependencies [ee798eb]
- Updated dependencies [c907622]
  - ai@7.0.0-canary.163

## 1.0.0-canary.108

### Patch Changes

- ai@7.0.0-canary.162

## 1.0.0-canary.107

### Patch Changes

- ai@7.0.0-canary.161

## 1.0.0-canary.106

### Patch Changes

- ai@7.0.0-canary.160

## 1.0.0-canary.105

### Patch Changes

- Updated dependencies [b5092f5]
  - ai@7.0.0-canary.159

## 1.0.0-canary.104

### Patch Changes

- Updated dependencies [bcce2dd]
  - ai@7.0.0-canary.158

## 1.0.0-canary.103

### Patch Changes

- ai@7.0.0-canary.157

## 1.0.0-canary.102

### Patch Changes

- 1e200eb: fix(otel): ensure nested context object creates separate attribute
- e92fc45: feat(ai): introduce onAbort hook to close telemetry spans
- Updated dependencies [023550e]
- Updated dependencies [e92fc45]
  - ai@7.0.0-canary.156

## 1.0.0-canary.101

### Patch Changes

- Updated dependencies [e67d80e]
- Updated dependencies [6cca112]
- Updated dependencies [82fc0ab]
- Updated dependencies [76fd58c]
  - ai@7.0.0-canary.155

## 1.0.0-canary.100

### Patch Changes

- 594029e: feat(ai): wrap the model call in telemetry context
- Updated dependencies [594029e]
  - ai@7.0.0-canary.154

## 1.0.0-canary.99

### Patch Changes

- Updated dependencies [6c93e36]
  - ai@7.0.0-canary.153

## 1.0.0-canary.98

### Patch Changes

- ai@7.0.0-canary.152

## 1.0.0-canary.97

### Patch Changes

- ai@7.0.0-canary.151

## 1.0.0-canary.96

### Patch Changes

- ai@7.0.0-canary.150

## 1.0.0-canary.95

### Patch Changes

- Updated dependencies [e3d9c0e]
  - ai@7.0.0-canary.149

## 1.0.0-canary.94

### Patch Changes

- Updated dependencies [2852a84]
  - ai@7.0.0-canary.148

## 1.0.0-canary.93

### Patch Changes

- ai@7.0.0-canary.147

## 1.0.0-canary.92

### Patch Changes

- ai@7.0.0-canary.146

## 1.0.0-canary.91

### Patch Changes

- ai@7.0.0-canary.145

## 1.0.0-canary.90

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - ai@7.0.0-canary.144
  - @ai-sdk/provider@4.0.0-canary.17

## 1.0.0-canary.89

### Patch Changes

- Updated dependencies [a6617c5]
  - ai@7.0.0-canary.143

## 1.0.0-canary.88

### Patch Changes

- Updated dependencies [62d6481]
  - ai@7.0.0-canary.142

## 1.0.0-canary.87

### Patch Changes

- Updated dependencies [e3a0419]
  - ai@7.0.0-canary.141

## 1.0.0-canary.86

### Patch Changes

- ai@7.0.0-canary.140

## 1.0.0-canary.85

### Patch Changes

- 334ae5d: Update step performance metrics with explicit effective, input, output, and total token throughput fields.
- Updated dependencies [334ae5d]
- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - ai@7.0.0-canary.139

## 1.0.0-canary.84

### Patch Changes

- ai@7.0.0-canary.138

## 1.0.0-canary.83

### Patch Changes

- 98627e5: feat(ai): remove onChunk event from telemetry
- 476e1ca: feat(ai): remove telemetry dependency on onChunk callback
- Updated dependencies [98627e5]
- Updated dependencies [476e1ca]
  - ai@7.0.0-canary.137

## 1.0.0-canary.82

### Patch Changes

- Updated dependencies [a7de9c9]
  - ai@7.0.0-canary.136

## 1.0.0-canary.81

### Patch Changes

- ai@7.0.0-canary.135

## 1.0.0-canary.80

### Patch Changes

- Updated dependencies [ed74dae]
- Updated dependencies [f4cc8eb]
- Updated dependencies [e80ada0]
- Updated dependencies [1dca341]
- Updated dependencies [2605e5f]
  - ai@7.0.0-canary.134

## 1.0.0-canary.79

### Patch Changes

- Updated dependencies [38ca8dc]
- Updated dependencies [6d76710]
  - ai@7.0.0-canary.133

## 1.0.0-canary.78

### Patch Changes

- eaf849f: Rename rerank telemetry finish callback to `onRerankEnd`.
- 8565dcb: fix: rename onEmbedFinish to onEmbedEnd
- Updated dependencies [eaf849f]
- Updated dependencies [8565dcb]
  - ai@7.0.0-canary.132

## 1.0.0-canary.77

### Patch Changes

- Updated dependencies [b67525f]
- Updated dependencies [ca446f8]
- Updated dependencies [bcacd48]
  - ai@7.0.0-canary.131

## 1.0.0-canary.76

### Patch Changes

- ai@7.0.0-canary.130

## 1.0.0-canary.75

### Patch Changes

- Updated dependencies [d1b3786]
  - ai@7.0.0-canary.129

## 1.0.0-canary.74

### Patch Changes

- ai@7.0.0-canary.128

## 1.0.0-canary.73

### Patch Changes

- c025d60: feat(otel): add option for custom span attributes
- Updated dependencies [e95e38d]
- Updated dependencies [016e877]
- Updated dependencies [ca99fea]
- Updated dependencies [d775a57]
- Updated dependencies [538c12b]
  - ai@7.0.0-canary.127

## 1.0.0-canary.72

### Patch Changes

- ai@7.0.0-canary.126

## 1.0.0-canary.71

### Patch Changes

- Updated dependencies [fd4f578]
- Updated dependencies [31f69de]
- Updated dependencies [7c71ac6]
- Updated dependencies [c0c8ca2]
- Updated dependencies [5faf71c]
- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
- Updated dependencies [eee1166]
- Updated dependencies [7dbf992]
  - ai@7.0.0-canary.125

## 1.0.0-canary.70

### Patch Changes

- Updated dependencies [69aeb0e]
- Updated dependencies [48e92f3]
  - ai@7.0.0-canary.124

## 1.0.0-canary.69

### Patch Changes

- Updated dependencies [7392266]
- Updated dependencies [4bb4dbc]
  - ai@7.0.0-canary.123

## 1.0.0-canary.68

### Patch Changes

- Updated dependencies [79b2468]
- Updated dependencies [c22750c]
  - ai@7.0.0-canary.122

## 1.0.0-canary.67

### Patch Changes

- Updated dependencies [2427d88]
- Updated dependencies [5588abd]
- Updated dependencies [6dd6b83]
  - ai@7.0.0-canary.121

## 1.0.0-canary.66

### Patch Changes

- Updated dependencies [5463d0d]
  - @ai-sdk/provider@4.0.0-canary.16
  - ai@7.0.0-canary.120

## 1.0.0-canary.65

### Patch Changes

- ai@7.0.0-canary.119

## 1.0.0-canary.64

### Patch Changes

- Updated dependencies [47e65d6]
  - ai@7.0.0-canary.118

## 1.0.0-canary.63

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/provider@4.0.0-canary.15
  - ai@7.0.0-canary.117

## 1.0.0-beta.62

### Patch Changes

- ai@7.0.0-beta.116

## 1.0.0-beta.61

### Patch Changes

- Updated dependencies [08d2129]
- Updated dependencies [202f107]
  - ai@7.0.0-beta.115

## 1.0.0-beta.60

### Patch Changes

- 18651f6: feat(otel): add opt-in options for supplemental AI SDK attributes on OpenTelemetry spans
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [43a6750]
- Updated dependencies [81caa5d]
- Updated dependencies [1f7db50]
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [6147cdf]
  - ai@7.0.0-beta.114
  - @ai-sdk/provider@4.0.0-beta.14

## 1.0.0-beta.59

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - ai@7.0.0-beta.113
  - @ai-sdk/provider@4.0.0-beta.13

## 1.0.0-beta.58

### Major Changes

- cf93359: feat(ai): remove/refactor event data sent via callbacks
- 8284dfa: feat(otel): rename OpenTelemetry to LegacyOpenTelemetry
- 116c89f: feat(ai): remove telemetry data from the user-facing event data

### Patch Changes

- 29d8cf4: feat(ai): rename the core-event types
- 1043274: feat(ai): add a ModelCall start/end event
- 152c67c: feat(otel): add a step level span
- e1bfb9c: feat(ai): remove unnecessary data from events
- 64de016: feat(otel): rename GenAIOpenTelemetry to OpenTelemetry
- Updated dependencies [5f3749c]
- Updated dependencies [0a51f7d]
- Updated dependencies [71d3022]
- Updated dependencies [67df0a0]
- Updated dependencies [4181cfe]
- Updated dependencies [51ce232]
- Updated dependencies [cf93359]
- Updated dependencies [befb78c]
- Updated dependencies [29d8cf4]
- Updated dependencies [58a2ad7]
- Updated dependencies [37d69b2]
- Updated dependencies [1043274]
- Updated dependencies [7f59f04]
- Updated dependencies [7677c1e]
- Updated dependencies [116c89f]
- Updated dependencies [f58f9bc]
- Updated dependencies [e1bfb9c]
- Updated dependencies [e87d71b]
- Updated dependencies [9d486aa]
- Updated dependencies [9b0bc8a]
- Updated dependencies [fc92055]
- Updated dependencies [4e095b0]
  - ai@7.0.0-beta.112

## 1.0.0-beta.57

### Major Changes

- 6542d93: feat(ai): change naming nomenclature for `*TelemetryIntegration` to `*Telemetry`

### Patch Changes

- Updated dependencies [f319fde]
- Updated dependencies [1949571]
- Updated dependencies [511902c]
- Updated dependencies [6542d93]
- Updated dependencies [2e98477]
- Updated dependencies [876fd3e]
- Updated dependencies [f32c750]
  - ai@7.0.0-beta.111

## 1.0.0-beta.56

### Patch Changes

- Updated dependencies [72cb801]
  - ai@7.0.0-beta.110

## 1.0.0-beta.55

### Patch Changes

- eea8d98: refactoring: rename tool execution events
- Updated dependencies [ec98264]
- Updated dependencies [eea8d98]
- Updated dependencies [75ef93e]
  - ai@7.0.0-beta.109

## 1.0.0-beta.54

### Patch Changes

- ai@7.0.0-beta.108

## 1.0.0-beta.53

### Patch Changes

- Updated dependencies [350ea38]
  - ai@7.0.0-beta.107

## 1.0.0-beta.52

### Patch Changes

- ai@7.0.0-beta.106

## 1.0.0-beta.51

### Patch Changes

- Updated dependencies [33d099c]
  - ai@7.0.0-beta.105

## 1.0.0-beta.50

### Patch Changes

- Updated dependencies [2a74d43]
  - ai@7.0.0-beta.104

## 1.0.0-beta.49

### Patch Changes

- 382d53b: refactoring: rename context to runtimeContext
- 7bf7d7f: feat(ai): enable:true for telemetry by default
- c3d4019: chore(ai): rename 'TelemetrySettings' to 'TelemetryOptions'
- 083947b: feat(ai): separate toolsContext from context
- Updated dependencies [382d53b]
- Updated dependencies [7bf7d7f]
- Updated dependencies [c3d4019]
- Updated dependencies [083947b]
  - ai@7.0.0-beta.103

## 1.0.0-beta.48

### Patch Changes

- ai@7.0.0-beta.102

## 1.0.0-beta.47

### Patch Changes

- Updated dependencies [4873966]
  - ai@7.0.0-beta.101

## 1.0.0-beta.46

### Patch Changes

- Updated dependencies [add1126]
  - ai@7.0.0-beta.100

## 1.0.0-beta.45

### Patch Changes

- Updated dependencies [2a9c144]
  - ai@7.0.0-beta.99

## 1.0.0-beta.44

### Patch Changes

- ai@7.0.0-beta.98

## 1.0.0-beta.43

### Patch Changes

- Updated dependencies [208d045]
  - ai@7.0.0-beta.97

## 1.0.0-beta.42

### Patch Changes

- ai@7.0.0-beta.96

## 1.0.0-beta.41

### Patch Changes

- Updated dependencies [c4f4b5f]
  - ai@7.0.0-beta.95

## 1.0.0-beta.40

### Patch Changes

- 1582efa: chore(ai): remove the metadata field from the telemetry settings
- Updated dependencies [1582efa]
  - ai@7.0.0-beta.94

## 1.0.0-beta.39

### Patch Changes

- Updated dependencies [bc47739]
  - ai@7.0.0-beta.93

## 1.0.0-beta.38

### Patch Changes

- ai@7.0.0-beta.92

## 1.0.0-beta.37

### Patch Changes

- ai@7.0.0-beta.91

## 1.0.0-beta.36

### Patch Changes

- 1db29c8: feat(ai): break `CallSettings` apart into `LanguageModelCallOptions` and `RequestOptions`
- Updated dependencies [1db29c8]
  - ai@7.0.0-beta.90

## 1.0.0-beta.35

### Patch Changes

- Updated dependencies [ff5eba1]
  - @ai-sdk/provider@4.0.0-beta.12
  - ai@7.0.0-beta.89

## 1.0.0-beta.34

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.

### Patch Changes

- Updated dependencies [ef992f8]
  - ai@7.0.0-beta.88
  - @ai-sdk/provider@4.0.0-beta.11

## 1.0.0-beta.33

### Patch Changes

- ai@7.0.0-beta.87

## 1.0.0-beta.32

### Patch Changes

- Updated dependencies [5a6f514]
  - ai@7.0.0-beta.86

## 1.0.0-beta.31

### Patch Changes

- Updated dependencies [57bf606]
  - ai@7.0.0-beta.85

## 1.0.0-beta.30

### Patch Changes

- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- Updated dependencies [90e2d8a]
  - ai@7.0.0-beta.84

## 1.0.0-beta.29

### Patch Changes

- ai@7.0.0-beta.83

## 1.0.0-beta.28

### Patch Changes

- Updated dependencies [e27ed76]
  - ai@7.0.0-beta.82

## 1.0.0-beta.27

### Patch Changes

- Updated dependencies [2fe1099]
- Updated dependencies [f04adcb]
  - ai@7.0.0-beta.81

## 1.0.0-beta.26

### Patch Changes

- Updated dependencies [3ae1786]
  - ai@7.0.0-beta.80

## 1.0.0-beta.25

### Patch Changes

- Updated dependencies [6866afe]
  - ai@7.0.0-beta.79

## 1.0.0-beta.24

### Patch Changes

- Updated dependencies [f372547]
  - ai@7.0.0-beta.78

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [2add429]
  - ai@7.0.0-beta.77

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [fcc6869]
  - ai@7.0.0-beta.76

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [176466a]
  - @ai-sdk/provider@4.0.0-beta.10
  - ai@7.0.0-beta.75

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [e311194]
  - ai@7.0.0-beta.74
  - @ai-sdk/provider@4.0.0-beta.9

## 1.0.0-beta.19

### Patch Changes

- ai@7.0.0-beta.73

## 1.0.0-beta.18

### Patch Changes

- Updated dependencies [664a0eb]
  - ai@7.0.0-beta.72

## 1.0.0-beta.17

### Patch Changes

- fc15550: feat(otel): add the genAI semantic otel integration
- Updated dependencies [e68be55]
  - ai@7.0.0-beta.71

## 1.0.0-beta.16

### Patch Changes

- ai@7.0.0-beta.70

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [34bd95d]
- Updated dependencies [008271d]
- Updated dependencies [72223e7]
  - @ai-sdk/provider@4.0.0-beta.8
  - ai@7.0.0-beta.69

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [b0c2869]
- Updated dependencies [7e26e81]
  - ai@7.0.0-beta.68

## 1.0.0-beta.13

### Patch Changes

- Updated dependencies [d1a8bed]
  - ai@7.0.0-beta.67

## 1.0.0-beta.12

### Patch Changes

- ai@7.0.0-beta.66

## 1.0.0-beta.11

### Patch Changes

- ai@7.0.0-beta.65

## 1.0.0-beta.10

### Patch Changes

- ai@7.0.0-beta.64

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies [6fd51c0]
  - @ai-sdk/provider@4.0.0-beta.7
  - ai@7.0.0-beta.63

## 1.0.0-beta.8

### Patch Changes

- ai@7.0.0-beta.62

## 1.0.0-beta.7

### Patch Changes

- Updated dependencies [c29a26f]
  - @ai-sdk/provider@4.0.0-beta.6
  - ai@7.0.0-beta.61

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies [38fc777]
  - ai@7.0.0-beta.60

## 1.0.0-beta.5

### Patch Changes

- ai@7.0.0-beta.59

## 1.0.0-beta.4

### Patch Changes

- Updated dependencies [2e17091]
  - ai@7.0.0-beta.58

## 1.0.0-beta.3

### Patch Changes

- Updated dependencies [986c6fd]
- Updated dependencies [493295c]
  - ai@7.0.0-beta.57

## 1.0.0-beta.2

### Patch Changes

- ai@7.0.0-beta.56

## 1.0.0-beta.1

### Major Changes

- b3c9f6a: feat(ai): create new opentelemetry package (@ai-sdk/otel)

### Patch Changes

- Updated dependencies [b3c9f6a]
  - ai@7.0.0-beta.55

## 0.0.1-beta.0

### Patch Changes

- 5d0f18e: feat(ai): move opentelemetry to new package
- Updated dependencies [5d0f18e]
  - ai@7.0.0-beta.54
