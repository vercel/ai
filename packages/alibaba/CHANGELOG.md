# @ai-sdk/alibaba

## 2.0.111

### Patch Changes

- Updated dependencies [b6942d3]
  - @ai-sdk/provider-utils@5.0.99

## 2.0.110

### Patch Changes

- Updated dependencies [9bd9af3]
- Updated dependencies [07cec96]
  - @ai-sdk/provider-utils@5.0.98

## 2.0.109

### Patch Changes

- Updated dependencies [645ac88]
- Updated dependencies [e281018]
  - @ai-sdk/provider-utils@5.0.97

## 2.0.108

### Patch Changes

- 35de659: feat(alibaba): support audio file parts as `input_audio` content
- Updated dependencies [d4d07c1]
- Updated dependencies [38a108e]
  - @ai-sdk/provider-utils@5.0.96

## 2.0.107

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/provider-utils@5.0.95

## 2.0.106

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42

## 2.0.105

### Patch Changes

- fcf320a: Add model-aware typed `providerOptions` across all model types for Tier 3 providers.
- Updated dependencies [0aa9b3f]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 2.0.104

### Patch Changes

- Updated dependencies [9ac8756]
  - @ai-sdk/provider-utils@5.0.92

## 2.0.103

### Patch Changes

- 653886c: feat(alibaba): HappyWan video models, audio references, and wan3 task options

  - Add `happywan`, `happywan-prime`, and `happywan-prime-us` to the video model catalog (2-45 s, 480P to 1080P).
  - `inputReferences` are typed by their media type, or by file extension for URLs without one, so audio references (`audio/*`, `.mp3`, `.wav`) are sent as `reference_audio` on wan3 models instead of `reference_image`. Inline audio is sent as a data URI. wan2.7 skips audio references with a warning.
  - New wan3 provider options: `referenceTaskType` (`auto`, `reference`, `edit`, `extend`) for video editing and extension, `returnLastFrame`, returned as `providerMetadata.alibaba.lastFrameUrl`, and `outputFormat` (`mp4` or `mov`, returned as `video/quicktime`). Older models ignore them with a warning.
  - `ratio` accepts `21:9`.

- 738d87e: Reduce bundle size by making internal Zod v4 imports tree-shakeable.

## 2.0.102

### Patch Changes

- Updated dependencies [93b8ff6]
  - @ai-sdk/provider-utils@5.0.91

## 2.0.101

### Patch Changes

- Updated dependencies [654dd0d]
  - @ai-sdk/provider-utils@5.0.90

## 2.0.100

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [4c55494]
  - @ai-sdk/provider-utils@5.0.89

## 2.0.99

### Patch Changes

- a9672c3: feat(alibaba): reasoning effort, prompt cache TTL, video input, and `qwen4-max`

  - The top-level `reasoning` option is sent as `reasoning_effort` instead of `enable_thinking` and `thinking_budget`, so it works on newer models such as `qwen4-max`, Qwen 3.8, and the DeepSeek, Kimi, and GLM models on Model Studio, some of which ignore or reject `thinking_budget`. Models with known effort levels map an unsupported value to the nearest accepted one with a warning: Qwen 3.5 to 3.7 (including dated snapshots) map `max` to `xhigh`, and `glm-5.3` accepts only `low`, `high`, and `max`. Older Qwen models that ignore `reasoning_effort` (such as `qwen-plus`, `qwen-flash`, `qwen3-*`, and `qwq-*`) still receive a thinking budget.
  - New `reasoningEffort` provider option, sent as `reasoning_effort` as given.
  - New `promptCacheOptions` provider option, sent as `prompt_cache_options` for automatic caching and a 5-minute or 1-hour cache TTL. `cacheControl` breakpoints also accept `ttl`, and the `cache_creation` split of cache writes by TTL is declared on `AlibabaUsage`.
  - Video file parts (`video/*`) are sent as Alibaba `video_url` content, from a URL or as a base64 data URL. Video URLs are passed to Alibaba instead of being downloaded. Previously every non-image file part threw `UnsupportedFunctionalityError`.
  - `qwen4-max` is added to the model catalog with JSON Schema structured output and `preserveThinking` on by default, as Alibaba documents for the model.

## 2.0.98

### Patch Changes

- 52a423f: Export provider-specific model capability lookup functions with typed model IDs, endpoint-specific capabilities, and provider option descriptions and support, without API requests or configuration.
- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88

## 2.0.97

### Patch Changes

- 2a23133: fix(provider/alibaba): accept video resolution tiers in any letter case

  A resolution tier written in lowercase (`720p`, `1080p`, and `480p` on wan3) was not recognized. On wan2.6 image-to-video it was sent unchanged, and the API failed the task with `resolution 720p is not supported, available ones are ['720P', '1080P']`. On wan2.7 and wan3 it was dropped with an unsupported warning, and the video was generated at the model's default resolution. A tier that differs from a supported one only by letter case is now sent in the API's form. `WIDTHxHEIGHT` values and unsupported tiers behave as before.

- Updated dependencies [f958ef0]
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 2.0.96

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86

## 2.0.95

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85

## 2.0.94

### Patch Changes

- 6ac3b8e: refactor(alibaba): declare model capabilities per model ID
- Updated dependencies [aa7cb79]
  - @ai-sdk/provider-utils@5.0.84

## 2.0.93

### Patch Changes

- Updated dependencies [1d2c2ff]
  - @ai-sdk/provider-utils@5.0.83

## 2.0.92

### Patch Changes

- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 2.0.91

### Patch Changes

- f5fc6ba: Derive known model ID suggestions from each provider's model catalog declarations so catalog updates automatically update autocomplete, while preserving existing suggestions, endpoint-specific model lists, and support for custom model IDs.

## 2.0.90

### Patch Changes

- Updated dependencies [6d50947]
  - @ai-sdk/provider-utils@5.0.81

## 2.0.89

### Patch Changes

- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 2.0.88

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79

## 2.0.87

### Patch Changes

- Updated dependencies [88b9575]
  - @ai-sdk/provider-utils@5.0.78

## 2.0.86

### Patch Changes

- Updated dependencies [9f37b45]
  - @ai-sdk/provider-utils@5.0.77

## 2.0.85

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [cab9c1f]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/provider@4.0.37

## 2.0.84

### Patch Changes

- ba3b32b: Refactor Alibaba model ID logic into a model catalog that declares capabilities and provider options, and generate provider capability documentation from it. Request behavior is unchanged.

## 2.0.83

### Patch Changes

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

## 2.0.82

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74

## 2.0.81

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - @ai-sdk/provider-utils@5.0.73

## 2.0.80

### Patch Changes

- 7716e18: Support promises and synchronous or asynchronous callbacks in provider API key and token settings. Resolve credentials per authenticated request while preserving existing authentication behavior and synchronous credential serialization.

  The experimental OpenAI Live `getServerWebSocketConfig()` method can now resolve asynchronously. Await its result before using the connection settings.

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35

## 2.0.79

### Patch Changes

- 61a315e: fix: map the top-level `reasoning` option consistently across providers

  Providers now resolve reasoning the same way:

  1. A provider-specific reasoning setting in `providerOptions` is sent unchanged. OpenAI no longer drops `providerOptions.openai.reasoningEffort` values that are not in its list for the model, and Fireworks no longer rewrites `providerOptions.fireworks.reasoningEffort`. Fireworks also sends top-level `reasoning` values directly instead of rounding them to `'high'` at most, except for model families known to reject `'none'` (GPT-OSS, GLM-5.3, Muse Spark) or `'minimal'` (Nemotron, Inkling).
  2. Otherwise, `reasoning` maps to the closest level the model supports, rounding down, and rounds up only when there is no lower level. For example, `'xhigh'` now maps to `'high'` instead of `'max'` on Anthropic and Bedrock models without `xhigh` effort, and `'medium'` maps to `'low'` instead of `'high'` on DeepSeek, Kimi K3, and Mistral GLM-5.3 models.
  3. `'none'` on a model that cannot disable reasoning maps to the model's lowest level with a compatibility warning, instead of being dropped or sending a request the API rejects. This affects GPT-6 models without `'none'`, xAI grok-4.5 and later, Groq GPT-OSS, Kimi K3, Perplexity, QuiverAI, Bedrock OpenAI `gpt-oss` models, and Gemini 2.5 Pro (minimum thinking budget). Gemini 3 and Anthropic and Bedrock `between_tools` mappings now emit the compatibility warning too.

  `mapReasoningToProviderEffort` now accepts any `reasoning` value, returns an optional `providerOptionsEffort` unchanged, and rounds levels that are missing from the effort map to the closest supported level. `mapReasoningToProviderBudget` maps `'none'` to the minimum reasoning budget, always returns a budget, and uses the default percentage for levels missing from `budgetPercentages`. `OpenAICompatibleChatConfig` adds an optional `mapReasoning` function for mapping the top-level `reasoning` option.

- Updated dependencies [61a315e]
  - @ai-sdk/provider-utils@5.0.71

## 2.0.78

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70

## 2.0.77

### Patch Changes

- Updated dependencies [e64ed82]
  - @ai-sdk/provider-utils@5.0.69

## 2.0.76

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/provider-utils@5.0.68

## 2.0.75

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33

## 2.0.74

### Patch Changes

- 43ad966: Report `interrupted` when a stream ends cleanly without its provider completion signal, preserving partial output without emitting an error solely for the interruption.

  This applies to OpenAI (Chat, Responses, and Completions), Anthropic, Google (Generate Content and Interactions), Alibaba, Amazon Bedrock Converse, Cohere, DeepSeek, Groq, Hugging Face Responses, Mistral Chat, Moonshot AI, Open Responses, Perplexity, and xAI Responses. It also covers cutoffs in later Anthropic messages and Google automatic continuations.

  **Compatibility notice:** These streams previously fell back to `other` or omitted the finish part. Applications must now handle `interrupted` in finish-reason switches, mappings, and custom validation. Check `finishReason === 'interrupted'` to detect incomplete responses; interruption alone does not trigger error handling.

  Explicit unknown completion reasons still map to `other`. Actual provider, parsing, and transport errors retain their error paths; affected error paths that previously left the finish reason as `other` now report `error`. OpenAI-compatible remains unchanged.

- Updated dependencies [10026d1]
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 2.0.73

### Patch Changes

- 39a776b: Add a shared encodePathSegment helper and use it to encode provider-returned identifiers in credentialed follow-up request paths.
- debdc6a: Defer construction of provider validation schemas until first use to reduce package import time.
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65

## 2.0.72

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 2.0.71

### Patch Changes

- 869601f: fix(openai-compatible, groq, alibaba): put reasoning before text in doGenerate

## 2.0.70

### Patch Changes

- Updated dependencies [60cc252]
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/provider-utils@5.0.63

## 2.0.69

### Patch Changes

- Updated dependencies [0957554]
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 2.0.68

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/provider-utils@5.0.61

## 2.0.67

### Patch Changes

- Updated dependencies [2e89fa4]
  - @ai-sdk/provider-utils@5.0.60

## 2.0.66

### Patch Changes

- d74acd6: Select Wan video request protocols by version. Later Wan 2 minors retain the Wan 2.7 wire format, and future majors or unknown IDs use the current all-in-one media protocol instead of legacy size and reference fields.
- Updated dependencies [9667bf2]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 2.0.65

### Patch Changes

- 5cf13d2: feat: map the top level embedding dimensions to provider settings
- Updated dependencies [4dbc902]
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 2.0.64

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 2.0.63

### Patch Changes

- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 2.0.62

### Patch Changes

- 268225c: feat(provider): add a portable `max` reasoning level with native provider mappings, compatibility coercions, and budget-based fallback support.

  Compatibility notes:

  - **TypeScript source compatibility:** Adding `max` widens `LanguageModelV4CallOptions['reasoning']` and the derived `ReasoningLevel` type. Third-party providers and consumers with exhaustive switches or `Record<ReasoningLevel, ...>` mappings must handle `max` before upgrading. Ordinary calls using existing reasoning levels remain accepted.
  - **Amazon Bedrock:** Existing Nova 2 calls using portable `reasoning: 'xhigh'` now send `maxReasoningEffort: 'high'` instead of the unsupported `'max'`, and return a compatibility warning. Anthropic and OpenAI Bedrock effort mappings retain their existing `xhigh` behavior. Partial Bedrock reasoning configurations continue to preserve explicit values and derive missing fields; explicit effort/budget overrides and disabled thinking no longer emit warnings for portable mappings that are not sent.
  - **Fireworks:** Existing portable `minimal` and `xhigh` calls keep their request mappings to `low` and `high`, respectively, and now return compatibility warnings in generation and streaming results. Portable `max` maps to `high` with the same warning behavior.

  **Release classification:** This remains a patch changeset under the repository's explicit release policy, which uses patch releases for both fixes and features. The TypeScript source-compatibility caveat for exhaustive consumers is disclosed above. Maintainers can override this classification with a `major` label if they decide to align the provider-spec addition with a future AI SDK major release.

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/provider@4.0.23

## 2.0.61

### Patch Changes

- Updated dependencies [2959d35]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 2.0.60

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 2.0.59

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [ede5b89]
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 2.0.58

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/provider-utils@5.0.51

## 2.0.57

### Patch Changes

- e3605f6: Fix streamed tool calls with missing, blank, or repeated IDs.
- Updated dependencies [e3605f6]
- Updated dependencies [525efc5]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 2.0.56

### Patch Changes

- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - @ai-sdk/provider-utils@5.0.49

## 2.0.55

### Patch Changes

- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48

## 2.0.54

### Patch Changes

- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [771e74b]
  - @ai-sdk/provider-utils@5.0.47

## 2.0.53

### Patch Changes

- Updated dependencies [ffb0e76]
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 2.0.52

### Patch Changes

- 411c865: fix(alibaba): use model-specific structured output modes

## 2.0.51

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45

## 2.0.50

### Patch Changes

- Updated dependencies [0455398]
  - @ai-sdk/provider-utils@5.0.44

## 2.0.49

### Patch Changes

- 7f803af: feat(alibaba): preserve reasoning in multi-turn requests by default on supported models

## 2.0.48

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/provider@4.0.17

## 2.0.47

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/provider@4.0.16

## 2.0.46

### Patch Changes

- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
  - @ai-sdk/provider@4.0.15
  - @ai-sdk/provider-utils@5.0.41

## 2.0.45

### Patch Changes

- 0096850: fix(deepseek): preserve reasoning streams across empty tool-call deltas
- Updated dependencies [5ec21a6]
- Updated dependencies [7469a3b]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/provider@4.0.14
  - @ai-sdk/provider-utils@5.0.40

## 2.0.44

### Patch Changes

- Updated dependencies [9942196]
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/provider-utils@5.0.39

## 2.0.43

### Patch Changes

- Updated dependencies [912fb01]
  - @ai-sdk/provider@4.0.12
  - @ai-sdk/provider-utils@5.0.38

## 2.0.42

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [45099da]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/provider-utils@5.0.37

## 2.0.41

### Patch Changes

- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36

## 2.0.40

### Patch Changes

- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35

## 2.0.39

### Patch Changes

- Updated dependencies [aa45741]
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 2.0.38

### Patch Changes

- Updated dependencies [90192f1]
  - @ai-sdk/provider-utils@5.0.33

## 2.0.37

### Patch Changes

- Updated dependencies [3e125ba]
  - @ai-sdk/provider-utils@5.0.32

## 2.0.36

### Patch Changes

- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/provider-utils@5.0.31

## 2.0.35

### Patch Changes

- 3789213: feat(provider/alibaba): support wan3 all-in-one video generation
- 2214258: Prevent negative text output token counts when providers report reasoning tokens. Perplexity reasoning tokens are now treated as separate from completion tokens.
- Updated dependencies [591d25b]
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 2.0.34

### Patch Changes

- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29

## 2.0.33

### Patch Changes

- e6087c9: fix: handle empty string tool call IDs
- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28

## 2.0.32

### Patch Changes

- 0d96385: fix(alibaba): omit historical reasoning from assistant content in multi-turn requests

## 2.0.31

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27

## 2.0.30

### Patch Changes

- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26

## 2.0.29

### Patch Changes

- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25

## 2.0.28

### Patch Changes

- 15dce62: fix(alibaba): preserve unmapped usage fields in `usage.raw`

  Alibaba's usage was parsed with strict `z.object` schemas, so any field the
  provider does not explicitly map was dropped before reaching `usage.raw` —
  including `prompt_tokens_details.cache_type`, which names the caching mode and
  therefore the rate a cache read is billed at. Usage is now parsed loosely,
  nested objects included, matching what the anthropic provider does.

  A response carrying no usage now maps to a fully null usage object rather than
  one with `noCache` and `cacheWrite` zeroed and every other field undefined.

  This provider no longer depends on `@ai-sdk/openai-compatible`. It implements
  its own language model rather than building on the shared one, but still
  reached into that package's internals for usage conversion, tool preparation
  and finish-reason mapping. Those now live in the provider, alongside the
  equivalents in `@ai-sdk/deepseek`, `@ai-sdk/groq`, `@ai-sdk/mistral` and
  `@ai-sdk/xai`. Behavior is unchanged.

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24

## 2.0.27

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - @ai-sdk/openai-compatible@3.0.25
  - @ai-sdk/provider-utils@5.0.23

## 2.0.26

### Patch Changes

- Updated dependencies [2b60826]
  - @ai-sdk/provider-utils@5.0.22
  - @ai-sdk/openai-compatible@3.0.24

## 2.0.25

### Patch Changes

- 1bec07d: Fix streamed tool calls with non-zero, non-contiguous, reused, or missing indexes.
- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21
  - @ai-sdk/openai-compatible@3.0.23

## 2.0.24

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - @ai-sdk/openai-compatible@3.0.22

## 2.0.23

### Patch Changes

- 79e133c: async APIs for generateVideo (poll, webhook)

  Adds an asynchronous start/status flow to the experimental video model
  interface (`VideoModelV4`): models may now implement `doStart`, `doStatus`,
  and `handleWebhookOption` instead of (or in addition to) `doGenerate`, and
  `experimental_generateVideo` accepts `poll` and `webhook` options to
  orchestrate completion via polling or webhooks. Polling configuration can use
  a custom delay implementation for durable workflow compatibility.

- Updated dependencies [79e133c]
  - @ai-sdk/provider@4.0.5
  - @ai-sdk/openai-compatible@3.0.21
  - @ai-sdk/provider-utils@5.0.19

## 2.0.22

### Patch Changes

- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - @ai-sdk/openai-compatible@3.0.20

## 2.0.21

### Patch Changes

- Updated dependencies [fa95504]
  - @ai-sdk/provider-utils@5.0.17
  - @ai-sdk/openai-compatible@3.0.19

## 2.0.20

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - @ai-sdk/openai-compatible@3.0.18

## 2.0.19

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15
  - @ai-sdk/openai-compatible@3.0.17

## 2.0.18

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - @ai-sdk/openai-compatible@3.0.16

## 2.0.17

### Patch Changes

- Updated dependencies [1e2f324]
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/openai-compatible@3.0.15
  - @ai-sdk/provider-utils@5.0.13

## 2.0.16

### Patch Changes

- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
  - @ai-sdk/provider-utils@5.0.12
  - @ai-sdk/openai-compatible@3.0.14

## 2.0.15

### Patch Changes

- Updated dependencies [8b52503]
  - @ai-sdk/openai-compatible@3.0.13

## 2.0.14

### Patch Changes

- Updated dependencies [cd06458]
  - @ai-sdk/provider-utils@5.0.11
  - @ai-sdk/openai-compatible@3.0.12

## 2.0.13

### Patch Changes

- Updated dependencies [0b61267]
  - @ai-sdk/openai-compatible@3.0.11

## 2.0.12

### Patch Changes

- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10
  - @ai-sdk/openai-compatible@3.0.10

## 2.0.11

### Patch Changes

- 4be62c1: fix(provider-utils): validate provider-response URLs in `getFromApi`

  `getFromApi` now has a `validateUrl` flag. It is optional so existing callers keep compiling (omitting it behaves like `false`, i.e. no validation), but all AI SDK provider packages set it explicitly at every call site so each one makes a visible trust decision. When `true`, the URL is routed through `fetchWithValidatedRedirects` — the same guard used by `downloadBlob` — which rejects private/loopback/link-local targets, re-validates every redirect hop, strips proxy/metadata/cookie request headers, and drops all caller headers except the user-agent on cross-origin redirects (custom API-key headers must not follow a redirect off-origin any more than `Authorization` may); blocked URLs throw `DownloadError`. It is enabled at the image/video/audio download and polling call sites where the URL comes from a provider response body; URLs built from developer-configured endpoints pass `validateUrl: false` and are unaffected.

  A new optional `credentialedOrigin` withholds caller headers unless the URL is same-origin with it, so the API key is not sent to a response-supplied host on a different origin.

  A new optional `trustedOrigin` exempts URLs (and redirect hops) that are same-origin with the developer-configured provider endpoint from target validation, so self-hosted and localhost deployments whose response URLs point back at the configured host keep working; all other hops are still validated.

  Also closes range gaps in `validateDownloadUrl` (IPv4 `224.0.0.0/4` multicast and the TEST-NET documentation ranges `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`; IPv6 documentation ranges `2001:db8::/32` and `3fff::/20`), and follows only the fetch-spec redirect status codes (301/302/303/307/308) — a `Location` header on any other status is not followed. This guard performs string/literal checks only and does not resolve DNS; hostnames that resolve to private addresses and DNS rebinding remain out of scope and must be constrained at the network layer (or by injecting a Node `fetch` that pins the resolved IP at connect time) for server deployments handling untrusted URLs. See `contributing/secure-url-handling.md`.

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9
  - @ai-sdk/openai-compatible@3.0.9

## 2.0.10

### Patch Changes

- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8
  - @ai-sdk/openai-compatible@3.0.8

## 2.0.9

### Patch Changes

- 0f93c57: feat (video): support video (not just image) reference inputs in `inputReferences` for reference-to-video generation
- Updated dependencies [0f93c57]
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/openai-compatible@3.0.7
  - @ai-sdk/provider-utils@5.0.7

## 2.0.8

### Patch Changes

- ac306ed: Fix `StreamingToolCallTracker` finalizing streaming tool calls on parsable partial JSON. Tool calls now only finalize during stream flush, restoring the behavior of #13137: a parsable argument buffer can still be the prefix of a longer argument string, so finalizing early could act on truncated tool inputs.
- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6
  - @ai-sdk/openai-compatible@3.0.6

## 2.0.7

### Patch Changes

- 0c3c7e4: feat(alibaba): support wan2.7 text-to-video and reference-to-video models with the new protocol (`input.media`, `resolution` + `ratio`)

## 2.0.6

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5
  - @ai-sdk/openai-compatible@3.0.5

## 2.0.5

### Patch Changes

- Updated dependencies [c6f5e62]
  - @ai-sdk/provider-utils@5.0.4
  - @ai-sdk/openai-compatible@3.0.4

## 2.0.4

### Patch Changes

- Updated dependencies [8c616f0]
  - @ai-sdk/provider-utils@5.0.3
  - @ai-sdk/openai-compatible@3.0.3

## 2.0.3

### Patch Changes

- 0274f34: feat (video): add first-class `frameImages` and `inputReferences` call options for video generation
- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - @ai-sdk/openai-compatible@3.0.2
  - @ai-sdk/provider-utils@5.0.2

## 2.0.2

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1
  - @ai-sdk/openai-compatible@3.0.1

## 2.0.1

### Patch Changes

- ba6d510: chore: fix deprecated use of zod `.passthrough()`

## 2.0.0

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.
- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider
- 8359612: Start v7 pre-release
- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- 94c6edc: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.
- 38fc777: Add AI Gateway hint to provider READMEs
- 74d520f: feat: migrate providers to support new top-level `reasoning` parameter
- 45b3d76: fix(security): prevent streaming tool calls from finalizing on parsable partial JSON

  Streaming tool call arguments were finalized using `isParsableJson()` as a heuristic for completion. If partial accumulated JSON happened to be valid JSON before all chunks arrived, the tool call would be executed with incomplete arguments. Tool call finalization now only occurs in `flush()` after the stream is fully consumed.

- 811cd8e: fix(provider/alibaba): handle single-item content array cache control
- 9f0e36c: trigger release for all packages after provenance setup
- 58a2ad7: fix: more precise default message for tool execution denial
- f7295cb: revert incorrect fix https://github.com/vercel/ai/pull/13172
- 4ab27b9: chore(alibaba): update v3 specs to v4
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- f807e45: Extract shared `StreamingToolCallTracker` class into `@ai-sdk/provider-utils` to deduplicate streaming tool call handling across OpenAI-compatible providers. Also adds missing `generateId()` fallback for `toolCallId` in Alibaba's `doGenerate` path and ensures all providers finalize unfinished tool calls during stream flush.
- 0c4c275: trigger initial canary release
- 616bb31: feat(aliababa): add embedding model support
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- b8396f0: trigger initial beta release
- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- 0416e3e: feat (video): add first-class `generateAudio` call option
- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

## 2.0.0-beta.61

### Patch Changes

- 0416e3e: feat (video): add first-class `generateAudio` call option
- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - @ai-sdk/openai-compatible@3.0.0-beta.58
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 2.0.0-beta.60

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/openai-compatible@3.0.0-beta.57
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19

## 2.0.0-canary.59

### Patch Changes

- Updated dependencies [aeda373]
- Updated dependencies [375fdd7]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48
  - @ai-sdk/openai-compatible@3.0.0-canary.56

## 2.0.0-canary.58

### Patch Changes

- Updated dependencies [bae5e2b]
  - @ai-sdk/provider-utils@5.0.0-canary.47
  - @ai-sdk/openai-compatible@3.0.0-canary.55

## 2.0.0-canary.57

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - @ai-sdk/openai-compatible@3.0.0-canary.54
  - @ai-sdk/provider-utils@5.0.0-canary.46

## 2.0.0-canary.56

### Patch Changes

- 616bb31: feat(aliababa): add embedding model support
- Updated dependencies [ee798eb]
- Updated dependencies [daf6637]
  - @ai-sdk/provider-utils@5.0.0-canary.45
  - @ai-sdk/openai-compatible@3.0.0-canary.53

## 2.0.0-canary.55

### Patch Changes

- Updated dependencies [6c93e36]
- Updated dependencies [f617ac2]
  - @ai-sdk/provider-utils@5.0.0-canary.44
  - @ai-sdk/openai-compatible@3.0.0-canary.52

## 2.0.0-canary.54

### Patch Changes

- Updated dependencies [9f1e1ba]
  - @ai-sdk/openai-compatible@3.0.0-canary.51

## 2.0.0-canary.53

### Patch Changes

- 94c6edc: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.

## 2.0.0-canary.52

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - @ai-sdk/openai-compatible@3.0.0-canary.50
  - @ai-sdk/provider-utils@5.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.17

## 2.0.0-canary.51

### Patch Changes

- Updated dependencies [a6617c5]
  - @ai-sdk/provider-utils@5.0.0-canary.42
  - @ai-sdk/openai-compatible@3.0.0-canary.49

## 2.0.0-canary.50

### Patch Changes

- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - @ai-sdk/provider-utils@5.0.0-canary.41
  - @ai-sdk/openai-compatible@3.0.0-canary.48

## 2.0.0-canary.49

### Patch Changes

- Updated dependencies [a7de9c9]
  - @ai-sdk/provider-utils@5.0.0-canary.40
  - @ai-sdk/openai-compatible@3.0.0-canary.47

## 2.0.0-canary.48

### Patch Changes

- Updated dependencies [105f95b]
  - @ai-sdk/provider-utils@5.0.0-canary.39
  - @ai-sdk/openai-compatible@3.0.0-canary.46

## 2.0.0-canary.47

### Patch Changes

- Updated dependencies [ca446f8]
  - @ai-sdk/provider-utils@5.0.0-canary.38
  - @ai-sdk/openai-compatible@3.0.0-canary.45

## 2.0.0-canary.46

### Patch Changes

- Updated dependencies [d848405]
  - @ai-sdk/provider-utils@5.0.0-canary.37
  - @ai-sdk/openai-compatible@3.0.0-canary.44

## 2.0.0-canary.45

### Patch Changes

- Updated dependencies [ca39020]
  - @ai-sdk/provider-utils@5.0.0-canary.36
  - @ai-sdk/openai-compatible@3.0.0-canary.43

## 2.0.0-canary.44

### Patch Changes

- Updated dependencies [f634bac]
  - @ai-sdk/provider-utils@5.0.0-canary.35
  - @ai-sdk/openai-compatible@3.0.0-canary.42

## 2.0.0-canary.43

### Patch Changes

- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
  - @ai-sdk/provider-utils@5.0.0-canary.34
  - @ai-sdk/openai-compatible@3.0.0-canary.41

## 2.0.0-canary.42

### Patch Changes

- Updated dependencies [2427d88]
  - @ai-sdk/provider-utils@5.0.0-canary.33
  - @ai-sdk/openai-compatible@3.0.0-canary.40

## 2.0.0-canary.41

### Patch Changes

- Updated dependencies [5463d0d]
  - @ai-sdk/provider-utils@5.0.0-canary.32
  - @ai-sdk/provider@4.0.0-canary.16
  - @ai-sdk/openai-compatible@3.0.0-canary.39

## 2.0.0-canary.40

### Patch Changes

- Updated dependencies [cd9c311]
  - @ai-sdk/openai-compatible@3.0.0-canary.38

## 2.0.0-canary.39

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/openai-compatible@3.0.0-canary.37
  - @ai-sdk/provider-utils@5.0.0-canary.31
  - @ai-sdk/provider@4.0.0-canary.15

## 2.0.0-beta.38

### Patch Changes

- Updated dependencies [e59c955]
  - @ai-sdk/openai-compatible@3.0.0-beta.36

## 2.0.0-beta.37

### Major Changes

- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- Updated dependencies [08d2129]
- Updated dependencies [04e9009]
  - @ai-sdk/provider-utils@5.0.0-beta.30
  - @ai-sdk/openai-compatible@3.0.0-beta.35

## 2.0.0-beta.36

### Patch Changes

- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [b6783da]
  - @ai-sdk/openai-compatible@3.0.0-beta.34
  - @ai-sdk/provider-utils@5.0.0-beta.29
  - @ai-sdk/provider@4.0.0-beta.14

## 2.0.0-beta.35

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - @ai-sdk/openai-compatible@3.0.0-beta.33
  - @ai-sdk/provider@4.0.0-beta.13
  - @ai-sdk/provider-utils@5.0.0-beta.28

## 2.0.0-beta.34

### Patch Changes

- 58a2ad7: fix: more precise default message for tool execution denial
- Updated dependencies [ab81968]
- Updated dependencies [785fe16]
- Updated dependencies [67df0a0]
- Updated dependencies [befb78c]
- Updated dependencies [0458559]
- Updated dependencies [58a2ad7]
- Updated dependencies [5852c0a]
- Updated dependencies [fc92055]
  - @ai-sdk/openai-compatible@3.0.0-beta.32
  - @ai-sdk/provider-utils@5.0.0-beta.27

## 2.0.0-beta.33

### Patch Changes

- Updated dependencies [2e98477]
- Updated dependencies [bfb756d]
  - @ai-sdk/provider-utils@5.0.0-beta.26
  - @ai-sdk/openai-compatible@3.0.0-beta.31

## 2.0.0-beta.32

### Patch Changes

- Updated dependencies [eea8d98]
  - @ai-sdk/provider-utils@5.0.0-beta.25
  - @ai-sdk/openai-compatible@3.0.0-beta.30

## 2.0.0-beta.31

### Patch Changes

- f807e45: Extract shared `StreamingToolCallTracker` class into `@ai-sdk/provider-utils` to deduplicate streaming tool call handling across OpenAI-compatible providers. Also adds missing `generateId()` fallback for `toolCallId` in Alibaba's `doGenerate` path and ensures all providers finalize unfinished tool calls during stream flush.
- Updated dependencies [f807e45]
  - @ai-sdk/provider-utils@5.0.0-beta.24
  - @ai-sdk/openai-compatible@3.0.0-beta.29

## 2.0.0-beta.30

### Patch Changes

- Updated dependencies [350ea38]
  - @ai-sdk/provider-utils@5.0.0-beta.23
  - @ai-sdk/openai-compatible@3.0.0-beta.28

## 2.0.0-beta.29

### Patch Changes

- Updated dependencies [083947b]
  - @ai-sdk/provider-utils@5.0.0-beta.22
  - @ai-sdk/openai-compatible@3.0.0-beta.27

## 2.0.0-beta.28

### Patch Changes

- Updated dependencies [add1126]
  - @ai-sdk/provider-utils@5.0.0-beta.21
  - @ai-sdk/openai-compatible@3.0.0-beta.26

## 2.0.0-beta.27

### Patch Changes

- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

- Updated dependencies [b3976a2]
- Updated dependencies [ff5eba1]
  - @ai-sdk/provider-utils@5.0.0-beta.20
  - @ai-sdk/openai-compatible@3.0.0-beta.25
  - @ai-sdk/provider@4.0.0-beta.12

## 2.0.0-beta.26

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.

### Patch Changes

- Updated dependencies [ef992f8]
  - @ai-sdk/openai-compatible@3.0.0-beta.24
  - @ai-sdk/provider@4.0.0-beta.11
  - @ai-sdk/provider-utils@5.0.0-beta.19

## 2.0.0-beta.25

### Patch Changes

- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- Updated dependencies [90e2d8a]
  - @ai-sdk/openai-compatible@3.0.0-beta.23
  - @ai-sdk/provider-utils@5.0.0-beta.18

## 2.0.0-beta.24

### Patch Changes

- Updated dependencies [3ae1786]
  - @ai-sdk/provider-utils@5.0.0-beta.17
  - @ai-sdk/openai-compatible@3.0.0-beta.22

## 2.0.0-beta.23

### Patch Changes

- Updated dependencies [176466a]
  - @ai-sdk/provider@4.0.0-beta.10
  - @ai-sdk/openai-compatible@3.0.0-beta.21
  - @ai-sdk/provider-utils@5.0.0-beta.16

## 2.0.0-beta.22

### Patch Changes

- Updated dependencies [e311194]
  - @ai-sdk/provider@4.0.0-beta.9
  - @ai-sdk/openai-compatible@3.0.0-beta.20
  - @ai-sdk/provider-utils@5.0.0-beta.15

## 2.0.0-beta.21

### Patch Changes

- Updated dependencies [34bd95d]
- Updated dependencies [008271d]
  - @ai-sdk/provider@4.0.0-beta.8
  - @ai-sdk/openai-compatible@3.0.0-beta.19
  - @ai-sdk/provider-utils@5.0.0-beta.14

## 2.0.0-beta.20

### Patch Changes

- Updated dependencies [b0c2869]
- Updated dependencies [7e26e81]
  - @ai-sdk/provider-utils@5.0.0-beta.13
  - @ai-sdk/openai-compatible@3.0.0-beta.18

## 2.0.0-beta.19

### Patch Changes

- Updated dependencies [816ff67]
  - @ai-sdk/openai-compatible@3.0.0-beta.17

## 2.0.0-beta.18

### Patch Changes

- Updated dependencies [46d1149]
  - @ai-sdk/provider-utils@5.0.0-beta.12
  - @ai-sdk/openai-compatible@3.0.0-beta.16

## 2.0.0-beta.17

### Patch Changes

- Updated dependencies [6fd51c0]
  - @ai-sdk/provider-utils@5.0.0-beta.11
  - @ai-sdk/provider@4.0.0-beta.7
  - @ai-sdk/openai-compatible@3.0.0-beta.15

## 2.0.0-beta.16

### Patch Changes

- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider
- Updated dependencies [c29a26f]
  - @ai-sdk/openai-compatible@3.0.0-beta.14
  - @ai-sdk/provider-utils@5.0.0-beta.10
  - @ai-sdk/provider@4.0.0-beta.6

## 2.0.0-beta.15

### Patch Changes

- 38fc777: Add AI Gateway hint to provider READMEs
- Updated dependencies [38fc777]
  - @ai-sdk/openai-compatible@3.0.0-beta.13

## 2.0.0-beta.14

### Patch Changes

- Updated dependencies [2e17091]
  - @ai-sdk/provider-utils@5.0.0-beta.9
  - @ai-sdk/openai-compatible@3.0.0-beta.12

## 2.0.0-beta.13

### Patch Changes

- Updated dependencies [986c6fd]
- Updated dependencies [493295c]
  - @ai-sdk/provider-utils@5.0.0-beta.8
  - @ai-sdk/openai-compatible@3.0.0-beta.11

## 2.0.0-beta.12

### Patch Changes

- Updated dependencies [1f509d4]
  - @ai-sdk/provider-utils@5.0.0-beta.7
  - @ai-sdk/provider@4.0.0-beta.5
  - @ai-sdk/openai-compatible@3.0.0-beta.10

## 2.0.0-beta.11

### Patch Changes

- 74d520f: feat: migrate providers to support new top-level `reasoning` parameter
- Updated dependencies [74d520f]
  - @ai-sdk/openai-compatible@3.0.0-beta.9

## 2.0.0-beta.10

### Patch Changes

- Updated dependencies [3887c70]
  - @ai-sdk/provider-utils@5.0.0-beta.6
  - @ai-sdk/provider@4.0.0-beta.4
  - @ai-sdk/openai-compatible@3.0.0-beta.8

## 2.0.0-beta.9

### Patch Changes

- Updated dependencies [776b617]
  - @ai-sdk/provider-utils@5.0.0-beta.5
  - @ai-sdk/provider@4.0.0-beta.3
  - @ai-sdk/openai-compatible@3.0.0-beta.7

## 2.0.0-beta.8

### Patch Changes

- Updated dependencies [61753c3]
  - @ai-sdk/provider-utils@5.0.0-beta.4
  - @ai-sdk/openai-compatible@3.0.0-beta.6

## 2.0.0-beta.7

### Patch Changes

- 811cd8e: fix(provider/alibaba): handle single-item content array cache control

## 2.0.0-beta.6

### Patch Changes

- Updated dependencies [f7d4f01]
  - @ai-sdk/provider-utils@5.0.0-beta.3
  - @ai-sdk/provider@4.0.0-beta.2
  - @ai-sdk/openai-compatible@3.0.0-beta.5

## 2.0.0-beta.5

### Patch Changes

- Updated dependencies [5c2a5a2]
  - @ai-sdk/provider@4.0.0-beta.1
  - @ai-sdk/openai-compatible@3.0.0-beta.4
  - @ai-sdk/provider-utils@5.0.0-beta.2

## 2.0.0-beta.4

### Patch Changes

- Updated dependencies [8f3e1da]
  - @ai-sdk/openai-compatible@3.0.0-beta.3

## 2.0.0-beta.3

### Patch Changes

- 4ab27b9: chore(alibaba): update v3 specs to v4

## 2.0.0-beta.2

### Patch Changes

- 45b3d76: fix(security): prevent streaming tool calls from finalizing on parsable partial JSON

  Streaming tool call arguments were finalized using `isParsableJson()` as a heuristic for completion. If partial accumulated JSON happened to be valid JSON before all chunks arrived, the tool call would be executed with incomplete arguments. Tool call finalization now only occurs in `flush()` after the stream is fully consumed.

- f7295cb: revert incorrect fix https://github.com/vercel/ai/pull/13172
- Updated dependencies [45b3d76]
- Updated dependencies [f7295cb]
  - @ai-sdk/openai-compatible@3.0.0-beta.2

## 2.0.0-beta.1

### Patch Changes

- Updated dependencies [531251e]
  - @ai-sdk/provider-utils@5.0.0-beta.1
  - @ai-sdk/openai-compatible@3.0.0-beta.1

## 2.0.0-beta.0

### Major Changes

- 8359612: Start v7 pre-release

### Patch Changes

- Updated dependencies [8359612]
  - @ai-sdk/openai-compatible@3.0.0-beta.0
  - @ai-sdk/provider@4.0.0-beta.0
  - @ai-sdk/provider-utils@5.0.0-beta.0

## 1.0.10

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19
  - @ai-sdk/openai-compatible@2.0.35

## 1.0.9

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - @ai-sdk/openai-compatible@2.0.34

## 1.0.8

### Patch Changes

- Updated dependencies [89caf28]
  - @ai-sdk/openai-compatible@2.0.33

## 1.0.7

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - @ai-sdk/openai-compatible@2.0.32

## 1.0.6

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16
  - @ai-sdk/openai-compatible@2.0.31

## 1.0.5

### Patch Changes

- 6fe0630: fix(provider/alibaba): fix cache control for non-system messages

## 1.0.4

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15
  - @ai-sdk/openai-compatible@2.0.30

## 1.0.3

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported
- Updated dependencies [99fbed8]
  - @ai-sdk/openai-compatible@2.0.29

## 1.0.2

### Patch Changes

- 4d8c6b9: feat (provider/alibaba): add video generation support

## 1.0.1

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/openai-compatible@2.0.28
  - @ai-sdk/provider-utils@4.0.14

## 1.0.0

### Major Changes

- aa924c7: feat(provider/alibaba): initial alibaba provider
