# @ai-sdk/amazon-bedrock

## 5.0.173

### Patch Changes

- Updated dependencies [7e6a873]
- Updated dependencies [5c5b6c3]
- Updated dependencies [0903de3]
  - @ai-sdk/anthropic@4.0.129
  - @ai-sdk/openai@4.0.145

## 5.0.172

### Patch Changes

- dff6a1a: Send plain text documents as text when citations are enabled, because Bedrock rejects them as bytes.
- Updated dependencies [b6942d3]
- Updated dependencies [a4646a7]
- Updated dependencies [8a979ba]
- Updated dependencies [8e8f022]
  - @ai-sdk/provider-utils@5.0.99
  - @ai-sdk/openai@4.0.144
  - @ai-sdk/anthropic@4.0.128

## 5.0.171

### Patch Changes

- d7838ff: fix(amazon-bedrock): warn when an assistant custom part is removed from the prompt

## 5.0.170

### Patch Changes

- 5d67eaa: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens, and prevent failed schema enforcement from returning executable tool calls.
- Updated dependencies [5d67eaa]
- Updated dependencies [8e9ea21]
- Updated dependencies [98d8322]
- Updated dependencies [fdcbe05]
- Updated dependencies [9bd9af3]
- Updated dependencies [07cec96]
  - @ai-sdk/anthropic@4.0.127
  - @ai-sdk/openai@4.0.143
  - @ai-sdk/provider-utils@5.0.98

## 5.0.169

### Patch Changes

- Updated dependencies [0901a65]
- Updated dependencies [645ac88]
- Updated dependencies [e281018]
- Updated dependencies [3a6896a]
  - @ai-sdk/openai@4.0.142
  - @ai-sdk/provider-utils@5.0.97
  - @ai-sdk/anthropic@4.0.126

## 5.0.168

### Patch Changes

- Updated dependencies [293c920]
  - @ai-sdk/openai@4.0.141

## 5.0.167

### Patch Changes

- Updated dependencies [a32f3bd]
- Updated dependencies [d4d07c1]
- Updated dependencies [38a108e]
  - @ai-sdk/openai@4.0.140
  - @ai-sdk/provider-utils@5.0.96
  - @ai-sdk/anthropic@4.0.125

## 5.0.166

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - @ai-sdk/openai@4.0.139
  - @ai-sdk/anthropic@4.0.124
  - @ai-sdk/provider-utils@5.0.95

## 5.0.165

### Patch Changes

- Updated dependencies [9d97319]
- Updated dependencies [799c600]
  - @ai-sdk/openai@4.0.138
  - @ai-sdk/anthropic@4.0.123

## 5.0.164

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [ea7d695]
- Updated dependencies [759022f]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42
  - @ai-sdk/anthropic@4.0.122
  - @ai-sdk/openai@4.0.137

## 5.0.163

### Patch Changes

- Updated dependencies [96cfeda]
- Updated dependencies [8f41a51]
  - @ai-sdk/openai@4.0.136

## 5.0.162

### Patch Changes

- caf9e56: Add model-aware typed `providerOptions` across all model types for Tier 2 providers.
- Updated dependencies [0aa9b3f]
- Updated dependencies [7827ef1]
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/anthropic@4.0.121
  - @ai-sdk/openai@4.0.135
  - @ai-sdk/provider-utils@5.0.93

## 5.0.161

### Patch Changes

- Updated dependencies [958a7bf]
- Updated dependencies [9ac8756]
- Updated dependencies [d18fcc9]
- Updated dependencies [ae3beec]
- Updated dependencies [d3ac4a7]
- Updated dependencies [6cba764]
- Updated dependencies [d3ac4a7]
- Updated dependencies [9019102]
  - @ai-sdk/openai@4.0.134
  - @ai-sdk/provider-utils@5.0.92
  - @ai-sdk/anthropic@4.0.120

## 5.0.160

### Patch Changes

- 6df3f0b: chore: remove unnecessary template expression

## 5.0.159

### Patch Changes

- 93b8ff6: chore: remove unnecessary type arguments
- Updated dependencies [93b8ff6]
  - @ai-sdk/provider-utils@5.0.91
  - @ai-sdk/anthropic@4.0.119
  - @ai-sdk/openai@4.0.133

## 5.0.158

### Patch Changes

- Updated dependencies [654dd0d]
- Updated dependencies [8686d07]
  - @ai-sdk/provider-utils@5.0.90
  - @ai-sdk/anthropic@4.0.118
  - @ai-sdk/openai@4.0.132

## 5.0.157

### Patch Changes

- Updated dependencies [9415f5c]
  - @ai-sdk/anthropic@4.0.117

## 5.0.156

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [4c55494]
  - @ai-sdk/anthropic@4.0.116
  - @ai-sdk/openai@4.0.131
  - @ai-sdk/provider-utils@5.0.89

## 5.0.155

### Patch Changes

- Updated dependencies [710c9e5]
- Updated dependencies [67f696f]
  - @ai-sdk/openai@4.0.130
  - @ai-sdk/anthropic@4.0.115

## 5.0.154

### Patch Changes

- Updated dependencies [52a423f]
  - @ai-sdk/anthropic@4.0.114
  - @ai-sdk/openai@4.0.129
  - @ai-sdk/provider-utils@5.0.88

## 5.0.153

### Patch Changes

- f82fe83: feat(amazon-bedrock): add Amazon Ergo 1.0 (`us.amazon.ergo-1.0`, `global.amazon.ergo-1.0`) on the Converse API. The `reasoning` setting is sent as `reasoning.effort`, and the `temperature`, `topP`, and `stopSequences` settings that the model rejects are removed with a warning.
- Updated dependencies [968673e]
  - @ai-sdk/openai@4.0.128

## 5.0.152

### Patch Changes

- Updated dependencies [13b242c]
- Updated dependencies [8246e9a]
- Updated dependencies [f958ef0]
  - @ai-sdk/anthropic@4.0.113
  - @ai-sdk/openai@4.0.127
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 5.0.151

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - @ai-sdk/anthropic@4.0.112
  - @ai-sdk/openai@4.0.126

## 5.0.150

### Patch Changes

- da02251: refactor(amazon-bedrock): declare model capabilities per model ID
- Updated dependencies [55d9909]
  - @ai-sdk/anthropic@4.0.111

## 5.0.149

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - @ai-sdk/openai@4.0.125
  - @ai-sdk/anthropic@4.0.110

## 5.0.148

### Patch Changes

- Updated dependencies [aa7cb79]
- Updated dependencies [47c1403]
- Updated dependencies [2c7a5a0]
  - @ai-sdk/provider-utils@5.0.84
  - @ai-sdk/openai@4.0.124
  - @ai-sdk/anthropic@4.0.109

## 5.0.147

### Patch Changes

- Updated dependencies [ad5f2ad]
- Updated dependencies [c3ee424]
  - @ai-sdk/anthropic@4.0.108
  - @ai-sdk/openai@4.0.123

## 5.0.146

### Patch Changes

- Updated dependencies [1d2c2ff]
- Updated dependencies [2af50d0]
  - @ai-sdk/provider-utils@5.0.83
  - @ai-sdk/anthropic@4.0.107
  - @ai-sdk/openai@4.0.122

## 5.0.145

### Patch Changes

- Updated dependencies [1a7440b]
  - @ai-sdk/openai@4.0.121

## 5.0.144

### Patch Changes

- Updated dependencies [ed981f8]
  - @ai-sdk/openai@4.0.120

## 5.0.143

### Patch Changes

- Updated dependencies [5aa836f]
- Updated dependencies [10ff0b1]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - @ai-sdk/openai@4.0.119
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82
  - @ai-sdk/anthropic@4.0.106

## 5.0.142

### Patch Changes

- bd4d721: fix(amazon-bedrock): send `block_binding.prefix_mismatch_behavior` to Bedrock again instead of the deprecated `mismatch_behavior` alias
- f5fc6ba: Derive known model ID suggestions from each provider's model catalog declarations so catalog updates automatically update autocomplete, while preserving existing suggestions, endpoint-specific model lists, and support for custom model IDs.
- Updated dependencies [f5fc6ba]
  - @ai-sdk/anthropic@4.0.105
  - @ai-sdk/openai@4.0.118

## 5.0.141

### Patch Changes

- Updated dependencies [6d50947]
  - @ai-sdk/provider-utils@5.0.81
  - @ai-sdk/openai@4.0.117
  - @ai-sdk/anthropic@4.0.104

## 5.0.140

### Patch Changes

- Updated dependencies [2ebc78b]
- Updated dependencies [2ebc78b]
- Updated dependencies [6eff958]
- Updated dependencies [a279e86]
- Updated dependencies [cb4fa52]
  - @ai-sdk/openai@4.0.116
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38
  - @ai-sdk/anthropic@4.0.103

## 5.0.139

### Patch Changes

- Updated dependencies [5a645e9]
  - @ai-sdk/openai@4.0.115

## 5.0.138

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
  - @ai-sdk/provider-utils@5.0.79
  - @ai-sdk/anthropic@4.0.102
  - @ai-sdk/openai@4.0.114

## 5.0.137

### Patch Changes

- Updated dependencies [22b8158]
- Updated dependencies [88b9575]
  - @ai-sdk/openai@4.0.113
  - @ai-sdk/provider-utils@5.0.78
  - @ai-sdk/anthropic@4.0.101

## 5.0.136

### Patch Changes

- 8420810: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2`, `us.anthropic.claude-fable-5-2`, and `global.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, all five effort levels, no sampling parameters, and no forced tool use

- Updated dependencies [8420810]
- Updated dependencies [9f37b45]
  - @ai-sdk/anthropic@4.0.100
  - @ai-sdk/provider-utils@5.0.77
  - @ai-sdk/openai@4.0.112

## 5.0.135

### Patch Changes

- 6400cf8: Add `resolveProviderOptions` to parse provider options that a model accepts under several `providerOptions` keys, either as aliases (`first`) or merged in order (`merge`), and use it for the existing multi-key lookups in the OpenAI, OpenAI-compatible, Anthropic, Google, and Amazon Bedrock models. Resolution behavior for these models is unchanged.
- Updated dependencies [a161c0a]
- Updated dependencies [6400cf8]
- Updated dependencies [ba302a1]
- Updated dependencies [f608c05]
- Updated dependencies [5ab7ff1]
- Updated dependencies [cab9c1f]
- Updated dependencies [b3088a7]
- Updated dependencies [c70adf6]
  - @ai-sdk/anthropic@4.0.99
  - @ai-sdk/provider-utils@5.0.76
  - @ai-sdk/openai@4.0.111
  - @ai-sdk/provider@4.0.37

## 5.0.134

### Patch Changes

- 067dd77: Refactor Amazon Bedrock model ID logic into a model catalog that declares capabilities and provider options, and generate provider capability documentation from it. Export the Anthropic catalog capability helper under its compatibility name for Bedrock to reuse. Request behavior is unchanged.
- Updated dependencies [067dd77]
- Updated dependencies [25240d9]
- Updated dependencies [457dc40]
- Updated dependencies [c6efa4b]
- Updated dependencies [6b101ac]
- Updated dependencies [f6dbf04]
- Updated dependencies [646a7e3]
- Updated dependencies [6b97088]
  - @ai-sdk/anthropic@4.0.98
  - @ai-sdk/openai@4.0.110

## 5.0.133

### Patch Changes

- fd7e8a7: Preserve the order of text and complete function calls in streamed Google responses, including standalone thought signatures on empty text or reasoning parts.

  Keep provider metadata on empty text parts when converting results to response messages so it can be passed back in subsequent requests.

  Omit foreign-provider empty signature text when replaying history through Anthropic or Bedrock, preserving Bedrock’s existing native reasoning-history handling.

- ef2dfb5: fix: pass through `seed: 0` instead of dropping it in image and video models. KlingAI now reports `seed: 0` as an unsupported setting like any other seed.
- 934100c: Report the actual OpenAI Chat HTTP endpoint (also used by Azure Chat and Bedrock Mantle Chat) through optional request metadata and model-call end events. Record its host and port on OpenTelemetry chat spans without exposing URL credentials, paths, queries, or fragments. Expose only the sanitized HTTP origin in text and object generation results and step/finish callbacks. Providers that do not report an endpoint leave these attributes unset.
- Updated dependencies [27528db]
- Updated dependencies [7bb309d]
- Updated dependencies [7a90522]
- Updated dependencies [fd7e8a7]
- Updated dependencies [36802d4]
- Updated dependencies [8291ccf]
- Updated dependencies [6549344]
- Updated dependencies [5f9bb8e]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [892af4d]
- Updated dependencies [892af4d]
- Updated dependencies [89aff56]
- Updated dependencies [243bf22]
- Updated dependencies [5cc6d28]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4b8f00e]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
- Updated dependencies [8b11ff6]
  - @ai-sdk/openai@4.0.109
  - @ai-sdk/anthropic@4.0.97
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/provider-utils@5.0.75

## 5.0.132

### Patch Changes

- Updated dependencies [fa15312]
  - @ai-sdk/provider-utils@5.0.74
  - @ai-sdk/anthropic@4.0.96
  - @ai-sdk/openai@4.0.108

## 5.0.131

### Patch Changes

- 2cd0a97: Enable native structured output and strict tools for supported Claude 5 models on Bedrock. In automatic mode, Bedrock and Anthropic now fall back for schemas that native structured output cannot represent: recursive references, open objects, or more than ten optional properties. Anthropic uses the JSON response tool; Bedrock Converse uses the JSON tool or JSON instructions for models that reject forced tool use. The JSON-tool fallback excludes disabled and unselected application tools. Explicit `outputFormat` selection remains unchanged.
- 62a4dcd: fix(amazon-bedrock): keep every function tool on a named tool choice for Anthropic models

  Anthropic models that accept forced tool use now receive every function tool on a named tool choice, as with `@ai-sdk/anthropic`, so a forced step no longer invalidates the prompt cache. Parallel tool use is disabled on that step by default, so the model still calls only the named tool. Set `providerOptions.anthropic.disableParallelToolUse: false` to allow parallel calls. Other models, and Anthropic models that reject forced tool use, still receive only the named tool.

- 4ae6986: fix(amazon-bedrock): parse JSON string tool inputs and safely serialize BigInt and cycles in tool outputs
- Updated dependencies [2cd0a97]
- Updated dependencies [4ae6986]
- Updated dependencies [4ae6986]
- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [226b7da]
- Updated dependencies [4ae6986]
  - @ai-sdk/anthropic@4.0.95
  - @ai-sdk/openai@4.0.107
  - @ai-sdk/provider-utils@5.0.73

## 5.0.130

### Patch Changes

- Updated dependencies [f4c5f1e]
- Updated dependencies [e10aebb]
- Updated dependencies [b0d51fe]
  - @ai-sdk/anthropic@4.0.94

## 5.0.129

### Patch Changes

- 7716e18: Support promises and synchronous or asynchronous callbacks in provider API key and token settings. Resolve credentials per authenticated request while preserving existing authentication behavior and synchronous credential serialization.

  The experimental OpenAI Live `getServerWebSocketConfig()` method can now resolve asynchronously. Await its result before using the connection settings.

- Updated dependencies [7716e18]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/openai@4.0.106
  - @ai-sdk/provider-utils@5.0.72
  - @ai-sdk/provider@4.0.35
  - @ai-sdk/anthropic@4.0.93

## 5.0.128

### Patch Changes

- 61a315e: fix: map the top-level `reasoning` option consistently across providers

  Providers now resolve reasoning the same way:

  1. A provider-specific reasoning setting in `providerOptions` is sent unchanged. OpenAI no longer drops `providerOptions.openai.reasoningEffort` values that are not in its list for the model, and Fireworks no longer rewrites `providerOptions.fireworks.reasoningEffort`. Fireworks also sends top-level `reasoning` values directly instead of rounding them to `'high'` at most, except for model families known to reject `'none'` (GPT-OSS, GLM-5.3, Muse Spark) or `'minimal'` (Nemotron, Inkling).
  2. Otherwise, `reasoning` maps to the closest level the model supports, rounding down, and rounds up only when there is no lower level. For example, `'xhigh'` now maps to `'high'` instead of `'max'` on Anthropic and Bedrock models without `xhigh` effort, and `'medium'` maps to `'low'` instead of `'high'` on DeepSeek, Kimi K3, and Mistral GLM-5.3 models.
  3. `'none'` on a model that cannot disable reasoning maps to the model's lowest level with a compatibility warning, instead of being dropped or sending a request the API rejects. This affects GPT-6 models without `'none'`, xAI grok-4.5 and later, Groq GPT-OSS, Kimi K3, Perplexity, QuiverAI, Bedrock OpenAI `gpt-oss` models, and Gemini 2.5 Pro (minimum thinking budget). Gemini 3 and Anthropic and Bedrock `between_tools` mappings now emit the compatibility warning too.

  `mapReasoningToProviderEffort` now accepts any `reasoning` value, returns an optional `providerOptionsEffort` unchanged, and rounds levels that are missing from the effort map to the closest supported level. `mapReasoningToProviderBudget` maps `'none'` to the minimum reasoning budget, always returns a budget, and uses the default percentage for levels missing from `budgetPercentages`. `OpenAICompatibleChatConfig` adds an optional `mapReasoning` function for mapping the top-level `reasoning` option.

- Updated dependencies [47b1d8b]
- Updated dependencies [d07b475]
- Updated dependencies [61a315e]
  - @ai-sdk/openai@4.0.105
  - @ai-sdk/provider-utils@5.0.71
  - @ai-sdk/anthropic@4.0.92

## 5.0.127

### Patch Changes

- Updated dependencies [50da4c5]
  - @ai-sdk/anthropic@4.0.91

## 5.0.126

### Patch Changes

- b6de62e: fix(amazon-bedrock): make document names unique within a request

  Bedrock Converse rejects requests that contain duplicate document names. Different filenames could sanitize to the same name (e.g. `rates.v1.pdf` and `rates.v2.pdf` both became `rates`), and repeated filenames were sent as-is, so these requests failed. Repeated names now get a numeric suffix such as `invoice (2)`.

- 22b4461: Forward disabled thinking in Anthropic Converse requests when using `reasoning: 'none'` or `reasoningConfig: { type: 'disabled' }`, omitting the unsupported thinking field for Claude 3.5 and earlier. Apply model-specific fallbacks and effort limits when disabled thinking is unsupported, preserving explicit reasoning effort during the adaptive fallback.
- Updated dependencies [63bf860]
- Updated dependencies [57086ff]
- Updated dependencies [01d7a03]
- Updated dependencies [599a97f]
- Updated dependencies [8375141]
- Updated dependencies [7eac057]
- Updated dependencies [436374e]
- Updated dependencies [9026c7d]
- Updated dependencies [95348b3]
  - @ai-sdk/anthropic@4.0.90
  - @ai-sdk/provider-utils@5.0.70
  - @ai-sdk/openai@4.0.104

## 5.0.125

### Patch Changes

- 27a53b4: Fix string interpolation in Amazon Bedrock unsupported provider tool warnings and OpenAI / OpenAI-compatible completion errors for unexpected system messages.
- Updated dependencies [e64ed82]
- Updated dependencies [02dbab1]
- Updated dependencies [27a53b4]
  - @ai-sdk/provider-utils@5.0.69
  - @ai-sdk/openai@4.0.103
  - @ai-sdk/anthropic@4.0.89

## 5.0.124

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/openai@4.0.102
  - @ai-sdk/provider@4.0.34
  - @ai-sdk/provider-utils@5.0.68
  - @ai-sdk/anthropic@4.0.88

## 5.0.123

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - @ai-sdk/provider@4.0.33
  - @ai-sdk/anthropic@4.0.87
  - @ai-sdk/openai@4.0.101

## 5.0.122

### Patch Changes

- 43ad966: Report `interrupted` when a stream ends cleanly without its provider completion signal, preserving partial output without emitting an error solely for the interruption.

  This applies to OpenAI (Chat, Responses, and Completions), Anthropic, Google (Generate Content and Interactions), Alibaba, Amazon Bedrock Converse, Cohere, DeepSeek, Groq, Hugging Face Responses, Mistral Chat, Moonshot AI, Open Responses, Perplexity, and xAI Responses. It also covers cutoffs in later Anthropic messages and Google automatic continuations.

  **Compatibility notice:** These streams previously fell back to `other` or omitted the finish part. Applications must now handle `interrupted` in finish-reason switches, mappings, and custom validation. Check `finishReason === 'interrupted'` to detect incomplete responses; interruption alone does not trigger error handling.

  Explicit unknown completion reasons still map to `other`. Actual provider, parsing, and transport errors retain their error paths; affected error paths that previously left the finish reason as `other` now report `error`. OpenAI-compatible remains unchanged.

- Updated dependencies [43ad966]
- Updated dependencies [10026d1]
- Updated dependencies [aac6026]
  - @ai-sdk/openai@4.0.100
  - @ai-sdk/anthropic@4.0.86
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 5.0.121

### Patch Changes

- 4ea04c6: Defer construction of provider validation schemas until first use to reduce package import time.
- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
- Updated dependencies [d39b41d]
- Updated dependencies [c787919]
- Updated dependencies [0257b47]
- Updated dependencies [bc1a2e9]
  - @ai-sdk/provider-utils@5.0.65
  - @ai-sdk/anthropic@4.0.85
  - @ai-sdk/openai@4.0.99

## 5.0.120

### Patch Changes

- Updated dependencies [9d13c4d]
- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [8b728ec]
- Updated dependencies [3cb1dae]
  - @ai-sdk/anthropic@4.0.84
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64
  - @ai-sdk/openai@4.0.98

## 5.0.119

### Patch Changes

- Updated dependencies [acbc819]
- Updated dependencies [60cc252]
  - @ai-sdk/openai@4.0.97
  - @ai-sdk/provider@4.0.30
  - @ai-sdk/anthropic@4.0.83
  - @ai-sdk/provider-utils@5.0.63

## 5.0.118

### Patch Changes

- Updated dependencies [2be133e]
- Updated dependencies [0957554]
- Updated dependencies [fa98094]
  - @ai-sdk/openai@4.0.96
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62
  - @ai-sdk/anthropic@4.0.82

## 5.0.117

### Patch Changes

- Updated dependencies [130e871]
- Updated dependencies [e254e96]
  - @ai-sdk/provider@4.0.28
  - @ai-sdk/openai@4.0.95
  - @ai-sdk/anthropic@4.0.81
  - @ai-sdk/provider-utils@5.0.61

## 5.0.116

### Patch Changes

- Updated dependencies [2e89fa4]
- Updated dependencies [40d0aec]
- Updated dependencies [40a4ce1]
  - @ai-sdk/provider-utils@5.0.60
  - @ai-sdk/anthropic@4.0.80
  - @ai-sdk/openai@4.0.94

## 5.0.115

### Patch Changes

- Updated dependencies [216e2c9]
  - @ai-sdk/openai@4.0.93

## 5.0.114

### Patch Changes

- 6971b00: Use known supported Claude models for native structured output and strict tools on Bedrock. Future Claude model IDs omit those unsupported fields and use JSON instructions for structured output by default.
- Updated dependencies [1ccc7fb]
- Updated dependencies [6aedb07]
- Updated dependencies [9667bf2]
- Updated dependencies [c91c857]
- Updated dependencies [e57803c]
- Updated dependencies [81663cc]
- Updated dependencies [e57803c]
- Updated dependencies [1f7e5ad]
- Updated dependencies [e57803c]
  - @ai-sdk/anthropic@4.0.79
  - @ai-sdk/openai@4.0.92
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 5.0.113

### Patch Changes

- 5cf13d2: feat: map the top level embedding dimensions to provider settings
- Updated dependencies [5cf13d2]
- Updated dependencies [72e9d38]
- Updated dependencies [fb933f9]
- Updated dependencies [4dbc902]
  - @ai-sdk/openai@4.0.91
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/anthropic@4.0.78
  - @ai-sdk/provider-utils@5.0.58

## 5.0.112

### Patch Changes

- c01cbb8: fix(anthropic): avoid unsupported strict mode warnings when tools set `strict: false`
- Updated dependencies [6c59fb1]
- Updated dependencies [c01cbb8]
  - @ai-sdk/openai@4.0.90
  - @ai-sdk/anthropic@4.0.77

## 5.0.111

### Patch Changes

- Updated dependencies [9184a35]
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57
  - @ai-sdk/openai@4.0.89
  - @ai-sdk/anthropic@4.0.76

## 5.0.110

### Patch Changes

- 5d42987: fix(amazon-bedrock,anthropic-aws): skip SigV4 signing for non-ASCII header values
- Updated dependencies [32ff7ad]
  - @ai-sdk/openai@4.0.88

## 5.0.109

### Patch Changes

- 866e884: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit, adaptive thinking, and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning
  - use the JSON tool fallback for structured output on Amazon Bedrock for `claude-haiku-5-5`

- Updated dependencies [866e884]
- Updated dependencies [bccc1b7]
  - @ai-sdk/anthropic@4.0.75
  - @ai-sdk/openai@4.0.87

## 5.0.108

### Patch Changes

- Updated dependencies [d3bcad9]
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/openai@4.0.86
  - @ai-sdk/anthropic@4.0.74
  - @ai-sdk/provider-utils@5.0.56

## 5.0.107

### Patch Changes

- 268225c: feat(provider): add a portable `max` reasoning level with native provider mappings, compatibility coercions, and budget-based fallback support.

  Compatibility notes:

  - **TypeScript source compatibility:** Adding `max` widens `LanguageModelV4CallOptions['reasoning']` and the derived `ReasoningLevel` type. Third-party providers and consumers with exhaustive switches or `Record<ReasoningLevel, ...>` mappings must handle `max` before upgrading. Ordinary calls using existing reasoning levels remain accepted.
  - **Amazon Bedrock:** Existing Nova 2 calls using portable `reasoning: 'xhigh'` now send `maxReasoningEffort: 'high'` instead of the unsupported `'max'`, and return a compatibility warning. Anthropic and OpenAI Bedrock effort mappings retain their existing `xhigh` behavior. Partial Bedrock reasoning configurations continue to preserve explicit values and derive missing fields; explicit effort/budget overrides and disabled thinking no longer emit warnings for portable mappings that are not sent.
  - **Fireworks:** Existing portable `minimal` and `xhigh` calls keep their request mappings to `low` and `high`, respectively, and now return compatibility warnings in generation and streaming results. Portable `max` maps to `high` with the same warning behavior.

  **Release classification:** This remains a patch changeset under the repository's explicit release policy, which uses patch releases for both fixes and features. The TypeScript source-compatibility caveat for exhaustive consumers is disclosed above. Maintainers can override this classification with a `major` label if they decide to align the provider-spec addition with a future AI SDK major release.

- Updated dependencies [fc1e19e]
- Updated dependencies [5094ebd]
- Updated dependencies [99bdcd2]
- Updated dependencies [268225c]
- Updated dependencies [0af2f7c]
  - @ai-sdk/provider-utils@5.0.55
  - @ai-sdk/openai@4.0.85
  - @ai-sdk/anthropic@4.0.73
  - @ai-sdk/provider@4.0.23

## 5.0.106

### Patch Changes

- Updated dependencies [2959d35]
- Updated dependencies [b5dfea1]
- Updated dependencies [686cca9]
- Updated dependencies [5b8e63b]
- Updated dependencies [59116e6]
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54
  - @ai-sdk/openai@4.0.84
  - @ai-sdk/anthropic@4.0.72

## 5.0.105

### Patch Changes

- 2850ad8: Add `requestMetadata` support to the Converse and ConverseStream APIs via `providerOptions.amazonBedrock.requestMetadata`. Accepts a `Record<string, string>` for per-request tagging in Amazon Bedrock invocation logs for cost attribution.

## 5.0.104

### Patch Changes

- Updated dependencies [c35458e]
  - @ai-sdk/anthropic@4.0.71

## 5.0.103

### Patch Changes

- 527a163: fix: validate hostname parts using `isValidHostnamePart`
- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53
  - @ai-sdk/openai@4.0.83
  - @ai-sdk/anthropic@4.0.70

## 5.0.102

### Patch Changes

- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [040033b]
- Updated dependencies [ede5b89]
- Updated dependencies [a587f55]
  - @ai-sdk/openai@4.0.82
  - @ai-sdk/anthropic@4.0.69
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 5.0.101

### Patch Changes

- Updated dependencies [4e94782]
  - @ai-sdk/openai@4.0.81

## 5.0.100

### Patch Changes

- c2511c1: fix: use standards-compliant User-Agent header
- Updated dependencies [c2511c1]
  - @ai-sdk/anthropic@4.0.68
  - @ai-sdk/openai@4.0.80
  - @ai-sdk/provider-utils@5.0.51

## 5.0.99

### Patch Changes

- e361d39: feat(anthropic): add Claude Sonnet 5.5 support

  - add the `claude-sonnet-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-sonnet-5-5` and `us.anthropic.claude-sonnet-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-sonnet-5.5` to `@ai-sdk/gateway`
  - add the `between_tools` thinking type (`thinking: { type: 'between_tools' }`), the lowest thinking setting on `claude-sonnet-5-5`; `xhigh` and `max` effort are lowered to `high` with a warning because the API rejects them with `between_tools`
  - `claude-sonnet-5-5` rejects disabled thinking: `thinking: { type: 'disabled' }` is replaced with `between_tools` thinking (with a warning), `reasoning: 'none'` maps to `between_tools` thinking, and budget-based thinking is converted to adaptive thinking
  - `claude-sonnet-5-5` rejects forced tool use: `required` and named tool choices fall back to `auto`, and `structuredOutputMode: 'jsonTool'` falls back to native structured outputs, each with a warning

- Updated dependencies [e361d39]
- Updated dependencies [8373a22]
  - @ai-sdk/anthropic@4.0.67

## 5.0.98

### Patch Changes

- 9c7ff9a: fix(amazon-bedrock): omit max output tokens for Nova 2 Lite high reasoning
- 525efc5: feat(provider): advertise image model file and mask input support

  Use confirmed model IDs for capability declarations so unrecognized model names
  remain unknown. Include Together AI FLUX.2 Pro and Flex single-image editing, and
  allow asynchronous capability lookups and middleware overrides to resolve to
  unknown.

  Advertise QuiverAI Arrow 2 and Arrow 2 Telos file-input support, and mark Together
  AI Gemini image inputs unsupported by the current single-image request mapping.

- Updated dependencies [e3605f6]
- Updated dependencies [525efc5]
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/openai@4.0.79
  - @ai-sdk/provider@4.0.19
  - @ai-sdk/anthropic@4.0.66

## 5.0.97

### Patch Changes

- Updated dependencies [94d5d6d]
  - @ai-sdk/openai@4.0.78

## 5.0.96

### Patch Changes

- Updated dependencies [af9597b]
- Updated dependencies [2abd503]
- Updated dependencies [bc49f78]
  - @ai-sdk/provider-utils@5.0.49
  - @ai-sdk/openai@4.0.77
  - @ai-sdk/anthropic@4.0.65

## 5.0.95

### Patch Changes

- 2bff9cc: fix(bedrock): prevent duplicate Mistral tool-call IDs in Amazon Bedrock conversations
- 4e6a98c: fix(amazon-bedrock): fall back to automatic tool choice for models that reject forced tool use
- b134d74: fix(amazon-bedrock): ignore portable reasoning for models without known reasoning support
- Updated dependencies [67f8000]
- Updated dependencies [be877ff]
  - @ai-sdk/anthropic@4.0.64
  - @ai-sdk/provider-utils@5.0.48
  - @ai-sdk/openai@4.0.76

## 5.0.94

### Patch Changes

- Updated dependencies [154221f]
- Updated dependencies [ca31b89]
  - @ai-sdk/anthropic@4.0.63
  - @ai-sdk/openai@4.0.75

## 5.0.93

### Patch Changes

- b7bc639: fix(amazon-bedrock): route supported Mantle models through the OpenAI endpoint
- 31fb009: fix(amazon-bedrock): omit unsupported sampling parameters for newer Claude models
- fbdda09: fix(amazon-bedrock): omit unsupported OpenAI sampling settings from Converse requests
- 771e74b: chore: enable dead code lint rules
- Updated dependencies [fe07867]
- Updated dependencies [a4b0940]
- Updated dependencies [4cf5a99]
- Updated dependencies [771e74b]
  - @ai-sdk/provider-utils@5.0.47
  - @ai-sdk/openai@4.0.74
  - @ai-sdk/anthropic@4.0.62

## 5.0.92

### Patch Changes

- 4b75a77: fix(amazon-bedrock): avoid forced structured-output tools for incompatible Claude models
- Updated dependencies [6d1f881]
- Updated dependencies [ffb0e76]
- Updated dependencies [3733d6e]
- Updated dependencies [618dc11]
  - @ai-sdk/openai@4.0.73
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/anthropic@4.0.61
  - @ai-sdk/provider-utils@5.0.46

## 5.0.91

### Patch Changes

- Updated dependencies [49295bb]
  - @ai-sdk/anthropic@4.0.60

## 5.0.90

### Patch Changes

- Updated dependencies [f7b7b2a]
  - @ai-sdk/anthropic@4.0.59

## 5.0.89

### Patch Changes

- Updated dependencies [411b3f2]
- Updated dependencies [e13c32f]
  - @ai-sdk/openai@4.0.72

## 5.0.88

### Patch Changes

- Updated dependencies [2973485]
- Updated dependencies [e76a0a3]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
  - @ai-sdk/provider-utils@5.0.45
  - @ai-sdk/openai@4.0.71
  - @ai-sdk/anthropic@4.0.58

## 5.0.87

### Patch Changes

- d746e16: fix(amazon-bedrock): avoid strict mode for open tool schemas
- c559a12: fix(amazon-bedrock): preserve API error messages when the error type is omitted
- Updated dependencies [fd75cee]
- Updated dependencies [1f5bb62]
- Updated dependencies [0455398]
  - @ai-sdk/openai@4.0.70
  - @ai-sdk/provider-utils@5.0.44
  - @ai-sdk/anthropic@4.0.57

## 5.0.86

### Patch Changes

- Updated dependencies [d4d96bf]
- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/anthropic@4.0.56
  - @ai-sdk/provider-utils@5.0.43
  - @ai-sdk/openai@4.0.69
  - @ai-sdk/provider@4.0.17

## 5.0.85

### Patch Changes

- 132bdae: feat(anthropic): add 20260318 web search and web fetch tools with response inclusion controls
- d82eac2: fix(amazon-bedrock): enable Anthropic features for application inference profile chat models
- Updated dependencies [132bdae]
- Updated dependencies [91c2128]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/anthropic@4.0.55
  - @ai-sdk/provider-utils@5.0.42
  - @ai-sdk/provider@4.0.16
  - @ai-sdk/openai@4.0.68

## 5.0.84

### Patch Changes

- c83bc67: feat: add Claude Fable 5.1 model IDs to Bedrock and Vertex providers

## 5.0.83

### Patch Changes

- 9a46ac6: fix(amazon-bedrock): rename thinking block binding field for Bedrock
- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
  - @ai-sdk/provider@4.0.15
  - @ai-sdk/openai@4.0.67
  - @ai-sdk/anthropic@4.0.54
  - @ai-sdk/provider-utils@5.0.41

## 5.0.82

### Patch Changes

- 5191b61: fix: support Bedrock endpoints for non-standard AWS regions and service-specific overrides
- 0de8886: fix(openai): allow providers to disable web search source includes
- Updated dependencies [5ec21a6]
- Updated dependencies [7469a3b]
- Updated dependencies [0de8886]
- Updated dependencies [e4292e7]
- Updated dependencies [d5e3024]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/anthropic@4.0.53
  - @ai-sdk/openai@4.0.66
  - @ai-sdk/provider@4.0.14
  - @ai-sdk/provider-utils@5.0.40

## 5.0.81

### Patch Changes

- Updated dependencies [9942196]
- Updated dependencies [9942196]
- Updated dependencies [5a7e647]
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/openai@4.0.65
  - @ai-sdk/anthropic@4.0.52
  - @ai-sdk/provider-utils@5.0.39

## 5.0.80

### Patch Changes

- Updated dependencies [912fb01]
- Updated dependencies [ccb8952]
  - @ai-sdk/provider@4.0.12
  - @ai-sdk/openai@4.0.64
  - @ai-sdk/anthropic@4.0.51
  - @ai-sdk/provider-utils@5.0.38

## 5.0.79

### Patch Changes

- Updated dependencies [85db433]
- Updated dependencies [5fb2a64]
- Updated dependencies [e105b2b]
- Updated dependencies [45f2b6a]
  - @ai-sdk/openai@4.0.63

## 5.0.78

### Patch Changes

- Updated dependencies [8487955]
  - @ai-sdk/openai@4.0.62

## 5.0.77

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [45099da]
- Updated dependencies [4a09793]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
- Updated dependencies [685ed8c]
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/openai@4.0.61
  - @ai-sdk/anthropic@4.0.50
  - @ai-sdk/provider-utils@5.0.37

## 5.0.76

### Patch Changes

- Updated dependencies [17e489e]
  - @ai-sdk/openai@4.0.60

## 5.0.75

### Patch Changes

- d0b6d6d: fix(bedrock): preserve provider-executed tool results when replaying messages
- 770c214: fix(amazon-bedrock): sanitize document filenames before sending them to Bedrock
- 1ee6b1f: fix(amazon-bedrock): return text from citation content responses
- Updated dependencies [4af00d1]
- Updated dependencies [abb9ebf]
  - @ai-sdk/openai@4.0.59

## 5.0.74

### Patch Changes

- Updated dependencies [b54e551]
- Updated dependencies [17d3436]
  - @ai-sdk/openai@4.0.58

## 5.0.73

### Patch Changes

- Updated dependencies [048ce06]
- Updated dependencies [65397d7]
- Updated dependencies [7243530]
  - @ai-sdk/openai@4.0.57
  - @ai-sdk/anthropic@4.0.49

## 5.0.72

### Patch Changes

- Updated dependencies [4d25a08]
- Updated dependencies [6bcc0f8]
  - @ai-sdk/anthropic@4.0.48
  - @ai-sdk/provider-utils@5.0.36
  - @ai-sdk/openai@4.0.56

## 5.0.71

### Patch Changes

- bd74b49: Use the JSON tool fallback by default for structured output with Claude Sonnet 4.6 and Claude Haiku 4.5 while preserving strict tool support.
- 6aa2401: Add a `structuredOutputMode` provider option for choosing between native structured output and the JSON tool fallback for Anthropic models.
- Updated dependencies [5190b67]
- Updated dependencies [3fc40db]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35
  - @ai-sdk/anthropic@4.0.47
  - @ai-sdk/openai@4.0.55

## 5.0.70

### Patch Changes

- Updated dependencies [f6fac50]
- Updated dependencies [e07b577]
  - @ai-sdk/openai@4.0.54

## 5.0.69

### Patch Changes

- Updated dependencies [7439d7a]
  - @ai-sdk/openai@4.0.53

## 5.0.68

### Patch Changes

- 051a41d: Enable Anthropic reasoning budgets for application inference profile ARNs.
- Updated dependencies [1c68540]
- Updated dependencies [aa45741]
  - @ai-sdk/openai@4.0.52
  - @ai-sdk/anthropic@4.0.46
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 5.0.67

### Patch Changes

- 030b4e1: Omit assistant messages when only cache points remain after unsigned reasoning is filtered.
- 5d2229e: feat(amazon-bedrock): add model family setting for embeddings to support ARN
- b2eb608: Accept citation deltas in Amazon Bedrock streaming responses.
- Updated dependencies [90192f1]
  - @ai-sdk/provider-utils@5.0.33
  - @ai-sdk/anthropic@4.0.45
  - @ai-sdk/openai@4.0.51

## 5.0.66

### Patch Changes

- Updated dependencies [e6a2992]
  - @ai-sdk/openai@4.0.50

## 5.0.65

### Patch Changes

- 9921a2f: Forward the Anthropic option for disabling parallel tool use through Amazon Bedrock without sending conflicting tool choice fields.
- Updated dependencies [2523403]
- Updated dependencies [3e125ba]
  - @ai-sdk/openai@4.0.49
  - @ai-sdk/provider-utils@5.0.32
  - @ai-sdk/anthropic@4.0.44

## 5.0.64

### Patch Changes

- fd49828: Preserve complete Amazon Bedrock Converse usage objects in raw usage metadata.

## 5.0.63

### Patch Changes

- dee4c16: Send nested reasoning effort for CRIS-prefixed OpenAI GPT-5.x Converse requests while preserving the flat gpt-oss format.
- 35841f5: feat: normalize mid-stream provider error events across supported providers into public StreamProviderError instances and preserve provider-owned type, code, status, retry, and raw payload metadata
- df45e67: Adds support for specifying which parts of a message to guard using GuardrailConverseContentBlock

  ref: https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-use-converse-api.html

- Updated dependencies [7de3612]
- Updated dependencies [a9782e1]
- Updated dependencies [eee6200]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
  - @ai-sdk/anthropic@4.0.43
  - @ai-sdk/openai@4.0.48
  - @ai-sdk/provider-utils@5.0.31

## 5.0.62

### Patch Changes

- Updated dependencies [591d25b]
- Updated dependencies [2214258]
  - @ai-sdk/anthropic@4.0.42
  - @ai-sdk/openai@4.0.47
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 5.0.61

### Patch Changes

- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29
  - @ai-sdk/anthropic@4.0.41
  - @ai-sdk/openai@4.0.46

## 5.0.60

### Patch Changes

- 8ca1352: fix(amazon-bedrock): surface modeled event-stream exceptions
- Updated dependencies [6be0f51]
  - @ai-sdk/openai@4.0.45

## 5.0.59

### Patch Changes

- e6087c9: fix: handle empty string tool call IDs
- aabc617: fix (provider/amazon-bedrock): support `reasoningContent.redactedContent` from the Converse API and replay it on subsequent turns
- Updated dependencies [e6087c9]
  - @ai-sdk/provider-utils@5.0.28
  - @ai-sdk/openai@4.0.44
  - @ai-sdk/anthropic@4.0.40

## 5.0.58

### Patch Changes

- 1ac9af8: Reject Amazon Bedrock event streams that end with an incomplete buffered frame instead of completing normally with partial output.
- e0776b9: Surface Amazon Bedrock event stream frame decoding and processing failures instead of silently completing the stream.
- Updated dependencies [a062795]
  - @ai-sdk/openai@4.0.43

## 5.0.57

### Patch Changes

- Updated dependencies [b6fff2e]
  - @ai-sdk/openai@4.0.42

## 5.0.56

### Patch Changes

- Updated dependencies [4579b08]
  - @ai-sdk/anthropic@4.0.39

## 5.0.55

### Patch Changes

- Updated dependencies [59d6def]
  - @ai-sdk/openai@4.0.41

## 5.0.54

### Patch Changes

- Updated dependencies [e19a4a6]
  - @ai-sdk/openai@4.0.40

## 5.0.53

### Patch Changes

- Updated dependencies [7fbfc6d]
  - @ai-sdk/provider-utils@5.0.27
  - @ai-sdk/anthropic@4.0.38
  - @ai-sdk/openai@4.0.39

## 5.0.52

### Patch Changes

- Updated dependencies [d302134]
  - @ai-sdk/openai@4.0.38

## 5.0.51

### Patch Changes

- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26
  - @ai-sdk/anthropic@4.0.37
  - @ai-sdk/openai@4.0.37

## 5.0.50

### Patch Changes

- Updated dependencies [6157098]
- Updated dependencies [4cd4548]
- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - @ai-sdk/openai@4.0.36
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25
  - @ai-sdk/anthropic@4.0.36

## 5.0.49

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - @ai-sdk/anthropic@4.0.35
  - @ai-sdk/openai@4.0.35

## 5.0.48

### Patch Changes

- Updated dependencies [e6415bd]
- Updated dependencies [73d48d0]
- Updated dependencies [bbd9b31]
  - @ai-sdk/anthropic@4.0.34
  - @ai-sdk/openai@4.0.34

## 5.0.47

### Patch Changes

- Updated dependencies [e6a93c4]
  - @ai-sdk/openai@4.0.33

## 5.0.46

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - @ai-sdk/anthropic@4.0.33
  - @ai-sdk/openai@4.0.32
  - @ai-sdk/provider-utils@5.0.23

## 5.0.45

### Patch Changes

- Updated dependencies [8b96941]
  - @ai-sdk/anthropic@4.0.32

## 5.0.44

### Patch Changes

- a4ecd1c: Omit assistant messages that become empty after unsigned reasoning is filtered.
- Updated dependencies [2b60826]
- Updated dependencies [7a9da75]
  - @ai-sdk/provider-utils@5.0.22
  - @ai-sdk/anthropic@4.0.31
  - @ai-sdk/openai@4.0.31

## 5.0.43

### Patch Changes

- Updated dependencies [1bec07d]
  - @ai-sdk/provider-utils@5.0.21
  - @ai-sdk/openai@4.0.30
  - @ai-sdk/anthropic@4.0.30

## 5.0.42

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - @ai-sdk/anthropic@4.0.29
  - @ai-sdk/openai@4.0.29

## 5.0.41

### Patch Changes

- Updated dependencies [9337ecd]
- Updated dependencies [79e133c]
  - @ai-sdk/anthropic@4.0.28
  - @ai-sdk/provider@4.0.5
  - @ai-sdk/openai@4.0.28
  - @ai-sdk/provider-utils@5.0.19

## 5.0.40

### Patch Changes

- 5fc7da5: chore: centralize empty language model usage creation in provider utilities.
- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - @ai-sdk/openai@4.0.27
  - @ai-sdk/anthropic@4.0.27

## 5.0.39

### Patch Changes

- Updated dependencies [dc0c28e]
- Updated dependencies [f7c4a38]
- Updated dependencies [fa95504]
  - @ai-sdk/anthropic@4.0.26
  - @ai-sdk/openai@4.0.26
  - @ai-sdk/provider-utils@5.0.17

## 5.0.38

### Patch Changes

- 52e22a7: feat(bedrock): support video inputs in Converse messages

## 5.0.37

### Patch Changes

- ebd31b8: fix(amazon-bedrock): warn when unsupported strict tools are omitted and align structured output fallback routing
- Updated dependencies [d8210b6]
- Updated dependencies [beaecb3]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - @ai-sdk/anthropic@4.0.25
  - @ai-sdk/openai@4.0.25

## 5.0.36

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [6a5bdff]
  - @ai-sdk/provider-utils@5.0.15
  - @ai-sdk/anthropic@4.0.24
  - @ai-sdk/openai@4.0.24

## 5.0.35

### Patch Changes

- Updated dependencies [96a237d]
  - @ai-sdk/openai@4.0.23

## 5.0.34

### Patch Changes

- Updated dependencies [0c464d9]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - @ai-sdk/openai@4.0.22
  - @ai-sdk/anthropic@4.0.23

## 5.0.33

### Patch Changes

- Updated dependencies [1e2f324]
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/anthropic@4.0.22
  - @ai-sdk/openai@4.0.21
  - @ai-sdk/provider-utils@5.0.13

## 5.0.32

### Patch Changes

- eb16508: fix(provider/amazon-bedrock): omit tool `strict` and `output_config.format` for Claude models Bedrock rejects them on
- Updated dependencies [e29788d]
  - @ai-sdk/anthropic@4.0.21

## 5.0.31

### Patch Changes

- Updated dependencies [cbdc990]
- Updated dependencies [cbdc990]
- Updated dependencies [cbdc990]
  - @ai-sdk/anthropic@4.0.20

## 5.0.30

### Patch Changes

- Updated dependencies [1f6dd3a]
- Updated dependencies [01a596a]
  - @ai-sdk/openai@4.0.20
  - @ai-sdk/anthropic@4.0.19

## 5.0.29

### Patch Changes

- Updated dependencies [34c53c0]
  - @ai-sdk/openai@4.0.19

## 5.0.28

### Patch Changes

- 1f92bdb: Pass through `s3://` image URLs to Amazon Bedrock Converse as S3 image sources instead of downloading them.
- 8fcb72c: Sanitize invalid characters in replayed tool call names before sending conversation history to Amazon Bedrock.
- Updated dependencies [bc43dc2]
  - @ai-sdk/openai@4.0.18

## 5.0.27

### Patch Changes

- Updated dependencies [97de198]
  - @ai-sdk/anthropic@4.0.18

## 5.0.26

### Patch Changes

- b72fc7c: fix(amazon-bedrock): sanitize unsupported JSON Schema constraints in native Anthropic structured output
- Updated dependencies [02ffdcb]
- Updated dependencies [b72fc7c]
- Updated dependencies [76cb673]
- Updated dependencies [9218ebe]
  - @ai-sdk/provider-utils@5.0.12
  - @ai-sdk/anthropic@4.0.17
  - @ai-sdk/openai@4.0.17

## 5.0.25

### Patch Changes

- ce56626: fix(amazon-bedrock): encode slashes in ARN model IDs for Converse requests

## 5.0.24

### Patch Changes

- 76db5e3: fix(bedrock): support application inference profile ARNs
- Updated dependencies [cd06458]
- Updated dependencies [afcf19c]
- Updated dependencies [75f86f4]
  - @ai-sdk/provider-utils@5.0.11
  - @ai-sdk/anthropic@4.0.16
  - @ai-sdk/openai@4.0.16

## 5.0.23

### Patch Changes

- Updated dependencies [0063c2d]
  - @ai-sdk/openai@4.0.15

## 5.0.22

### Patch Changes

- 43fc411: Return Bedrock Converse request bodies from language model generation and streaming calls.

## 5.0.21

### Patch Changes

- b0e9d24: Avoid unreliable synthetic response tools when structured output is combined with tools on Bedrock Claude Opus 4.7 and 4.8.
- Updated dependencies [31c7be8]
  - @ai-sdk/provider-utils@5.0.10
  - @ai-sdk/anthropic@4.0.15
  - @ai-sdk/openai@4.0.14

## 5.0.20

### Patch Changes

- ce5d968: fix(provider/amazon-bedrock): translate eager_input_streaming into the fine-grained-tool-streaming beta for Anthropic models

## 5.0.19

### Patch Changes

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [7805e4a]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9
  - @ai-sdk/anthropic@4.0.14
  - @ai-sdk/openai@4.0.13

## 5.0.18

### Patch Changes

- Updated dependencies [e193290]
- Updated dependencies [e193290]
- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8
  - @ai-sdk/openai@4.0.12
  - @ai-sdk/anthropic@4.0.13

## 5.0.17

### Patch Changes

- Updated dependencies [308a519]
  - @ai-sdk/anthropic@4.0.12

## 5.0.16

### Patch Changes

- Updated dependencies [b2b1bb9]
  - @ai-sdk/openai@4.0.11

## 5.0.15

### Patch Changes

- 5cd0e38: feat(amazon-bedrock): add `providerOptions` schema and type for Bedrock image model requests
- Updated dependencies [fdb6d5d]
- Updated dependencies [0f93c57]
  - @ai-sdk/openai@4.0.10
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/anthropic@4.0.11
  - @ai-sdk/provider-utils@5.0.7

## 5.0.14

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6
  - @ai-sdk/openai@4.0.9
  - @ai-sdk/anthropic@4.0.10

## 5.0.13

### Patch Changes

- cf06314: fix(bedrock): wrap invalid tool input in object
- Updated dependencies [2e45d9c]
  - @ai-sdk/anthropic@4.0.9

## 5.0.12

### Patch Changes

- Updated dependencies [b51ed36]
  - @ai-sdk/openai@4.0.8

## 5.0.11

### Patch Changes

- Updated dependencies [0aa0ff3]
  - @ai-sdk/anthropic@4.0.8

## 5.0.10

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5
  - @ai-sdk/anthropic@4.0.7
  - @ai-sdk/openai@4.0.7

## 5.0.9

### Patch Changes

- Updated dependencies [c6f5e62]
- Updated dependencies [679c52a]
  - @ai-sdk/anthropic@4.0.6
  - @ai-sdk/provider-utils@5.0.4
  - @ai-sdk/openai@4.0.6

## 5.0.8

### Patch Changes

- 1daf48b: feat(amazon-bedrock): increase limit of embeddings in a request for cohere models

## 5.0.7

### Patch Changes

- Updated dependencies [8c616f0]
  - @ai-sdk/provider-utils@5.0.3
  - @ai-sdk/anthropic@4.0.5
  - @ai-sdk/openai@4.0.5

## 5.0.6

### Patch Changes

- c18018c: feat (provider/anthropic): add `claude-sonnet-5` model id
- Updated dependencies [c18018c]
  - @ai-sdk/anthropic@4.0.4

## 5.0.5

### Patch Changes

- 85a80fc: fix (amazon-bedrock): send the correct `bedrockRerankingConfiguration` request key for reranking

## 5.0.4

### Patch Changes

- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - @ai-sdk/anthropic@4.0.3
  - @ai-sdk/openai@4.0.4
  - @ai-sdk/provider-utils@5.0.2

## 5.0.3

### Patch Changes

- Updated dependencies [dfffb27]
- Updated dependencies [1ead90c]
  - @ai-sdk/anthropic@4.0.2
  - @ai-sdk/openai@4.0.3

## 5.0.2

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1
  - @ai-sdk/anthropic@4.0.1
  - @ai-sdk/openai@4.0.2

## 5.0.1

### Patch Changes

- Updated dependencies [9507724]
  - @ai-sdk/openai@4.0.1

## 5.0.0

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.
- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider
- 3887c70: feat(provider): add new top-level reasoning parameter to spec and support it in `generateText` and `streamText`
- 8359612: Start v7 pre-release
- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- cd27bca: added bedrock mantle provider
- d0dbd96: Fix `createAmazonBedrock()` capturing `globalThis.fetch` at initialization time, which caused telemetry instrumentation (e.g. OpenTelemetry, Datadog) and other `globalThis.fetch` patches applied after provider creation to be silently ignored.
- bc8ed78: Omit `strict` from tool specs for Claude Opus 4.7/4.8 on Bedrock, which reject the field on the Messages API
- e02f041: feat(provider/anthropic): add support for `claude-opus-4-8`
- 38fc777: Add AI Gateway hint to provider READMEs
- e748b35: chore: update v3 specs to v4
- b567a6c: dependency updates
- ed60b47: fix(provider/amazon-bedrock): fix Anthropic reasoning behavior related to Opus 4.7
- fae8d44: fix(provider/amazon-bedrock): merge custom reasoning config properties when top-level reasoning parameter is set
- b0c59e8: fix(amazon-bedrock): preserve reasoning text when signature is present
- 68c5081: fix(provider/amazon-bedrock): mark `input` optional on tool-use schema so streaming `contentBlockStart` events parse under Zod >= 4.4.0
- 32603d2: fix (provider/amazon-bedrock): correct mantle subpath exports
- 6732c16: fix(amazon-bedrock): do not use env var AWS_SESSION_TOKEN when keys are explicitly defined
- 1921625: fix(provider/amazon-bedrock): add tool search beta for Anthropic
- 24ac76f: fix(amazon-bedrock): preserve empty text blocks when reasoning content is present
- bcbaae6: fix(bedrock): skip passing unsigned reasoning content
- 9d5a299: fix(amazon-bedrock): support document files in tool results
- 6d8716c: feat(bedrock): add support for service tier for model inference
- 87d1723: chore(anthropic): remove unnecessary messages affix from Anthropic symbols and files
- 9f0e36c: trigger release for all packages after provenance setup
- 9eda693: fix(provider/amazon-bedrock): detect Cohere embedding models behind cross-region inference profile ids
- 4b20a5d: fix(provider/amazon-bedrock): transform bedrock/anthropic error responses to anthropic format
- b555b23: fix(amazon-bedrock): disable native structured output for claude-opus-4-7
- 58a2ad7: fix: more precise default message for tool execution denial
- cdc15f3: feat(bedrock): support native structured output for anthropic models without reasoning
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- 0c4c275: trigger initial canary release
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- 9c78e5d: fix (provider/amazon-bedrock): preserve cache points on message content parts
- 9fa4e9d: fix(provider/amazon-bedrock): extract Cohere embedding token usage from response header
- 5463d0d: feat(provider): align tool result output content file part types with top-level message file part types
- b8396f0: trigger initial beta release
- 6b4d325: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- f05a40d: fix(vertex): throw warning when strict: true for vertexAnthropic
- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

- 0d8f107: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- ff5eba1: feat: roll `image-*` tool output types into their equivalent `file-*` types

## 5.0.0-beta.89

### Patch Changes

- Updated dependencies [19c5ee2]
  - @ai-sdk/anthropic@4.0.0-beta.69

## 5.0.0-beta.88

### Patch Changes

- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - @ai-sdk/anthropic@4.0.0-beta.68
  - @ai-sdk/openai@4.0.0-beta.77
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 5.0.0-beta.87

### Patch Changes

- bc8ed78: Omit `strict` from tool specs for Claude Opus 4.7/4.8 on Bedrock, which reject the field on the Messages API
- Updated dependencies [2c4767d]
  - @ai-sdk/openai@4.0.0-beta.76

## 5.0.0-beta.86

### Patch Changes

- Updated dependencies [1772a63]
  - @ai-sdk/openai@4.0.0-beta.75

## 5.0.0-beta.85

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/anthropic@4.0.0-beta.67
  - @ai-sdk/openai@4.0.0-beta.74
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19

## 5.0.0-canary.84

### Patch Changes

- Updated dependencies [aeda373]
- Updated dependencies [375fdd7]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48
  - @ai-sdk/anthropic@4.0.0-canary.66
  - @ai-sdk/openai@4.0.0-canary.73

## 5.0.0-canary.83

### Patch Changes

- Updated dependencies [bae5e2b]
  - @ai-sdk/provider-utils@5.0.0-canary.47
  - @ai-sdk/anthropic@4.0.0-canary.65
  - @ai-sdk/openai@4.0.0-canary.72

## 5.0.0-canary.82

### Patch Changes

- 9eda693: fix(provider/amazon-bedrock): detect Cohere embedding models behind cross-region inference profile ids

## 5.0.0-canary.81

### Patch Changes

- 9fa4e9d: fix(provider/amazon-bedrock): extract Cohere embedding token usage from response header

## 5.0.0-canary.80

### Patch Changes

- Updated dependencies [ae7f932]
  - @ai-sdk/openai@4.0.0-canary.71

## 5.0.0-canary.79

### Patch Changes

- 6b4d325: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- Updated dependencies [6a5800e]
- Updated dependencies [6b4d325]
  - @ai-sdk/openai@4.0.0-canary.70
  - @ai-sdk/anthropic@4.0.0-canary.64

## 5.0.0-canary.78

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - @ai-sdk/openai@4.0.0-canary.69
  - @ai-sdk/anthropic@4.0.0-canary.63
  - @ai-sdk/provider-utils@5.0.0-canary.46

## 5.0.0-canary.77

### Patch Changes

- Updated dependencies [94eba1b]
  - @ai-sdk/openai@4.0.0-canary.68

## 5.0.0-canary.76

### Patch Changes

- Updated dependencies [ee798eb]
- Updated dependencies [61bcdb5]
- Updated dependencies [daf6637]
  - @ai-sdk/provider-utils@5.0.0-canary.45
  - @ai-sdk/anthropic@4.0.0-canary.62
  - @ai-sdk/openai@4.0.0-canary.67

## 5.0.0-canary.75

### Patch Changes

- 32603d2: fix (provider/amazon-bedrock): correct mantle subpath exports

## 5.0.0-canary.74

### Patch Changes

- Updated dependencies [e776fc7]
  - @ai-sdk/openai@4.0.0-canary.66

## 5.0.0-canary.73

### Patch Changes

- e02f041: feat(provider/anthropic): add support for `claude-opus-4-8`
- Updated dependencies [e02f041]
  - @ai-sdk/anthropic@4.0.0-canary.61

## 5.0.0-canary.72

### Patch Changes

- Updated dependencies [cd3de8b]
  - @ai-sdk/openai@4.0.0-canary.65

## 5.0.0-canary.71

### Patch Changes

- 9d5a299: fix(amazon-bedrock): support document files in tool results

## 5.0.0-canary.70

### Patch Changes

- Updated dependencies [6c93e36]
- Updated dependencies [f617ac2]
  - @ai-sdk/provider-utils@5.0.0-canary.44
  - @ai-sdk/anthropic@4.0.0-canary.60
  - @ai-sdk/openai@4.0.0-canary.64

## 5.0.0-canary.69

### Patch Changes

- Updated dependencies [648705c]
  - @ai-sdk/anthropic@4.0.0-canary.59

## 5.0.0-canary.68

### Patch Changes

- Updated dependencies [acdbf84]
  - @ai-sdk/anthropic@4.0.0-canary.58

## 5.0.0-canary.67

### Patch Changes

- Updated dependencies [17b5597]
  - @ai-sdk/openai@4.0.0-canary.63

## 5.0.0-canary.66

### Patch Changes

- Updated dependencies [bf837fe]
  - @ai-sdk/openai@4.0.0-canary.62

## 5.0.0-canary.65

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - @ai-sdk/anthropic@4.0.0-canary.57
  - @ai-sdk/openai@4.0.0-canary.61
  - @ai-sdk/provider-utils@5.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.17

## 5.0.0-canary.64

### Patch Changes

- b567a6c: dependency updates
- Updated dependencies [a6617c5]
  - @ai-sdk/provider-utils@5.0.0-canary.42
  - @ai-sdk/anthropic@4.0.0-canary.56
  - @ai-sdk/openai@4.0.0-canary.60

## 5.0.0-canary.63

### Patch Changes

- cd27bca: added bedrock mantle provider
- b555b23: fix(amazon-bedrock): disable native structured output for claude-opus-4-7

## 5.0.0-canary.62

### Patch Changes

- Updated dependencies [a464505]
- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - @ai-sdk/anthropic@4.0.0-canary.55
  - @ai-sdk/provider-utils@5.0.0-canary.41

## 5.0.0-canary.61

### Patch Changes

- Updated dependencies [a7de9c9]
  - @ai-sdk/provider-utils@5.0.0-canary.40
  - @ai-sdk/anthropic@4.0.0-canary.54

## 5.0.0-canary.60

### Patch Changes

- Updated dependencies [105f95b]
  - @ai-sdk/provider-utils@5.0.0-canary.39
  - @ai-sdk/anthropic@4.0.0-canary.53

## 5.0.0-canary.59

### Patch Changes

- Updated dependencies [8018480]
  - @ai-sdk/anthropic@4.0.0-canary.52

## 5.0.0-canary.58

### Patch Changes

- bcbaae6: fix(bedrock): skip passing unsigned reasoning content

## 5.0.0-canary.57

### Patch Changes

- Updated dependencies [ca446f8]
  - @ai-sdk/provider-utils@5.0.0-canary.38
  - @ai-sdk/anthropic@4.0.0-canary.51

## 5.0.0-canary.56

### Patch Changes

- Updated dependencies [d848405]
  - @ai-sdk/provider-utils@5.0.0-canary.37
  - @ai-sdk/anthropic@4.0.0-canary.50

## 5.0.0-canary.55

### Patch Changes

- Updated dependencies [ca39020]
  - @ai-sdk/provider-utils@5.0.0-canary.36
  - @ai-sdk/anthropic@4.0.0-canary.49

## 5.0.0-canary.54

### Patch Changes

- 9c78e5d: fix (provider/amazon-bedrock): preserve cache points on message content parts

## 5.0.0-canary.53

### Patch Changes

- Updated dependencies [f634bac]
  - @ai-sdk/provider-utils@5.0.0-canary.35
  - @ai-sdk/anthropic@4.0.0-canary.48

## 5.0.0-canary.52

### Patch Changes

- Updated dependencies [2610e84]
- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
  - @ai-sdk/anthropic@4.0.0-canary.47
  - @ai-sdk/provider-utils@5.0.0-canary.34

## 5.0.0-canary.51

### Patch Changes

- Updated dependencies [e5c4f40]
  - @ai-sdk/anthropic@4.0.0-canary.46

## 5.0.0-canary.50

### Patch Changes

- 68c5081: fix(provider/amazon-bedrock): mark `input` optional on tool-use schema so streaming `contentBlockStart` events parse under Zod >= 4.4.0
- Updated dependencies [2427d88]
  - @ai-sdk/provider-utils@5.0.0-canary.33
  - @ai-sdk/anthropic@4.0.0-canary.45

## 5.0.0-canary.49

### Patch Changes

- 5463d0d: feat(provider): align tool result output content file part types with top-level message file part types
- Updated dependencies [5463d0d]
  - @ai-sdk/provider-utils@5.0.0-canary.32
  - @ai-sdk/provider@4.0.0-canary.16
  - @ai-sdk/anthropic@4.0.0-canary.44

## 5.0.0-canary.48

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/provider-utils@5.0.0-canary.31
  - @ai-sdk/anthropic@4.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.15

## 5.0.0-beta.47

### Patch Changes

- d0dbd96: Fix `createAmazonBedrock()` capturing `globalThis.fetch` at initialization time, which caused telemetry instrumentation (e.g. OpenTelemetry, Datadog) and other `globalThis.fetch` patches applied after provider creation to be silently ignored.

## 5.0.0-beta.46

### Major Changes

- 04e9009: chore: make provider implementations code patterns more consistent, including renaming certain exported symbols

  For all externally exported symbols that were renamed, the old names continue to work via deprecated aliases.

### Patch Changes

- Updated dependencies [08d2129]
- Updated dependencies [04e9009]
  - @ai-sdk/provider-utils@5.0.0-beta.30
  - @ai-sdk/anthropic@4.0.0-beta.42

## 5.0.0-beta.45

### Patch Changes

- 6732c16: fix(amazon-bedrock): do not use env var AWS_SESSION_TOKEN when keys are explicitly defined
- 9bd6512: feat(provider): change file part data property to be tagged with a type and remove the image part type
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [b6783da]
  - @ai-sdk/provider-utils@5.0.0-beta.29
  - @ai-sdk/anthropic@4.0.0-beta.41
  - @ai-sdk/provider@4.0.0-beta.14

## 5.0.0-beta.44

### Patch Changes

- Updated dependencies [c012d57]
  - @ai-sdk/anthropic@4.0.0-beta.40

## 5.0.0-beta.43

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - @ai-sdk/anthropic@4.0.0-beta.39
  - @ai-sdk/provider@4.0.0-beta.13
  - @ai-sdk/provider-utils@5.0.0-beta.28

## 5.0.0-beta.42

### Patch Changes

- fae8d44: fix(provider/amazon-bedrock): merge custom reasoning config properties when top-level reasoning parameter is set
- 87d1723: chore(anthropic): remove unnecessary messages affix from Anthropic symbols and files
- 58a2ad7: fix: more precise default message for tool execution denial
- Updated dependencies [785fe16]
- Updated dependencies [67df0a0]
- Updated dependencies [87d1723]
- Updated dependencies [befb78c]
- Updated dependencies [0458559]
- Updated dependencies [58a2ad7]
- Updated dependencies [5852c0a]
- Updated dependencies [fc92055]
  - @ai-sdk/provider-utils@5.0.0-beta.27
  - @ai-sdk/anthropic@4.0.0-beta.38

## 5.0.0-beta.41

### Patch Changes

- ed60b47: fix(provider/amazon-bedrock): fix Anthropic reasoning behavior related to Opus 4.7
- Updated dependencies [2e98477]
  - @ai-sdk/provider-utils@5.0.0-beta.26
  - @ai-sdk/anthropic@4.0.0-beta.37

## 5.0.0-beta.40

### Patch Changes

- Updated dependencies [eea8d98]
  - @ai-sdk/provider-utils@5.0.0-beta.25
  - @ai-sdk/anthropic@4.0.0-beta.36

## 5.0.0-beta.39

### Patch Changes

- Updated dependencies [f807e45]
  - @ai-sdk/provider-utils@5.0.0-beta.24
  - @ai-sdk/anthropic@4.0.0-beta.35

## 5.0.0-beta.38

### Patch Changes

- Updated dependencies [350ea38]
  - @ai-sdk/provider-utils@5.0.0-beta.23
  - @ai-sdk/anthropic@4.0.0-beta.34

## 5.0.0-beta.37

### Patch Changes

- Updated dependencies [832f86f]
  - @ai-sdk/anthropic@4.0.0-beta.33

## 5.0.0-beta.36

### Patch Changes

- Updated dependencies [ad0b376]
  - @ai-sdk/anthropic@4.0.0-beta.32

## 5.0.0-beta.35

### Patch Changes

- Updated dependencies [083947b]
  - @ai-sdk/provider-utils@5.0.0-beta.22
  - @ai-sdk/anthropic@4.0.0-beta.31

## 5.0.0-beta.34

### Patch Changes

- 0d8f107: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- Updated dependencies [0d8f107]
  - @ai-sdk/anthropic@4.0.0-beta.30

## 5.0.0-beta.33

### Patch Changes

- Updated dependencies [add1126]
  - @ai-sdk/provider-utils@5.0.0-beta.21
  - @ai-sdk/anthropic@4.0.0-beta.29

## 5.0.0-beta.32

### Patch Changes

- b3976a2: Add workflow serialization support to all provider models.

  **`@ai-sdk/provider-utils`:** New `serializeModel()` helper that extracts only serializable properties from a model instance, filtering out functions and objects containing functions. Third-party provider authors can use this to add workflow support to their own models.

  **All providers:** `headers` is now optional in provider config types. This is non-breaking — existing code that passes `headers` continues to work. Custom provider implementations that construct model configs manually can now omit `headers`, which is useful when models are deserialized from a workflow step boundary where auth is provided separately.

  All provider model classes now include `WORKFLOW_SERIALIZE` and `WORKFLOW_DESERIALIZE` static methods, enabling them to cross workflow step boundaries without serialization errors.

- ff5eba1: feat: roll `image-*` tool output types into their equivalent `file-*` types
- Updated dependencies [b3976a2]
- Updated dependencies [ff5eba1]
  - @ai-sdk/provider-utils@5.0.0-beta.20
  - @ai-sdk/anthropic@4.0.0-beta.28
  - @ai-sdk/provider@4.0.0-beta.12

## 5.0.0-beta.31

### Major Changes

- ef992f8: Remove CommonJS exports from all packages. All packages are now ESM-only (`"type": "module"`). Consumers using `require()` must switch to ESM `import` syntax.

### Patch Changes

- Updated dependencies [ef992f8]
  - @ai-sdk/anthropic@4.0.0-beta.27
  - @ai-sdk/provider@4.0.0-beta.11
  - @ai-sdk/provider-utils@5.0.0-beta.19

## 5.0.0-beta.30

### Patch Changes

- 90e2d8a: chore: fix unused vars not being flagged by our lint tooling
- Updated dependencies [90e2d8a]
  - @ai-sdk/provider-utils@5.0.0-beta.18
  - @ai-sdk/anthropic@4.0.0-beta.26

## 5.0.0-beta.29

### Patch Changes

- Updated dependencies [09bd27b]
  - @ai-sdk/anthropic@4.0.0-beta.25

## 5.0.0-beta.28

### Patch Changes

- Updated dependencies [3ae1786]
  - @ai-sdk/provider-utils@5.0.0-beta.17
  - @ai-sdk/anthropic@4.0.0-beta.24

## 5.0.0-beta.27

### Patch Changes

- Updated dependencies [176466a]
  - @ai-sdk/provider@4.0.0-beta.10
  - @ai-sdk/anthropic@4.0.0-beta.23
  - @ai-sdk/provider-utils@5.0.0-beta.16

## 5.0.0-beta.26

### Patch Changes

- Updated dependencies [e311194]
  - @ai-sdk/provider@4.0.0-beta.9
  - @ai-sdk/anthropic@4.0.0-beta.22
  - @ai-sdk/provider-utils@5.0.0-beta.15

## 5.0.0-beta.25

### Patch Changes

- 24ac76f: fix(amazon-bedrock): preserve empty text blocks when reasoning content is present
- cdc15f3: feat(bedrock): support native structured output for anthropic models without reasoning
- Updated dependencies [34bd95d]
- Updated dependencies [008271d]
  - @ai-sdk/anthropic@4.0.0-beta.21
  - @ai-sdk/provider@4.0.0-beta.8
  - @ai-sdk/provider-utils@5.0.0-beta.14

## 5.0.0-beta.24

### Patch Changes

- Updated dependencies [b0c2869]
- Updated dependencies [7e26e81]
  - @ai-sdk/provider-utils@5.0.0-beta.13
  - @ai-sdk/anthropic@4.0.0-beta.20

## 5.0.0-beta.23

### Patch Changes

- Updated dependencies [46d1149]
  - @ai-sdk/provider-utils@5.0.0-beta.12
  - @ai-sdk/anthropic@4.0.0-beta.19

## 5.0.0-beta.22

### Patch Changes

- Updated dependencies [6fd51c0]
  - @ai-sdk/provider-utils@5.0.0-beta.11
  - @ai-sdk/provider@4.0.0-beta.7
  - @ai-sdk/anthropic@4.0.0-beta.18

## 5.0.0-beta.21

### Patch Changes

- c29a26f: feat(provider): add support for provider references and uploading files as supported per provider
- Updated dependencies [c29a26f]
  - @ai-sdk/provider-utils@5.0.0-beta.10
  - @ai-sdk/anthropic@4.0.0-beta.17
  - @ai-sdk/provider@4.0.0-beta.6

## 5.0.0-beta.20

### Patch Changes

- 38fc777: Add AI Gateway hint to provider READMEs
- Updated dependencies [38fc777]
  - @ai-sdk/anthropic@4.0.0-beta.16

## 5.0.0-beta.19

### Patch Changes

- Updated dependencies [f57c702]
  - @ai-sdk/anthropic@4.0.0-beta.15

## 5.0.0-beta.18

### Patch Changes

- Updated dependencies [2e17091]
  - @ai-sdk/provider-utils@5.0.0-beta.9
  - @ai-sdk/anthropic@4.0.0-beta.14

## 5.0.0-beta.17

### Patch Changes

- Updated dependencies [986c6fd]
- Updated dependencies [493295c]
  - @ai-sdk/provider-utils@5.0.0-beta.8
  - @ai-sdk/anthropic@4.0.0-beta.13

## 5.0.0-beta.16

### Patch Changes

- 6d8716c: feat(bedrock): add support for service tier for model inference

## 5.0.0-beta.15

### Patch Changes

- 4b20a5d: fix(provider/amazon-bedrock): transform bedrock/anthropic error responses to anthropic format

## 5.0.0-beta.14

### Patch Changes

- b0c59e8: fix(amazon-bedrock): preserve reasoning text when signature is present

## 5.0.0-beta.13

### Patch Changes

- 1921625: fix(provider/amazon-bedrock): add tool search beta for Anthropic

## 5.0.0-beta.12

### Patch Changes

- Updated dependencies [1f509d4]
  - @ai-sdk/provider-utils@5.0.0-beta.7
  - @ai-sdk/provider@4.0.0-beta.5
  - @ai-sdk/anthropic@4.0.0-beta.12

## 5.0.0-beta.11

### Patch Changes

- Updated dependencies [0ee8aec]
  - @ai-sdk/anthropic@4.0.0-beta.11

## 5.0.0-beta.10

### Patch Changes

- 3887c70: feat(provider): add new top-level reasoning parameter to spec and support it in `generateText` and `streamText`
- Updated dependencies [3887c70]
  - @ai-sdk/provider-utils@5.0.0-beta.6
  - @ai-sdk/anthropic@4.0.0-beta.10
  - @ai-sdk/provider@4.0.0-beta.4

## 5.0.0-beta.9

### Patch Changes

- Updated dependencies [776b617]
  - @ai-sdk/provider-utils@5.0.0-beta.5
  - @ai-sdk/provider@4.0.0-beta.3
  - @ai-sdk/anthropic@4.0.0-beta.9

## 5.0.0-beta.8

### Patch Changes

- Updated dependencies [61753c3]
  - @ai-sdk/provider-utils@5.0.0-beta.4
  - @ai-sdk/anthropic@4.0.0-beta.8

## 5.0.0-beta.7

### Patch Changes

- Updated dependencies [f7d4f01]
  - @ai-sdk/provider-utils@5.0.0-beta.3
  - @ai-sdk/provider@4.0.0-beta.2
  - @ai-sdk/anthropic@4.0.0-beta.7

## 5.0.0-beta.6

### Patch Changes

- Updated dependencies [21d1ee3]
  - @ai-sdk/anthropic@4.0.0-beta.6

## 5.0.0-beta.5

### Patch Changes

- Updated dependencies [5c2a5a2]
  - @ai-sdk/provider@4.0.0-beta.1
  - @ai-sdk/anthropic@4.0.0-beta.5
  - @ai-sdk/provider-utils@5.0.0-beta.2

## 5.0.0-beta.4

### Patch Changes

- f05a40d: fix(vertex): throw warning when strict: true for vertexAnthropic
- Updated dependencies [f05a40d]
  - @ai-sdk/anthropic@4.0.0-beta.4

## 5.0.0-beta.3

### Patch Changes

- e748b35: chore: update v3 specs to v4
- Updated dependencies [e748b35]
  - @ai-sdk/anthropic@4.0.0-beta.3

## 5.0.0-beta.2

### Patch Changes

- Updated dependencies [1fe058b]
  - @ai-sdk/anthropic@4.0.0-beta.2

## 5.0.0-beta.1

### Patch Changes

- Updated dependencies [531251e]
  - @ai-sdk/provider-utils@5.0.0-beta.1
  - @ai-sdk/anthropic@4.0.0-beta.1

## 5.0.0-beta.0

### Major Changes

- 8359612: Start v7 pre-release

### Patch Changes

- Updated dependencies [8359612]
  - @ai-sdk/anthropic@4.0.0-beta.0
  - @ai-sdk/provider@4.0.0-beta.0
  - @ai-sdk/provider-utils@5.0.0-beta.0

## 4.0.77

### Patch Changes

- Updated dependencies [ad4cfc2]
- Updated dependencies [3fb4e70]
  - @ai-sdk/provider-utils@4.0.19
  - @ai-sdk/anthropic@3.0.58

## 4.0.76

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - @ai-sdk/anthropic@3.0.57

## 4.0.75

### Patch Changes

- e49c34d: feat(anthropic): expose anthropic.anthropicBeta to downstream providers
- e49c34d: feat(anthropic): expose anthropic.anthropicBeta to downstream provider
- Updated dependencies [e49c34d]
- Updated dependencies [e49c34d]
  - @ai-sdk/anthropic@3.0.56

## 4.0.74

### Patch Changes

- Updated dependencies [7531e72]
  - @ai-sdk/anthropic@3.0.55

## 4.0.73

### Patch Changes

- Updated dependencies [56c67d5]
  - @ai-sdk/anthropic@3.0.54

## 4.0.72

### Patch Changes

- Updated dependencies [89caf28]
  - @ai-sdk/anthropic@3.0.53

## 4.0.71

### Patch Changes

- 08336f1: fix(bedrock): strip file extensions from filename
- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - @ai-sdk/anthropic@3.0.52

## 4.0.70

### Patch Changes

- Updated dependencies [64a8fae]
  - @ai-sdk/anthropic@3.0.51

## 4.0.69

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16
  - @ai-sdk/anthropic@3.0.50

## 4.0.68

### Patch Changes

- d98d9ba: Migrated deprecated `output_format` parameter to `output_config.format` for structured outputs + Enabled native structured output support for Bedrock Anthropic models via `output_config.format`.
- Updated dependencies [d98d9ba]
  - @ai-sdk/anthropic@3.0.49

## 4.0.67

### Patch Changes

- Updated dependencies [2164cdf]
  - @ai-sdk/anthropic@3.0.48

## 4.0.66

### Patch Changes

- 91f8777: fix(bedrock/groq): pass strict mode for tools

## 4.0.65

### Patch Changes

- a1a8091: fix(bedrock): ensure tool choice option is enforced

## 4.0.64

### Patch Changes

- Updated dependencies [17978c6]
  - @ai-sdk/anthropic@3.0.47

## 4.0.63

### Patch Changes

- dc34ced: fix(provider/amazon-bedrock): add missing latest Anthropic model IDs to `BedrockChatModelId`

## 4.0.62

### Patch Changes

- Updated dependencies [b094c07]
  - @ai-sdk/anthropic@3.0.46

## 4.0.61

### Patch Changes

- 2a1c664: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model
- Updated dependencies [2a1c664]
  - @ai-sdk/anthropic@3.0.45

## 4.0.60

### Patch Changes

- Updated dependencies [23ac4a3]
  - @ai-sdk/anthropic@3.0.44

## 4.0.59

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15
  - @ai-sdk/anthropic@3.0.43

## 4.0.58

### Patch Changes

- 242696c: feat: normalize and export provider specific model options type names for existing schemas

## 4.0.57

### Patch Changes

- 61d25a9: fix(provider/amazon-bedrock): extract response metadata from api headers
- 08f54fc: feat(provider/amazon-bedrock): add performanceConfig, serviceTier, and cacheDetails to provider metadata

## 4.0.56

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported
- Updated dependencies [99fbed8]
  - @ai-sdk/anthropic@3.0.42

## 4.0.55

### Patch Changes

- Updated dependencies [c60b393]
  - @ai-sdk/anthropic@3.0.41

## 4.0.54

### Patch Changes

- Updated dependencies [8c2b1e1]
  - @ai-sdk/anthropic@3.0.40

## 4.0.53

### Patch Changes

- aebbebd: Remove misleading warning when mixing Anthropic provider-defined tools and standard function tools on Bedrock. The warning incorrectly stated that only Anthropic tools would be used, but both tool types are sent to Bedrock and work correctly together.

## 4.0.52

### Patch Changes

- Updated dependencies [0a0d29c]
  - @ai-sdk/anthropic@3.0.39

## 4.0.51

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/anthropic@3.0.38
  - @ai-sdk/provider-utils@4.0.14

## 4.0.50

### Patch Changes

- 632ab10: feat(amazon-bedrock): add support for new Anthropic adaptive thinking and reasoning effort including max

## 4.0.49

### Patch Changes

- Updated dependencies [e288302]
  - @ai-sdk/anthropic@3.0.37

## 4.0.48

### Patch Changes

- Updated dependencies [1652320]
  - @ai-sdk/anthropic@3.0.36

## 4.0.47

### Patch Changes

- 46bc2b3: fix(amazon-bedrock): proper decoding for base64 data

## 4.0.46

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/anthropic@3.0.35
  - @ai-sdk/provider-utils@4.0.13

## 4.0.45

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12
  - @ai-sdk/anthropic@3.0.34

## 4.0.44

### Patch Changes

- b128d9b: add TTL support for prompt caching

## 4.0.43

### Patch Changes

- Updated dependencies [445cbe3]
  - @ai-sdk/anthropic@3.0.33

## 4.0.42

### Patch Changes

- Updated dependencies [c33343b]
  - @ai-sdk/anthropic@3.0.32

## 4.0.41

### Patch Changes

- 0df64d6: Add `outputDimension` option for Cohere embedding models to control the size of the output embedding vector (256, 512, 1024, or 1536).

## 4.0.40

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6
  - @ai-sdk/anthropic@3.0.31

## 4.0.39

### Patch Changes

- 1524271: chore: add skill information to README files
- Updated dependencies [1524271]
  - @ai-sdk/anthropic@3.0.30

## 4.0.38

### Patch Changes

- 3988c08: docs: fix incorrect and outdated provider docs

## 4.0.37

### Patch Changes

- Updated dependencies [b9d105f]
  - @ai-sdk/anthropic@3.0.29

## 4.0.36

### Patch Changes

- Updated dependencies [2445da4]
  - @ai-sdk/anthropic@3.0.28

## 4.0.35

### Patch Changes

- Updated dependencies [572ea12]
  - @ai-sdk/anthropic@3.0.27

## 4.0.34

### Patch Changes

- Updated dependencies [2c70b90]
  - @ai-sdk/anthropic@3.0.26

## 4.0.33

### Patch Changes

- Updated dependencies [0bb9bcd]
  - @ai-sdk/anthropic@3.0.25

## 4.0.32

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10
  - @ai-sdk/anthropic@3.0.24

## 4.0.31

### Patch Changes

- 151c4aa: Add support for Amazon Nova embedding models by sending the required `taskType` and `singleEmbeddingParams` payload and parsing Nova-style responses.

## 4.0.30

### Patch Changes

- 6ece44c: Fix Cohere embedding model request format on Bedrock by sending the required `input_type` and parsing Cohere-style responses.

## 4.0.29

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/anthropic@3.0.23
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 4.0.28

### Patch Changes

- Updated dependencies [8ccf04b]
  - @ai-sdk/anthropic@3.0.22

## 4.0.27

### Patch Changes

- Updated dependencies [662d359]
  - @ai-sdk/anthropic@3.0.21

## 4.0.26

### Patch Changes

- 2b8369d: chore: add docs to package dist
- Updated dependencies [2b8369d]
  - @ai-sdk/anthropic@3.0.20

## 4.0.25

### Patch Changes

- 8dc54db: chore: add src folders to package bundle
- Updated dependencies [8dc54db]
  - @ai-sdk/anthropic@3.0.19

## 4.0.24

### Patch Changes

- d5466df: fix(amazon-bedrock): normalize tool call IDs for Mistral models

  Mistral models on Bedrock require tool call IDs to match exactly 9 alphanumeric characters. This fix normalizes Bedrock-generated tool call IDs when using Mistral models to prevent validation errors during multi-turn tool calling.

## 4.0.23

### Patch Changes

- Updated dependencies [c10bd49]
  - @ai-sdk/anthropic@3.0.18

## 4.0.22

### Patch Changes

- 3318e0d: feat(provider/amazon-bedrock): add anthropic sub-provider using native invokemodel api

## 4.0.21

### Patch Changes

- Updated dependencies [4729bed]
  - @ai-sdk/anthropic@3.0.17

## 4.0.20

### Patch Changes

- Updated dependencies [d36fa72]
  - @ai-sdk/anthropic@3.0.16

## 4.0.19

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/anthropic@3.0.15
  - @ai-sdk/provider-utils@4.0.8

## 4.0.18

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7
  - @ai-sdk/anthropic@3.0.14

## 4.0.17

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3
  - @ai-sdk/anthropic@3.0.13

## 4.0.16

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5
  - @ai-sdk/anthropic@3.0.12

## 4.0.15

### Patch Changes

- Updated dependencies [8c1c6e3]
  - @ai-sdk/anthropic@3.0.11

## 4.0.14

### Patch Changes

- Updated dependencies [02d9b68]
  - @ai-sdk/anthropic@3.0.10

## 4.0.13

### Patch Changes

- e89fc99: Correct input token calculation logic

## 4.0.12

### Patch Changes

- eff1cb6: fix(bedrock): map reasoningConfig to reasoning_effort for openai models

## 4.0.11

### Patch Changes

- Updated dependencies [de2399b]
  - @ai-sdk/anthropic@3.0.9

## 4.0.10

### Patch Changes

- Updated dependencies [bee4f82]
  - @ai-sdk/anthropic@3.0.8

## 4.0.9

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/anthropic@3.0.7
  - @ai-sdk/provider-utils@4.0.4

## 4.0.8

### Patch Changes

- Updated dependencies [2231e84]
  - @ai-sdk/anthropic@3.0.6

## 4.0.7

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3
  - @ai-sdk/anthropic@3.0.5

## 4.0.6

### Patch Changes

- Updated dependencies [bf39dac]
  - @ai-sdk/anthropic@3.0.4

## 4.0.5

### Patch Changes

- Updated dependencies [77b760d]
  - @ai-sdk/anthropic@3.0.3

## 4.0.4

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/anthropic@3.0.2
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 4.0.3

### Patch Changes

- afe9730: Fix bedrock ConverseStream using /delta/stop_sequence

## 4.0.2

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1
  - @ai-sdk/anthropic@3.0.1

## 4.0.1

### Patch Changes

- 9260982: handle `stop_sequence: null`

## 4.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- ef9d7d6: fix(bedrock): send {} as tool input when streaming tool calls without arguments
- 9ab6ebe: feat(provider/amazon-bedrock): expose stop_sequence in provider metadata

  The Bedrock provider now exposes the specific stop sequence that triggered generation to halt via `providerMetadata.bedrock.stopSequence`. This is implemented by:

  - Requesting `/stop_sequence` via `additionalModelResponseFieldPaths` in the API call
  - Parsing the value from `additionalModelResponseFields.stop_sequence` in both generate and stream responses
  - Exposing it as `stopSequence` in the provider metadata (returns `null` when no stop sequence was matched)

- 0adc679: feat(provider): shared spec v3
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- 2625a04: feat(openai); update spec for mcp approval
- cc24427: Fix reasoning with Bedrock when additionalModelRequestFields is used
- 95f65c2: chore: use import \* from zod/v4
- 58920e0: refactor: consolidate header normalization across packages, remove duplicates, preserve custom headers
- 2a2e17d: fix (provider/amazon-bedrock): deal gracefully with empty tool descriptions
- 9524761: feat: shorthand names for reranking models
- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- 0c4822d: feat: `EmbeddingModelV3`
- 33343c3: fix(amazon-bedrock): clamp temperature to valid 0-1 range with warnings
- 11eefa4: Support user provided filenames in amazon-bedrock-provider
- e8109d3: feat: tool execution approval
- ed329cb: feat: `Provider-V3`
- 3bd2689: feat: extended token usage
- d1bdadb: Added support for reranking models
- 1cad0ab: feat: add provider version to user-agent header
- d711ff8: chore: add model ID for Haiku 4.5
- 8dac895: feat: `LanguageModelV3`
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- 9061dc0: feat: image editing
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- c5e2a7c: Support citations in amazon-bedrock-provider
- 4616b86: chore: update zod peer depenedency version
- d4b2964: fix(provider/amazon-bedrock): normalise headers and body if input is of instance Request
- 88b2c7e: feat(provider/amazon-bedrock,provider/google-vertex-anthropic): add support for tool calling with structured output

  Added support for combining tool calling with structured outputs in both Amazon Bedrock and Google Vertex Anthropic providers. This allows developers to use tools (like weather lookups, web search, etc.) alongside structured JSON output schemas, enabling multi-step agentic workflows with structured final outputs.

  **Amazon Bedrock Changes:**

  - Removed incorrect warning that prevented using tools with JSON response format
  - Updated tool choice to use `{ type: 'required' }` instead of specific tool selection when using structured outputs
  - Added `isJsonResponseFromTool` parameter to finish reason mapping
  - JSON tool responses are correctly converted to text content and finish reason is mapped from `tool_use` to `stop`
  - Added comprehensive test coverage for combining tools with structured outputs
  - Added example files demonstrating the feature

  **Google Vertex Anthropic Changes:**

  - Inherits support from underlying Anthropic provider implementation
  - Added test coverage to verify the feature works correctly
  - Added example files demonstrating the feature

  This brings Anthropic provider's structured output capabilities to the Amazon Bedrock and Google Vertex Anthropic providers.

- 3aeb791: Add Claude Sonnet 4.5 (claude-sonnet-4-5-20250929-v1:0) model support
- 522f6b8: feat: `ImageModelV3`
- 0a6fd91: fix(amazon-bedrock): move anthropic_beta to request body
- 3794514: feat: flexible tool output content support
- cbf52cd: feat: expose raw finish reason
- f65d7df: feat(provider/bedrock): Support Nova 2 extended reasoning `maxReasoningEffort` field
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- 9ab6ebe: Add stop sequence support for amazon bedrock provider
- 1bd7d32: feat: tool-specific strict mode
- Updated dependencies
  - @ai-sdk/anthropic@3.0.0
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 4.0.0-beta.109

### Patch Changes

- Updated dependencies [2049c5b]
  - @ai-sdk/anthropic@3.0.0-beta.98

## 4.0.0-beta.108

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/anthropic@3.0.0-beta.97
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 4.0.0-beta.107

### Patch Changes

- 2625a04: feat(openai); update spec for mcp approval
- Updated dependencies [2625a04]
  - @ai-sdk/anthropic@3.0.0-beta.96
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 4.0.0-beta.106

### Patch Changes

- cbf52cd: feat: expose raw finish reason
- Updated dependencies [cbf52cd]
  - @ai-sdk/anthropic@3.0.0-beta.95
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 4.0.0-beta.105

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/anthropic@3.0.0-beta.94
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 4.0.0-beta.104

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55
  - @ai-sdk/anthropic@3.0.0-beta.93

## 4.0.0-beta.103

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28
  - @ai-sdk/anthropic@3.0.0-beta.92

## 4.0.0-beta.102

### Patch Changes

- 9ab6ebe: feat(provider/amazon-bedrock): expose stop_sequence in provider metadata

  The Bedrock provider now exposes the specific stop sequence that triggered generation to halt via `providerMetadata.bedrock.stopSequence`. This is implemented by:

  - Requesting `/stop_sequence` via `additionalModelResponseFieldPaths` in the API call
  - Parsing the value from `additionalModelResponseFields.stop_sequence` in both generate and stream responses
  - Exposing it as `stopSequence` in the provider metadata (returns `null` when no stop sequence was matched)

- 9ab6ebe: Add stop sequence support for amazon bedrock provider

## 4.0.0-beta.101

### Patch Changes

- Updated dependencies [d129d89]
  - @ai-sdk/anthropic@3.0.0-beta.91

## 4.0.0-beta.100

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/anthropic@3.0.0-beta.90
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 4.0.0-beta.99

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52
  - @ai-sdk/anthropic@3.0.0-beta.89

## 4.0.0-beta.98

### Patch Changes

- Updated dependencies [87db851]
  - @ai-sdk/anthropic@3.0.0-beta.88

## 4.0.0-beta.97

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51
  - @ai-sdk/anthropic@3.0.0-beta.87

## 4.0.0-beta.96

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50
  - @ai-sdk/anthropic@3.0.0-beta.86

## 4.0.0-beta.95

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49
  - @ai-sdk/anthropic@3.0.0-beta.85

## 4.0.0-beta.94

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48
  - @ai-sdk/anthropic@3.0.0-beta.84

## 4.0.0-beta.93

### Patch Changes

- Updated dependencies [6c38080]
  - @ai-sdk/anthropic@3.0.0-beta.83

## 4.0.0-beta.92

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47
  - @ai-sdk/anthropic@3.0.0-beta.82

## 4.0.0-beta.91

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46
  - @ai-sdk/anthropic@3.0.0-beta.81

## 4.0.0-beta.90

### Patch Changes

- Updated dependencies [05d5b9a]
  - @ai-sdk/anthropic@3.0.0-beta.80

## 4.0.0-beta.89

### Patch Changes

- 3bd2689: feat: extended token usage
- Updated dependencies [3bd2689]
  - @ai-sdk/anthropic@3.0.0-beta.79
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 4.0.0-beta.88

### Patch Changes

- Updated dependencies [9e1e758]
  - @ai-sdk/anthropic@3.0.0-beta.78

## 4.0.0-beta.87

### Patch Changes

- Updated dependencies [b2dbfbf]
  - @ai-sdk/anthropic@3.0.0-beta.77

## 4.0.0-beta.86

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/anthropic@3.0.0-beta.76
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 4.0.0-beta.85

### Patch Changes

- Updated dependencies [0ae783e]
  - @ai-sdk/anthropic@3.0.0-beta.75

## 4.0.0-beta.84

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/anthropic@3.0.0-beta.74
  - @ai-sdk/provider@3.0.0-beta.24

## 4.0.0-beta.83

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42
  - @ai-sdk/anthropic@3.0.0-beta.73

## 4.0.0-beta.82

### Patch Changes

- ef9d7d6: fix(bedrock): send {} as tool input when streaming tool calls without arguments

## 4.0.0-beta.81

### Patch Changes

- Updated dependencies [a5f77a6]
  - @ai-sdk/anthropic@3.0.0-beta.72

## 4.0.0-beta.80

### Patch Changes

- f65d7df: feat(provider/bedrock): Support Nova 2 extended reasoning `maxReasoningEffort` field

## 4.0.0-beta.79

### Patch Changes

- 1bd7d32: feat: tool-specific strict mode
- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/anthropic@3.0.0-beta.71
  - @ai-sdk/provider@3.0.0-beta.23

## 4.0.0-beta.78

### Patch Changes

- Updated dependencies [f13958c]
  - @ai-sdk/anthropic@3.0.0-beta.70

## 4.0.0-beta.77

### Patch Changes

- Updated dependencies [589a4ee]
  - @ai-sdk/anthropic@3.0.0-beta.69

## 4.0.0-beta.76

### Patch Changes

- Updated dependencies [9e35785]
  - @ai-sdk/anthropic@3.0.0-beta.68

## 4.0.0-beta.75

### Patch Changes

- Updated dependencies [eb56fc6]
  - @ai-sdk/anthropic@3.0.0-beta.67

## 4.0.0-beta.74

### Patch Changes

- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/anthropic@3.0.0-beta.66
  - @ai-sdk/provider@3.0.0-beta.22

## 4.0.0-beta.73

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/anthropic@3.0.0-beta.65
  - @ai-sdk/provider@3.0.0-beta.21

## 4.0.0-beta.72

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.38
  - @ai-sdk/anthropic@3.0.0-beta.64

## 4.0.0-beta.71

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/anthropic@3.0.0-beta.63
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 4.0.0-beta.70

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
  - @ai-sdk/anthropic@3.0.0-beta.62
  - @ai-sdk/provider@3.0.0-beta.19
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 4.0.0-beta.69

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/anthropic@3.0.0-beta.61
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 4.0.0-beta.68

### Patch Changes

- Updated dependencies [6fc35cb]
  - @ai-sdk/anthropic@3.0.0-beta.60

## 4.0.0-beta.67

### Patch Changes

- Updated dependencies [2109385]
  - @ai-sdk/anthropic@3.0.0-beta.59

## 4.0.0-beta.66

### Patch Changes

- Updated dependencies [83aaad8]
  - @ai-sdk/anthropic@3.0.0-beta.58

## 4.0.0-beta.65

### Patch Changes

- Updated dependencies [b8ea36e]
  - @ai-sdk/anthropic@3.0.0-beta.57

## 4.0.0-beta.64

### Patch Changes

- Updated dependencies [983e394]
  - @ai-sdk/anthropic@3.0.0-beta.56

## 4.0.0-beta.63

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/anthropic@3.0.0-beta.55
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 4.0.0-beta.62

### Patch Changes

- 88b2c7e: feat(provider/amazon-bedrock,provider/google-vertex-anthropic): add support for tool calling with structured output

  Added support for combining tool calling with structured outputs in both Amazon Bedrock and Google Vertex Anthropic providers. This allows developers to use tools (like weather lookups, web search, etc.) alongside structured JSON output schemas, enabling multi-step agentic workflows with structured final outputs.

  **Amazon Bedrock Changes:**

  - Removed incorrect warning that prevented using tools with JSON response format
  - Updated tool choice to use `{ type: 'required' }` instead of specific tool selection when using structured outputs
  - Added `isJsonResponseFromTool` parameter to finish reason mapping
  - JSON tool responses are correctly converted to text content and finish reason is mapped from `tool_use` to `stop`
  - Added comprehensive test coverage for combining tools with structured outputs
  - Added example files demonstrating the feature

  **Google Vertex Anthropic Changes:**

  - Inherits support from underlying Anthropic provider implementation
  - Added test coverage to verify the feature works correctly
  - Added example files demonstrating the feature

  This brings Anthropic provider's structured output capabilities to the Amazon Bedrock and Google Vertex Anthropic providers.

## 4.0.0-beta.61

### Patch Changes

- 0a6fd91: fix(amazon-bedrock): move anthropic_beta to request body

## 4.0.0-beta.60

### Patch Changes

- 33343c3: fix(amazon-bedrock): clamp temperature to valid 0-1 range with warnings
- Updated dependencies [1d15673]
  - @ai-sdk/anthropic@3.0.0-beta.54

## 4.0.0-beta.59

### Patch Changes

- 2a2e17d: fix (provider/amazon-bedrock): deal gracefully with empty tool descriptions

## 4.0.0-beta.58

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/anthropic@3.0.0-beta.53
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 4.0.0-beta.57

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32
  - @ai-sdk/anthropic@3.0.0-beta.52

## 4.0.0-beta.56

### Patch Changes

- Updated dependencies [1742445]
  - @ai-sdk/anthropic@3.0.0-beta.51

## 4.0.0-beta.55

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/anthropic@3.0.0-beta.50
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 4.0.0-beta.54

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30
  - @ai-sdk/anthropic@3.0.0-beta.49

## 4.0.0-beta.53

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/anthropic@3.0.0-beta.48
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 4.0.0-beta.52

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28
  - @ai-sdk/anthropic@3.0.0-beta.47

## 4.0.0-beta.51

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/anthropic@3.0.0-beta.46
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 4.0.0-beta.50

### Patch Changes

- Updated dependencies [f4e4a95]
  - @ai-sdk/anthropic@3.0.0-beta.45

## 4.0.0-beta.49

### Patch Changes

- Updated dependencies [cf4e2a9]
  - @ai-sdk/anthropic@3.0.0-beta.44

## 4.0.0-beta.48

### Patch Changes

- 9524761: feat: shorthand names for reranking models

## 4.0.0-beta.47

### Patch Changes

- d1bdadb: Added support for reranking models
- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/anthropic@3.0.0-beta.43
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 4.0.0-beta.46

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/anthropic@3.0.0-beta.42
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 4.0.0-beta.45

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/anthropic@3.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 4.0.0-beta.44

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/anthropic@3.0.0-beta.40
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 4.0.0-beta.43

### Patch Changes

- 58920e0: refactor: consolidate header normalization across packages, remove duplicates, preserve custom headers
- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22
  - @ai-sdk/anthropic@3.0.0-beta.39

## 4.0.0-beta.42

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21
  - @ai-sdk/anthropic@3.0.0-beta.38

## 4.0.0-beta.41

### Patch Changes

- Updated dependencies [7c4328e]
  - @ai-sdk/anthropic@3.0.0-beta.37

## 4.0.0-beta.40

### Patch Changes

- Updated dependencies [21f378c]
  - @ai-sdk/anthropic@3.0.0-beta.36

## 4.0.0-beta.39

### Patch Changes

- Updated dependencies [80894b3]
  - @ai-sdk/anthropic@3.0.0-beta.35

## 4.0.0-beta.38

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20
  - @ai-sdk/anthropic@3.0.0-beta.34

## 4.0.0-beta.37

### Patch Changes

- Updated dependencies [0e38a79]
  - @ai-sdk/anthropic@3.0.0-beta.33

## 4.0.0-beta.36

### Patch Changes

- Updated dependencies [f4db7b5]
  - @ai-sdk/anthropic@3.0.0-beta.32

## 4.0.0-beta.35

### Patch Changes

- Updated dependencies [ca07285]
  - @ai-sdk/anthropic@3.0.0-beta.31

## 4.0.0-beta.34

### Patch Changes

- Updated dependencies [9354297]
  - @ai-sdk/anthropic@3.0.0-beta.30

## 4.0.0-beta.33

### Patch Changes

- 3794514: feat: flexible tool output content support
- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/anthropic@3.0.0-beta.29
  - @ai-sdk/provider@3.0.0-beta.8

## 4.0.0-beta.32

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@3.0.0-beta.28
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 4.0.0-beta.31

### Patch Changes

- Updated dependencies [4c5a6be]
  - @ai-sdk/anthropic@3.0.0-beta.27

## 4.0.0-beta.30

### Patch Changes

- d711ff8: chore: add model ID for Haiku 4.5
- Updated dependencies [f33a018]
  - @ai-sdk/anthropic@3.0.0-beta.26

## 4.0.0-beta.29

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17
  - @ai-sdk/anthropic@3.0.0-beta.25

## 4.0.0-beta.28

### Patch Changes

- Updated dependencies [d08308b]
  - @ai-sdk/anthropic@3.0.0-beta.24

## 4.0.0-beta.27

### Patch Changes

- Updated dependencies [6f845b4]
  - @ai-sdk/anthropic@3.0.0-beta.23

## 4.0.0-beta.26

### Patch Changes

- cc24427: Fix reasoning with Bedrock when additionalModelRequestFields is used

## 4.0.0-beta.25

### Patch Changes

- Updated dependencies [ed537e1]
  - @ai-sdk/anthropic@3.0.0-beta.22

## 4.0.0-beta.24

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16
  - @ai-sdk/anthropic@3.0.0-beta.21

## 4.0.0-beta.23

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15
  - @ai-sdk/anthropic@3.0.0-beta.20

## 4.0.0-beta.22

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14
  - @ai-sdk/anthropic@3.0.0-beta.19

## 4.0.0-beta.21

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13
  - @ai-sdk/anthropic@3.0.0-beta.18

## 4.0.0-beta.20

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12
  - @ai-sdk/anthropic@3.0.0-beta.17

## 4.0.0-beta.19

### Patch Changes

- Updated dependencies [9cff587]
  - @ai-sdk/anthropic@3.0.0-beta.16

## 4.0.0-beta.18

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11
  - @ai-sdk/anthropic@3.0.0-beta.15

## 4.0.0-beta.17

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/anthropic@3.0.0-beta.14
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 3.1.0-beta.16

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9
  - @ai-sdk/anthropic@2.1.0-beta.13

## 3.1.0-beta.15

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8
  - @ai-sdk/anthropic@2.1.0-beta.12

## 3.1.0-beta.14

### Patch Changes

- 11eefa4: Support user provided filenames in amazon-bedrock-provider

## 3.1.0-beta.13

### Patch Changes

- e8109d3: feat: tool execution approval
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/provider-utils@3.1.0-beta.7
  - @ai-sdk/anthropic@2.1.0-beta.11

## 3.1.0-beta.12

### Patch Changes

- Updated dependencies [dedf206]
  - @ai-sdk/anthropic@2.1.0-beta.10

## 3.1.0-beta.11

### Patch Changes

- 0adc679: feat(provider): shared spec v3
- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/anthropic@2.1.0-beta.9
  - @ai-sdk/provider@2.1.0-beta.4

## 3.1.0-beta.10

### Patch Changes

- c5e2a7c: Support citations in amazon-bedrock-provider
- 3aeb791: Add Claude Sonnet 4.5 (claude-sonnet-4-5-20250929-v1:0) model support

## 3.1.0-beta.9

### Patch Changes

- d4b2964: fix(provider/amazon-bedrock): normalise headers and body if input is of instance Request

## 3.1.0-beta.8

### Patch Changes

- Updated dependencies [a5a8db4]
  - @ai-sdk/anthropic@2.1.0-beta.8

## 3.1.0-beta.7

### Patch Changes

- Updated dependencies [e1e2821]
  - @ai-sdk/anthropic@2.1.0-beta.7

## 3.1.0-beta.6

### Patch Changes

- 8dac895: feat: `LanguageModelV3`
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/anthropic@2.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.3

## 3.1.0-beta.5

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.1.0-beta.5

## 3.1.0-beta.4

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4
  - @ai-sdk/anthropic@2.1.0-beta.4

## 3.1.0-beta.3

### Patch Changes

- ed329cb: feat: `Provider-V3`
- 522f6b8: feat: `ImageModelV3`
- Updated dependencies
  - @ai-sdk/anthropic@2.1.0-beta.3
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 3.1.0-beta.2

### Patch Changes

- 0c4822d: feat: `EmbeddingModelV3`
- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/anthropic@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 3.1.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1
  - @ai-sdk/anthropic@2.1.0-beta.1

## 3.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/anthropic@2.1.0-beta.0
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 3.0.22

### Patch Changes

- 32f3cef: feat: adding user-agent to all packages that use global fetch directly

## 3.0.21

### Patch Changes

- Updated dependencies [da92132]
  - @ai-sdk/anthropic@2.0.17

## 3.0.20

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9
  - @ai-sdk/anthropic@2.0.16

## 3.0.19

### Patch Changes

- Updated dependencies [c8aab0a]
  - @ai-sdk/anthropic@2.0.15

## 3.0.18

### Patch Changes

- Updated dependencies [2338c79]
  - @ai-sdk/anthropic@2.0.14

## 3.0.17

### Patch Changes

- Updated dependencies [cd458a8]
  - @ai-sdk/anthropic@2.0.13

## 3.0.16

### Patch Changes

- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8
  - @ai-sdk/anthropic@2.0.12

## 3.0.15

### Patch Changes

- Updated dependencies [c7fee29]
  - @ai-sdk/anthropic@2.0.11

## 3.0.14

### Patch Changes

- Updated dependencies [c152ef7]
  - @ai-sdk/anthropic@2.0.10

## 3.0.13

### Patch Changes

- Updated dependencies [cdc6b7a]
  - @ai-sdk/anthropic@2.0.9

## 3.0.12

### Patch Changes

- Updated dependencies [886e7cd]
  - @ai-sdk/provider-utils@3.0.7
  - @ai-sdk/anthropic@2.0.8

## 3.0.11

### Patch Changes

- Updated dependencies [1b5a3d3]
  - @ai-sdk/provider-utils@3.0.6
  - @ai-sdk/anthropic@2.0.7

## 3.0.10

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5
  - @ai-sdk/anthropic@2.0.6

## 3.0.9

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4
  - @ai-sdk/anthropic@2.0.5

## 3.0.8

### Patch Changes

- Updated dependencies [ae859ce]
  - @ai-sdk/anthropic@2.0.4

## 3.0.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3
  - @ai-sdk/anthropic@2.0.3

## 3.0.6

### Patch Changes

- Updated dependencies [38ac190]
  - @ai-sdk/provider-utils@3.0.2
  - @ai-sdk/anthropic@2.0.2

## 3.0.5

### Patch Changes

- c2871e6: fix(provider/amazon-bedrock): resolve opus 4.1 reasoning mode validation error

## 3.0.4

### Patch Changes

- 9aa06a7: filter out blank text blocks

## 3.0.3

### Patch Changes

- c44166d: Add support for Amazon Nova Models, cross region inference profiles and OpenAI gpt-oss in `@ai-sdk/amazon-bedrock` provider
- fbc9f06: feat(amazon-bedrock): add topK support

## 3.0.2

### Patch Changes

- 109fb4d: Add support for Anthropic Claude Opus 4.1 model (anthropic.claude-opus-4-1-20250805-v1:0)

## 3.0.1

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1
  - @ai-sdk/anthropic@2.0.1

## 3.0.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- 97ea26f: chore(providers/bedrock): convert to providerOptions
- 97ea26f: chore(providers/bedrock): use camelCase for providerOptions
- 314edb2: Add API key authentication support for Amazon Bedrock with Bearer token and automatic SigV4 fallback
- fa49207: feat(providers/openai-compatible): convert to providerOptions
- e2aceaf: feat: add raw chunk support
- eb173f1: chore (providers): remove model shorthand deprecation warnings
- a89add7: fix(amazon-bedrock): add structured output support for claude models
- 26735b5: chore(embedding-model): add v2 interface
- a8c8bd5: feat(embed-many): respect supportsParallelCalls & concurrency
- 0893170: fix(amazon-bedrock): handle empty activeTools with tool conversation history
- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- a10bf62: Fixes "Extra inputs are not permitted" error when using reasoning with Bedrock
- 92c0b4b: chore(providers/bedrock): update embedding model to use providerOptions
- 3593385: fix(bedrock): resolve mime-types of document and images
- d1a034f: feature: using Zod 4 for internal stuff
- c87b7e4: feat (provider/amazon-bedrock): add Claude 4 model ids (claude-sonnet-4-20250514-v1:0, claude-opus-4-20250514-v1:0)
- d546725: fix(provider/amazon-bedrock): use consistent document names for prompt cache effectiveness
- b652872: fix(provider/bedrock): include toolConfig when conversation contains tool content
- 205077b: fix: improve Zod compatibility
- f418dd7: Added anthropic provider defined tool support to amazon bedrock
- 6f231db: fix(providers): always use optional instead of mix of nullish for providerOptions
- 89eaf5e: Add style parameter support for Amazon Bedrock Nova Canvas image generation
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0
  - @ai-sdk/anthropic@2.0.0

## 3.0.0-beta.15

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10
  - @ai-sdk/anthropic@2.0.0-beta.13

## 3.0.0-beta.14

### Patch Changes

- f418dd7: Added anthropic provider defined tool support to amazon bedrock
- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-beta.12
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 3.0.0-beta.13

### Patch Changes

- eb173f1: chore (providers): remove model shorthand deprecation warnings
- Updated dependencies [dd5fd43]
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 3.0.0-beta.12

### Patch Changes

- 0893170: fix(amazon-bedrock): handle empty activeTools with tool conversation history
- Updated dependencies [e7fcc86]
  - @ai-sdk/provider-utils@3.0.0-beta.7

## 3.0.0-beta.11

### Patch Changes

- a89add7: fix(amazon-bedrock): add structured output support for claude models

## 3.0.0-beta.10

### Patch Changes

- b652872: fix(provider/bedrock): include toolConfig when conversation contains tool content
- Updated dependencies [ac34802]
  - @ai-sdk/provider-utils@3.0.0-beta.6

## 3.0.0-beta.9

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5

## 3.0.0-beta.8

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies [205077b]
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 3.0.0-beta.7

### Patch Changes

- 314edb2: Add API key authentication support for Amazon Bedrock with Bearer token and automatic SigV4 fallback

## 3.0.0-beta.6

### Patch Changes

- Updated dependencies [05d2819]
  - @ai-sdk/provider-utils@3.0.0-beta.3

## 3.0.0-beta.5

### Patch Changes

- 89eaf5e: Add style parameter support for Amazon Bedrock Nova Canvas image generation

## 3.0.0-beta.4

### Patch Changes

- a10bf62: Fixes "Extra inputs are not permitted" error when using reasoning with Bedrock

## 3.0.0-beta.3

### Patch Changes

- 3593385: fix(bedrock): resolve mime-types of document and images

## 3.0.0-beta.2

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 3.0.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 3.0.0-alpha.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 3.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 3.0.0-alpha.13

### Patch Changes

- Updated dependencies [68ecf2f]
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 3.0.0-alpha.12

### Patch Changes

- e2aceaf: feat: add raw chunk support
- Updated dependencies [e2aceaf]
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 3.0.0-alpha.11

### Patch Changes

- d546725: fix(provider/amazon-bedrock): use consistent document names for prompt cache effectiveness
- Updated dependencies [c1e6647]
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 3.0.0-alpha.10

### Patch Changes

- Updated dependencies [c4df419]
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 3.0.0-alpha.9

### Patch Changes

- c87b7e4: feat (provider/amazon-bedrock): add Claude 4 model ids (claude-sonnet-4-20250514-v1:0, claude-opus-4-20250514-v1:0)
- Updated dependencies [811dff3]
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 3.0.0-alpha.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8

## 3.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 3.0.0-alpha.6

### Patch Changes

- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 3.0.0-alpha.4

### Patch Changes

- Updated dependencies [dc714f3]
  - @ai-sdk/provider@2.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 3.0.0-alpha.3

### Patch Changes

- Updated dependencies [6b98118]
  - @ai-sdk/provider@2.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 3.0.0-alpha.2

### Patch Changes

- Updated dependencies [26535e0]
  - @ai-sdk/provider@2.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 3.0.0-alpha.1

### Patch Changes

- Updated dependencies [3f2f00c]
  - @ai-sdk/provider@2.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 3.0.0-canary.19

### Patch Changes

- Updated dependencies [faf8446]
  - @ai-sdk/provider-utils@3.0.0-canary.19

## 3.0.0-canary.18

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18

## 3.0.0-canary.17

### Patch Changes

- Updated dependencies [ea7a7c9]
  - @ai-sdk/provider-utils@3.0.0-canary.17

## 3.0.0-canary.16

### Patch Changes

- Updated dependencies [87b828f]
  - @ai-sdk/provider-utils@3.0.0-canary.16

## 3.0.0-canary.15

### Patch Changes

- a8c8bd5: feat(embed-many): respect supportsParallelCalls & concurrency
- 6f231db: fix(providers): always use optional instead of mix of nullish for providerOptions
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14

## 3.0.0-canary.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13

## 3.0.0-canary.13

### Patch Changes

- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13

## 3.0.0-canary.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 3.0.0-canary.11

### Patch Changes

- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.11
  - @ai-sdk/provider@2.0.0-canary.10

## 3.0.0-canary.10

### Patch Changes

- Updated dependencies [e86be6f]
  - @ai-sdk/provider@2.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.10

## 3.0.0-canary.9

### Patch Changes

- 92c0b4b: chore(providers/bedrock): update embedding model to use providerOptions
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 3.0.0-canary.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7

## 3.0.0-canary.7

### Patch Changes

- fa49207: feat(providers/openai-compatible): convert to providerOptions
- 26735b5: chore(embedding-model): add v2 interface
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.6
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 3.0.0-canary.6

### Patch Changes

- 97ea26f: chore(providers/bedrock): convert to providerOptions
- 97ea26f: chore(providers/bedrock): use camelCase for providerOptions
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.6

## 3.0.0-canary.5

### Patch Changes

- Updated dependencies [6f6bb89]
  - @ai-sdk/provider@2.0.0-canary.4
  - @ai-sdk/provider-utils@3.0.0-canary.5

## 3.0.0-canary.4

### Patch Changes

- Updated dependencies [d1a1aa1]
  - @ai-sdk/provider@2.0.0-canary.3
  - @ai-sdk/provider-utils@3.0.0-canary.4

## 3.0.0-canary.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2

## 3.0.0-canary.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.1
  - @ai-sdk/provider-utils@3.0.0-canary.2

## 3.0.0-canary.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.1

## 3.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- Updated dependencies [d5f588f]
  - @ai-sdk/provider-utils@3.0.0-canary.0
  - @ai-sdk/provider@2.0.0-canary.0

## 2.2.4

### Patch Changes

- Updated dependencies [28be004]
  - @ai-sdk/provider-utils@2.2.3

## 2.2.3

### Patch Changes

- Updated dependencies [b01120e]
  - @ai-sdk/provider-utils@2.2.2

## 2.2.2

### Patch Changes

- 2085e59: feat (provider/amazon-bedrock): support tool results with image parts

## 2.2.1

### Patch Changes

- Updated dependencies [f10f0fa]
  - @ai-sdk/provider-utils@2.2.1

## 2.2.0

### Minor Changes

- 5bc638d: AI SDK 4.2

### Patch Changes

- Updated dependencies [5bc638d]
  - @ai-sdk/provider@1.1.0
  - @ai-sdk/provider-utils@2.2.0

## 2.1.6

### Patch Changes

- Updated dependencies [d0c4659]
  - @ai-sdk/provider-utils@2.1.15

## 2.1.5

### Patch Changes

- Updated dependencies [0bd5bc6]
  - @ai-sdk/provider@1.0.12
  - @ai-sdk/provider-utils@2.1.14

## 2.1.4

### Patch Changes

- d65df9d: feat (provider/amazon-bedrock): support AWS credential providers

## 2.1.3

### Patch Changes

- Updated dependencies [2e1101a]
  - @ai-sdk/provider@1.0.11
  - @ai-sdk/provider-utils@2.1.13

## 2.1.2

### Patch Changes

- Updated dependencies [1531959]
  - @ai-sdk/provider-utils@2.1.12

## 2.1.1

### Patch Changes

- a841484: fix (provider/bedrock): support budgetTokens

## 2.1.0

### Minor Changes

- cf7d818: feat (providers/amazon-bedrock): Add reasoning support to amazon-bedrock

## 2.0.6

### Patch Changes

- Updated dependencies [e1d3d42]
  - @ai-sdk/provider@1.0.10
  - @ai-sdk/provider-utils@2.1.11

## 2.0.5

### Patch Changes

- 58c3411: feat (provider/amazon-bedrock): add generate image support for Amazon Nova Canvas

## 2.0.4

### Patch Changes

- Updated dependencies [ddf9740]
  - @ai-sdk/provider@1.0.9
  - @ai-sdk/provider-utils@2.1.10

## 2.0.3

### Patch Changes

- d1475de: feat (provider/amazon-bedrock): add support for cache points

## 2.0.2

### Patch Changes

- Updated dependencies [2761f06]
  - @ai-sdk/provider@1.0.8
  - @ai-sdk/provider-utils@2.1.9

## 2.0.1

### Patch Changes

- Updated dependencies [2e898b4]
  - @ai-sdk/provider-utils@2.1.8

## 2.0.0

### Major Changes

- 3ff4ef8: feat (provider/amazon-bedrock): remove dependence on AWS SDK Bedrock client library

### Patch Changes

- Updated dependencies [3ff4ef8]
  - @ai-sdk/provider-utils@2.1.7

## 1.1.6

### Patch Changes

- Updated dependencies [d89c3b9]
  - @ai-sdk/provider@1.0.7
  - @ai-sdk/provider-utils@2.1.6

## 1.1.5

### Patch Changes

- Updated dependencies [3a602ca]
  - @ai-sdk/provider-utils@2.1.5

## 1.1.4

### Patch Changes

- Updated dependencies [066206e]
  - @ai-sdk/provider-utils@2.1.4

## 1.1.3

### Patch Changes

- Updated dependencies [39e5c1f]
  - @ai-sdk/provider-utils@2.1.3

## 1.1.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/provider@1.0.6

## 1.1.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.1.1
  - @ai-sdk/provider@1.0.5

## 1.1.0

### Minor Changes

- 62ba5ad: release: AI SDK 4.1

### Patch Changes

- Updated dependencies [62ba5ad]
  - @ai-sdk/provider-utils@2.1.0

## 1.0.9

### Patch Changes

- Updated dependencies [00114c5]
  - @ai-sdk/provider-utils@2.0.8

## 1.0.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.7

## 1.0.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@1.0.4
  - @ai-sdk/provider-utils@2.0.6

## 1.0.6

### Patch Changes

- 5ed5e45: chore (config): Use ts-library.json tsconfig for no-UI libs.
- Updated dependencies [5ed5e45]
  - @ai-sdk/provider-utils@2.0.5
  - @ai-sdk/provider@1.0.3

## 1.0.5

### Patch Changes

- Updated dependencies [09a9cab]
  - @ai-sdk/provider@1.0.2
  - @ai-sdk/provider-utils@2.0.4

## 1.0.4

### Patch Changes

- Updated dependencies [0984f0b]
  - @ai-sdk/provider-utils@2.0.3

## 1.0.3

### Patch Changes

- Updated dependencies [b446ae5]
  - @ai-sdk/provider@1.0.1
  - @ai-sdk/provider-utils@2.0.2

## 1.0.2

### Patch Changes

- b748dfb: feat (providers): update model lists

## 1.0.1

### Patch Changes

- Updated dependencies [c3ab5de]
  - @ai-sdk/provider-utils@2.0.1

## 1.0.0

### Major Changes

- 66060f7: chore (release): bump major version to 4.0

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0
  - @ai-sdk/provider@1.0.0

## 1.0.0-canary.3

### Patch Changes

- Updated dependencies [8426f55]
  - @ai-sdk/provider-utils@2.0.0-canary.3

## 1.0.0-canary.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.2

## 1.0.0-canary.1

### Patch Changes

- Updated dependencies [b1da952]
  - @ai-sdk/provider-utils@2.0.0-canary.1

## 1.0.0-canary.0

### Major Changes

- 66060f7: chore (release): bump major version to 4.0

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.0
  - @ai-sdk/provider@1.0.0-canary.0

## 0.0.36

### Patch Changes

- e6042b1: feat (provider/anthropic): add haiku 3.5 model ids

## 0.0.35

### Patch Changes

- ac380e3: fix (provider/anthropic): continuation mode with 3+ steps

## 0.0.34

### Patch Changes

- b01bbb7: fix (provider/bedrock): tool calling broken w/ sonnet 3.5

## 0.0.33

### Patch Changes

- bc0ffc5: feat (provider/bedrock): add file content part support

## 0.0.32

### Patch Changes

- 3b1b69a: feat: provider-defined tools
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.22
  - @ai-sdk/provider@0.0.26

## 0.0.31

### Patch Changes

- Updated dependencies [b9b0d7b]
  - @ai-sdk/provider@0.0.25
  - @ai-sdk/provider-utils@1.0.21

## 0.0.30

### Patch Changes

- 59d1abf: feat (provider/bedrock): support Bedrock amazon.titan-embed-text-v1 and amazon.titan-embed-text-v2:0 embeddings

## 0.0.29

### Patch Changes

- 8c3847e: fix (provider/bedrock): update amazon bedrock package to use safe version of aws sdk

## 0.0.28

### Patch Changes

- Updated dependencies [d595d0d]
  - @ai-sdk/provider@0.0.24
  - @ai-sdk/provider-utils@1.0.20

## 0.0.27

### Patch Changes

- 8a15307: fix (provider/bedrock): support assistant messages with trailing whitespace

## 0.0.26

### Patch Changes

- 8f080f4: fix (provider/bedrock): support parallel tool calls in streaming mode

## 0.0.25

### Patch Changes

- Updated dependencies [273f696]
  - @ai-sdk/provider-utils@1.0.19

## 0.0.24

### Patch Changes

- 01fc6c0: feat (provider/amazon-bedrock): support guardrails

## 0.0.23

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.18
  - @ai-sdk/provider@0.0.23

## 0.0.22

### Patch Changes

- c434799: feat (provider/bedrock): support multiple leading system messages

## 0.0.21

### Patch Changes

- 26515cb: feat (ai/provider): introduce ProviderV1 specification
- Updated dependencies [26515cb]
  - @ai-sdk/provider@0.0.22
  - @ai-sdk/provider-utils@1.0.17

## 0.0.20

### Patch Changes

- Updated dependencies [09f895f]
  - @ai-sdk/provider-utils@1.0.16

## 0.0.19

### Patch Changes

- d67fa9c: feat (provider/amazon-bedrock): add support for session tokens
- Updated dependencies [d67fa9c]
  - @ai-sdk/provider-utils@1.0.15

## 0.0.18

### Patch Changes

- Updated dependencies [f2c025e]
  - @ai-sdk/provider@0.0.21
  - @ai-sdk/provider-utils@1.0.14

## 0.0.17

### Patch Changes

- Updated dependencies [6ac355e]
  - @ai-sdk/provider@0.0.20
  - @ai-sdk/provider-utils@1.0.13

## 0.0.16

### Patch Changes

- Updated dependencies [dd712ac]
  - @ai-sdk/provider-utils@1.0.12

## 0.0.15

### Patch Changes

- 89b18ca: fix (ai/provider): send finish reason 'unknown' by default
- Updated dependencies [dd4a0f5]
  - @ai-sdk/provider@0.0.19
  - @ai-sdk/provider-utils@1.0.11

## 0.0.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.10
  - @ai-sdk/provider@0.0.18

## 0.0.13

### Patch Changes

- Updated dependencies [029af4c]
  - @ai-sdk/provider@0.0.17
  - @ai-sdk/provider-utils@1.0.9

## 0.0.12

### Patch Changes

- Updated dependencies [d58517b]
  - @ai-sdk/provider@0.0.16
  - @ai-sdk/provider-utils@1.0.8

## 0.0.11

### Patch Changes

- Updated dependencies [96aed25]
  - @ai-sdk/provider@0.0.15
  - @ai-sdk/provider-utils@1.0.7

## 0.0.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.6

## 0.0.9

### Patch Changes

- a8d1c9e9: feat (ai/core): parallel image download
- Updated dependencies [a8d1c9e9]
  - @ai-sdk/provider-utils@1.0.5
  - @ai-sdk/provider@0.0.14

## 0.0.8

### Patch Changes

- Updated dependencies [4f88248f]
  - @ai-sdk/provider-utils@1.0.4

## 0.0.7

### Patch Changes

- 2b9da0f0: feat (core): support stopSequences setting.
- a5b58845: feat (core): support topK setting
- 4aa8deb3: feat (provider): support responseFormat setting in provider api
- 13b27ec6: chore (ai/core): remove grammar mode
- Updated dependencies
  - @ai-sdk/provider@0.0.13
  - @ai-sdk/provider-utils@1.0.3

## 0.0.6

### Patch Changes

- 42b11b8e: fix (provider/aws-bedrock): pass tool parameters for object generation without stringify

## 0.0.5

### Patch Changes

- Updated dependencies [b7290943]
  - @ai-sdk/provider@0.0.12
  - @ai-sdk/provider-utils@1.0.2

## 0.0.4

### Patch Changes

- Updated dependencies [d481729f]
  - @ai-sdk/provider-utils@1.0.1

## 0.0.3

### Patch Changes

- 5edc6110: feat (ai/core): add custom request header support
- Updated dependencies
  - @ai-sdk/provider@0.0.11
  - @ai-sdk/provider-utils@1.0.0

## 0.0.2

### Patch Changes

- 542a2b28: feat (@ai-sdk/bedrock): support custom bedrock configuration

## 0.0.1

### Patch Changes

- 02f6a088: feat (@ai-sdk/amazon-bedrock): add Amazon Bedrock provider
- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16
