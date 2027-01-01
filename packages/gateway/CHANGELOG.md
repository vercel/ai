# @ai-sdk/gateway

## 4.0.184

### Patch Changes

- c73d475: chore(provider/gateway): update gateway model settings files

## 4.0.183

### Patch Changes

- b522f28: chore(provider/gateway): update gateway model settings files

## 4.0.182

### Patch Changes

- 9a541c6: chore(provider/gateway): update gateway model settings files

## 4.0.181

### Patch Changes

- 359f0de: chore(gateway): share warning schema between models to reduce bundle size
- 731e76e: chore(provider/gateway): update gateway model settings files
- f95e48f: fix(provider/gateway): advertise no provider options for router models in the gateway model catalog

  `gatewayModelCapabilities` reports router models such as `vercel/auto` with no providers and no per-model options, since the model that serves a request varies. `gateway` provider options can still be passed to them.

- 37d7414: chore(gateway): share failed response handler between requests to reduce bundle size

## 4.0.180

### Patch Changes

- Updated dependencies [b6942d3]
  - @ai-sdk/provider-utils@5.0.99

## 4.0.179

### Patch Changes

- b76cfed: feat(gateway): add `verifyGatewayWebhook` helper and `GatewayWebhookVerificationError` for verifying and parsing AI Gateway completion webhooks

## 4.0.178

### Patch Changes

- 8e9ea21: feat(gateway): add `openai/gpt-live-1.2` as a Live model and accept the `speechEagerness` OpenAI Live option

  OpenAI Live rows no longer advertise or type `providerOptions.openai.client`, which Gateway's WebSocket-only Live route always rejected.

- 5d67eaa: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens, and prevent failed schema enforcement from returning executable tool calls.
- Updated dependencies [9bd9af3]
- Updated dependencies [07cec96]
  - @ai-sdk/provider-utils@5.0.98

## 4.0.177

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97

## 4.0.176

### Patch Changes

- 111ac8a: Send `x-vercel-oidc-token` on requests to `https://ai-gateway.vercel.sh` when using OIDC auth or when a Vercel runtime OIDC token is available.
- 86e3054: Add Gemini Helium with minimal through xhigh thinking levels and support automatic video processing in the Google APIs.
- 86fbde9: Update `@vercel/oidc` to 6.0.4 to drop its bundled `zod` copy and reduce Node bundle size by ~90 KiB.

## 4.0.175

### Patch Changes

- Updated dependencies [d4d07c1]
- Updated dependencies [38a108e]
  - @ai-sdk/provider-utils@5.0.96

## 4.0.174

### Patch Changes

- ec3590a: feat(gateway): add `speed` and `allowFallbackFromFast` to `GatewayProviderOptions` and expose the existing `'fast'` `serviceTier` alias for `'priority'` in the SDK types
- 8918723: Add model IDs for Mistral 5 Flash and Nano.

## 4.0.173

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/provider-utils@5.0.95

## 4.0.172

### Patch Changes

- a4d3a8c: feat(provider/typesafe-ai,gateway): add Jev 1.16.0 to the TypeSafe AI and AI Gateway decision model catalogs
- 799c600: fix(provider/anthropic,gateway): redact Anthropic MCP server authorization tokens in telemetry copies of request and batch bodies
- e531299: Update `@vercel/oidc` to 6.0.3 so Gateway and Harness can refresh local project tokens through the Vercel CLI with a DPoP login.

## 4.0.171

### Patch Changes

- 8721c4e: Add Arrow 2.5 and Arrow 2.5 Telos to QuiverAI and AI Gateway. Both models support language requests and the direct QuiverAI provider's SVG generation, vectorization, editing, and animation operations.

  Report QuiverAI SVG images as `image/svg+xml` so `generateImage` no longer labels them as PNGs.

- 5af1545: Keep the unused Gateway model catalog out of Turbopack client bundles that import `useChat`.

## 4.0.170

### Patch Changes

- 8f17ea9: Infer Gateway and upstream `providerOptions` from the selected Gateway model, including when you pass a language model ID directly as a string.
- ea7d695: feat(provider,ai,gateway): add optional `mediaTypes` to `ImageModelV4Result`
- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42

## 4.0.169

### Patch Changes

- 0115278: feat(gateway): add the `sessionId` and `sessionAffinity` options to `GatewayProviderOptions`

## 4.0.168

### Patch Changes

- 3ae25a1: feat(provider/gateway): export `gatewayModelCapabilities` to look up a model's capabilities, serving providers, and supported provider options. The lookup returns only public catalog fields and options. Callers can modify the returned capabilities and provider options without affecting later lookups.
- 400bedd: feat(provider/gateway): populate per-model providerOptions in gateway model catalog
- 4fd8bd6: chore(provider/gateway): update gateway model settings files
- caf9e56: Add model-aware typed `providerOptions` across all model types for Tier 2 providers.
- Updated dependencies [0aa9b3f]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 4.0.167

### Patch Changes

- 958a7bf: refactor: consolidate duplicate `isRecord` type guards
- bf97671: refactor(gateway): validate Live provider options with Zod schemas
- 6cba764: Add the GPT-6.3 Astra model ID to OpenAI and AI Gateway.
- 29f62c4: chore(provider/gateway): update gateway model settings files
- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92

## 4.0.166

### Patch Changes

- eda9568: chore(provider/gateway): update gateway model settings files
- Updated dependencies [93b8ff6]
  - @ai-sdk/provider-utils@5.0.91

## 4.0.165

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90

## 4.0.164

### Patch Changes

- d6fd347: chore(provider/gateway): update gateway model settings files
- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [4c55494]
  - @ai-sdk/provider-utils@5.0.89

## 4.0.163

### Patch Changes

- 64f28b9: chore(provider/gateway): update gateway model settings files
- 31eea5b: chore(provider/gateway): update gateway model settings files

## 4.0.162

### Patch Changes

- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88

## 4.0.161

### Patch Changes

- 8fa7bee: chore(provider/gateway): update gateway model settings files
- 42a41f2: feat(provider/gateway): add Tako Contents tool

## 4.0.160

### Patch Changes

- 7b2769c: chore(provider/gateway): update gateway model settings files
- f958ef0: Promote `streamTranscription` (formerly `experimental_streamTranscribe`) and the `TranscriptionModelV4Stream*` provider types to stable, with deprecated experimental aliases for backwards compatibility.
- Updated dependencies [f958ef0]
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 4.0.159

### Patch Changes

- a94c76e: chore(provider/gateway): update gateway model settings files

## 4.0.158

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86

## 4.0.157

### Patch Changes

- 3d45b09: chore(provider/gateway): update gateway model settings files
- c39dedf: chore(provider/gateway): update gateway model settings files

## 4.0.156

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85

## 4.0.155

### Patch Changes

- ff3b865: chore(provider/gateway): update gateway model settings files
- aa7cb79: fix(provider-utils): limit the size of a single server-sent event

  `parseJsonEventStream` and `createEventSourceResponseHandler` buffered an event until it was complete, without a limit. A streaming response that never completed an event could exhaust the memory and crash the process. A single event is now limited to 67,108,864 characters (64 MiB of ASCII text). A stream that exceeds the limit fails with an error and the response body is cancelled.

  The limit also applies to the streams that `useChat` and `useCompletion` read. `parseJsonEventStream` has a new `maxEventSize` option to change it. The gateway video model uses it to accept a result event of up to 536,870,912 characters, because that event contains the generated videos.

- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84

## 4.0.154

### Patch Changes

- f2732a6: chore(provider/gateway): update gateway model settings files

## 4.0.153

### Patch Changes

- 83026e8: fix(gateway): redact BYOK credentials in telemetry copies of Gateway request bodies

## 4.0.152

### Patch Changes

- 7e55599: feat(gateway): support Live models over WebSocket

  - `gateway.experimental_realtime()` returns a continuous Live model for `openai/gpt-live-1` and `openai/gpt-live-1.1`. It connects to the Gateway Live route and speaks the normalized Live protocol (`session-start`, PCM16 audio, `context-append`, `session-close` with final usage). Pass `{ api: 'live' }` for other Live model IDs or `{ api: 'realtime' }` to force the realtime route. Before, these model IDs opened the realtime route, which rejected them with `invalid_model`.
  - `gateway.experimental_realtime.getToken()` mints Live-bound client secrets for Live models.
  - `experimental_useRealtime` and the realtime session can connect a continuous model straight to the provider with a short-lived token (`api.token`) when the model explicitly declares the `client-secret-websocket` connection. Before, continuous WebSocket sessions required an application relay.

- beccad3: chore(provider/gateway): update gateway model settings files

## 4.0.151

### Patch Changes

- a51981c: Derive model ID types from a single modality-specific catalog and update model generation to maintain the catalog.
- 875de7b: feat(google): add the `gemini-4-neon` model ID with `xhigh` thinking support
- Updated dependencies [1d2c2ff]
  - @ai-sdk/provider-utils@5.0.83

## 4.0.150

### Patch Changes

- 700089c: chore(provider/gateway): update gateway model settings files

## 4.0.149

### Patch Changes

- f886264: feat(gateway): add experimental extraction model support. String model ids passed to `experimental_extract` now resolve through the AI Gateway by default.
- d03d74a: chore(provider/gateway): update gateway model settings files

## 4.0.148

### Patch Changes

- ed981f8: feat(openai): add GPT-6.2 Astra and GPT-6.2 Sol model support

## 4.0.147

### Patch Changes

- 74042c5: chore(provider/gateway): update gateway model settings files
- b8c01eb: Map AI Gateway `access_policy_denied` error responses (HTTP 403) to the new `GatewayAccessPolicyDeniedError` instead of `GatewayInternalServerError`. Use `GatewayAccessPolicyDeniedError.isInstance(error)` to tell an access policy denial from other 403 errors. When the response includes them, the error exposes the denying policy IDs (`policyIds`) and the models and providers the policies removed (`removedModels`, `removedProviders`).
- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 4.0.146

### Patch Changes

- 9baa2d0: chore(provider/gateway): update gateway model settings files

## 4.0.145

### Patch Changes

- Updated dependencies [6d50947]
  - @ai-sdk/provider-utils@5.0.81

## 4.0.144

### Patch Changes

- 640569d: chore(provider/gateway): update gateway model settings files
- 4e43721: Add the `gemini-4-hydrogen` model ID and support Hydrogen's `xhigh` thinking level in Google Generate Content and Interactions provider options. Map portable `reasoning: 'xhigh'` to `xhigh` only for Hydrogen models.
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 4.0.143

### Patch Changes

- eaeb37e: chore(provider/gateway): update gateway model settings files

## 4.0.142

### Patch Changes

- c160b74: Add support for the `gemini-4-carbon` model with the same capabilities as `gemini-4-argon`.
- 4311fa1: Use Zod Mini for internal validation schemas to reduce bundle size while preserving the public message schemas' classic Zod methods, error messages, and compatibility with supported Zod 3 and Zod 4 versions.
- 838dd53: fix(provider/gateway): restore `export_pricing.free_rows` on `takoSearch` results as a deprecated optional field, so code that reads it compiles again. Tako always sends 0 and will stop sending it.
- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79

## 4.0.141

### Patch Changes

- 5497ff7: chore(provider/gateway): update gateway model settings files
- Updated dependencies [88b9575]
  - @ai-sdk/provider-utils@5.0.78

## 4.0.140

### Patch Changes

- 8420810: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2`, `us.anthropic.claude-fable-5-2`, and `global.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, all five effort levels, no sampling parameters, and no forced tool use

- 6d65092: Add `meta/muse-ember` to the available language model IDs.
- 0e869b4: feat(provider/gateway): add developer-only `variableCost`, `maxVariableCostUsd` and `extraBody` options to `takoSearch`, and type Tako placeholder cards, `relevance_score`, premium and variable-cost pricing fields, and `usage.variable_cost`. Remove the deprecated `export_pricing.free_rows` from the published types and schema; Tako always sends 0 and will drop it. Code that reads it must be updated, though the value still passes through at runtime while Tako sends it.
- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77

## 4.0.139

### Patch Changes

- 44db225: feat(provider/gateway): type the headquarters provider option

## 4.0.138

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/provider@4.0.37

## 4.0.137

### Patch Changes

- bace553: chore(provider/gateway): update gateway model settings files
- 6737c77: docs(provider/gateway): document the OIDC auth fallback in `apiKey` JSDoc and README
- bb4e2d0: chore(provider/gateway): update gateway model settings files

## 4.0.136

### Patch Changes

- 722d4a9: chore(provider/gateway): update gateway model settings files
- acea2b5: chore(provider/gateway): update gateway model settings files
- 89aff56: Add opt-in streaming decoding of large generated images to reduce peak memory.

  Set `providerOptions.gateway.experimental_streamingImageDecoding` to `true` to decode canonical base64 images of at least 64 KiB while reading the response. Extracted images are returned as `Uint8Array`; smaller images stay base64 strings, and mixed results are normalized to bytes. The client option is not forwarded to the service.

  Default behavior preserves the API's base64 representation. Opting in changes the model result representation and replaces large image data with placeholders in validation errors. Accessing `GeneratedFile.base64` can require re-encoding the extracted bytes.

- 41465fd: Preserve optional normalized word timings returned by transcription responses and warn when shared timestampGranularities requests are not forwarded by the gateway adapter.
- 2e44144: Accept explicit uploaded-video outcomes in video generation and status responses.
- ef2dfb5: fix: pass through `seed: 0` instead of dropping it in image and video models. KlingAI now reports `seed: 0` as an unsupported setting like any other seed.
- 892af4d: feat (provider/gateway): implement server-side realtime connection descriptors

  `GatewayRealtimeModel` now implements `getServerWebSocketConfig()`, returning the AI Gateway realtime WebSocket URL plus `Authorization` header auth and optional team scoping for trusted server-side clients. Unsupported endpoint intents are rejected on the normalized realtime route.

  Server WebSockets reuse HTTP authentication, protocol, team and custom headers, including OIDC auth-method metadata.

- 32acf43: Add marketCost, surchargeCost, and gatewayCost fields to getGenerationInfo() results, surfacing the corresponding fields from the AI Gateway generation lookup API.

  The cost breakdown fields are optional and omitted when unavailable, preserving compatibility with older responses and distinguishing missing data from a zero cost.

- Updated dependencies [36802d4]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [892af4d]
- Updated dependencies [89aff56]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/provider-utils@5.0.75

## 4.0.135

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74

## 4.0.134

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73

## 4.0.133

### Patch Changes

- 2099d45: feat(provider/gateway): add DeepSeek Search and Fetch tools

  Share lazy tool-error validation across DeepSeek, Parallel, and Tako while preserving additional error fields.

  Tako tool errors also accept `gateway_rate_limit` and `unknown`; exhaustive error switches may need to handle these cases. Parallel and Tako errors gain optional `retryAfter` and `statusText` fields.

- d05ff62: chore(provider/gateway): update gateway model settings files

## 4.0.132

### Patch Changes

- cbc9ac0: chore(provider/gateway): update gateway model settings files

## 4.0.131

### Patch Changes

- 7716e18: Support promises and synchronous or asynchronous callbacks in provider API key and token settings. Resolve credentials per authenticated request while preserving existing authentication behavior and synchronous credential serialization.

  The experimental OpenAI Live `getServerWebSocketConfig()` method can now resolve asynchronously. Await its result before using the connection settings.

- f850782: chore(provider/gateway): update gateway model settings files
- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35

## 4.0.130

### Patch Changes

- 9ca8bcf: fix(gateway): Preserve AbortError and TimeoutError cancellation reasons instead of wrapping them in retryable GatewayResponseError errors with status 500. Propagate these errors from speech and transcription input streams to their output streams without leaving reads pending or causing unhandled rejections.
- Updated dependencies [61a315e]
  - @ai-sdk/provider-utils@5.0.71

## 4.0.129

### Patch Changes

- 9f19c79: chore(provider/gateway): update gateway model settings files

## 4.0.128

### Patch Changes

- 01d7a03: feat(openai): add GPT-6.1 Terra model support
- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70

## 4.0.127

### Patch Changes

- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69

## 4.0.126

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/provider-utils@5.0.68

## 4.0.125

### Patch Changes

- a706678: feat(provider/moonshotai): add kimi-k3.1-pro and kimi-k3.1-pro-highspeed

## 4.0.124

### Patch Changes

- 1bf6d85: chore(provider/gateway): update gateway model settings files

## 4.0.123

### Patch Changes

- 8202f5b: feat(gateway): implement experimental streaming speech in the gateway provider

  `GatewaySpeechModel` implements `Experimental_StreamingSpeechModelV4` and streams speech over the AI Gateway speech WebSocket (`/speech-model`, `ai-gateway-speech.v1` subprotocol). `@ai-sdk/provider-utils` adds the experimental speech-stream envelope (`experimental_parseSpeechStreamClientFrame`, `experimental_serializeSpeechStreamPart`, `experimental_parseSpeechStreamPart`) shared by clients and servers, plus the `EXPERIMENTAL_SPEECH_STREAM_*` frame type constants and `Experimental_SpeechStream*` frame types. Text-delta frames carry each text part's `voice` and `providerOptions`; the start frame carries `outputFormat` as an audio format object. Adds `gateway.experimental_speech`, callable like `speech(modelId)`, with a server-side `getToken()` that mints a speech-bound short-lived client secret for browser use.

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33

## 4.0.122

### Patch Changes

- 101ce42: chore(provider/gateway): update gateway model settings files
- e104368: Add Voxtral 3 offline transcription and speech model IDs. Support transcription context phrases and detected language, update timestamp validation for Voxtral 3, and expose speech expressiveness and pronunciation hints.
- eb1f056: fix(provider/gateway): update `parallelSearch` for Parallel's GA Search API

  - Accept the `turbo`, `fast`, `basic`, and `advanced` modes. Tool calls that use one of these modes no longer fail client-side input validation. `one-shot` and `agentic` are deprecated but still accepted.
  - Add the `location` and top-level `maxCharsTotal` options, plus `fetchPolicy.timeoutSeconds` and `fetchPolicy.disableCacheFallback`. `excerpts.maxCharsTotal` is deprecated in favor of `maxCharsTotal`.
  - Fix the result type and schema to match the response the gateway returns: `search_id`, results with `url`, nullable `title` and `publish_date`, and `excerpts: string[]`, plus optional `warnings`, `usage`, and `session_id`. The `searchId`, `excerpt`, `publishDate`, and `relevanceScore` fields were never populated and are removed; update code that reads them. `validateUIMessages` now accepts Parallel Search results.

- 5893e99: chore(provider/gateway): update gateway model settings files
- Updated dependencies [10026d1]
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 4.0.121

### Patch Changes

- f1b550e: Defer construction of provider validation schemas until first use to reduce package import time.
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65

## 4.0.120

### Patch Changes

- 9bec2c3: chore(provider/gateway): update gateway model settings files

## 4.0.119

### Patch Changes

- 9d13c4d: Add the MiniMax M3.1 Flash model ID to the MiniMax and AI Gateway providers.
- 0c2a9de: Add `maxOutputTokens` and `reasoning` to experimental decision calls and forward them to language-model-backed decisions. Language-model adapters keep reasoning disabled when omitted. Native decision providers warn when either setting is unsupported.
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 4.0.118

### Patch Changes

- 1c47fee: chore(provider/gateway): update gateway model settings files

## 4.0.117

### Patch Changes

- 6b7fb8f: chore(provider/gateway): update gateway model settings files
- Updated dependencies [60cc252]
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/provider-utils@5.0.63

## 4.0.116

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 4.0.115

### Patch Changes

- 5bdb816: chore(provider/gateway): update gateway model settings files
- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/provider-utils@5.0.61

## 4.0.114

### Patch Changes

- b658e85: chore(provider/gateway): update gateway model settings files
- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60

## 4.0.113

### Patch Changes

- 42a2895: chore(provider/gateway): update gateway model settings files

## 4.0.112

### Patch Changes

- 685667c: chore(provider/gateway): update gateway model settings files
- bdbeba3: feat(google): add `gemini-4-argon` model id and long decode support for `generateContent`: requests that reach the per-request cap (`CONTINUATION`) are continued automatically with usage summed across requests and the first request's prompt token count exposed as `providerMetadata.google.initialPromptTokenCount`, and the `continuationToken` provider option / provider metadata resume responses that used up their `maxOutputTokens` budget. `generateText` with the Interactions API now polls `background: true` model calls until they finish.
- ec2af7b: chore(provider/gateway): update gateway model settings files

## 4.0.111

### Patch Changes

- Updated dependencies [9667bf2]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 4.0.110

### Patch Changes

- e280aa1: feat(gateway): send image files in decision state

## 4.0.109

### Patch Changes

- 5cf13d2: feat: map the top level embedding dimensions to provider settings
- 908fd12: chore(provider/gateway): update gateway model settings files
- Updated dependencies [4dbc902]
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 4.0.108

### Patch Changes

- 9184a35: Add ordered text, file, and JSON parts to experimental decision state. Support image input in OpenAI Decisions and language model adapters. Gateway retains its existing string and JSON request format and rejects files, as does TypeSafe AI.

  Arrays passed directly as state now contain decision state parts. Wrap JSON arrays in an object or a json part.

  Normalize all public state forms into an array of parts before calling decision providers. Providers receive text and JSON objects as text and json parts.

  Serialize decision file bytes as base64 in OpenTelemetry state attributes. Model-call spans record normalized state parts, while outer spans retain public state inputs.

  Preserve native JSON state in TypeSafe AI when state contains one JSON part. Label shared state in language-model decision prompts.

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 4.0.107

### Patch Changes

- 866e884: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit, adaptive thinking, and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning
  - use the JSON tool fallback for structured output on Amazon Bedrock for `claude-haiku-5-5`

- 04fdf5e: chore(provider/gateway): update gateway model settings files

## 4.0.106

### Patch Changes

- d3bcad9: feat(provider): report decision refusals as refusal answers
- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 4.0.105

### Patch Changes

- fc1e19e: fix: limit jsonl rows to 64mb during batch result downloads
- 753f2e1: feat(google): add the 'gemini-nano-banana-2.1' model ID
- ad64697: chore(provider/gateway): update gateway model settings files
- 0c82824: fix(xai): preserve or report unavailable speaker diarization
- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/provider@4.0.23

## 4.0.104

### Patch Changes

- 131532b: chore(provider/gateway): update gateway model settings files
- 2959d35: feat: rename `evaluate` to `decide`
- 6ac923a: chore(provider/gateway): update gateway model settings files
- Updated dependencies [2959d35]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 4.0.103

### Patch Changes

- d1bb9e8: chore(provider/gateway): update gateway model settings files

## 4.0.102

### Patch Changes

- 8c65988: feat(ai): add telemetry to speech generation and transcription, including
  provider usage propagation and experimental streaming lifecycle callbacks
- e25994e: fix(gateway): scope `getCredits()` to `teamIdOrSlug`

  The credits endpoint reads the team from the `teamId` / `slug` query parameter rather than the `x-vercel-ai-gateway-team` header. `getCredits()` now forwards the configured team as a query parameter, so credentials that can access multiple teams (such as Vercel access tokens) are no longer rejected with an authentication error.

- e74afc5: chore(provider/gateway): update gateway model settings files
- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 4.0.101

### Patch Changes

- 040033b: feat(openai): add GPT-6.1 Sol model support
- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 4.0.100

### Patch Changes

- 870f509: chore(provider/gateway): update gateway model settings files
- a75f1fd: chore(provider/gateway): update gateway model settings files

## 4.0.99

### Patch Changes

- dbddb5b: feat(provider/gateway): allow evaluation fallback conditions without a question
- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51

## 4.0.98

### Patch Changes

- e361d39: feat(anthropic): add Claude Sonnet 5.5 support

  - add the `claude-sonnet-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-sonnet-5-5` and `us.anthropic.claude-sonnet-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-sonnet-5.5` to `@ai-sdk/gateway`
  - add the `between_tools` thinking type (`thinking: { type: 'between_tools' }`), the lowest thinking setting on `claude-sonnet-5-5`; `xhigh` and `max` effort are lowered to `high` with a warning because the API rejects them with `between_tools`
  - `claude-sonnet-5-5` rejects disabled thinking: `thinking: { type: 'disabled' }` is replaced with `between_tools` thinking (with a warning), `reasoning: 'none'` maps to `between_tools` thinking, and budget-based thinking is converted to adaptive thinking
  - `claude-sonnet-5-5` rejects forced tool use: `required` and named tool choices fall back to `auto`, and `structuredOutputMode: 'jsonTool'` falls back to native structured outputs, each with a warning

## 4.0.97

### Patch Changes

- Updated dependencies [e3605f6]
- Updated dependencies [525efc5]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 4.0.96

### Patch Changes

- e6a7996: fix(provider/gateway): accept any non-empty conditional evaluation fallback model
- e19f0fc: fix(provider/gateway): accept conditional evaluation fallbacks in GatewayProviderOptions

## 4.0.95

### Patch Changes

- b67b1b7: feat(provider/gateway): type conditional evaluation fallbacks

## 4.0.94

### Patch Changes

- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - @ai-sdk/provider-utils@5.0.49

## 4.0.93

### Patch Changes

- 80b9100: feat (provider/gateway): add Browserbase Search and Fetch tool support
- d3cc6ae: feat(provider/gateway): accept structured-output in the has provider option
- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48

## 4.0.92

### Patch Changes

- 124b6ef: chore(provider/gateway): update gateway model settings files

## 4.0.91

### Patch Changes

- 2693319: Add Gemini 3.8 TTS support with structured speech metadata and per-turn speaker and style controls for prebuilt voices. Preserve native WAV responses without adding a second header, support explicit raw PCM, mu-law, and A-law output, and identify headerless audio formats correctly. Add the Gemini 3.8 speech model IDs to Google and Gateway types.

  Share transcript and custom-voice inspection through the Google provider internal export, and reject empty speech transcripts before sending a request. Default newer and custom model IDs to structured speech while preserving the legacy format for Gemini 2.5 and 3.1.

- b73f2f9: feat(provider/gateway): add quantization conditions to the has provider option
- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [771e74b]
  - @ai-sdk/provider-utils@5.0.47

## 4.0.90

### Patch Changes

- ed5a1d7: chore(provider/gateway): update gateway model settings files
- 618dc11: feat: GPT-6 Sol and Luna model IDs
- Updated dependencies [ffb0e76]
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 4.0.89

### Patch Changes

- 49295bb: feat(anthropic): add Claude Opus 5.5 support

  - add the `claude-opus-5-5` model ID to `@ai-sdk/anthropic` and `anthropic/claude-opus-5.5` to `@ai-sdk/gateway`
  - models that always use adaptive thinking (`claude-opus-5-5`, `claude-fable-5`, `claude-fable-5-1`) no longer receive `thinking: { type: 'disabled' }` or budget-based thinking; the provider drops the unsupported setting, maps `reasoning: 'none'` to `effort: 'low'`, and emits a warning
  - models that reject forced tool use (`claude-opus-5-5`, `claude-fable-5-1`) fall back to `auto` tool choice for `required` and named tool choices, and to native structured outputs when `structuredOutputMode: 'jsonTool'` is requested, each with a warning
  - add the `computerToolset_20260801` computer use tool (`computer_toolset_20260801`), which is required for computer use on `claude-opus-5-5`
  - use the documented `mid-conversation-output-config-2026-07-01` beta header for per-message effort

## 4.0.88

### Patch Changes

- 20dd00a: feat(provider/gateway): support `reasoning` and `tool-use` in `has` model filtering
- 7cf7cee: feat(xai): add grok 4.7 model ID
- c42576a: feat(gateway): support cancelling batches with `experimental_cancelBatch`
- d85dcf5: chore(provider/gateway): update gateway model settings files
- fd9b3f3: chore(provider/gateway): update gateway model settings files

## 4.0.87

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45

## 4.0.86

### Patch Changes

- 4fdf51e: chore(provider/gateway): update gateway model settings files
- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44

## 4.0.85

### Patch Changes

- 6982e9d: Include evaluation models in getAvailableModels() instead of filtering them out as unknown model types.
- 6982e9d: feat(gateway): add experimental evaluation model support

## 4.0.84

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/provider@4.0.17

## 4.0.83

### Patch Changes

- 0c9ab5a: chore(provider/gateway): update gateway model settings files
- 2cce7da: chore(provider/gateway): update gateway model settings files
- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/provider@4.0.16

## 4.0.82

### Patch Changes

- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
  - @ai-sdk/provider@4.0.15
  - @ai-sdk/provider-utils@5.0.41

## 4.0.81

### Patch Changes

- 23a0fff: chore(provider/gateway): update gateway model settings files

## 4.0.80

### Patch Changes

- 7f76d83: fix(gateway): forward server-returned warnings on language model doGenerate

  `generateText(...).warnings` through the gateway provider was always an empty
  array: `doGenerate` spread the gateway response body and then overwrote the
  server's `warnings` with a locally constructed empty array. The warnings the
  gateway relays from the upstream provider (and gateway-originated warnings)
  are now forwarded, matching the streaming path and every other modality.

## 4.0.79

### Patch Changes

- 5ec21a6: fix: reject unsupported batch request types
- 7469a3b: feat: support image generation requests in batches
- dbd83a3: chore(provider/gateway): update gateway model settings files
- 03f4e59: chore(provider/gateway): update gateway model settings files
- Updated dependencies [5ec21a6]
- Updated dependencies [7469a3b]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/provider@4.0.14
  - @ai-sdk/provider-utils@5.0.40

## 4.0.78

### Patch Changes

- Updated dependencies [9942196]
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/provider-utils@5.0.39

## 4.0.77

### Patch Changes

- aa4cc14: Preserve image-result retryability returned by the AI Gateway.
- f102e41: chore(provider/gateway): update gateway model settings files
- Updated dependencies [912fb01]
  - @ai-sdk/provider@4.0.12
  - @ai-sdk/provider-utils@5.0.38

## 4.0.76

### Patch Changes

- a4ba394: feat: support per-request models in batch
- e9bf5e3: chore(provider/gateway): update gateway model settings files
- 56c004c: chore(provider/gateway): update gateway model settings files
- Updated dependencies [a4ba394]
- Updated dependencies [45099da]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/provider-utils@5.0.37

## 4.0.75

### Patch Changes

- 3cfc1fc: feat(gateway): add support for gpt-6-astra

## 4.0.74

### Patch Changes

- a7e324b: chore(provider/gateway): update gateway model settings files

## 4.0.73

### Patch Changes

- 5484f27: chore(provider/gateway): update gateway model settings files
- 36eb7ee: chore(provider/gateway): update gateway model settings files
- 622fa7f: feat(google): add gemini-3.8-flash model

## 4.0.72

### Patch Changes

- 4d25a08: feat(anthropic): add fable 5.1 support
- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36

## 4.0.71

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35

## 4.0.70

### Patch Changes

- 1329d5a: chore(provider/gateway): update gateway model settings files

## 4.0.69

### Patch Changes

- d2507af: chore(provider/gateway): update gateway model settings files
- Updated dependencies [aa45741]
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 4.0.68

### Patch Changes

- 805bbfc: chore(provider/gateway): update gateway model settings files
- 90192f1: Mark transient network errors that occur while reading successful response bodies as retryable.
- Updated dependencies [90192f1]
  - @ai-sdk/provider-utils@5.0.33

## 4.0.67

### Patch Changes

- 0e7994c: chore(provider/gateway): update gateway model settings files
- Updated dependencies [3e125ba]
  - @ai-sdk/provider-utils@5.0.32

## 4.0.66

### Patch Changes

- 81bebaf: Add GLM-5.3-Flash model support to the Z.AI provider and AI Gateway.

## 4.0.65

### Patch Changes

- 80227cf: chore(provider/gateway): update gateway model settings files
- a9782e1: fix: align batch result parsing, request counts, and lifecycle behavior across providers
- 5533946: Remove the internal-only `relevance_score` and `citation_number` fields from
  published Tako Search response types and schemas. Code that reads either field
  must be updated; Gateway responses still pass the values through at runtime,
  but they are no longer typed. Also document data surcharge controls.
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/provider-utils@5.0.31

## 4.0.64

### Patch Changes

- 591d25b: feat: add batch completion webhooks. `experimental_startTextBatch` accepts a `webhookUrl`, and the gateway provider registers it through the batch `callbackUrl` contract and exports typed async-job metadata. Direct Anthropic and OpenAI batch providers return an unsupported warning when the option is provided.
- Updated dependencies [591d25b]
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 4.0.63

### Patch Changes

- e12e068: chore(provider/gateway): update gateway model settings files

## 4.0.62

### Patch Changes

- a371615: feat (provider/gateway): add Tako Search tool support
- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29

## 4.0.61

### Patch Changes

- dedac59: chore(provider/gateway): update gateway model settings files

## 4.0.60

### Patch Changes

- 5941bd6: feat(gateway): implement `handleWebhookOption` on the video model so `generateVideo({ webhook })` registers the factory URL as the gateway's `callbackUrl` and awaits delivery instead of falling back to polling
- 9a4337d: feat: add DeepSeek V4 Flash Vision Exp image input and Files API support

## 4.0.59

### Patch Changes

- f607a12: chore(google): drop support for Imagen models and their integration following API shutdown

## 4.0.58

### Patch Changes

- fdcc814: chore(provider/gateway): update gateway model settings files

## 4.0.57

### Patch Changes

- 936719b: add experimental batch API support (startTextBatch/getBatchStatus/getBatchResults) via the AI Gateway batch routes

## 4.0.56

### Patch Changes

- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28

## 4.0.55

### Patch Changes

- 1f7a464: chore(provider/gateway): update gateway model settings files

## 4.0.54

### Patch Changes

- 257632b: chore(provider/gateway): update gateway model settings files

## 4.0.53

### Patch Changes

- a0b1ffc: chore(provider/gateway): update gateway model settings files

## 4.0.52

### Patch Changes

- 16650e9: feat(google): add `gemini-3.7-flash` model

## 4.0.51

### Patch Changes

- ea75787: Serialize structured Gateway error responses in nested API call error messages.
- b20de9e: chore(provider/gateway): update gateway model settings files

## 4.0.50

### Patch Changes

- a4d386d: feat(xai): add the Grok 4.6 model IDs and support its `xhigh` reasoning effort

## 4.0.49

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27

## 4.0.48

### Patch Changes

- 3cc1bb6: chore(provider/gateway): update gateway model settings files

## 4.0.47

### Patch Changes

- 7af9646: chore(provider/gateway): update gateway model settings files
- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26

## 4.0.46

### Patch Changes

- c477556: chore(provider/gateway): update gateway model settings files
- 81cd026: Reduce bundle size by making internal Zod v4 imports tree-shakeable.
- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25

## 4.0.45

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24

## 4.0.44

### Patch Changes

- 89080c8: feat (provider/gateway): support the async video operation flow (doStart/doStatus) on the v4 video model
- 89080c8: fix (ai/gateway): make retried `doStart` calls idempotent

  `generateVideo` retries `doStart`, which creates a billable generation, so a
  retry after a lost response could start a second one. It now mints one
  idempotency token per logical start — outside the retry closure — and forwards it
  as an `idempotency-key` header, so a provider that deduplicates (the Vercel AI
  Gateway does) sees the same key on every attempt. `GatewayVideoModel` simply
  forwards the caller's headers rather than inferring retry identity from an
  options object, which would collide across unrelated calls.

## 4.0.43

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - @ai-sdk/provider-utils@5.0.23

## 4.0.42

### Patch Changes

- 7aeab10: chore(provider/gateway): update gateway model settings files
- Updated dependencies [2b60826]
  - @ai-sdk/provider-utils@5.0.22

## 4.0.41

### Patch Changes

- 53c326e: chore(provider/gateway): update gateway model settings files
- d765f82: Export the Gateway embedding and image model ID types.
- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21

## 4.0.40

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20

## 4.0.39

### Patch Changes

- Updated dependencies [79e133c]
  - @ai-sdk/provider@4.0.5
  - @ai-sdk/provider-utils@5.0.19

## 4.0.38

### Patch Changes

- fb6d2f8: chore(provider/gateway): update gateway model settings files

## 4.0.37

### Patch Changes

- bdd5e28: feat(provider/gateway): support `'vision'` (image input) in the `has` provider option

## 4.0.36

### Patch Changes

- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18

## 4.0.35

### Patch Changes

- 4f2e064: chore(provider/gateway): update gateway model settings files

## 4.0.34

### Patch Changes

- Updated dependencies [fa95504]
  - @ai-sdk/provider-utils@5.0.17

## 4.0.33

### Patch Changes

- af3f400: chore(provider/gateway): update gateway model settings files
- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16

## 4.0.32

### Patch Changes

- 0012529: chore(provider/gateway): update gateway model settings files
- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15

## 4.0.31

### Patch Changes

- bf216b3: chore(provider/gateway): update gateway model settings files

## 4.0.30

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14

## 4.0.29

### Patch Changes

- d9d2a11: chore(provider/gateway): update gateway model settings files
- Updated dependencies [1e2f324]
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/provider-utils@5.0.13

## 4.0.28

### Patch Changes

- 0a7c7f4: chore(provider/gateway): update gateway model settings files

## 4.0.27

### Patch Changes

- 2112ff1: chore(provider/gateway): update gateway model settings files

## 4.0.26

### Patch Changes

- 7c16f21: feat(google): add `gemini-3.6-flash` and `gemini-3.5-flash-lite` models

## 4.0.25

### Patch Changes

- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
  - @ai-sdk/provider-utils@5.0.12

## 4.0.24

### Patch Changes

- cefa3b1: chore(provider/gateway): remove `hipaaCompliant` provider option
- 8fbb89c: chore(provider/gateway): update gateway model settings files

## 4.0.23

### Patch Changes

- Updated dependencies [cd06458]
  - @ai-sdk/provider-utils@5.0.11

## 4.0.22

### Patch Changes

- 341616a: feat: add kimi-k3 model and `reasoningEffort` provider option
- 70fc45c: chore(provider/gateway): update gateway model settings files

## 4.0.21

### Patch Changes

- 7069785: chore(provider/gateway): update gateway model settings files
- 4bf9ac2: feat (provider/gateway): add `gateway.experimental_transcription.getToken` for minting transcription-bound client secrets

## 4.0.20

### Patch Changes

- 4d096f6: chore(provider/gateway): update gateway model settings files
- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10

## 4.0.19

### Patch Changes

- 4be62c1: fix(provider-utils): validate provider-response URLs in `getFromApi`

  `getFromApi` now has a `validateUrl` flag. It is optional so existing callers keep compiling (omitting it behaves like `false`, i.e. no validation), but all AI SDK provider packages set it explicitly at every call site so each one makes a visible trust decision. When `true`, the URL is routed through `fetchWithValidatedRedirects` — the same guard used by `downloadBlob` — which rejects private/loopback/link-local targets, re-validates every redirect hop, strips proxy/metadata/cookie request headers, and drops all caller headers except the user-agent on cross-origin redirects (custom API-key headers must not follow a redirect off-origin any more than `Authorization` may); blocked URLs throw `DownloadError`. It is enabled at the image/video/audio download and polling call sites where the URL comes from a provider response body; URLs built from developer-configured endpoints pass `validateUrl: false` and are unaffected.

  A new optional `credentialedOrigin` withholds caller headers unless the URL is same-origin with it, so the API key is not sent to a response-supplied host on a different origin.

  A new optional `trustedOrigin` exempts URLs (and redirect hops) that are same-origin with the developer-configured provider endpoint from target validation, so self-hosted and localhost deployments whose response URLs point back at the configured host keep working; all other hops are still validated.

  Also closes range gaps in `validateDownloadUrl` (IPv4 `224.0.0.0/4` multicast and the TEST-NET documentation ranges `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`; IPv6 documentation ranges `2001:db8::/32` and `3fff::/20`), and follows only the fetch-spec redirect status codes (301/302/303/307/308) — a `Location` header on any other status is not followed. This guard performs string/literal checks only and does not resolve DNS; hostnames that resolve to private addresses and DNS rebinding remain out of scope and must be constrained at the network layer (or by injecting a Node `fetch` that pins the resolved IP at connect time) for server deployments handling untrusted URLs. See `contributing/secure-url-handling.md`.

- f8e82fd: Add experimental streaming transcription support to the gateway provider (`GatewayTranscriptionModel.doStream`), speaking the shared transcription-stream WebSocket envelope from `@ai-sdk/provider-utils`. `experimental_streamTranscribe` now works with gateway string model IDs, e.g. `experimental_streamTranscribe({ model: 'openai/gpt-realtime-whisper', ... })`.
- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9

## 4.0.18

### Patch Changes

- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8

## 4.0.17

### Patch Changes

- 867f80a: chore(provider/gateway): update gateway model settings files

## 4.0.16

### Patch Changes

- 308a519: chore: enforce consistent imports from `zod/v4` instead of `zod`
- 7fe53d2: chore(provider/gateway): update gateway model settings files

## 4.0.15

### Patch Changes

- e12411e: chore(provider/gateway): update gateway model settings files
- 5d894a7: feat(gateway): expose ruleId on GatewayForbiddenError so callers can identify which routing rule denied a request
- fdb6d5d: feat(provider/openai,provider/gateway): add gpt-5.6 model ids
- d25a084: feat (provider/xai): add grok-4.5 model id
- Updated dependencies [0f93c57]
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/provider-utils@5.0.7

## 4.0.14

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6

## 4.0.13

### Patch Changes

- cad8227: chore(provider/gateway): update gateway model settings files

## 4.0.12

### Patch Changes

- 0c3c7e4: feat(alibaba): support wan2.7 text-to-video and reference-to-video models with the new protocol (`input.media`, `resolution` + `ratio`)
- c8d2726: chore(provider/gateway): update gateway model settings files

## 4.0.11

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5

## 4.0.10

### Patch Changes

- 31abef7: chore(provider/gateway): update gateway model settings files

## 4.0.9

### Patch Changes

- c6f5e62: Prevent prototype pollution when synchronously parsing provider JSON inputs and expose `secureJsonParse` from provider-utils.
- Updated dependencies [c6f5e62]
  - @ai-sdk/provider-utils@5.0.4

## 4.0.8

### Patch Changes

- Updated dependencies [8c616f0]
  - @ai-sdk/provider-utils@5.0.3

## 4.0.7

### Patch Changes

- 2edc641: chore(provider/gateway): update gateway model settings files
- c18018c: feat (provider/anthropic): add `claude-sonnet-5` model id

## 4.0.6

### Patch Changes

- 0274f34: feat (video): add first-class `frameImages` and `inputReferences` call options for video generation
- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - @ai-sdk/provider-utils@5.0.2

## 4.0.5

### Patch Changes

- 7e3c99e: chore(provider/gateway): update gateway model settings files

## 4.0.4

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1

## 4.0.3

### Patch Changes

- 728eaa0: feat(provider/gateway): add `has` provider option to restrict routing to models with given capabilities (e.g. `implicit-caching`)

## 4.0.2

### Patch Changes

- 9dce0a7: Add realtime models to Gateway metadata and generated model settings support.

## 4.0.1

### Patch Changes

- b2791b3: chore(provider/gateway): update gateway model settings files
- 330f6e2: Clarify `parallel_search` `source_policy` field descriptions so the model emits
  values the Parallel API accepts: `include_domains`/`exclude_domains` must be plain
  hosts (no scheme/path/port), and `after_date` must be an ISO 8601 calendar date
  formatted `YYYY-MM-DD`.

## 4.0.0

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.
- 8359612: Start v7 pre-release
- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- bba5250: chore(provider/gateway): update gateway model settings files
- 94c6edc: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.
- 980f777: chore(provider/gateway): update gateway model settings files
- 11746ca: chore(provider/gateway): update gateway model settings files
- fb0c233: chore(provider/gateway): update gateway model settings files
- e02f041: feat(provider/anthropic): add support for `claude-opus-4-8`
- 6b0a40d: feat (provider/gateway): add sort options
- 435895b: feat (provider/gateway): add get-generation support
- 38ca8dc: fix(gateway): enable retry support for gateway errors
- 7185ba2: bump `@vercel/oidc` dependency to 3.2.0
- 4d6ab9a: chore(provider/gateway): update gateway model settings files
- 7afaece: feat(provider/openai): add GPT-5.4 model support
- 7943a4b: chore(provider/gateway): update gateway model settings files
- aa5a583: chore(provider/xai): remove obsolete Grok 2 models now that they are shut down in their API
- a403276: chore(provider/gateway): update gateway model settings files
- 70a9aae: feat (provider/gateway): add disallowPromptTraining gateway provider option
- 8c17bf8: fix(gateway): surface provider warnings in embedding and reranking responses
- 8b7af75: chore(provider/gateway): update gateway model settings files
- 8e990ff: feat (provider/gateway): add Exa search tool support
- ba2e254: fix (provider/gateway): add 'reranking' to modelType validation schema and type so getAvailableModels() accepts reranking models from the gateway API
- 5f380c0: chore(provider/gateway): update gateway model settings files
- 4552cbf: chore(provider/gateway): update gateway model settings files
- bf837fe: feat(provider/gateway): add speech and transcription model support
- ca2cf45: fix(provider/gateway): map `forbidden` error responses to GatewayForbiddenError instead of GatewayInternalServerError
- 15eb253: feat(gateway): mint short-lived client secrets for experimental realtime

  `gateway.experimental_realtime.getToken()` now mints a single-use, short-lived
  client secret (`vcst_`) via the Gateway's `POST /v1/realtime/client-secrets`
  endpoint instead of returning the long-lived Gateway credential. The customer's
  server calls `getToken()` and hands the returned token to the browser, which
  opens the realtime WebSocket with it through the existing
  `ai-gateway-auth.<token>` subprotocol — the API key / OIDC token never reaches
  the client. `expiresAfterSeconds` is forwarded to the mint endpoint and the
  returned `expiresAt` is surfaced on the result.

  The server-environment guard moves from realtime model construction to minting:
  the browser can now build the realtime event codec it needs to drive the
  transport, while minting (which requires the Gateway credential) stays
  server-side.

- a3bb04a: feat(gateway): add experimental realtime model support

  Adds `gateway.experimental_realtime()` for bidirectional audio/text realtime
  sessions routed through the AI Gateway. Like every other Gateway modality, the
  client speaks the normalized AI SDK realtime protocol and the Gateway
  translates to/from the upstream provider server-side, so `GatewayRealtimeModel`
  is a thin identity codec. Gateway realtime is server-side only for v0 and throws
  if used in a browser because it returns the resolved Gateway auth token rather
  than a minted ephemeral client secret. Because the browser `WebSocket` API
  cannot set request headers, the Gateway auth token is carried via the
  `Sec-WebSocket-Protocol` subprotocol (the same workaround used for OpenAI) and
  the model id rides the `?ai-model-id=` query — the WS transport of the
  `ai-model-id` header used by the HTTP routes. The model id is passed through
  verbatim; the Gateway owns resolution. Provider options (including BYOK) flow
  through the normalized `session.update`, exactly as they ride the request body
  on the non-realtime routes.

  The versioned subprotocol auth contract is centralized so the client and the
  Gateway server share one definition: `getGatewayRealtimeProtocols` (client
  encode) and `getGatewayRealtimeAuthToken` (server decode), plus the
  `GATEWAY_REALTIME_SUBPROTOCOL` / `GATEWAY_AUTH_SUBPROTOCOL_PREFIX` constants.

  `GatewayProviderOptions` documents the stable client-facing option fields while
  remaining open to service-owned options. Runtime validation lives in the Gateway
  service so the server can evolve without requiring an SDK release for every new
  option.

- d4d4a5e: Add `serviceTier: 'flex' | 'priority'` to `GatewayProviderOptions`.
- 8b811d8: feat(provider/gateway): add optional Vercel team scoping for Gateway authentication. The existing `apiKey` option can be used with AI Gateway API keys, Vercel personal access tokens, and Vercel app access tokens.
- ead9144: chore(provider/gateway): update gateway model settings files
- 712873e: chore(provider/gateway): update gateway model settings files
- d5b8263: chore(provider/gateway): update gateway model settings files
- 71b0e7d: feat (provider/gateway): add hipaaCompliant gateway provider option
- 987d9e4: chore(provider/gateway): update gateway model settings files
- eb024b6: chore(provider/gateway): update gateway model settings files
- e7e8f42: chore(provider/gateway): update gateway model settings files
- 77cc1af: chore(provider/gateway): update gateway model settings files
- d30466c: feat (provider/gateway): add spend reporting support
- 72889f8: chore(provider/gateway): update gateway model settings files
- 9f0e36c: trigger release for all packages after provenance setup
- 2095655: chore(provider/gateway): update gateway model settings files
- e046ea3: chore(provider/gateway): update gateway model settings files
- 4adc485: chore(provider/gateway): update gateway model settings files
- f32d84a: chore(provider/gateway): update gateway model settings files
- 82288b0: feat(provider/google): add `gemini-embedding-2-preview` and fix multimodal embedding support with `embedMany`
- 03dc15c: chore(provider/gateway): update gateway model settings files
- 5df9b6f: feat (provider/gateway): make model list resilient to unknown model types
- 0457e45: chore(provider/gateway): update gateway model settings files
- 0694029: chore(provider/gateway): update gateway model settings files
- 8e53eb7: chore(provider/gateway): update gateway model settings files
- 1464561: chore(provider/gateway): update gateway model settings files
- c949e25: chore(provider/gateway): update gateway model settings files
- 558777f: fix(gateway): accept deprecated warnings in image, speech, transcription, and video responses
- d1f0d2b: feat (provider/gateway): add quotaEntityId gateway provider option
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- 939171f: feat (provider/gateway): add reranking model support with `rerankingModel()` and `reranking()` methods
- 294cbe7: chore(provider/gateway): update gateway model settings files
- bdbd322: fix (packages/gateway): clarify sort docs
- 0c4c275: trigger initial canary release
- a3261db: chore(provider/gateway): update gateway model settings files
- 8f53ccf: chore(provider/gateway): update gateway model settings files
- 4f91b5d: chore(provider/xai): update Grok 4.20 model IDs to their non-beta versions
- f16c103: chore(provider/gateway): update gateway model settings files
- 67c4011: fix(gateway): encode inline v4 file part bytes as { type: 'data' } instead of a data: URL
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- 546cefe: feat(provider/google): add `gemini-3.5-flash`
- 24bb123: fix(gateway): base64-encode inline Uint8Array data on reasoning-file and tool-result file parts
- b8396f0: trigger initial beta release
- 6b4d325: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- c44fcc8: feat(gateway): add GatewayFailedDependencyError (424)
- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- 165b97a: chore(provider/gateway): update gateway model settings files
- baa5f20: chore(provider/gateway): update gateway model settings files
- 4ec78cd: chore(provider/gateway): rename GatewayLanguageModelOptions back to GatewayProviderOptions
- 9876183: chore(provider/gateway): update gateway model settings files
- 0416e3e: feat (video): add first-class `generateAudio` call option
- 97e480a: chore(provider/gateway): update gateway model settings files
- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

- efec111: chore(provider/gateway): update gateway model settings files
- accaca0: chore(provider/gateway): update gateway model settings files
- cdcdec2: chore(provider/gateway): update gateway model settings files
- 0d8f107: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- f9acbc0: feat(provider/openai): add gpt-image-2 model support
- be09425: chore(provider/gateway): update gateway model settings files
- 7ceff62: chore(provider/gateway): update gateway model settings files
- 83877a1: chore(provider/gateway): update gateway model settings files
- 1d6fb7f: chore(provider/gateway): update gateway model settings files
- 032c4a5: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.114

### Patch Changes

- 77cc1af: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.113

### Patch Changes

- eb024b6: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.112

### Patch Changes

- a403276: chore(provider/gateway): update gateway model settings files
- 0416e3e: feat (video): add first-class `generateAudio` call option
- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 4.0.0-beta.111

### Patch Changes

- 8e990ff: feat (provider/gateway): add Exa search tool support

## 4.0.0-beta.110

### Patch Changes

- 987d9e4: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.109

### Patch Changes

- 15eb253: feat(gateway): mint short-lived client secrets for experimental realtime

  `gateway.experimental_realtime.getToken()` now mints a single-use, short-lived
  client secret (`vcst_`) via the Gateway's `POST /v1/realtime/client-secrets`
  endpoint instead of returning the long-lived Gateway credential. The customer's
  server calls `getToken()` and hands the returned token to the browser, which
  opens the realtime WebSocket with it through the existing
  `ai-gateway-auth.<token>` subprotocol — the API key / OIDC token never reaches
  the client. `expiresAfterSeconds` is forwarded to the mint endpoint and the
  returned `expiresAt` is surfaced on the result.

  The server-environment guard moves from realtime model construction to minting:
  the browser can now build the realtime event codec it needs to drive the
  transport, while minting (which requires the Gateway credential) stays
  server-side.

## 4.0.0-beta.108

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19

## 4.0.0-canary.107

### Patch Changes

- d5b8263: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.106

### Patch Changes

- ca2cf45: fix(provider/gateway): map `forbidden` error responses to GatewayForbiddenError instead of GatewayInternalServerError

## 4.0.0-canary.105

### Patch Changes

- efec111: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.104

### Patch Changes

- 8c17bf8: fix(gateway): surface provider warnings in embedding and reranking responses
- 558777f: fix(gateway): accept deprecated warnings in image, speech, transcription, and video responses
- Updated dependencies [aeda373]
- Updated dependencies [375fdd7]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48

## 4.0.0-canary.103

### Patch Changes

- Updated dependencies [bae5e2b]
  - @ai-sdk/provider-utils@5.0.0-canary.47

## 4.0.0-canary.102

### Patch Changes

- a3bb04a: feat(gateway): add experimental realtime model support

  Adds `gateway.experimental_realtime()` for bidirectional audio/text realtime
  sessions routed through the AI Gateway. Like every other Gateway modality, the
  client speaks the normalized AI SDK realtime protocol and the Gateway
  translates to/from the upstream provider server-side, so `GatewayRealtimeModel`
  is a thin identity codec. Gateway realtime is server-side only for v0 and throws
  if used in a browser because it returns the resolved Gateway auth token rather
  than a minted ephemeral client secret. Because the browser `WebSocket` API
  cannot set request headers, the Gateway auth token is carried via the
  `Sec-WebSocket-Protocol` subprotocol (the same workaround used for OpenAI) and
  the model id rides the `?ai-model-id=` query — the WS transport of the
  `ai-model-id` header used by the HTTP routes. The model id is passed through
  verbatim; the Gateway owns resolution. Provider options (including BYOK) flow
  through the normalized `session.update`, exactly as they ride the request body
  on the non-realtime routes.

  The versioned subprotocol auth contract is centralized so the client and the
  Gateway server share one definition: `getGatewayRealtimeProtocols` (client
  encode) and `getGatewayRealtimeAuthToken` (server decode), plus the
  `GATEWAY_REALTIME_SUBPROTOCOL` / `GATEWAY_AUTH_SUBPROTOCOL_PREFIX` constants.

  `GatewayProviderOptions` documents the stable client-facing option fields while
  remaining open to service-owned options. Runtime validation lives in the Gateway
  service so the server can evolve without requiring an SDK release for every new
  option.

## 4.0.0-canary.101

### Patch Changes

- 6b4d325: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter

## 4.0.0-canary.100

### Patch Changes

- 24bb123: fix(gateway): base64-encode inline Uint8Array data on reasoning-file and tool-result file parts
- c44fcc8: feat(gateway): add GatewayFailedDependencyError (424)
- 97e480a: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.99

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - @ai-sdk/provider-utils@5.0.0-canary.46

## 4.0.0-canary.98

### Patch Changes

- 9876183: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.97

### Patch Changes

- Updated dependencies [ee798eb]
- Updated dependencies [daf6637]
  - @ai-sdk/provider-utils@5.0.0-canary.45

## 4.0.0-canary.96

### Patch Changes

- 83877a1: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.95

### Patch Changes

- a3261db: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.94

### Patch Changes

- 712873e: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.93

### Patch Changes

- e02f041: feat(provider/anthropic): add support for `claude-opus-4-8`

## 4.0.0-canary.92

### Patch Changes

- Updated dependencies [6c93e36]
- Updated dependencies [f617ac2]
  - @ai-sdk/provider-utils@5.0.0-canary.44

## 4.0.0-canary.91

### Patch Changes

- d4d4a5e: Add `serviceTier: 'flex' | 'priority'` to `GatewayProviderOptions`.

## 4.0.0-canary.90

### Patch Changes

- 8b811d8: feat(provider/gateway): add optional Vercel team scoping for Gateway authentication. The existing `apiKey` option can be used with AI Gateway API keys, Vercel personal access tokens, and Vercel app access tokens.

## 4.0.0-canary.89

### Patch Changes

- bba5250: chore(provider/gateway): update gateway model settings files
- 94c6edc: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.

## 4.0.0-canary.88

### Patch Changes

- accaca0: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.87

### Patch Changes

- bf837fe: feat(provider/gateway): add speech and transcription model support

## 4.0.0-canary.86

### Patch Changes

- 546cefe: feat(provider/google): add `gemini-3.5-flash`

## 4.0.0-canary.85

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - @ai-sdk/provider-utils@5.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.17

## 4.0.0-canary.84

### Patch Changes

- 032c4a5: chore(provider/gateway): update gateway model settings files
- Updated dependencies [a6617c5]
  - @ai-sdk/provider-utils@5.0.0-canary.42

## 4.0.0-canary.83

### Patch Changes

- 1d6fb7f: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.82

### Patch Changes

- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - @ai-sdk/provider-utils@5.0.0-canary.41

## 4.0.0-canary.81

### Patch Changes

- 67c4011: fix(gateway): encode inline v4 file part bytes as { type: 'data' } instead of a data: URL

## 4.0.0-canary.80

### Patch Changes

- Updated dependencies [a7de9c9]
  - @ai-sdk/provider-utils@5.0.0-canary.40

## 4.0.0-canary.79

### Patch Changes

- Updated dependencies [105f95b]
  - @ai-sdk/provider-utils@5.0.0-canary.39

## 4.0.0-canary.78

### Patch Changes

- 38ca8dc: fix(gateway): enable retry support for gateway errors
- 8b7af75: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.77

### Patch Changes

- Updated dependencies [ca446f8]
  - @ai-sdk/provider-utils@5.0.0-canary.38

## 4.0.0-canary.76

### Patch Changes

- 5f380c0: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.75

### Patch Changes

- Updated dependencies [d848405]
  - @ai-sdk/provider-utils@5.0.0-canary.37

## 4.0.0-canary.74

### Patch Changes

- Updated dependencies [ca39020]
  - @ai-sdk/provider-utils@5.0.0-canary.36

## 4.0.0-canary.73

### Patch Changes

- Updated dependencies [f634bac]
  - @ai-sdk/provider-utils@5.0.0-canary.35

## 4.0.0-canary.72

### Patch Changes

- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
  - @ai-sdk/provider-utils@5.0.0-canary.34

## 4.0.0-canary.71

### Patch Changes

- Updated dependencies [2427d88]
  - @ai-sdk/provider-utils@5.0.0-canary.33

## 4.0.0-canary.70

### Patch Changes

- Updated dependencies [5463d0d]
  - @ai-sdk/provider-utils@5.0.0-canary.32
  - @ai-sdk/provider@4.0.0-canary.16

## 4.0.0-canary.69

### Patch Changes

- 8e53eb7: chore(provider/gateway): update gateway model settings files

## 4.0.0-canary.68

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/provider-utils@5.0.0-canary.31
  - @ai-sdk/provider@4.0.0-canary.15

## 4.0.0-beta.67

### Patch Changes

- e7e8f42: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.66

### Major Changes

- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- be09425: chore(provider/gateway): update gateway model settings files
- Updated dependencies [08d2129]
  - @ai-sdk/provider-utils@5.0.0-beta.30

## 4.0.0-beta.65

### Patch Changes

- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [b6783da]
  - @ai-sdk/provider-utils@5.0.0-beta.29
  - @ai-sdk/provider@4.0.0-beta.14

## 4.0.0-beta.64

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - @ai-sdk/provider@4.0.0-beta.13
  - @ai-sdk/provider-utils@5.0.0-beta.28

## 4.0.0-beta.63

### Patch Changes

- baa5f20: chore(provider/gateway): update gateway model settings files
- f9acbc0: feat(provider/openai): add gpt-image-2 model support
- Updated dependencies [785fe16]
- Updated dependencies [67df0a0]
- Updated dependencies [befb78c]
- Updated dependencies [0458559]
- Updated dependencies [5852c0a]
- Updated dependencies [fc92055]
  - @ai-sdk/provider-utils@5.0.0-beta.27

## 4.0.0-beta.62

### Patch Changes

- Updated dependencies [2e98477]
  - @ai-sdk/provider-utils@5.0.0-beta.26

## 4.0.0-beta.61

### Patch Changes

- Updated dependencies [eea8d98]
  - @ai-sdk/provider-utils@5.0.0-beta.25

## 4.0.0-beta.60

### Patch Changes

- Updated dependencies [f807e45]
  - @ai-sdk/provider-utils@5.0.0-beta.24

## 4.0.0-beta.59

### Patch Changes

- Updated dependencies [350ea38]
  - @ai-sdk/provider-utils@5.0.0-beta.23

## 4.0.0-beta.58

### Patch Changes

- 03dc15c: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.57

### Patch Changes

- Updated dependencies [083947b]
  - @ai-sdk/provider-utils@5.0.0-beta.22

## 4.0.0-beta.56

### Patch Changes

- 0d8f107: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements

## 4.0.0-beta.55

### Patch Changes

- Updated dependencies [add1126]
  - @ai-sdk/provider-utils@5.0.0-beta.21

## 4.0.0-beta.54

### Patch Changes

- 5df9b6f: feat (provider/gateway): make model list resilient to unknown model types

## 4.0.0-beta.53

### Patch Changes

- 0457e45: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.52

### Patch Changes

- ba2e254: fix (provider/gateway): add 'reranking' to modelType validation schema and type so getAvailableModels() accepts reranking models from the gateway API

## 4.0.0-beta.51

### Patch Changes

- cdcdec2: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.50

### Patch Changes

- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

- Updated dependencies [b3976a2]
- Updated dependencies [ff5eba1]
  - @ai-sdk/provider-utils@5.0.0-beta.20
  - @ai-sdk/provider@4.0.0-beta.12

## 4.0.0-beta.49

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.

### Patch Changes

- Updated dependencies [ef992f8]
  - @ai-sdk/provider@4.0.0-beta.11
  - @ai-sdk/provider-utils@5.0.0-beta.19

## 4.0.0-beta.48

### Patch Changes

- bdbd322: fix (packages/gateway): clarify sort docs
- 8f53ccf: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.47

### Patch Changes

- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- Updated dependencies [90e2d8a]
  - @ai-sdk/provider-utils@5.0.0-beta.18

## 4.0.0-beta.46

### Patch Changes

- 6b0a40d: feat (provider/gateway): add sort options

## 4.0.0-beta.45

### Patch Changes

- Updated dependencies [3ae1786]
  - @ai-sdk/provider-utils@5.0.0-beta.17

## 4.0.0-beta.44

### Patch Changes

- 7943a4b: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.43

### Patch Changes

- Updated dependencies [176466a]
  - @ai-sdk/provider@4.0.0-beta.10
  - @ai-sdk/provider-utils@5.0.0-beta.16

## 4.0.0-beta.42

### Patch Changes

- Updated dependencies [e311194]
  - @ai-sdk/provider@4.0.0-beta.9
  - @ai-sdk/provider-utils@5.0.0-beta.15

## 4.0.0-beta.41

### Patch Changes

- 1464561: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.40

### Patch Changes

- 939171f: feat (provider/gateway): add reranking model support with `rerankingModel()` and `reranking()` methods

## 4.0.0-beta.39

### Patch Changes

- 0694029: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.38

### Patch Changes

- Updated dependencies [34bd95d]
- Updated dependencies [008271d]
  - @ai-sdk/provider@4.0.0-beta.8
  - @ai-sdk/provider-utils@5.0.0-beta.14

## 4.0.0-beta.37

### Patch Changes

- Updated dependencies [b0c2869]
- Updated dependencies [7e26e81]
  - @ai-sdk/provider-utils@5.0.0-beta.13

## 4.0.0-beta.36

### Patch Changes

- fb0c233: chore(provider/gateway): update gateway model settings files
- d1f0d2b: feat (provider/gateway): add quotaEntityId gateway provider option

## 4.0.0-beta.35

### Patch Changes

- Updated dependencies [46d1149]
  - @ai-sdk/provider-utils@5.0.0-beta.12

## 4.0.0-beta.34

### Patch Changes

- 71b0e7d: feat (provider/gateway): add hipaaCompliant gateway provider option

## 4.0.0-beta.33

### Patch Changes

- Updated dependencies [6fd51c0]
  - @ai-sdk/provider-utils@5.0.0-beta.11
  - @ai-sdk/provider@4.0.0-beta.7

## 4.0.0-beta.32

### Patch Changes

- 11746ca: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.31

### Patch Changes

- Updated dependencies [c29a26f]
  - @ai-sdk/provider-utils@5.0.0-beta.10
  - @ai-sdk/provider@4.0.0-beta.6

## 4.0.0-beta.30

### Patch Changes

- 4552cbf: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.29

### Patch Changes

- Updated dependencies [2e17091]
  - @ai-sdk/provider-utils@5.0.0-beta.9

## 4.0.0-beta.28

### Patch Changes

- Updated dependencies [986c6fd]
- Updated dependencies [493295c]
  - @ai-sdk/provider-utils@5.0.0-beta.8

## 4.0.0-beta.27

### Patch Changes

- 70a9aae: feat (provider/gateway): add disallowPromptTraining gateway provider option

## 4.0.0-beta.26

### Patch Changes

- 294cbe7: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.25

### Patch Changes

- 435895b: feat (provider/gateway): add get-generation support

## 4.0.0-beta.24

### Patch Changes

- d30466c: feat (provider/gateway): add spend reporting support

## 4.0.0-beta.23

### Patch Changes

- 4ec78cd: chore(provider/gateway): rename GatewayLanguageModelOptions back to GatewayProviderOptions

## 4.0.0-beta.22

### Patch Changes

- 7ceff62: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.21

### Patch Changes

- Updated dependencies [1f509d4]
  - @ai-sdk/provider-utils@5.0.0-beta.7
  - @ai-sdk/provider@4.0.0-beta.5

## 4.0.0-beta.20

### Patch Changes

- 4f91b5d: chore(provider/xai): update Grok 4.20 model IDs to their non-beta versions

## 4.0.0-beta.19

### Patch Changes

- 72889f8: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.18

### Patch Changes

- 165b97a: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.17

### Patch Changes

- Updated dependencies [3887c70]
  - @ai-sdk/provider-utils@5.0.0-beta.6
  - @ai-sdk/provider@4.0.0-beta.4

## 4.0.0-beta.16

### Patch Changes

- Updated dependencies [776b617]
  - @ai-sdk/provider-utils@5.0.0-beta.5
  - @ai-sdk/provider@4.0.0-beta.3

## 4.0.0-beta.15

### Patch Changes

- Updated dependencies [61753c3]
  - @ai-sdk/provider-utils@5.0.0-beta.4

## 4.0.0-beta.14

### Patch Changes

- ead9144: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.13

### Patch Changes

- 2095655: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.12

### Patch Changes

- Updated dependencies [f7d4f01]
  - @ai-sdk/provider-utils@5.0.0-beta.3
  - @ai-sdk/provider@4.0.0-beta.2

## 4.0.0-beta.11

### Patch Changes

- Updated dependencies [5c2a5a2]
  - @ai-sdk/provider@4.0.0-beta.1
  - @ai-sdk/provider-utils@5.0.0-beta.2

## 4.0.0-beta.10

### Patch Changes

- 4d6ab9a: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.9

### Patch Changes

- 980f777: chore(provider/gateway): update gateway model settings files
- 7185ba2: bump `@vercel/oidc` dependency to 3.2.0

## 4.0.0-beta.8

### Patch Changes

- 4adc485: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.7

### Patch Changes

- e046ea3: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.6

### Patch Changes

- 82288b0: feat(provider/google): add `gemini-embedding-2-preview` and fix multimodal embedding support with `embedMany`

## 4.0.0-beta.5

### Patch Changes

- aa5a583: chore(provider/xai): remove obsolete Grok 2 models now that they are shut down in their API

## 4.0.0-beta.4

### Patch Changes

- f32d84a: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.3

### Patch Changes

- c949e25: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.2

### Patch Changes

- Updated dependencies [531251e]
  - @ai-sdk/provider-utils@5.0.0-beta.1

## 4.0.0-beta.1

### Patch Changes

- 7afaece: feat(provider/openai): add GPT-5.4 model support
- f16c103: chore(provider/gateway): update gateway model settings files

## 4.0.0-beta.0

### Major Changes

- 8359612: Start v7 pre-release

### Patch Changes

- Updated dependencies [8359612]
  - @ai-sdk/provider@4.0.0-beta.0
  - @ai-sdk/provider-utils@5.0.0-beta.0

## 3.0.66

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19

## 3.0.65

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18

## 3.0.64

### Patch Changes

- db3d4ca: chore(provider/gateway): update gateway model settings files

## 3.0.63

### Patch Changes

- 1b01ec1: feat(gateway): add providerTimeouts to provider options
- 8df8e11: chore(provider/gateway): update gateway model settings files

## 3.0.62

### Patch Changes

- 10bec50: feat(provider/google): add `gemini-3.1-flash-lite-preview`

## 3.0.61

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17

## 3.0.60

### Patch Changes

- 29e9f4d: chore(provider/gateway): update gateway model settings files

## 3.0.59

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16

## 3.0.58

### Patch Changes

- 1330f2f: chore(provider/gateway): update gateway model settings files

## 3.0.57

### Patch Changes

- ba63bc2: chore(provider/gateway): update gateway model settings files

## 3.0.56

### Patch Changes

- 45f0a7f: feat(provider/google): add support for gemini-3.1-flash-image-preview

## 3.0.55

### Patch Changes

- e8172b6: feat (provider/gateway): pass through project id when available for o11y

## 3.0.54

### Patch Changes

- 0c9395b: feat(provider/openai): add `gpt-5.3-codex`

## 3.0.53

### Patch Changes

- 73b7e09: feat (provider/gateway): add SSE support for video generation with heartbeat keep-alive

## 3.0.52

### Patch Changes

- 363fa44: chore(provider/gateway): update gateway model settings files

## 3.0.51

### Patch Changes

- 765b013: feat(provider/google): add support for `gemini-3.1-pro-preview`

## 3.0.50

### Patch Changes

- a433cd3: chore(provider/gateway): update gateway model settings files

## 3.0.49

### Patch Changes

- 5f693c8: chore(provider/gateway): update gateway model settings files

## 3.0.48

### Patch Changes

- 2a1c664: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model

## 3.0.47

### Patch Changes

- 6bbd05b: chore(provider/gateway): update gateway model settings files

## 3.0.46

### Patch Changes

- f75f18c: chore(provider/gateway): update gateway model settings files

## 3.0.45

### Patch Changes

- e858654: fix (provider/gateway): Fixed error handling in Gateway models by making asGatewayError async in both image and video model implementations.

## 3.0.44

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15

## 3.0.43

### Patch Changes

- b424e50: chore(provider/gateway): update gateway model settings files

## 3.0.42

### Patch Changes

- 1819bc1: fix (provider/gateway): add missing warning types for video response parsing

## 3.0.41

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported

## 3.0.40

### Patch Changes

- a2208a2: fix (provider/gateway): added custom error class and message for client side timeouts

## 3.0.39

### Patch Changes

- eea5d30: fix: image generation via Gateway warning schema mismatch

## 3.0.38

### Patch Changes

- 70028ab: feat: report image generation usage info in Gateway

## 3.0.37

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/provider-utils@4.0.14

## 3.0.36

### Patch Changes

- 9892c58: feat(anthropic): add support for Opus 4.6

## 3.0.35

### Patch Changes

- 8e2eaac: chore(provider/gateway): update gateway model settings files

## 3.0.34

### Patch Changes

- 4867635: feat (provider/gateway): add video generation support

## 3.0.33

### Patch Changes

- ae30443: fix(google): remove shut down `gemini-2.5-flash-image-preview`

## 3.0.32

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/provider-utils@4.0.13

## 3.0.31

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12

## 3.0.30

### Patch Changes

- 1a74972: chore(provider/gateway): update gateway model settings files

## 3.0.29

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6

## 3.0.28

### Patch Changes

- 1524271: chore: add skill information to README files

## 3.0.27

### Patch Changes

- 0acff64: feat (provider/gateway): add parallel search tool

## 3.0.26

### Patch Changes

- a8be296: chore(provider/gateway): update gateway model settings files

## 3.0.25

### Patch Changes

- 15a78c7: chore(provider/gateway): update gateway model settings files

## 3.0.24

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10

## 3.0.23

### Patch Changes

- cbf1704: chore(provider/gateway): update gateway model settings files

## 3.0.22

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 3.0.21

### Patch Changes

- 2b8369d: chore: add docs to package dist

## 3.0.20

### Patch Changes

- 8dc54db: chore: add src folders to package bundle

## 3.0.19

### Patch Changes

- c60fdd8: Inline fullMessage variable in GatewayError constructor

## 3.0.18

### Patch Changes

- 7af4eb4: chore(provider/gateway): update gateway model settings files

## 3.0.17

### Patch Changes

- 66d78d5: chore(provider/gateway): update gateway model settings files

## 3.0.16

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/provider-utils@4.0.8

## 3.0.15

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7

## 3.0.14

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3

## 3.0.13

### Patch Changes

- 92b339b: feat (provider/gateway): add'l perplexity search tool params

## 3.0.12

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5

## 3.0.11

### Patch Changes

- 891a60a: feat (provider/gateway): add provider-defined perplexity search

## 3.0.10

### Patch Changes

- 2696fd2: chore(provider/gateway): Update gateway model settings files

## 3.0.9

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/provider-utils@4.0.4

## 3.0.8

### Patch Changes

- 8ec1984: fix(gateway): bump `@vercel/oidc` to 3.1.0

## 3.0.7

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3

## 3.0.6

### Patch Changes

- 74c0157: feat (provider/gateway): support image editing

## 3.0.5

### Patch Changes

- 7ee2d12: chore (provider/gateway): bump specification version header to reflect v3

## 3.0.4

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 3.0.3

### Patch Changes

- 1dad057: fix(gateway): add error handling for oidc refresh

## 3.0.2

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1

## 3.0.1

### Patch Changes

- c0c8a0e: Add zai/glm-4.7 model support

## 3.0.0

### Major Changes

- 387980f: fix: major version bump for AI SDK v6

## 2.0.0

### Major Changes

- dee8b05: ai SDK 6 beta
- 2f8b0c8: fix(gateway): bump `@vercel/oidc` to latest

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- ea9ca31: feat(provider/gateway): Add new xAI models
- 5dd4c6a: fix(provider/gateway): Fix Gateway image model provider options not passing through
- 5d21222: feat(provider/gateway): Add gpt-5-codex to Gateway model string autocomplete
- 0adc679: feat(provider): shared spec v3
- 7294355: feat (provider/gateway): update route path version and embed format
- e8694af: feat(provider/gateway): Server-side image request splitting
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- aaf5ebf: feat(provider/gateway): Add new Qwen models to Gateway model string autocomplete
- 95f65c2: chore: use import \* from zod/v4
- c823faf: feat(provider/gateway): Add new Gemini preview models to Gateway model string autocomplete
- 2b6a848: feat (provider/gateway): add models provider option for model routing
- 0c4822d: feat: `EmbeddingModelV3`
- 34ee8d0: feat (provider/gateway): add support for request-scoped byok
- 1890317: feat (provider/gateway): improve auth error messages
- 636e614: feat(provider/gateway): Add DeepSeek V3.2 Exp to Gateway language model settings
- 7ccb36f: feat(provider/gateway): Add LongCat Thinking model to Gateway autocomplete
- ed329cb: feat: `Provider-V3`
- 5f66123: chore(provider/gateway): Update gateway language model settings
- 1cad0ab: feat: add provider version to user-agent header
- bca7e61: feat(provider/gateway): Change default maxImagesPerCall per-provider
- 8dac895: feat: `LanguageModelV3`
- 3e83633: add getCredits() gateway method
- 1d8ea2c: feat(provider/gateway): Add GPT-5 pro to Gateway model string autocomplete
- ef62178: feat(gateway): oidc refresh with `@vercel/oidc`
- 0a2ff8a: feat (provider/gateway): add user and tags provider options
- ee71658: feat (provider/gateway): add zero data retention provider option
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- 9061dc0: feat: image editing
- 7d73922: feat(provider/gateway): Add MiniMax M2 to Gateway autocomplete
- e6bfe91: feat(provider/gateway): Update DeepSeek model string autocomplete
- acc14d8: feat (provider/gateway): add 'only' to provider options
- f83903d: getCredits style improvements
- 0e29b8b: chore(provider/gateway): lazy schema loading
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- cdd0bc2: feat (provider/gateway): add intellect-3 model id
- 96322b7: feat(provider/gateway): Add GPT OSS Safeguard 20B to Gateway model string autocomplete
- 4616b86: chore: update zod peer depenedency version
- 2d166e4: feat(provider/gateway): add support for image models
- 6c766ef: feat(provider/gateway): Add DeepSeek V3.1 Terminus to Gateway autocomplete
- 7b1b1b1: fix(provider/gateway): add "react-native" as export condition for browser behavior

  This avoids the use of native Node APIs in bundles created for React Native / Expo apps

- 3782645: bump `@vercel/oidc` to 3.0.5
- f18ef7f: feat(openai): add gpt-5.2 models
- 1425df5: feat(provider/gateway): Add Imagen 4 Ultra Generate to model string autocomplete list
- 9f6149e: feat(provider/gateway): Add Sonnet 4.5 to Gateway model string autocomplete
- cc5170d: feat(provider/gateway): update gateway model string autocomplete
- a90dca6: feat(provider/gateway): Add zAI GLM 4.6 to Gateway language model settings
- b1624f0: feat (provider/gateway): add trinity-mini model id
- cbf52cd: feat: expose raw finish reason
- 870297d: feat(google): gemini-3-flash
- f0b2157: fix: revert zod import change
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 2.0.0-beta.93

### Patch Changes

- 7294355: feat (provider/gateway): update route path version and embed format

## 2.0.0-beta.92

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 2.0.0-beta.91

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 2.0.0-beta.90

### Patch Changes

- cbf52cd: feat: expose raw finish reason
- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 2.0.0-beta.89

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 2.0.0-beta.88

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55

## 2.0.0-beta.87

### Patch Changes

- ee71658: feat (provider/gateway): add zero data retention provider option

## 2.0.0-beta.86

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28

## 2.0.0-beta.85

### Patch Changes

- 870297d: feat(google): gemini-3-flash

## 2.0.0-beta.84

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 2.0.0-beta.83

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52

## 2.0.0-beta.82

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51

## 2.0.0-beta.81

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50

## 2.0.0-beta.80

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49

## 2.0.0-beta.79

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48

## 2.0.0-beta.78

### Patch Changes

- f18ef7f: feat(openai): add gpt-5.2 models

## 2.0.0-beta.77

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47

## 2.0.0-beta.76

### Patch Changes

- 34ee8d0: feat (provider/gateway): add support for request-scoped byok

## 2.0.0-beta.75

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46

## 2.0.0-beta.74

### Patch Changes

- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 2.0.0-beta.73

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 2.0.0-beta.72

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24

## 2.0.0-beta.71

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42

## 2.0.0-beta.70

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23

## 2.0.0-beta.69

### Patch Changes

- b1624f0: feat (provider/gateway): add trinity-mini model id

## 2.0.0-beta.68

### Patch Changes

- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22

## 2.0.0-beta.67

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21

## 2.0.0-beta.66

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38

## 2.0.0-beta.65

### Patch Changes

- cdd0bc2: feat (provider/gateway): add intellect-3 model id

## 2.0.0-beta.64

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 2.0.0-beta.63

### Patch Changes

- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- Updated dependencies [8d9e8ad]
  - @ai-sdk/provider@3.0.0-beta.19
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 2.0.0-beta.62

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 2.0.0-beta.61

### Patch Changes

- e8694af: feat(provider/gateway): Server-side image request splitting

## 2.0.0-beta.60

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 2.0.0-beta.59

### Patch Changes

- 5dd4c6a: fix(provider/gateway): Fix Gateway image model provider options not passing through

## 2.0.0-beta.58

### Patch Changes

- 1425df5: feat(provider/gateway): Add Imagen 4 Ultra Generate to model string autocomplete list

## 2.0.0-beta.57

### Patch Changes

- bca7e61: feat(provider/gateway): Change default maxImagesPerCall per-provider

## 2.0.0-beta.56

### Patch Changes

- 2d166e4: feat(provider/gateway): add support for image models

## 2.0.0-beta.55

### Patch Changes

- cc5170d: feat(provider/gateway): update gateway model string autocomplete

## 2.0.0-beta.54

### Patch Changes

- 5f66123: chore(provider/gateway): Update gateway language model settings

## 2.0.0-beta.53

### Patch Changes

- 3782645: bump `@vercel/oidc` to 3.0.5

## 2.0.0-beta.52

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 2.0.0-beta.51

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32

## 2.0.0-beta.50

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 2.0.0-beta.49

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30

## 2.0.0-beta.48

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 2.0.0-beta.47

### Patch Changes

- 96322b7: feat(provider/gateway): Add GPT OSS Safeguard 20B to Gateway model string autocomplete

## 2.0.0-beta.46

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28

## 2.0.0-beta.45

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 2.0.0-beta.44

### Patch Changes

- 7d73922: feat(provider/gateway): Add MiniMax M2 to Gateway autocomplete

## 2.0.0-beta.43

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 2.0.0-beta.42

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 2.0.0-beta.41

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 2.0.0-beta.40

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 2.0.0-beta.39

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22

## 2.0.0-beta.38

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21

## 2.0.0-beta.37

### Patch Changes

- 2b6a848: feat (provider/gateway): add models provider option for model routing

## 2.0.0-beta.36

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20

## 2.0.0-beta.35

### Patch Changes

- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/provider@3.0.0-beta.8

## 2.0.0-beta.34

### Major Changes

- 2f8b0c8: fix(gateway): bump `@vercel/oidc` to latest

## 2.0.0-beta.33

### Patch Changes

- 1890317: feat (provider/gateway): improve auth error messages

## 2.0.0-beta.32

### Patch Changes

- Updated dependencies [81d4308]
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 2.0.0-beta.31

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17

## 2.0.0-beta.30

### Patch Changes

- 0a2ff8a: feat (provider/gateway): add user and tags provider options

## 2.0.0-beta.29

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16

## 2.0.0-beta.28

### Patch Changes

- f0b2157: fix: revert zod import change
- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15

## 2.0.0-beta.27

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14

## 2.0.0-beta.26

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13

## 2.0.0-beta.25

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12

## 2.0.0-beta.24

### Patch Changes

- 0e29b8b: chore(provider/gateway): lazy schema loading

## 2.0.0-beta.23

### Patch Changes

- acc14d8: feat (provider/gateway): add 'only' to provider options

## 2.0.0-beta.22

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11

## 2.0.0-beta.21

### Patch Changes

- 7b1b1b1: fix(provider/gateway): add "react-native" as export condition for browser behavior

  This avoids the use of native Node APIs in bundles created for React Native / Expo apps

## 2.0.0-beta.20

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 1.1.0-beta.19

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9

## 1.1.0-beta.18

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8

## 1.1.0-beta.17

### Patch Changes

- 1d8ea2c: feat(provider/gateway): Add GPT-5 pro to Gateway model string autocomplete

## 1.1.0-beta.16

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/provider-utils@3.1.0-beta.7

## 1.1.0-beta.15

### Patch Changes

- ef62178: feat(gateway): oidc refresh with `@vercel/oidc`

## 1.1.0-beta.14

### Patch Changes

- a90dca6: feat(provider/gateway): Add zAI GLM 4.6 to Gateway language model settings

## 1.1.0-beta.13

### Patch Changes

- 0adc679: feat(provider): shared spec v3
- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.4

## 1.1.0-beta.12

### Patch Changes

- e6bfe91: feat(provider/gateway): Update DeepSeek model string autocomplete

## 1.1.0-beta.11

### Patch Changes

- 636e614: feat(provider/gateway): Add DeepSeek V3.2 Exp to Gateway language model settings

## 1.1.0-beta.10

### Patch Changes

- 9f6149e: feat(provider/gateway): Add Sonnet 4.5 to Gateway model string autocomplete

## 1.1.0-beta.9

### Patch Changes

- 8dac895: feat: `LanguageModelV3`
- Updated dependencies [8dac895]
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/provider@2.1.0-beta.3

## 1.1.0-beta.8

### Patch Changes

- c823faf: feat(provider/gateway): Add new Gemini preview models to Gateway model string autocomplete

## 1.1.0-beta.7

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4

## 1.1.0-beta.6

### Patch Changes

- aaf5ebf: feat(provider/gateway): Add new Qwen models to Gateway model string autocomplete
- ed329cb: feat: `Provider-V3`
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 1.1.0-beta.5

### Patch Changes

- 5d21222: feat(provider/gateway): Add gpt-5-codex to Gateway model string autocomplete
- 0c4822d: feat: `EmbeddingModelV3`
- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies [0c4822d]
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 1.1.0-beta.4

### Patch Changes

- 7ccb36f: feat(provider/gateway): Add LongCat Thinking model to Gateway autocomplete
- 6c766ef: feat(provider/gateway): Add DeepSeek V3.1 Terminus to Gateway autocomplete

## 1.1.0-beta.3

### Patch Changes

- ea9ca31: feat(provider/gateway): Add new xAI models

## 1.1.0-beta.2

### Patch Changes

- 3e83633: add getCredits() gateway method
- f83903d: getCredits style improvements

## 1.1.0-beta.1

### Patch Changes

- Updated dependencies [cbb1d35]
  - @ai-sdk/provider-utils@3.1.0-beta.1

## 1.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 1.0.23

### Patch Changes

- f49f924: feat (provider/gateway): add qwen3 next model ids

## 1.0.22

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9

## 1.0.21

### Patch Changes

- 4ee3719: feat(provider/gateway): Add Meituan LongCat Flash Chat to autocomplete

## 1.0.20

### Patch Changes

- 350a328: feat(provider/gateway): Add stealth models to Gateway autocomplete

## 1.0.19

### Patch Changes

- 034287f: feat (provider/gateway): add qwen3-max model id
- dee1afe: feat(provider/gateway): Fix embeddings `providerOptions`

## 1.0.18

### Patch Changes

- 5d59a8c: feat (provider/gateway): add moonshotai/kimi-k2-0905 model id

## 1.0.17

### Patch Changes

- b6005cd: feat(provider/gateway): Add Voyage embedding models

## 1.0.16

### Patch Changes

- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8

## 1.0.15

### Patch Changes

- 980633d: feat(provider/gateway): Add xAI Grok Code Fast 1
- 1c5b88d: feat (provider/gateway): add new model ids

## 1.0.14

### Patch Changes

- Updated dependencies [886e7cd]
  - @ai-sdk/provider-utils@3.0.7

## 1.0.13

### Patch Changes

- c9994f9: feat(provider/gateway): Add cache pricing fields to model metadata
- Updated dependencies [1b5a3d3]
  - @ai-sdk/provider-utils@3.0.6

## 1.0.12

### Patch Changes

- 50e2029: feat (provider/gateway): add deepseek v3.1 thinking model id
- b8478f0: feat (provider/gateway): add mistral medium model id

## 1.0.11

### Patch Changes

- 926259f: feat(provider/gateway): Expose model type in model spec
- c000f96: feat(provider/gateway): Add DeepSeek V3.1

## 1.0.10

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5

## 1.0.9

### Patch Changes

- 8b96f99: feat(provider/gateway): Add DeepSeek v3.1 Base

## 1.0.8

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4

## 1.0.7

### Patch Changes

- 28a4006: feat (provider/gateway): add gemini-2.5-flash-lite model id

## 1.0.6

### Patch Changes

- eefa730: refactor(provider/gateway): Make claude-sonnet-4 and similar the primary model slug for Anthropic v4 models
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3

## 1.0.5

### Patch Changes

- cf7b2ad: feat(provider/gateway): Add GLM-4.5V
- Updated dependencies [38ac190]
  - @ai-sdk/provider-utils@3.0.2

## 1.0.4

### Patch Changes

- 35f93ce: feat (provider/gateway): add new model ids

## 1.0.3

### Patch Changes

- 893aed6: feat (provider/gateway): add anthropic claude 4.1 opus model id

## 1.0.2

### Patch Changes

- 444df49: feat (provider/gateway): update model ids

## 1.0.1

### Patch Changes

- 028fb9c: refactor(provider/gateway): Cleanup old gateway-embedding-options file
- 6331826: feat(provider/gateway): Hide Cohere embedding models with no pricing info
- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1

## 1.0.0

### Patch Changes

- 9e16bfd: feat (provider/gateway): update model ids
- 0477a13: feat (provider/gateway): Add OpenAI embedding support
- 26b6dd0: feat (providers/gateway): include deployment and request id
- 30ab1de: feat (provider/gateway): add grok-4 model id
- e2aceaf: feat: add raw chunk support
- 97fedf9: feat (providers/gateway): include description and pricing info in model list
- c91586a: chore (providers/gateway): update language model ids
- 3cbcbb7: feat (providers/gateway): share common gateway error transform logic
- fedb55e: feat (provider/gateway): add z.ai and glm-4.5 models
- 6c2c708: feat (providers/gateway): initial gateway provider
- 721775e: feat(provider/gateway): Generate new Gateway embedding model settings file
- 70ebead: feat (provider/gateway): add qwen3 coder model id
- f3639fa: feat (providers/gateway): improve oidc api key client auth flow
- 8bd3624: feat (provider/gateway): update model ids to include vercel
- c145d62: feat (providers/gateway): add createGateway shorthand alias for createGatewayProvider
- f77bc38: chore (providers/gateway): update language model ids
- 989ac75: chore (providers/gateway): update chat model ids
- 7742ba3: feat (providers/gateway): add gateway error types with error detail
- c190907: fix (provider/gateway): use zod v4
- d1a034f: feature: using Zod 4 for internal stuff
- d454e4b: fix (providers/gateway): fix timestamp error when streaming objects
- cf1e00e: feat (provider/gateway): add devstral model id
- cc21603: feat (provider/gateway): Add AI Gateway provider options (ordering)
- 205077b: fix: improve Zod compatibility
- e001ea1: fix (provider/gateway): remove unnecessary 'x-' prefix on auth method header
- 27deb4d: feat (provider/gateway): Add providerMetadata to embeddings response
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0

## 1.0.0-beta.19

### Patch Changes

- 721775e: feat(provider/gateway): Generate new Gateway embedding model settings file
- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10

## 1.0.0-beta.18

### Patch Changes

- 27deb4d: feat (provider/gateway): Add providerMetadata to embeddings response
- Updated dependencies [27deb4d]
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 1.0.0-beta.17

### Patch Changes

- Updated dependencies [dd5fd43]
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 1.0.0-beta.16

### Patch Changes

- fedb55e: feat (provider/gateway): add z.ai and glm-4.5 models

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [e7fcc86]
  - @ai-sdk/provider-utils@3.0.0-beta.7

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [ac34802]
  - @ai-sdk/provider-utils@3.0.0-beta.6

## 1.0.0-beta.13

### Patch Changes

- 0477a13: feat (provider/gateway): Add OpenAI embedding support
- cf1e00e: feat (provider/gateway): add devstral model id
- cc21603: feat (provider/gateway): Add AI Gateway provider options (ordering)

## 1.0.0-beta.12

### Patch Changes

- 70ebead: feat (provider/gateway): add qwen3 coder model id

## 1.0.0-beta.11

### Patch Changes

- 8bd3624: feat (provider/gateway): update model ids to include vercel
- e001ea1: fix (provider/gateway): remove unnecessary 'x-' prefix on auth method header

## 1.0.0-beta.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5

## 1.0.0-beta.9

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies [205077b]
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 1.0.0-beta.8

### Patch Changes

- Updated dependencies [05d2819]
  - @ai-sdk/provider-utils@3.0.0-beta.3

## 1.0.0-beta.7

### Patch Changes

- c190907: fix (provider/gateway): use zod v4

## 1.0.0-beta.6

### Patch Changes

- 9e16bfd: feat (provider/gateway): update model ids

## 1.0.0-beta.5

### Patch Changes

- 30ab1de: feat (provider/gateway): add grok-4 model id

## 1.0.0-beta.4

### Patch Changes

- 97fedf9: feat (providers/gateway): include description and pricing info in model list

## 1.0.0-beta.3

### Patch Changes

- f3639fa: feat (providers/gateway): improve oidc api key client auth flow
- d454e4b: fix (providers/gateway): fix timestamp error when streaming objects

## 1.0.0-beta.2

### Patch Changes

- c91586a: chore (providers/gateway): update language model ids
- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 1.0.0-beta.1

### Patch Changes

- f77bc38: chore (providers/gateway): update language model ids
- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 1.0.0-alpha.15

### Patch Changes

- c145d62: feat (providers/gateway): add createGateway shorthand alias for createGatewayProvider
- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 1.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 1.0.0-alpha.13

### Patch Changes

- Updated dependencies [68ecf2f]
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 1.0.0-alpha.12

### Patch Changes

- e2aceaf: feat: add raw chunk support
- Updated dependencies [e2aceaf]
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 1.0.0-alpha.11

### Patch Changes

- Updated dependencies [c1e6647]
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 1.0.0-alpha.10

### Patch Changes

- Updated dependencies [c4df419]
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 1.0.0-alpha.9

### Patch Changes

- 26b6dd0: feat (providers/gateway): include deployment and request id
- Updated dependencies [811dff3]
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 1.0.0-alpha.8

### Patch Changes

- 3cbcbb7: feat (providers/gateway): share common gateway error transform logic
- 989ac75: chore (providers/gateway): update chat model ids
- 7742ba3: feat (providers/gateway): add gateway error types with error detail
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8

## 1.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 1.0.0-alpha.6

### Patch Changes

- 6c2c708: feat (providers/gateway): initial gateway provider
- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6
