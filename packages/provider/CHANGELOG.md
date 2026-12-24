# @ai-sdk/provider

## 4.0.43

### Patch Changes

- afb8e01: feat(realtime): add `input-video-append` client event for streaming video frames to realtime models

  The Google realtime model sends frames as Gemini Live realtime video input. OpenAI and xAI realtime models drop video frames, and other realtime models reject them as unsupported.

## 4.0.42

### Patch Changes

- 759022f: feat(provider): add `SerializableValue` type and helpers as a broader variant of `JSONValue`
- ea7d695: feat(provider,ai,gateway): add optional `mediaTypes` to `ImageModelV4Result`

## 4.0.41

### Patch Changes

- 0aa9b3f: Add model-aware `providerOptions` typing helpers (`WithProviderOptions`, `InferModelProviderOptions`, `ModelProviderOptionsInput`, `NarrowProviderOptions`, `NarrowByOptionConditions`, `ResolveCatalogModelRow`) to `@ai-sdk/provider` and wire `ModelProviderOptionsInput` across all AI SDK model-calling functions.

## 4.0.40

### Patch Changes

- f958ef0: Promote `streamTranscription` (formerly `experimental_streamTranscribe`) and the `TranscriptionModelV4Stream*` provider types to stable, with deprecated experimental aliases for backwards compatibility.

## 4.0.39

### Patch Changes

- 10ff0b1: add extraction model support to provider registries, custom providers and string model ids

## 4.0.38

### Patch Changes

- cb4fa52: add experimental extract api and extraction model spec

## 4.0.37

### Patch Changes

- c70adf6: Fix TypeSafe decision requests with primitive JSON state by serializing those values as text, reject empty criteria and null or undefined Score levels before sending a request, and expose structured Score legends in provider metadata. Allow omitted or null Box instructions and null Boolean criteria in experimental decision question types.

## 4.0.36

### Patch Changes

- 36802d4: Support native URL transcription with an optional provider capability, keeping existing file-generation contracts unchanged. Groq sends HTTP(S) audio URLs through its `url` parameter without downloading and re-uploading them, avoiding the attachment upload limit. Supplying a custom `download` function retains local download behavior.

  For telemetry integrations, `TranscriptionEndEvent.audio.byteLength` and `audio.mediaType` can now be `undefined` when a provider fetches the audio URL natively. Check for missing values before using them as a number or string. Downloaded and inline audio continue to report their metadata; streaming transcription metadata is unchanged.

  Strip media fragments before sending URLs to Groq. If Groq rejects a redirect, fall back to the existing secure local downloader and file upload rather than failing previously working URL inputs. Other provider errors are preserved.

- e0143b0: feat(ai): support provider-owned realtime transports

  Add an optional `createTransport` interface and `provider` connection capability.

- 934100c: Report the actual OpenAI Chat HTTP endpoint (also used by Azure Chat and Bedrock Mantle Chat) through optional request metadata and model-call end events. Record its host and port on OpenTelemetry chat spans without exposing URL credentials, paths, queries, or fragments. Expose only the sanitized HTTP origin in text and object generation results and step/finish callbacks. Providers that do not report an endpoint leave these attributes unset.
- 892af4d: feat (provider): add server-side realtime extensions to the experimental RealtimeModelV4 spec

  Extends the existing optional `getServerWebSocketConfig()` method and a normalized `usage` field so a trusted server/proxy can drive realtime providers the way it drives HTTP language models:

  - `getServerWebSocketConfig({ intent? })` returns the upstream WebSocket `{ url, headers, protocols? }` for a server-initiated connection (header auth with the long-lived credential). Providers fail fast for unsupported endpoint intents instead of silently falling back. It is the server-side sibling of the browser-only `getWebSocketConfig`.
  - `serializeClientEvent` and `buildSessionConfig` now accept the same optional `intent` so server-side callers can keep endpoint selection and session serialization aligned.
  - New `RealtimeModelV4Usage` type and optional `usage` on `response-done`, `input-transcription-completed`, and provider `custom` snapshot events. Gross totals and known modality buckets remain separate, and duration is reported as `seconds`. Counts are gross (cache-inclusive) with cached portions reported separately so consumers can apply their own billing split without re-parsing `raw`.
  - New `RealtimeModelV4ServerConnection` and `RealtimeModelV4SessionIntent` types, exported with the `Experimental_` prefix.

- 41465fd: Expose optional transcription word timings separately from segments and accept shared timestampGranularities. Explicit provider timing settings take precedence. OpenAI now sends timestamp_granularities only with verbose_json and warns when a requested timing is unavailable or excluded.
- 9754014: Add typed streaming heartbeat parts. Anthropic emits them only with `includePings: true` (disabled by default), without requiring raw chunks. Core forwards pings through stream retries without storing them as generated content or sending them to UI message streams. Consumers with exhaustive stream-part switches must handle the new `ping` union variant when upgrading, even when the opt-in is disabled. Typed pings do not flush partial words during stream smoothing.
- 4bb73b0: Add optional video, reranking and decision sections to model capability catalogs, including support for declaring provider options for these operations.
- 2e44144: Represent videos delivered directly to caller-managed storage with an explicit uploaded outcome. Video generation reports `uploadedVideos` without downloading or synthesizing video bytes; access `video` only when `videos` is nonempty.

## 4.0.35

### Patch Changes

- dcd2f8d: Introduce a model entry contract with named capability sections and request configuration. Consolidate the OpenAI and Anthropic model catalogs so existing request behavior and generated capability documentation use the same source of truth. Catalogs also declare the provider options each provider accepts and which models support them.

## 4.0.34

### Patch Changes

- 5475347: Fix non-streaming Responses API structured output failing when multiple assistant messages contain JSON. Providers can supply separate structured-output text for parsing, allowing OpenAI and Azure Responses models to select the last `final_answer` while preserving all generated content, annotations, conversation history, and token usage.
- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication

## 4.0.33

### Patch Changes

- 85d84a1: feat(provider): add experimental streaming speech model spec

  Adds `Experimental_StreamingSpeechModelV4`, a `SpeechModelV4` extension with `doStream()` that takes the input text as a stream of text parts (each with an optional per-part `voice` and `providerOptions`) and returns a stream of audio parts, plus `Experimental_`-prefixed stream option, text part, part, result, and usage types. The stable `SpeechModelV4` is unchanged.

## 4.0.32

### Patch Changes

- 10026d1: Add the `interrupted` finish reason for provider streams that end without a completion signal. Preserve partial output without introducing an error solely for interruption, and stop tool execution, agent continuation, and automatic UI follow-ups for interrupted responses, including late tool results and approvals. Provider detection and emission will be added separately.

  **Compatibility notice:** Adding `interrupted` to the public finish-reason types can break type checking after upgrading, even though this is a patch release. Exhaustive switches (for example, using an `assertNever` fallback) and mappings such as `Record<FinishReason, string>` must handle the new value. Update any custom validation or application logic that assumes the existing set of finish reasons is exhaustive.

  When providers begin emitting `interrupted`, a stream ending without a completion signal will preserve partial output and report this finish reason without emitting an error solely for the interruption. Applications that need to detect incomplete responses should check `finishReason === 'interrupted'` as well as their existing error handling.

## 4.0.31

### Patch Changes

- 0c2a9de: Add `maxOutputTokens` and `reasoning` to experimental decision calls and forward them to language-model-backed decisions. Language-model adapters keep reasoning disabled when omitted. Native decision providers warn when either setting is unsupported.

## 4.0.30

### Patch Changes

- 60cc252: feat(perplexity): add decisions api support

## 4.0.29

### Patch Changes

- 0957554: Add `box` decision question type with image bounds for TypeSafe AI.

## 4.0.28

### Patch Changes

- 130e871: Restore raw OpenAI custom-tool input deltas for consumers that forward them to Responses API clients. Mark streamed input with `inputEncoding: 'text'` so UI clients can display it progressively without JSON parsing. Preserve the encoding when partial UI messages are saved and resumed. Final provider tool-call inputs remain JSON-encoded.

## 4.0.27

### Patch Changes

- e57803c: Add an optional shared citation representation to generated text and text-end stream events, separate from retrieved sources. Preserve citations in core result content and UI message text parts, including validation and persistence, without changing content or stream event discriminants.

## 4.0.26

### Patch Changes

- 4dbc902: feat(ai): add a top level 'dimensions' setting for embeddding functions

## 4.0.25

### Patch Changes

- 9184a35: Add ordered text, file, and JSON parts to experimental decision state. Support image input in OpenAI Decisions and language model adapters. Gateway retains its existing string and JSON request format and rejects files, as does TypeSafe AI.

  Arrays passed directly as state now contain decision state parts. Wrap JSON arrays in an object or a json part.

  Normalize all public state forms into an array of parts before calling decision providers. Providers receive text and JSON objects as text and json parts.

  Serialize decision file bytes as base64 in OpenTelemetry state attributes. Model-call spans record normalized state parts, while outer spans retain public state inputs.

  Preserve native JSON state in TypeSafe AI when state contains one JSON part. Label shared state in language-model decision prompts.

## 4.0.24

### Patch Changes

- d3bcad9: feat(provider): report decision refusals as refusal answers

## 4.0.23

### Patch Changes

- 268225c: feat(provider): add a portable `max` reasoning level with native provider mappings, compatibility coercions, and budget-based fallback support.

  Compatibility notes:

  - **TypeScript source compatibility:** Adding `max` widens `LanguageModelV4CallOptions['reasoning']` and the derived `ReasoningLevel` type. Third-party providers and consumers with exhaustive switches or `Record<ReasoningLevel, ...>` mappings must handle `max` before upgrading. Ordinary calls using existing reasoning levels remain accepted.
  - **Amazon Bedrock:** Existing Nova 2 calls using portable `reasoning: 'xhigh'` now send `maxReasoningEffort: 'high'` instead of the unsupported `'max'`, and return a compatibility warning. Anthropic and OpenAI Bedrock effort mappings retain their existing `xhigh` behavior. Partial Bedrock reasoning configurations continue to preserve explicit values and derive missing fields; explicit effort/budget overrides and disabled thinking no longer emit warnings for portable mappings that are not sent.
  - **Fireworks:** Existing portable `minimal` and `xhigh` calls keep their request mappings to `low` and `high`, respectively, and now return compatibility warnings in generation and streaming results. Portable `max` maps to `high` with the same warning behavior.

  **Release classification:** This remains a patch changeset under the repository's explicit release policy, which uses patch releases for both fixes and features. The TypeScript source-compatibility caveat for exhaustive consumers is disclosed above. Maintainers can override this classification with a `major` label if they decide to align the provider-spec addition with a future AI SDK major release.

## 4.0.22

### Patch Changes

- 2959d35: feat: rename `evaluate` to `decide`

## 4.0.21

### Patch Changes

- 8c65988: feat(ai): add telemetry to speech generation and transcription, including
  provider usage propagation and experimental streaming lifecycle callbacks

## 4.0.20

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown

## 4.0.19

### Patch Changes

- 525efc5: feat(provider): advertise image model file and mask input support

  Use confirmed model IDs for capability declarations so unrecognized model names
  remain unknown. Include Together AI FLUX.2 Pro and Flex single-image editing, and
  allow asynchronous capability lookups and middleware overrides to resolve to
  unknown.

  Advertise QuiverAI Arrow 2 and Arrow 2 Telos file-input support, and mark Together
  AI Gemini image inputs unsupported by the current single-image request mapping.

## 4.0.18

### Patch Changes

- ffb0e76: fix(provider): preserve opaque file URI strings for provider serialization

## 4.0.17

### Patch Changes

- a7dd893: Add experimental evaluation model aliases and registry resolution. `customProvider` accepts `evaluationModels`, registries expose `evaluationModel`, and `experimental_evaluate` accepts string IDs when an evaluation-capable default provider is explicitly configured. Evaluation never implicitly falls back to Gateway. Model-resolution errors now identify `evaluationModel` while stable provider contracts remain unchanged.

## 4.0.16

### Patch Changes

- d06bb2a: Allow readonly arrays and objects containing them to be used as JSON values.
- 123d71f: Add `experimental_evaluate` and the isolated experimental v4 evaluation model specification for Choice, Score, and Boolean questions against shared state. Includes typed answers, optional Choice/Score distributions, required Boolean probabilities, validation, retries, cancellation, and `Experimental_EvaluationUnsupportedQuestionTypeError` for unsupported questions.

## 4.0.15

### Patch Changes

- 5c0054d: Add optional browser-direct WebRTC for experimental client-delegated Live conversations alongside the existing WebSocket path. Exchange SDP through an application endpoint with `api.session`, configure server-owned data-channel permissions, and preserve committed React session ownership. Capture follows the selected sender track, borrowed tracks remain caller-owned, and disconnect recovery and finalization stay bounded. Applications continue to handle client delegation and submit context; Live session updates and Responses delegation remain unsupported.

  Serialize microphone sender changes and close the peer if detachment fails, without stopping borrowed tracks. Validate nonempty SDP setup answers with a bounded response body, and document the same-origin broker authentication contract.

- 39535af: Add experimental OpenAI Live provider support through the unified `openai.experimental_realtime` factory for server WebSocket sessions with client delegation. Applications own their agents and tools, receive continuous audio/transcript events and delegation metadata, and return context through validated channels. Support immutable startup options, microphone mute controls, graceful session close, and cumulative voice usage. Responses delegation and Live session updates reject before sending.

  Route known Live model IDs to Live, allow an OpenAI-specific `api` override for early-access models, and preserve legacy Realtime defaults for unknown IDs. Token minting follows the same selection rules and rejects Live before requesting unsupported credentials. Extend the realtime v4 specification with optional server WebSocket configuration, per-connection raw-event parsers, and model-wide startup/finalization capabilities. This provider layer supplies connection settings and protocol mapping for server adapters; browser lifecycle and UI integration belong to the core runtime and framework hooks.

  Preserve Realtime client event IDs for session updates and audio appends, and correlate server errors with the originating client event.

## 4.0.14

### Patch Changes

- 5ec21a6: fix: reject unsupported batch request types
- 7469a3b: feat: support image generation requests in batches

## 4.0.13

### Patch Changes

- 9942196: feat: add batch cancel and list APIs

## 4.0.12

### Patch Changes

- 912fb01: feat: add batch cancel and list APIs

## 4.0.11

### Patch Changes

- a4ba394: feat: support per-request models in batch
- 45099da: Retry unclassified empty image results, preserve retry-attempt accounting, add provider-independent result retryability classification, and mark Google and Google Vertex prompt blocks as terminal.

## 4.0.10

### Patch Changes

- 5190b67: feat(provider): extend the FilesV4 interface with optional `getFileMetadata`, `downloadFile` (streaming), and `deleteFile` operations, plus `abortSignal`/`headers` call options and a `{ type: 'stream' }` upload data variant; upload results now expose `byteSize`, `createdAt`, and `expiresAt` (also surfaced by the core `uploadFile()` helper, which now forwards `abortSignal`/`headers`); add `postMultipartStreamToApi` (streaming multipart uploads with deterministic part ordering and failure-path stream teardown), `deleteFromApi`, and `createBinaryStreamResponseHandler` to provider-utils

## 4.0.9

### Patch Changes

- aa45741: fix(provider/anthropic): preserve native message batch request counts in provider metadata and support the full language-model option surface in batch requests

## 4.0.8

### Patch Changes

- 591d25b: feat: add batch completion webhooks. `experimental_startTextBatch` accepts a `webhookUrl`, and the gateway provider registers it through the batch `callbackUrl` contract and exports typed async-job metadata. Direct Anthropic and OpenAI batch providers return an unsupported warning when the option is provided.

## 4.0.7

### Patch Changes

- ad6a650: feat(video): allow `aspectRatio: 'adaptive'` on `generateVideo`

  Some video models derive the output ratio from the input and reject explicit
  `{width}:{height}` values — BytePlus Seedance 2.5 does this for first-frame,
  first-and-last-frame, editing, and extension tasks. `aspectRatio` on
  `VideoModelV3CallOptions`, `VideoModelV4CallOptions`, and
  `experimental_generateVideo` is now `` `${number}:${number}` | 'adaptive' ``, so
  those calls no longer need a type assertion. Support is provider-specific.

## 4.0.6

### Patch Changes

- 3469d0c: feat: add batch APIs

## 4.0.5

### Patch Changes

- 79e133c: async APIs for generateVideo (poll, webhook)

  Adds an asynchronous start/status flow to the experimental video model
  interface (`VideoModelV4`): models may now implement `doStart`, `doStatus`,
  and `handleWebhookOption` instead of (or in addition to) `doGenerate`, and
  `experimental_generateVideo` accepts `poll` and `webhook` options to
  orchestrate completion via polling or webhooks. Polling configuration can use
  a custom delay implementation for durable workflow compatibility.

## 4.0.4

### Patch Changes

- 1e2f324: feat: add experimental speech translation model specification (`Experimental_SpeechTranslationModelV4`) and `experimental_streamTranslate` for streaming speech-to-speech translation

## 4.0.3

### Patch Changes

- 0f93c57: feat (video): support video (not just image) reference inputs in `inputReferences` for reference-to-video generation

## 4.0.2

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.

## 4.0.1

### Patch Changes

- 0274f34: feat (video): add first-class `frameImages` and `inputReferences` call options for video generation

## 4.0.0

### Major Changes

- f7d4f01: feat(provider): add support for `reasoning-file` type for files that are part of reasoning
- 776b617: feat(provider): adding new 'custom' content type
- 34bd95d: feat(ai): add support for uploading provider skills using the provider references abstraction
- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.
- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider
- 3887c70: feat(provider): add new top-level reasoning parameter to spec and support it in `generateText` and `streamText`
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 8359612: Start v7 pre-release
- 5463d0d: feat(provider): align tool result output content file part types with top-level message file part types

### Patch Changes

- 1f509d4: fix(ai): force template check on 'kind' param
- 176466a: chore(provider): align V4 model return types to have their own definitions across all model interfaces
- 5c2a5a2: fix(provider): fix v4 spec to not use shared v3 types
- 9f0e36c: trigger release for all packages after provenance setup
- 008271d: feat(openai-compatible): emit warning when using kebab-case instead of camelCase
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- 0c4c275: trigger initial canary release
- 6fd51c0: fix(provider): preserve error type prefix in getErrorMessage
- ce769dd: feat(provider): add experimental Realtime API support for voice conversations

  Adds first-class support for realtime (speech-to-speech) APIs:

  - `Experimental_RealtimeModelV4` spec in `@ai-sdk/provider` with normalized event types and factory
  - OpenAI, Google, and xAI realtime provider implementations
  - `openai.experimental_realtime()` / `google.experimental_realtime()` / `xai.experimental_realtime()` work in both server and browser
  - `.getToken()` static method on each provider for server-side ephemeral token creation
  - `experimental_getRealtimeToolDefinitions` helper for provider session tool definitions
  - `experimental_useRealtime` hook in `@ai-sdk/react` returning `UIMessage[]` (aligned with `useChat`), with `onToolCall` and `addToolOutput` for client-driven tool execution
  - `inputAudioTranscription` session config for showing transcribed user audio messages when supported by the provider

- e311194: feat(ai): allow passing provider instance to `uploadFile` and `uploadSkill` as shorthand
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- b8396f0: trigger initial beta release
- 0416e3e: feat (video): add first-class `generateAudio` call option
- ff5eba1: feat: roll `image-*` tool output types into their equivalent `file-*` types

## 4.0.0-beta.20

### Patch Changes

- 0416e3e: feat (video): add first-class `generateAudio` call option

## 4.0.0-beta.19

### Patch Changes

- b8396f0: trigger initial beta release

## 4.0.0-canary.18

### Patch Changes

- ce769dd: feat(provider): add experimental Realtime API support for voice conversations

  Adds first-class support for realtime (speech-to-speech) APIs:

  - `Experimental_RealtimeModelV4` spec in `@ai-sdk/provider` with normalized event types and factory
  - OpenAI, Google, and xAI realtime provider implementations
  - `openai.experimental_realtime()` / `google.experimental_realtime()` / `xai.experimental_realtime()` work in both server and browser
  - `.getToken()` static method on each provider for server-side ephemeral token creation
  - `experimental_getRealtimeToolDefinitions` helper for provider session tool definitions
  - `experimental_useRealtime` hook in `@ai-sdk/react` returning `UIMessage[]` (aligned with `useChat`), with `onToolCall` and `addToolOutput` for client-driven tool execution
  - `inputAudioTranscription` session config for showing transcribed user audio messages when supported by the provider

## 4.0.0-canary.17

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.

## 4.0.0-canary.16

### Major Changes

- 5463d0d: feat(provider): align tool result output content file part types with top-level message file part types

## 4.0.0-canary.15

### Patch Changes

- 0c4c275: trigger initial canary release

## 4.0.0-beta.14

### Major Changes

- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type

### Patch Changes

- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles

## 4.0.0-beta.13

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup

## 4.0.0-beta.12

### Patch Changes

- ff5eba1: feat: roll `image-*` tool output types into their equivalent `file-*` types

## 4.0.0-beta.11

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.

## 4.0.0-beta.10

### Patch Changes

- 176466a: chore(provider): align V4 model return types to have their own definitions across all model interfaces

## 4.0.0-beta.9

### Patch Changes

- e311194: feat(ai): allow passing provider instance to `uploadFile` and `uploadSkill` as shorthand

## 4.0.0-beta.8

### Patch Changes

- 34bd95d: feat(ai): add support for uploading provider skills using the provider references abstraction
- 008271d: feat(openai-compatible): emit warning when using kebab-case instead of camelCase

## 4.0.0-beta.7

### Patch Changes

- 6fd51c0: fix(provider): preserve error type prefix in getErrorMessage

## 4.0.0-beta.6

### Patch Changes

- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider

## 4.0.0-beta.5

### Patch Changes

- 1f509d4: fix(ai): force template check on 'kind' param

## 4.0.0-beta.4

### Patch Changes

- 3887c70: feat(provider): add new top-level reasoning parameter to spec and support it in `generateText` and `streamText`

## 4.0.0-beta.3

### Major Changes

- 776b617: feat(provider): adding new 'custom' content type

## 4.0.0-beta.2

### Patch Changes

- f7d4f01: feat(provider): add support for `reasoning-file` type for files that are part of reasoning

## 4.0.0-beta.1

### Patch Changes

- 5c2a5a2: fix(provider): fix v4 spec to not use shared v3 types

## 4.0.0-beta.0

### Major Changes

- 8359612: Start v7 pre-release

## 3.0.8

### Patch Changes

- 7168375: feat (ai, provider): default global provider video model resolution

## 3.0.7

### Patch Changes

- 53f6731: feat (ai, provider): experimental generate video support

## 3.0.6

### Patch Changes

- 2810850: fix(ai): improve type validation error messages with field paths and entity identifiers

## 3.0.5

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package

## 3.0.4

### Patch Changes

- 5c090e7: fix(ai): fix LanguageModelV2ProviderTool type

## 3.0.3

### Patch Changes

- 1b11dcb: chore(ai): include sources in npm package

## 3.0.2

### Patch Changes

- d937c8f: Add Image model middleware support via `wrapImageModel` and `ImageModelV3Middleware`.

## 3.0.1

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`

## 3.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- 0adc679: feat(provider): shared spec v3
- d1bdadb: Added reranking model
- 046aa3b: feat(provider): speech model v3 spec
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- dce03c4: feat: tool input examples
- 2625a04: feat(openai); update spec for mcp approval
- 37c58a0: This release introduces `wrapEmbeddingModel`, a new helper that brings embedding model customization capabilities similar to `wrapLanguageModel`.
- 2b0caef: feat(provider): add preliminary provider executed tool results to language model specification
- 954c356: feat(openai): allow custom names for provider-defined tools
- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- 0c4822d: feat: `EmbeddingModelV3`
- 4c44a5b: fix(spec): allow `undefined` values in `JSONObject` type
- e8109d3: feat: tool execution approval
- ed329cb: feat: `Provider-V3`
- 53f3368: feat(provider): support embedding model call warnings in specification
- 3bd2689: feat: extended token usage
- bb36798: fix(spec): `LanguageModelV3ToolResult["result"]` change from `unknown` to `NonNullable<JSONValue>`
- 8dac895: feat: `LanguageModelV3`
- a755db5: feat(provider): Add SharedV3Warning type
- 475189e: chore(specification): rename EmbeddingModelCallOptions
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- b681d7d: feat: expose usage tokens for 'generateImage' function
- db913bd: fix(google): add thought signature to gemini 3 pro image parts
- 9061dc0: feat: image editing
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- 81d4308: feat: provider-executed dynamic tools
- 9549c9e: chore(specification): extract types
- af3780b: chore(provider): remove providerExecuted from LanguageModelV3ToolResult
- 522f6b8: feat: `ImageModelV3`
- 10d819b: fix(packages/provider): fix CallWarning and allow strings as type
- 3794514: feat: flexible tool output content support
- cbf52cd: feat: expose raw finish reason
- 1bd7d32: feat: tool-specific strict mode

## 3.0.0-beta.32

### Patch Changes

- 475189e: chore(specification): rename EmbeddingModelCallOptions

## 3.0.0-beta.31

### Patch Changes

- 2625a04: feat(openai); update spec for mcp approval

## 3.0.0-beta.30

### Patch Changes

- cbf52cd: feat: expose raw finish reason

## 3.0.0-beta.29

### Patch Changes

- 9549c9e: chore(specification): extract types

## 3.0.0-beta.28

### Patch Changes

- 9061dc0: feat: image editing

## 3.0.0-beta.27

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases

## 3.0.0-beta.26

### Patch Changes

- 3bd2689: feat: extended token usage

## 3.0.0-beta.25

### Patch Changes

- 53f3368: feat(provider): support embedding model call warnings in specification

## 3.0.0-beta.24

### Patch Changes

- dce03c4: feat: tool input examples

## 3.0.0-beta.23

### Patch Changes

- 1bd7d32: feat: tool-specific strict mode

## 3.0.0-beta.22

### Patch Changes

- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool

## 3.0.0-beta.21

### Patch Changes

- 954c356: feat(openai): allow custom names for provider-defined tools

## 3.0.0-beta.20

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings

## 3.0.0-beta.19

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

## 3.0.0-beta.18

### Patch Changes

- 10d819b: fix(packages/provider): fix CallWarning and allow strings as type

## 3.0.0-beta.17

### Patch Changes

- db913bd: fix(google): add thought signature to gemini 3 pro image parts

## 3.0.0-beta.16

### Patch Changes

- b681d7d: feat: expose usage tokens for 'generateImage' function

## 3.0.0-beta.15

### Patch Changes

- bb36798: fix(spec): `LanguageModelV3ToolResult["result"]` change from `unknown` to `NonNullable<JSONValue>`

## 3.0.0-beta.14

### Patch Changes

- af3780b: chore(provider): remove providerExecuted from LanguageModelV3ToolResult

## 3.0.0-beta.13

### Patch Changes

- 37c58a0: This release introduces `wrapEmbeddingModel`, a new helper that brings embedding model customization capabilities similar to `wrapLanguageModel`.

## 3.0.0-beta.12

### Patch Changes

- d1bdadb: Added reranking model

## 3.0.0-beta.11

### Patch Changes

- 4c44a5b: fix(spec): allow `undefined` values in `JSONObject` type

## 3.0.0-beta.10

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3

## 3.0.0-beta.9

### Patch Changes

- a755db5: feat(provider): Add SharedV3Warning type

## 3.0.0-beta.8

### Patch Changes

- 3794514: feat: flexible tool output content support

## 3.0.0-beta.7

### Patch Changes

- 81d4308: feat: provider-executed dynamic tools

## 3.0.0-beta.6

### Major Changes

- dee8b05: ai SDK 6 beta

## 2.1.0-beta.5

### Patch Changes

- 046aa3b: feat(provider): speech model v3 spec
- e8109d3: feat: tool execution approval

## 2.1.0-beta.4

### Patch Changes

- 0adc679: feat(provider): shared spec v3
- 2b0caef: feat(provider): add preliminary provider executed tool results to language model specification

## 2.1.0-beta.3

### Patch Changes

- 8dac895: feat: `LanguageModelV3`

## 2.1.0-beta.2

### Patch Changes

- ed329cb: feat: `Provider-V3`
- 522f6b8: feat: `ImageModelV3`

## 2.1.0-beta.1

### Patch Changes

- 0c4822d: feat: `EmbeddingModelV3`

## 2.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

## 2.0.0

### Major Changes

- 742b7be: feat: forward id, streaming start, streaming end of content blocks
- 7cddb72: refactoring (provider): collapse provider defined tools into single definition
- ccce59b: feat (provider): support changing provider, model, supportedUrls in middleware
- e2b9e4b: feat (provider): add name for provider defined tools for future validation
- 95857aa: chore: restructure language model supported urls
- 6f6bb89: chore (provider): cleanup request and rawRequest (language model v2)
- d1a1aa1: chore (provider): merge rawRequest into request (language model v2)
- 63f9e9b: chore (provider,ai): tools have input/output instead of args,result
- d5f588f: AI SDK 5
- b6b43c7: chore: move warnings into stream-start part (spec)
- 411e483: chore (provider): refactor usage (language model v2)
- abf9a79: chore: rename mimeType to mediaType
- 14c9410: chore: refactor file towards source pattern (spec)
- e86be6f: chore: remove logprobs
- 0d06df6: chore (ai): remove v1 providers
- d9c98f4: chore: refactor reasoning parts (spec)
- a3f768e: chore: restructure reasoning support
- 7435eb5: feat: upgrade speech models to v2 specification
- 0054544: chore: refactor source parts (spec)
- 9e9c809: chore: refactor tool call and tool call delta parts (spec)
- 32831c6: chore: refactor text parts (spec)
- 6dc848c: chore (provider): remove image parts
- d0f9495: chore: refactor file parts (spec)
- 7979f7f: feat (provider): support reasoning tokens, cached input tokens, total token in usage information
- 44f4aba: feat: upgrade transcription models to v2 specification
- 7ea4132: chore: remove object generation mode
- 023ba40: feat (provider): support arbitrary media types in tool results
- e030615: chore (provider): remove prompt type from language model v2 spec
- 5e57fae: refactoring (provider): restructure tool result output
- c57e248: chore (provider): remove mode
- 3795467: chore: return content array from doGenerate (spec)
- 1766ede: chore: rename maxTokens to maxOutputTokens
- 33f4a6a: chore (provider): rename providerMetadata inputs to providerOptions

### Patch Changes

- dc714f3: release alpha.4
- b5da06a: update to LanguageModelV2ProviderDefinedClientTool to add server side tool later on
- 48d257a: release alpha.15
- 0d2c085: chore (provider): tweak provider definition
- 9222aeb: release alpha.8
- e2aceaf: feat: add raw chunk support
- 7b3ae3f: chore (provider): change getSupportedUrls to supportedUrls (language model v2)
- a166433: feat: add transcription with experimental_transcribe
- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- a8c8bd5: feat(embed-many): respect supportsParallelCalls & concurrency
- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- 2e13791: feat(anthropic): add server-side web search support
- 472524a: spec (ai): add provider options to tools
- dd3ff01: chore: add language setting to speechv2
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- 0a87932: core (ai): change transcription model mimeType to mediaType
- c4a2fec: chore (provider): extract shared provider options and metadata (spec)
- 79457bd: chore (provider): extract LanguageModelV2File
- 8aa9e20: feat: add speech with experimental_generateSpeech
- 4617fab: chore(embedding-models): remove remaining settings
- cb68df0: feat: add transcription and speech model support to provider registry
- ad80501: chore (provider): allow both binary and base64 file content (spec)

  Before

  ```ts
  import { convertUint8ArrayToBase64 } from "@ai-sdk/provider-utils";

  // Had to manually convert binary data to base64
  const fileData = new Uint8Array([0, 1, 2, 3]);
  const filePart = {
    type: "file",
    mediaType: "application/pdf",
    data: convertUint8ArrayToBase64(fileData), // Required conversion
  };
  ```

  After

  ```ts
  // Can use binary data directly
  const fileData = new Uint8Array([0, 1, 2, 3]);
  const filePart = {
    type: "file",
    mediaType: "application/pdf",
    data: fileData, // Direct Uint8Array support
  };
  ```

- 68ecf2f: release alpha.13
- 6b98118: release alpha.3
- 3f2f00c: feat: `ImageModelV2#maxImagesPerCall` can be set to a function that returns a `number` or `undefined`, optionally as a promise

  pull request: https://github.com/vercel/ai/pull/6343

- 9bd5ab5: feat (provider): add providerMetadata to ImageModelV2 interface (#5977)

  The `experimental_generateImage` method from the `ai` package now returnes revised prompts for OpenAI's image models.

  ```js
  const prompt = "Santa Claus driving a Cadillac";

  const { providerMetadata } = await experimental_generateImage({
    model: openai.image("dall-e-3"),
    prompt,
  });

  const revisedPrompt = providerMetadata.openai.images[0]?.revisedPrompt;

  console.log({
    prompt,
    revisedPrompt,
  });
  ```

- 5c56081: release alpha.7
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- 26535e0: release alpha.2
- 393138b: feat(embedding-model-v2): add providerOptions
- 7182d14: Remove `Experimental_LanguageModelV2Middleware` type
- c1e6647: release alpha.11
- 811dff3: release alpha.9
- f10304b: feat(tool-calling): don't require the user to have to pass parameters
- 27deb4d: feat (provider/gateway): Add providerMetadata to embeddings response
- c4df419: release alpha.10

## 2.0.0-beta.2

### Patch Changes

- 27deb4d: feat (provider/gateway): Add providerMetadata to embeddings response

## 2.0.0-beta.1

### Major Changes

- 742b7be: feat: forward id, streaming start, streaming end of content blocks
- 7cddb72: refactoring (provider): collapse provider defined tools into single definition
- ccce59b: feat (provider): support changing provider, model, supportedUrls in middleware
- e2b9e4b: feat (provider): add name for provider defined tools for future validation
- 0d06df6: chore (ai): remove v1 providers
- 7435eb5: feat: upgrade speech models to v2 specification
- 44f4aba: feat: upgrade transcription models to v2 specification
- 023ba40: feat (provider): support arbitrary media types in tool results
- 5e57fae: refactoring (provider): restructure tool result output

### Patch Changes

- 472524a: spec (ai): add provider options to tools
- dd3ff01: chore: add language setting to speechv2
- cb68df0: feat: add transcription and speech model support to provider registry

## 2.0.0-alpha.15

### Patch Changes

- 48d257a: release alpha.15

## 2.0.0-alpha.14

### Major Changes

- 63f9e9b: chore (provider,ai): tools have input/output instead of args,result

### Patch Changes

- b5da06a: update to LanguageModelV2ProviderDefinedClientTool to add server side tool later on
- 2e13791: feat(anthropic): add server-side web search support

## 2.0.0-alpha.13

### Patch Changes

- 68ecf2f: release alpha.13

## 2.0.0-alpha.12

### Patch Changes

- e2aceaf: feat: add raw chunk support

## 2.0.0-alpha.11

### Patch Changes

- c1e6647: release alpha.11

## 2.0.0-alpha.10

### Patch Changes

- c4df419: release alpha.10

## 2.0.0-alpha.9

### Patch Changes

- 811dff3: release alpha.9

## 2.0.0-alpha.8

### Patch Changes

- 9222aeb: release alpha.8

## 2.0.0-alpha.7

### Patch Changes

- 5c56081: release alpha.7

## 2.0.0-alpha.6

### Patch Changes

- 0d2c085: chore (provider): tweak provider definition

## 2.0.0-alpha.4

### Patch Changes

- dc714f3: release alpha.4

## 2.0.0-alpha.3

### Patch Changes

- 6b98118: release alpha.3

## 2.0.0-alpha.2

### Patch Changes

- 26535e0: release alpha.2

## 2.0.0-alpha.1

### Patch Changes

- 3f2f00c: feat: `ImageModelV2#maxImagesPerCall` can be set to a function that returns a `number` or `undefined`, optionally as a promise

  pull request: https://github.com/vercel/ai/pull/6343

## 2.0.0-canary.14

### Major Changes

- 7979f7f: feat (provider): support reasoning tokens, cached input tokens, total token in usage information

### Patch Changes

- a8c8bd5: feat(embed-many): respect supportsParallelCalls & concurrency

## 2.0.0-canary.13

### Patch Changes

- 9bd5ab5: feat (provider): add providerMetadata to ImageModelV2 interface (#5977)

  The `experimental_generateImage` method from the `ai` package now returnes revised prompts for OpenAI's image models.

  ```js
  const prompt = "Santa Claus driving a Cadillac";

  const { providerMetadata } = await experimental_generateImage({
    model: openai.image("dall-e-3"),
    prompt,
  });

  const revisedPrompt = providerMetadata.openai.images[0]?.revisedPrompt;

  console.log({
    prompt,
    revisedPrompt,
  });
  ```

## 2.0.0-canary.12

### Patch Changes

- 7b3ae3f: chore (provider): change getSupportedUrls to supportedUrls (language model v2)

## 2.0.0-canary.11

### Major Changes

- e030615: chore (provider): remove prompt type from language model v2 spec

### Patch Changes

- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- 4617fab: chore(embedding-models): remove remaining settings

## 2.0.0-canary.10

### Major Changes

- a3f768e: chore: restructure reasoning support

### Patch Changes

- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`

## 2.0.0-canary.9

### Major Changes

- e86be6f: chore: remove logprobs

## 2.0.0-canary.8

### Major Changes

- 95857aa: chore: restructure language model supported urls
- 7ea4132: chore: remove object generation mode

## 2.0.0-canary.7

### Major Changes

- b6b43c7: chore: move warnings into stream-start part (spec)
- 3795467: chore: return content array from doGenerate (spec)

### Patch Changes

- 8aa9e20: feat: add speech with experimental_generateSpeech

## 2.0.0-canary.6

### Major Changes

- 14c9410: chore: refactor file towards source pattern (spec)
- d9c98f4: chore: refactor reasoning parts (spec)
- 0054544: chore: refactor source parts (spec)
- 9e9c809: chore: refactor tool call and tool call delta parts (spec)
- 32831c6: chore: refactor text parts (spec)
- d0f9495: chore: refactor file parts (spec)

### Patch Changes

- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- c4a2fec: chore (provider): extract shared provider options and metadata (spec)
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- 393138b: feat(embedding-model-v2): add providerOptions
- 7182d14: Remove `Experimental_LanguageModelV2Middleware` type

## 2.0.0-canary.5

### Major Changes

- 411e483: chore (provider): refactor usage (language model v2)
- ad80501: chore (provider): allow both binary and base64 file content (spec)
- 1766ede: chore: rename maxTokens to maxOutputTokens

### Patch Changes

- 79457bd: chore (provider): extract LanguageModelV2File
- f10304b: feat(tool-calling): don't require the user to have to pass parameters

## 2.0.0-canary.4

### Major Changes

- 6f6bb89: chore (provider): cleanup request and rawRequest (language model v2)

## 2.0.0-canary.3

### Major Changes

- d1a1aa1: chore (provider): merge rawRequest into request (language model v2)

## 2.0.0-canary.2

### Major Changes

- abf9a79: chore: rename mimeType to mediaType
- 6dc848c: chore (provider): remove image parts

### Patch Changes

- a166433: feat: add transcription with experimental_transcribe
- 0a87932: core (ai): change transcription model mimeType to mediaType

## 2.0.0-canary.1

### Major Changes

- c57e248: chore (provider): remove mode
- 33f4a6a: chore (provider): rename providerMetadata inputs to providerOptions

## 2.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

## 1.1.0

### Minor Changes

- 5bc638d: AI SDK 4.2

## 1.0.12

### Patch Changes

- 0bd5bc6: feat (ai): support model-generated files

## 1.0.11

### Patch Changes

- 2e1101a: feat (provider/openai): pdf input support

## 1.0.10

### Patch Changes

- e1d3d42: feat (ai): expose raw response body in generateText and generateObject

## 1.0.9

### Patch Changes

- ddf9740: feat (ai): add anthropic reasoning

## 1.0.8

### Patch Changes

- 2761f06: fix (ai/provider): publish with LanguageModelV1Source

## 1.0.7

### Patch Changes

- d89c3b9: feat (provider): add image model support to provider specification

## 1.0.6

### Patch Changes

- 3a58a2e: feat (ai/core): throw NoImageGeneratedError from generateImage when no predictions are returned.

## 1.0.5

### Patch Changes

- 0a699f1: feat: add reasoning token support

## 1.0.4

### Patch Changes

- 19a2ce7: feat (provider): add message option to UnsupportedFunctionalityError
- 6337688: feat: change image generation errors to warnings

## 1.0.3

### Patch Changes

- 5ed5e45: chore (config): Use ts-library.json tsconfig for no-UI libs.

## 1.0.2

### Patch Changes

- 09a9cab: feat (ai/core): add experimental generateImage function

## 1.0.1

### Patch Changes

- b446ae5: feat (provider): Define type for ObjectGenerationMode.

## 1.0.0

### Major Changes

- b469a7e: chore: remove isXXXError methods
- c0ddc24: chore (ai): remove toJSON method from AI SDK errors

## 1.0.0-canary.0

### Major Changes

- b469a7e: chore: remove isXXXError methods
- c0ddc24: chore (ai): remove toJSON method from AI SDK errors

## 0.0.26

### Patch Changes

- aa98cdb: chore: more flexible dependency versioning
- 1486128: feat: add supportsUrl to language model specification
- 7b937c5: feat (provider-utils): improve id generator robustness
- 3b1b69a: feat: provider-defined tools
- 811a317: feat (ai/core): multi-part tool results (incl. images)

## 0.0.25

### Patch Changes

- b9b0d7b: feat (ai): access raw request body

## 0.0.24

### Patch Changes

- d595d0d: feat (ai/core): file content parts

## 0.0.23

### Patch Changes

- 03313cd: feat (ai): expose response id, response model, response timestamp in telemetry and api
- 3be7c1c: fix (provider/anthropic): support prompt caching on assistant messages

## 0.0.22

### Patch Changes

- 26515cb: feat (ai/provider): introduce ProviderV1 specification

## 0.0.21

### Patch Changes

- f2c025e: feat (ai/core): prompt validation

## 0.0.20

### Patch Changes

- 6ac355e: feat (provider/anthropic): add cache control support

## 0.0.19

### Patch Changes

- dd4a0f5: fix (ai/provider): remove invalid check in isJSONParseError

## 0.0.18

### Patch Changes

- 4bd27a9: chore (ai/provider): refactor type validation

## 0.0.17

### Patch Changes

- 029af4c: feat (ai/core): support schema name & description in generateObject & streamObject

## 0.0.16

### Patch Changes

- d58517b: feat (ai/openai): structured outputs

## 0.0.15

### Patch Changes

- 96aed25: fix (ai/provider): release new version

## 0.0.14

### Patch Changes

- a8d1c9e9: feat (ai/core): parallel image download

## 0.0.13

### Patch Changes

- 2b9da0f0: feat (core): support stopSequences setting.
- a5b58845: feat (core): support topK setting
- 4aa8deb3: feat (provider): support responseFormat setting in provider api
- 13b27ec6: chore (ai/core): remove grammar mode

## 0.0.12

### Patch Changes

- b7290943: feat (ai/core): add token usage to embed and embedMany

## 0.0.11

### Patch Changes

- 5edc6110: feat (provider): add headers support to language and embedding model spec

## 0.0.10

### Patch Changes

- 102ca22f: fix (@ai-sdk/provider): fix TypeValidationError.isTypeValidationError

## 0.0.9

### Patch Changes

- 09295e2e: feat (@ai-sdk/provider): add DownloadError

## 0.0.8

### Patch Changes

- f39c0dd2: feat (provider): add toolChoice to language model specification

## 0.0.7

### Patch Changes

- 8e780288: feat (ai/provider): add "unknown" finish reason (for models that don't provide a finish reason)

## 0.0.6

### Patch Changes

- 6a50ac4: feat (provider): add additional error types

## 0.0.5

### Patch Changes

- 0f6bc4e: feat (ai/core): add embed function

## 0.0.4

### Patch Changes

- 325ca55: feat (ai/core): improve image content part error message

## 0.0.3

### Patch Changes

- 41d5736: ai/core: re-expose language model types.

## 0.0.2

### Patch Changes

- d6431ae: ai/core: add logprobs support (thanks @SamStenner for the contribution)
- 25f3350: ai/core: add support for getting raw response headers.

## 0.0.1

### Patch Changes

- eb150a6: ai/core: remove scaling of setting values (breaking change). If you were using the temperature, frequency penalty, or presence penalty settings, you need to update the providers and adjust the setting values.
