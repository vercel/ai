# @ai-sdk/gateway

## 2.0.196

### Patch Changes

- ba145a4: Backport: chore(provider/gateway): update gateway model settings files
- df9be69: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.195

### Patch Changes

- 78b94c3: Backport: chore(provider/gateway): update gateway model settings files
- 43fef7f: Backport: chore(provider/gateway): update gateway model settings files
- aee54b5: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49

## 2.0.194

### Patch Changes

- 8022bac: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens, and prevent failed schema enforcement from returning executable tool calls.
- cd8cb59: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.193

### Patch Changes

- 1787ea5: Add Gemini Helium with minimal through xhigh thinking levels and support automatic video processing in the Google APIs.

## 2.0.192

### Patch Changes

- 71caf08: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.191

### Patch Changes

- c3116d8: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.190

### Patch Changes

- 3d59d7f: Backport: chore(provider/gateway): update gateway model settings files
- 597a4d2: Add the GPT-6.3 Astra model ID to OpenAI and AI Gateway.

## 2.0.189

### Patch Changes

- 6fd6d98: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.188

### Patch Changes

- e375369: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.187

### Patch Changes

- 53a5394: Backport: chore(provider/gateway): update gateway model settings files
- 1e4ff5a: Backport: chore(provider/gateway): update gateway model settings files
- 88d3011: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.186

### Patch Changes

- 15322e9: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.185

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48

## 2.0.184

### Patch Changes

- 05c363b: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [d4deb3b]
  - @ai-sdk/provider-utils@3.0.47

## 2.0.183

### Patch Changes

- 2bed31c: Backport: chore(provider/gateway): update gateway model settings files
- 4fb0c6d: Backport: chore(provider/gateway): update gateway model settings files
- 90ebfd5: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.182

### Patch Changes

- e88ddaa: Map AI Gateway `access_policy_denied` error responses (HTTP 403) to the new `GatewayAccessPolicyDeniedError` instead of `GatewayInternalServerError`. Use `GatewayAccessPolicyDeniedError.isInstance(error)` to tell an access policy denial from other 403 errors. When the response includes them, the error exposes the denying policy IDs (`policyIds`) and the models and providers the policies removed (`removedModels`, `removedProviders`).
- 68bf653: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.181

### Patch Changes

- 09657bb: Backport: chore(provider/gateway): update gateway model settings files
- f046ed8: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.180

### Patch Changes

- 71955f0: Add support for the `gemini-4-carbon` model with the same capabilities as `gemini-4-argon`.
- 7d50c2f: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.179

### Patch Changes

- 2041794: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [c31e0a2]
  - @ai-sdk/provider-utils@3.0.46

## 2.0.178

### Patch Changes

- e0eb120: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2` and `us.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, no sampling parameters, no forced tool use, and native structured outputs by default

- 5111655: Add `meta/muse-ember` to the available language model IDs.

## 2.0.177

### Patch Changes

- c6c7ae0: Backport: chore(provider/gateway): update gateway model settings files
- ebc2cd9: Backport: chore(provider/gateway): update gateway model settings files
- a7ebf30: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [49c554d]
- Updated dependencies [b753c03]
  - @ai-sdk/provider-utils@3.0.45

## 2.0.176

### Patch Changes

- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
  - @ai-sdk/provider-utils@3.0.44

## 2.0.175

### Patch Changes

- 80dca68: fix(gateway): Preserve AbortError and TimeoutError cancellation reasons instead of wrapping them in retryable GatewayResponseError errors with status 500.
- 74e240d: Backport: chore(provider/gateway): update gateway model settings files
- a16b8df: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.174

### Patch Changes

- f912b4e: Backport: chore(provider/gateway): update gateway model settings files
- 4968d4a: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [a1a772f]
  - @ai-sdk/provider-utils@3.0.43

## 2.0.173

### Patch Changes

- ab8e7fe: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.172

### Patch Changes

- 0a444c6: feat(provider/moonshotai): add kimi-k3.1-pro and kimi-k3.1-pro-highspeed
- 6120af2: fix(provider/gateway): update `parallelSearch` for Parallel's GA Search API

  - Accept the `turbo`, `fast`, `basic`, and `advanced` modes. Tool calls that use one of these modes no longer fail client-side input validation. `one-shot` and `agentic` are deprecated but still accepted.
  - Add the `location` and top-level `maxCharsTotal` options, plus `fetchPolicy.timeoutSeconds` and `fetchPolicy.disableCacheFallback`. `excerpts.maxCharsTotal` is deprecated in favor of `maxCharsTotal`.
  - Fix the result type and schema to match the response the gateway returns: `search_id`, results with `url`, nullable `title` and `publish_date`, and `excerpts: string[]`, plus optional `warnings`, `usage`, and `session_id`. The `searchId`, `excerpt`, `publishDate`, and `relevanceScore` fields were never populated and are removed; update code that reads them. `validateUIMessages` now accepts Parallel Search results.

## 2.0.171

### Patch Changes

- bd02a79: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.170

### Patch Changes

- 5a96038: Defer validation schema construction until first use to reduce provider import time.
- fd50c4d: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [d7b0ffa]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42

## 2.0.169

### Patch Changes

- 250bb32: Backport: chore(provider/gateway): update gateway model settings files
- d87bdb3: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.168

### Patch Changes

- 6d2c041: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.167

### Patch Changes

- 39cddec: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.166

### Patch Changes

- 7c28815: feat(google): add `gemini-4-argon` model id and long decode support: requests that reach the per-request cap (`CONTINUATION`) are continued automatically with usage summed across requests and the first request's prompt token count exposed as `providerMetadata.google.initialPromptTokenCount`, and the `continuationToken` provider option / provider metadata resume responses that used up their `maxOutputTokens` budget
- 66941b0: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.165

### Patch Changes

- 313a602: Backport: chore(provider/gateway): update gateway model settings files
- ae1ebda: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.164

### Patch Changes

- 4a65dd5: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning

- 8f63231: Backport: chore(provider/gateway): update gateway model settings files
- 95c921d: feat(google): add the 'gemini-nano-banana-2.1' model ID
- c858a31: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.163

### Patch Changes

- 44f892a: Backport: chore(provider/gateway): update gateway model settings files
- 10f2cf9: Backport: chore(provider/gateway): update gateway model settings files
- 78cac2e: Backport: chore(provider/gateway): update gateway model settings files
- fda0906: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.162

### Patch Changes

- 0fa5517: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/provider-utils@3.0.41

## 2.0.161

### Patch Changes

- 07e394b: feat(openai): add GPT-6.1 Sol model support
- b6cf409: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.160

### Patch Changes

- 6dc04c5: feat(anthropic): add Claude Sonnet 5.5 support

  - add the `claude-sonnet-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-sonnet-5-5` and `us.anthropic.claude-sonnet-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-sonnet-5.5` to `@ai-sdk/gateway`
  - add the `between_tools` thinking type (`thinking: { type: 'between_tools' }`), the lowest thinking setting on `claude-sonnet-5-5`; `xhigh` and `max` effort are lowered to `high` with a warning because the API rejects them with `between_tools`
  - `claude-sonnet-5-5` rejects disabled thinking: `thinking: { type: 'disabled' }` is replaced with `between_tools` thinking (with a warning), and budget-based thinking is converted to adaptive thinking
  - `claude-sonnet-5-5` rejects forced tool use: `required` and named tool choices fall back to `auto`, and `structuredOutputMode: 'jsonTool'` falls back to native structured outputs, each with a warning

- Updated dependencies [14810cb]
  - @ai-sdk/provider-utils@3.0.40

## 2.0.159

### Patch Changes

- 3569298: feat(provider/gateway): accept structured-output in the has provider option

## 2.0.158

### Patch Changes

- cd9b333: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.157

### Patch Changes

- 0430ee6: Backport: chore(provider/gateway): update gateway model settings files
- 14ecfdc: feat(provider/gateway): add quantization conditions to the has provider option
- Updated dependencies [bf29419]
  - @ai-sdk/provider-utils@3.0.39

## 2.0.156

### Patch Changes

- 391ad4a: feat: GPT-6 Sol and Luna model IDs
- Updated dependencies [594787e]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/provider-utils@3.0.38

## 2.0.155

### Patch Changes

- 79c34cc: feat(anthropic): add Claude Opus 5.5 support

  - add the `claude-opus-5-5` model ID to `@ai-sdk/anthropic` and `anthropic/claude-opus-5.5` to `@ai-sdk/gateway`
  - models that always use adaptive thinking (`claude-opus-5-5`, `claude-fable-5`, `claude-fable-5-1`) no longer receive `thinking: { type: 'disabled' }` or budget-based thinking; the provider drops the unsupported setting and emits a warning
  - models that reject forced tool use (`claude-opus-5-5`, `claude-fable-5-1`) fall back to `auto` tool choice for `required` and named tool choices, and to native structured outputs when `structuredOutputMode: 'jsonTool'` is requested, each with a warning
  - add the `computerToolset_20260801` computer use tool (`computer_toolset_20260801`), which is required for computer use on `claude-opus-5-5`
  - use the documented `mid-conversation-output-config-2026-07-01` beta header for per-message effort

## 2.0.154

### Patch Changes

- d22c28b: feat(provider/gateway): support `reasoning` and `tool-use` in `has` model filtering
- d3e1726: feat(xai): add grok 4.7 model ID
- 450d168: Backport: chore(provider/gateway): update gateway model settings files
- 82b6405: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.153

### Patch Changes

- 5728a51: Backport: chore(provider/gateway): update gateway model settings files
- 6d3e199: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.152

### Patch Changes

- 4a75d2c: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.151

### Patch Changes

- 0d4a425: fix(gateway): forward server-returned warnings on language model doGenerate

  `generateText(...).warnings` through the gateway provider was always an empty
  array: `doGenerate` spread the gateway response body and then overwrote the
  server's `warnings` with a locally constructed empty array. The warnings the
  gateway relays from the upstream provider (and gateway-originated warnings)
  are now forwarded, matching the streaming path and every other modality.

## 2.0.150

### Patch Changes

- 73fa129: Backport: chore(provider/gateway): update gateway model settings files
- 5a19081: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.149

### Patch Changes

- c2089a9: Retry unclassified empty image results, preserve completed-attempt diagnostics, add provider-independent result retryability classification, preserve it through the AI Gateway, and mark Google Vertex RAI-filtered results as terminal.
- Updated dependencies [c2089a9]
- Updated dependencies [ab3990f]
  - @ai-sdk/provider@2.0.4
  - @ai-sdk/provider-utils@3.0.37

## 2.0.148

### Patch Changes

- 79ac7d9: Backport: chore(provider/gateway): update gateway model settings files
- ca8f9e5: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.147

### Patch Changes

- b436246: feat(gateway): add support for gpt-6-astra

## 2.0.146

### Patch Changes

- cfa33a0: feat(google): add gemini-3.8-flash model
- 8ee6f7d: Backport: chore(provider/gateway): update gateway model settings files
- 2287da5: Backport: chore(provider/gateway): update gateway model settings files
- 526f371: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.145

### Patch Changes

- 78a29c2: feat(anthropic): add fable 5.1 support

## 2.0.144

### Patch Changes

- 810dc70: Backport: chore(provider/gateway): update gateway model settings files
- 7a926ba: Backport: chore(provider/gateway): update gateway model settings files
- 25c1956: Backport: chore(provider/gateway): update gateway model settings files
- 26165ee: Mark transient network errors that occur while reading successful response bodies as retryable, including AI Gateway responses.
- Updated dependencies [26165ee]
  - @ai-sdk/provider-utils@3.0.36

## 2.0.143

### Patch Changes

- e0d7904: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35

## 2.0.142

### Patch Changes

- 326a47b: Backport: Add GLM-5.3-Flash model support to the Z.AI provider and AI Gateway.

## 2.0.141

### Patch Changes

- 8c37324: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
  - @ai-sdk/provider-utils@3.0.34

## 2.0.140

### Patch Changes

- 3505af4: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33

## 2.0.139

### Patch Changes

- b7dd2fe: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.138

### Patch Changes

- 1a04ece: Backport: chore(provider/gateway): update gateway model settings files
- ed2f035: feat: add DeepSeek V4 Flash Vision Exp image input support

## 2.0.137

### Patch Changes

- bef36a6: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.136

### Patch Changes

- 05d5b6c: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.135

### Patch Changes

- b484978: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.134

### Patch Changes

- df0cbe9: feat(google): add `gemini-3.7-flash` model

## 2.0.133

### Patch Changes

- 91e93fa: Serialize structured Gateway error responses in nested API call error messages.
- de0921d: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.132

### Patch Changes

- 1e632f7: feat(xai): add Grok 4.6 models

## 2.0.131

### Patch Changes

- Updated dependencies [0e51b7b]
  - @ai-sdk/provider-utils@3.0.32

## 2.0.130

### Patch Changes

- b474448: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.129

### Patch Changes

- c524e57: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.128

### Patch Changes

- bd09b8e: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.127

### Patch Changes

- b74765f: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.126

### Patch Changes

- 1ce55ef: Export gateway embedding and image model ID types.
- f50dc31: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.125

### Patch Changes

- ecd9c1c: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.124

### Patch Changes

- 8ea0ce4: feat(provider/gateway): add `has` provider option for model capability filtering, supporting `'implicit-caching'` and `'vision'` (image input)

## 2.0.123

### Patch Changes

- d27b3c3: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.122

### Patch Changes

- 5bd6d2c: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31

## 2.0.121

### Patch Changes

- b408f1d: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.120

### Patch Changes

- 191423e: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.119

### Patch Changes

- a45e563: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.118

### Patch Changes

- fb4c0d7: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.117

### Patch Changes

- b05bffb: feat(google): add `gemini-3.6-flash` and `gemini-3.5-flash-lite` models

## 2.0.116

### Patch Changes

- 1fec2e5: chore(provider/gateway): remove `hipaaCompliant` provider option
- d8e8477: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.115

### Patch Changes

- Updated dependencies [2fd6076]
  - @ai-sdk/provider-utils@3.0.30

## 2.0.114

### Patch Changes

- 73c6143: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.113

### Patch Changes

- 4e119ca: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.112

### Patch Changes

- 7480df1: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29

## 2.0.111

### Patch Changes

- 2786e44: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.110

### Patch Changes

- 6a823a6: feat(gateway): expose ruleId on GatewayForbiddenError so callers can identify which routing rule denied a request
- ed8b811: Backport: chore(provider/gateway): update gateway model settings files
- 4f00314: Backport: chore(provider/gateway): update gateway model settings files
- 8549807: feat(provider/openai,provider/gateway): add gpt-5.6 model ids
- 3c89617: feat (provider/xai): add grok-4.5 model id

## 2.0.109

### Patch Changes

- 6d52ce8: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.108

### Patch Changes

- f236836: feat (provider/anthropic): add `claude-sonnet-5` model id
- bd9365a: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.107

### Patch Changes

- 4a3b4c0: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.106

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28

## 2.0.105

### Patch Changes

- 3118e98: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.104

### Patch Changes

- 5ed46cd: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.103

### Patch Changes

- dd9349d: Backport: chore(provider/gateway): update gateway model settings files
- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27

## 2.0.102

### Patch Changes

- 49f2e26: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.101

### Patch Changes

- 3a5c051: fix(provider/gateway): map `forbidden` error responses to GatewayForbiddenError instead of GatewayInternalServerError

## 2.0.100

### Patch Changes

- 6a1d24c: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.99

### Patch Changes

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26

## 2.0.98

### Patch Changes

- 518f0c3: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- ebec5ab: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.97

### Patch Changes

- d4617bf: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.96

### Patch Changes

- 4c22d04: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.95

### Patch Changes

- afe2618: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.94

### Patch Changes

- 0e2aaaa: feat(provider/anthropic): add support for `claude-opus-4-8`
- 8fc77c6: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.93

### Patch Changes

- 544fbab: Add `qwen3.7-max` model ID to Alibaba and AI Gateway.
- 1bdb6f7: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.92

### Patch Changes

- f6b2222: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.91

### Patch Changes

- 00a1e93: feat(provider/google): add `gemini-3.5-flash`

## 2.0.90

### Patch Changes

- 1269e58: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.89

### Patch Changes

- e676093: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.88

### Patch Changes

- c261259: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.87

### Patch Changes

- f668fe8: Backport: chore(provider/gateway): update gateway model settings files
- 80e2f83: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.86

### Patch Changes

- 8dd759d: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.85

### Patch Changes

- 8374557: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.84

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [783fa6c]
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/provider@2.0.3

## 2.0.83

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- c30c710: Backport: chore(provider/gateway): update gateway model settings files
- 11c7bdd: feat(provider/openai): add gpt-image-2 model support
- Updated dependencies [0a00b9b]
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 2.0.82

### Patch Changes

- eacfb5e: feat (provider/gateway): add get-generation support

## 2.0.81

### Patch Changes

- dc91bcc: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.80

### Patch Changes

- 4b40033: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements

## 2.0.79

### Patch Changes

- d4fbea5: feat (provider/gateway): add sort options

## 2.0.78

### Patch Changes

- 140640d: feat (provider/gateway): make model list resilient to unknown model types

## 2.0.77

### Patch Changes

- 6c0cde5: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.76

### Patch Changes

- a5317d0: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.75

### Patch Changes

- f03fec2: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.74

### Patch Changes

- 8180bff: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.73

### Patch Changes

- c6fcbfa: feat (provider/gateway): add quotaEntityId gateway provider option

## 2.0.72

### Patch Changes

- a064eef: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.71

### Patch Changes

- 6b4ceaa: feat (provider/gateway): add hipaaCompliant gateway provider option

## 2.0.70

### Patch Changes

- 5e2950a: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.69

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23

## 2.0.68

### Patch Changes

- bc392cb: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.67

### Patch Changes

- 5bc2cb8: feat (provider/gateway): add disallowPromptTraining gateway provider option

## 2.0.66

### Patch Changes

- efc9006: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.65

### Patch Changes

- 4e8bdc7: feat (provider/gateway): add spend reporting support

## 2.0.64

### Patch Changes

- 2f94884: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.63

### Patch Changes

- 5e55f43: chore(provider/xai): update Grok 4.20 model IDs to their non-beta versions

## 2.0.62

### Patch Changes

- 946ef88: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.61

### Patch Changes

- 2e35d03: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.60

### Patch Changes

- 205f9d8: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.59

### Patch Changes

- 6f40c1a: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.58

### Patch Changes

- f29cec3: Backport: chore(provider/gateway): update gateway model settings files
- 51c7d28: Backport: chore(provider/gateway): update gateway model settings files
- dacdf4b: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.57

### Patch Changes

- a608d48: feat(provider/google): add `gemini-embedding-2-preview` and fix multimodal embedding support with `embedMany`
- c5790b1: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.56

### Patch Changes

- f54cb63: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.55

### Patch Changes

- ee7582f: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.54

### Patch Changes

- 392dc94: feat(provider/openai): add GPT-5.4 model support

## 2.0.53

### Patch Changes

- 7a57a71: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.52

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22

## 2.0.51

### Patch Changes

- 201bb12: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.50

### Patch Changes

- c4a324b: feat(gateway): add providerTimeouts to provider options

## 2.0.49

### Patch Changes

- 4fa740a: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.48

### Patch Changes

- 8ea21c1: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.47

### Patch Changes

- 4db4318: Backport: chore(provider/gateway): update gateway model settings files

## 2.0.46

### Patch Changes

- 3749ed6: feat(provider/google): add support for gemini-3.1-flash-image-preview

## 2.0.45

### Patch Changes

- 9212b2d: feat (provider/gateway): pass through project id when available for o11y

## 2.0.44

### Patch Changes

- 42815ac: feat(provider/openai): add `gpt-5.3-codex`

## 2.0.43

### Patch Changes

- 5e921ed: feat(provider/google): add support for `gemini-3.1-pro-preview`

## 2.0.42

### Patch Changes

- 9baf5ea: chore(provider/gateway): update gateway model settings files

## 2.0.41

### Patch Changes

- fe42fd3: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model
- 8b5473c: chore(provider/gateway): update gateway model settings files

## 2.0.40

### Patch Changes

- 9545c46: chore(provider/gateway): update gateway model settings files

## 2.0.39

### Patch Changes

- b4ac032: chore(provider/gateway): update gateway model settings files

## 2.0.38

### Patch Changes

- 8aac221: chore(provider/gateway): update gateway model settings files

## 2.0.37

### Patch Changes

- 3f04ffe: fix (provider/gateway): added custom error class and message for client side timeouts

## 2.0.36

### Patch Changes

- Updated dependencies [20565b8]
  - @ai-sdk/provider-utils@3.0.21

## 2.0.35

### Patch Changes

- a207442: feat: report image generation usage info in Gateway

## 2.0.34

### Patch Changes

- 7e6c81a: chore(provider/gateway): update gateway model settings files

## 2.0.33

### Patch Changes

- db2e810: feat(anthropic): add support for Opus 4.6

## 2.0.32

### Patch Changes

- beba89c: feat (provider/gateway): add parallel search tool

## 2.0.31

### Patch Changes

- 8d8fdd2: chore(provider/gateway): update gateway model settings files

## 2.0.30

### Patch Changes

- fad90dd: chore(provider/gateway): update gateway model settings files
- 8479fe8: trigger for backport release
- 0d3fc21: chore(provider/gateway): update gateway model settings files
- 53e891c: chore(provider/gateway): update gateway model settings files

## 2.0.29

### Patch Changes

- 5253b83: chore(provider/gateway): update gateway model settings files

## 2.0.28

### Patch Changes

- 9158228: chore(provider/gateway): update gateway model settings files

## 2.0.27

### Patch Changes

- 74676fa: feat (provider/gateway): add'l perplexity search tool params

## 2.0.26

### Patch Changes

- 655377e: fix(gateway): bump `@vercel/oidc` to 3.1.0

## 2.0.25

### Patch Changes

- f6b46d2: feat (provider/gateway): add provider-defined perplexity search

## 2.0.24

### Patch Changes

- 526fe8d: fix: trigger new release for `@ai-v5` dist-tag
- Updated dependencies [526fe8d]
  - @ai-sdk/provider@2.0.1
  - @ai-sdk/provider-utils@3.0.20

## 2.0.23

### Patch Changes

- e3de981: feat (provider/gateway): add zero data retention provider option

## 2.0.22

### Patch Changes

- 1bcc2d7: feat(google): gemini-3-flash

## 2.0.21

### Patch Changes

- 041a4fc: feat(openai): add gpt-5.2 models

## 2.0.20

### Patch Changes

- Updated dependencies [ef6d784]
  - @ai-sdk/provider-utils@3.0.19

## 2.0.19

### Patch Changes

- 51bbaa1: feat (provider/gateway): add support for request-scoped byok

## 2.0.18

### Patch Changes

- 667f74c: feat (provider/gateway): add trinity-mini model id

## 2.0.17

### Patch Changes

- Updated dependencies [d1dbe5d]
  - @ai-sdk/provider-utils@3.0.18

## 2.0.16

### Patch Changes

- e609736: feat (provider/gateway): add intellect-3 model id

## 2.0.15

### Patch Changes

- c5a42ec: feat(provider/gateway): Server-side image request splitting

## 2.0.14

### Patch Changes

- c9520e5: fix(provider/gateway): Fix Gateway image model provider options not passing through
- 2382c89: feat(provider/gateway): Change default maxImagesPerCall per-provider

## 2.0.13

### Patch Changes

- 8c54c71: feat(provider/gateway): update gateway model string autocomplete

## 2.0.12

### Patch Changes

- 6465dc3: bump `@vercel/oidc` to 3.0.5

## 2.0.11

### Patch Changes

- a20e687: feat(provider/gateway): add support for image models

## 2.0.10

### Patch Changes

- 646dc54: feat(provider/gateway): Add Gemini 3 Pro to Gateway autocomplete

## 2.0.9

### Patch Changes

- 29fbd2d: feat(provider/gateway): Add Kimi K2 Thinking models to Gateway model string autocomplete

## 2.0.8

### Patch Changes

- Updated dependencies [056c471]
  - @ai-sdk/provider-utils@3.0.17

## 2.0.7

### Patch Changes

- 46dcc02: feat(provider/gateway): Add o3-deep-research to gateway model string autocomplete

## 2.0.6

### Patch Changes

- 51aa5de: backport: test server
- Updated dependencies [51aa5de]
  - @ai-sdk/provider-utils@3.0.16

## 2.0.5

### Patch Changes

- Updated dependencies [f2da310]
  - @ai-sdk/provider-utils@3.0.15

## 2.0.4

### Patch Changes

- 872543c: feat(provider/gateway): Add GPT OSS Safeguard 20B to Gateway model string autocomplete

## 2.0.3

### Patch Changes

- Updated dependencies [949718b]
  - @ai-sdk/provider-utils@3.0.14

## 2.0.2

### Patch Changes

- Updated dependencies [1e05490]
  - @ai-sdk/provider-utils@3.0.13

## 2.0.1

### Patch Changes

- f1a8734: feat (provider/gateway): add models provider option for model routing

## 2.0.0

### Major Changes

- 76678cd: fix(gateway): bump `@vercel/oidc` to latest

## 1.0.41

### Patch Changes

- 11a8867: feat (provider/gateway): improve auth error messages

## 1.0.40

### Patch Changes

- f6a9bf3: feat (provider/gateway): add user and tags provider options

## 1.0.39

### Patch Changes

- Updated dependencies [17f9872]
  - @ai-sdk/provider-utils@3.0.12

## 1.0.38

### Patch Changes

- 227ca94: fix: revert zod import change

## 1.0.37

### Patch Changes

- ec5a0a0: chore(provider/gateway): lazy schema loading

## 1.0.36

### Patch Changes

- 638a561: feat (provider/gateway): add 'only' to provider options

## 1.0.35

### Patch Changes

- 6f0644c: chore: use import \* from zod/v4
- Updated dependencies [6f0644c]
- Updated dependencies [6f0644c]
  - @ai-sdk/provider-utils@3.0.11

## 1.0.34

### Patch Changes

- 143f65b: fix(provider/gateway): add "react-native" as export condition for browser behavior

  This avoids the use of native Node APIs in bundles created for React Native / Expo apps

## 1.0.33

### Patch Changes

- cffad55: feat(gateway): oidc refresh with `@vercel/oidc`

## 1.0.32

### Patch Changes

- bcdba23: feat(provider/gateway): Update DeepSeek model string autocomplete

## 1.0.31

### Patch Changes

- 094685f: feat(provider/gateway): Add DeepSeek V3.2 Exp to Gateway language model settings

## 1.0.30

### Patch Changes

- bc5ed71: chore: update zod peer depenedency version
- Updated dependencies [bc5ed71]
  - @ai-sdk/provider-utils@3.0.10

## 1.0.29

### Patch Changes

- 7ca78f1: feat(provider/gateway): Add new Qwen models to Gateway model string autocomplete

## 1.0.28

### Patch Changes

- 322901b: feat: add provider version to user-agent header

## 1.0.27

### Patch Changes

- c5f403a: feat(provider/gateway): Add gpt-5-codex to Gateway model string autocomplete

## 1.0.26

### Patch Changes

- e304478: feat(provider/gateway): Add LongCat Thinking model to Gateway autocomplete

## 1.0.25

### Patch Changes

- 4d3ff64: feat(provider/gateway): Add new xAI models

## 1.0.24

### Patch Changes

- c86e0f7: add getCredits() gateway method
- 6bbae01: getCredits style improvements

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
- Updated dependencies [034e229]
- Updated dependencies [f25040d]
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
- Updated dependencies [a571d6e]
- Updated dependencies [742b7be]
- Updated dependencies [e7fcc86]
- Updated dependencies [7cddb72]
- Updated dependencies [ccce59b]
- Updated dependencies [e2b9e4b]
- Updated dependencies [95857aa]
- Updated dependencies [45c1ea2]
- Updated dependencies [6f6bb89]
- Updated dependencies [060370c]
- Updated dependencies [dc714f3]
- Updated dependencies [b5da06a]
- Updated dependencies [d1a1aa1]
- Updated dependencies [63f9e9b]
- Updated dependencies [5d142ab]
- Updated dependencies [d5f588f]
- Updated dependencies [e025824]
- Updated dependencies [0571b98]
- Updated dependencies [b6b43c7]
- Updated dependencies [4fef487]
- Updated dependencies [48d257a]
- Updated dependencies [0c0c0b3]
- Updated dependencies [0d2c085]
- Updated dependencies [40acf9b]
- Updated dependencies [9222aeb]
- Updated dependencies [e2aceaf]
- Updated dependencies [411e483]
- Updated dependencies [8ba77a7]
- Updated dependencies [7b3ae3f]
- Updated dependencies [a166433]
- Updated dependencies [26735b5]
- Updated dependencies [443d8ec]
- Updated dependencies [a8c8bd5]
- Updated dependencies [abf9a79]
- Updated dependencies [14c9410]
- Updated dependencies [e86be6f]
- Updated dependencies [9bf7291]
- Updated dependencies [2e13791]
- Updated dependencies [9f95b35]
- Updated dependencies [66962ed]
- Updated dependencies [0d06df6]
- Updated dependencies [472524a]
- Updated dependencies [dd3ff01]
- Updated dependencies [d9c98f4]
- Updated dependencies [05d2819]
- Updated dependencies [9301f86]
- Updated dependencies [0a87932]
- Updated dependencies [c4a2fec]
- Updated dependencies [957b739]
- Updated dependencies [79457bd]
- Updated dependencies [a3f768e]
- Updated dependencies [7435eb5]
- Updated dependencies [8aa9e20]
- Updated dependencies [4617fab]
- Updated dependencies [ac34802]
- Updated dependencies [0054544]
- Updated dependencies [cb68df0]
- Updated dependencies [ad80501]
- Updated dependencies [68ecf2f]
- Updated dependencies [9e9c809]
- Updated dependencies [32831c6]
- Updated dependencies [6dc848c]
- Updated dependencies [6b98118]
- Updated dependencies [d0f9495]
- Updated dependencies [63d791d]
- Updated dependencies [87b828f]
- Updated dependencies [3f2f00c]
- Updated dependencies [bfdca8d]
- Updated dependencies [0ff02bb]
- Updated dependencies [7979f7f]
- Updated dependencies [39a4fab]
- Updated dependencies [44f4aba]
- Updated dependencies [9bd5ab5]
- Updated dependencies [57edfcb]
- Updated dependencies [faf8446]
- Updated dependencies [7ea4132]
- Updated dependencies [d1a034f]
- Updated dependencies [5c56081]
- Updated dependencies [fd65bc6]
- Updated dependencies [023ba40]
- Updated dependencies [ea7a7c9]
- Updated dependencies [26535e0]
- Updated dependencies [e030615]
- Updated dependencies [5e57fae]
- Updated dependencies [393138b]
- Updated dependencies [c57e248]
- Updated dependencies [88a8ee5]
- Updated dependencies [41fa418]
- Updated dependencies [205077b]
- Updated dependencies [71f938d]
- Updated dependencies [3795467]
- Updated dependencies [28a5ed5]
- Updated dependencies [7182d14]
- Updated dependencies [c1e6647]
- Updated dependencies [1766ede]
- Updated dependencies [811dff3]
- Updated dependencies [f10304b]
- Updated dependencies [dd5fd43]
- Updated dependencies [33f4a6a]
- Updated dependencies [383cbfa]
- Updated dependencies [27deb4d]
- Updated dependencies [c4df419]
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

- Updated dependencies [57edfcb]
- Updated dependencies [383cbfa]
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
- Updated dependencies [0571b98]
- Updated dependencies [39a4fab]
- Updated dependencies [d1a034f]
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 1.0.0-beta.1

### Patch Changes

- f77bc38: chore (providers/gateway): update language model ids
- Updated dependencies [742b7be]
- Updated dependencies [7cddb72]
- Updated dependencies [ccce59b]
- Updated dependencies [e2b9e4b]
- Updated dependencies [45c1ea2]
- Updated dependencies [e025824]
- Updated dependencies [0d06df6]
- Updated dependencies [472524a]
- Updated dependencies [dd3ff01]
- Updated dependencies [7435eb5]
- Updated dependencies [cb68df0]
- Updated dependencies [bfdca8d]
- Updated dependencies [44f4aba]
- Updated dependencies [023ba40]
- Updated dependencies [5e57fae]
- Updated dependencies [71f938d]
- Updated dependencies [28a5ed5]
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 1.0.0-alpha.15

### Patch Changes

- c145d62: feat (providers/gateway): add createGateway shorthand alias for createGatewayProvider
- Updated dependencies [48d257a]
- Updated dependencies [8ba77a7]
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 1.0.0-alpha.14

### Patch Changes

- Updated dependencies [b5da06a]
- Updated dependencies [63f9e9b]
- Updated dependencies [2e13791]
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
- Updated dependencies [4fef487]
- Updated dependencies [9222aeb]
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
