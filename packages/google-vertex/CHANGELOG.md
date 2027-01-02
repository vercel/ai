# @ai-sdk/google-vertex

## 4.0.251

### Patch Changes

- 2750ffb: Preserve the order of text and complete function calls in streamed Google responses, including standalone thought signatures on empty text or reasoning parts.

  Keep provider metadata on empty text parts when converting results to response messages so it can be passed back in subsequent requests.

  Omit foreign-provider empty signature text when replaying history through Anthropic or Bedrock, preserving Bedrock's existing native reasoning-history handling.

- Updated dependencies [2750ffb]
  - @ai-sdk/google@3.0.158
  - @ai-sdk/anthropic@3.0.151

## 4.0.250

### Patch Changes

- Updated dependencies [7784dd4]
  - @ai-sdk/google@3.0.157

## 4.0.249

### Patch Changes

- Updated dependencies [b741463]
  - @ai-sdk/anthropic@3.0.150

## 4.0.248

### Patch Changes

- a07b1e8: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens. Preserve strict tool input constraints on Anthropic and Bedrock Converse and prevent failed schema enforcement from returning executable tool calls.
- Updated dependencies [a07b1e8]
  - @ai-sdk/anthropic@3.0.149

## 4.0.247

### Patch Changes

- 3782c36: Add Gemini Helium with minimal through xhigh thinking levels and support automatic video processing in the Google APIs.
- 6bf0f6c: Expose Gemini usage metadata, including token counts by modality, in Vertex image results.
- Updated dependencies [3782c36]
  - @ai-sdk/google@3.0.156

## 4.0.246

### Patch Changes

- Updated dependencies [8ffe16c]
  - @ai-sdk/google@3.0.155

## 4.0.245

### Patch Changes

- Updated dependencies [5880646]
  - @ai-sdk/google@3.0.154

## 4.0.244

### Patch Changes

- Updated dependencies [c656c49]
  - @ai-sdk/anthropic@3.0.148

## 4.0.243

### Patch Changes

- Updated dependencies [09db2ee]
  - @ai-sdk/anthropic@3.0.147

## 4.0.242

### Patch Changes

- Updated dependencies [16a1c8a]
  - @ai-sdk/google@3.0.153

## 4.0.241

### Patch Changes

- 8d3a562: feat(google-vertex): support multimodal embedding content

  Embedding models that use the `:embedContent` endpoint, such as `gemini-embedding-2`, now accept a per-value `content` provider option with image, video, PDF and audio parts, merged with the text value like the Google provider. Previously only the text value was sent. The response's `usageMetadata`, including the per-modality `promptTokensDetails`, is returned as provider metadata. Models on the `:predict` endpoint ignore `content` and return an `unsupported` warning.

## 4.0.240

### Patch Changes

- Updated dependencies [dcfd6e6]
  - @ai-sdk/anthropic@3.0.146

## 4.0.239

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69
  - @ai-sdk/anthropic@3.0.145
  - @ai-sdk/google@3.0.152
  - @ai-sdk/openai-compatible@2.0.96

## 4.0.238

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68
  - @ai-sdk/anthropic@3.0.144
  - @ai-sdk/google@3.0.151
  - @ai-sdk/openai-compatible@2.0.95

## 4.0.237

### Patch Changes

- Updated dependencies [7840e5c]
  - @ai-sdk/google@3.0.150

## 4.0.236

### Patch Changes

- Updated dependencies [a2a26b8]
  - @ai-sdk/google@3.0.149

## 4.0.235

### Patch Changes

- 8a9bcc8: feat(google): add the `gemini-4-neon` model ID
- Updated dependencies [85637dc]
- Updated dependencies [8a9bcc8]
  - @ai-sdk/google@3.0.148

## 4.0.234

### Patch Changes

- ccd2caa: Limit the size of Google Vertex tool result file downloads with `toolResultDownloads.maxBytes`, which defaults to 7 MiB. This is lower than the previous 2 GiB default for these downloads; raise `toolResultDownloads.maxBytes` for larger files.
- 578c141: Keep Google Vertex tool result downloads on the built-in validated transport and stop using the provider `fetch` option for them. Set `toolResultDownloads.fetch` to choose another transport for those downloads.

  The built-in transport resolves every hostname through a validating lookup hook and pins the connection to the resolved address on Node.js. Reusing the provider `fetch` option for downloads would adopt a logging, tracing, or proxy wrapper that does not validate DNS results, so tool result URLs whose hostnames resolve to private addresses could reach internal hosts. A transport set with `toolResultDownloads.fetch` must perform equivalent connect-time DNS validation, for example a guarded fetch on Bun or Deno.

- Updated dependencies [d59eee0]
- Updated dependencies [ccd2caa]
  - @ai-sdk/provider-utils@4.0.67
  - @ai-sdk/google@3.0.147
  - @ai-sdk/anthropic@3.0.143
  - @ai-sdk/openai-compatible@2.0.94

## 4.0.233

### Patch Changes

- Updated dependencies [271ca50]
  - @ai-sdk/google@3.0.146

## 4.0.232

### Patch Changes

- 3ea9b26: Reject invalid Cloud Speech transcription regions and default locations before resolving credentials or sending requests, preventing URL delimiters from redirecting bearer tokens and audio to another host.

## 4.0.231

### Patch Changes

- 56c41d5: Add support for the `gemini-4-carbon` model with the same capabilities as `gemini-4-argon`.
- Updated dependencies [56c41d5]
  - @ai-sdk/google@3.0.145

## 4.0.230

### Patch Changes

- d307e06: Route off-origin MaaS image downloads through the validated download transport so the built-in authentication wrappers in both entry points preserve Node.js DNS validation and manual redirect handling. Explicit custom fetch implementations and the browser redirect fallback remain supported.
- Updated dependencies [d55ff04]
- Updated dependencies [733b167]
- Updated dependencies [05c2ec6]
- Updated dependencies [88bb257]
  - @ai-sdk/google@3.0.144
  - @ai-sdk/anthropic@3.0.142
  - @ai-sdk/provider-utils@4.0.66
  - @ai-sdk/openai-compatible@2.0.93

## 4.0.229

### Patch Changes

- 69e9ea1: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2` and `us.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, all five effort levels, no sampling parameters, and no forced tool use

- Updated dependencies [69e9ea1]
- Updated dependencies [e319171]
  - @ai-sdk/anthropic@3.0.141

## 4.0.228

### Patch Changes

- 2a57dab: Pass `providerOptions.google.labels` through to Google and Vertex AI Interactions requests, including streaming, so callers can attach request metadata such as `safety_identifier`.
- 37931c8: only send google cloud credentials from the maas provider to its own api, not to image urls from a response or their redirects
- Updated dependencies [93f4a18]
- Updated dependencies [2a57dab]
- Updated dependencies [f0dee4b]
- Updated dependencies [f3c2cb3]
- Updated dependencies [c8feb7c]
  - @ai-sdk/google@3.0.143
  - @ai-sdk/provider-utils@4.0.65
  - @ai-sdk/anthropic@3.0.140
  - @ai-sdk/openai-compatible@2.0.92

## 4.0.227

### Patch Changes

- 5ba2f75: Omit Google provider-defined tools, including File Search and Vertex RAG Store, when `toolChoice` is `none` so disabled tools cannot retrieve data or execute server-side. Preserve function declarations needed by conversation history while disabling function calling.
- Updated dependencies [25c71b9]
- Updated dependencies [14c196a]
- Updated dependencies [98eb47b]
- Updated dependencies [95af5ce]
- Updated dependencies [5ba2f75]
  - @ai-sdk/anthropic@3.0.139
  - @ai-sdk/openai-compatible@2.0.91
  - @ai-sdk/google@3.0.142

## 4.0.226

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/anthropic@3.0.138
  - @ai-sdk/google@3.0.141
  - @ai-sdk/openai-compatible@2.0.90
  - @ai-sdk/provider-utils@4.0.64

## 4.0.225

### Patch Changes

- Updated dependencies [03066cf]
  - @ai-sdk/openai-compatible@2.0.89

## 4.0.224

### Patch Changes

- Updated dependencies [7f91bae]
- Updated dependencies [210ca0a]
- Updated dependencies [7f91bae]
  - @ai-sdk/anthropic@3.0.137

## 4.0.223

### Patch Changes

- Updated dependencies [9c9a131]
- Updated dependencies [28252da]
  - @ai-sdk/google@3.0.140
  - @ai-sdk/provider-utils@4.0.63
  - @ai-sdk/anthropic@3.0.136
  - @ai-sdk/openai-compatible@2.0.88

## 4.0.222

### Patch Changes

- Updated dependencies [08c1a86]
  - @ai-sdk/google@3.0.139

## 4.0.221

### Patch Changes

- Updated dependencies [2b59d8a]
  - @ai-sdk/google@3.0.138

## 4.0.220

### Patch Changes

- 85a1df6: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [1183cc4]
- Updated dependencies [2223bf2]
- Updated dependencies [f536aa8]
- Updated dependencies [81df039]
- Updated dependencies [e172400]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62
  - @ai-sdk/anthropic@3.0.135
  - @ai-sdk/google@3.0.137
  - @ai-sdk/openai-compatible@2.0.87

## 4.0.219

### Patch Changes

- Updated dependencies [eba06d9]
  - @ai-sdk/anthropic@3.0.134

## 4.0.218

### Patch Changes

- Updated dependencies [b3c2bb4]
  - @ai-sdk/openai-compatible@2.0.86

## 4.0.217

### Patch Changes

- Updated dependencies [8fccc63]
  - @ai-sdk/google@3.0.136

## 4.0.216

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/openai-compatible@2.0.85
  - @ai-sdk/provider-utils@4.0.61
  - @ai-sdk/anthropic@3.0.133
  - @ai-sdk/google@3.0.135

## 4.0.215

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/anthropic@3.0.132
  - @ai-sdk/google@3.0.134
  - @ai-sdk/openai-compatible@2.0.84
  - @ai-sdk/provider-utils@4.0.60

## 4.0.214

### Patch Changes

- Updated dependencies [d5e7d82]
- Updated dependencies [8228dfa]
  - @ai-sdk/provider-utils@4.0.59
  - @ai-sdk/anthropic@3.0.131
  - @ai-sdk/google@3.0.133
  - @ai-sdk/openai-compatible@2.0.83

## 4.0.213

### Patch Changes

- 0a2b345: feat(google): add `gemini-4-argon` model id and long decode support for `generateContent`: requests that reach the per-request cap (`CONTINUATION`) are continued automatically with usage summed across requests and the first request's prompt token count exposed as `providerMetadata.google.initialPromptTokenCount`, and the `continuationToken` provider option / provider metadata resume responses that used up their `maxOutputTokens` budget. `generateText` with the Interactions API now polls `background: true` model calls until they finish.
- Updated dependencies [604b4d3]
- Updated dependencies [0a2b345]
  - @ai-sdk/provider-utils@4.0.58
  - @ai-sdk/google@3.0.132
  - @ai-sdk/anthropic@3.0.130
  - @ai-sdk/openai-compatible@2.0.82

## 4.0.212

### Patch Changes

- Updated dependencies [ed0cd89]
- Updated dependencies [b5d3c2f]
  - @ai-sdk/anthropic@3.0.129

## 4.0.211

### Patch Changes

- bedd5bb: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning
  - use the JSON tool fallback for structured output on Amazon Bedrock for `claude-haiku-5-5`

- 6dd6693: feat(google): add the 'gemini-nano-banana-2.1' model ID
- Updated dependencies [bedd5bb]
- Updated dependencies [fed6d78]
- Updated dependencies [6dd6693]
  - @ai-sdk/anthropic@3.0.128
  - @ai-sdk/google@3.0.131

## 4.0.210

### Patch Changes

- Updated dependencies [d5c12b2]
  - @ai-sdk/anthropic@3.0.127

## 4.0.209

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/google@3.0.130
  - @ai-sdk/provider-utils@4.0.57
  - @ai-sdk/anthropic@3.0.126
  - @ai-sdk/openai-compatible@2.0.81

## 4.0.208

### Patch Changes

- 358683e: feat(anthropic): add Claude Sonnet 5.5 support

  - add the `claude-sonnet-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-sonnet-5-5` and `us.anthropic.claude-sonnet-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-sonnet-5.5` to `@ai-sdk/gateway`
  - add the `between_tools` thinking type (`thinking: { type: 'between_tools' }`), the lowest thinking setting on `claude-sonnet-5-5`; `xhigh` and `max` effort are lowered to `high` with a warning because the API rejects them with `between_tools`
  - `claude-sonnet-5-5` rejects disabled thinking: `thinking: { type: 'disabled' }` is replaced with `between_tools` thinking (with a warning), and budget-based thinking is converted to adaptive thinking
  - `claude-sonnet-5-5` rejects forced tool use: `required` and named tool choices fall back to `auto`, and `structuredOutputMode: 'jsonTool'` falls back to native structured outputs, each with a warning

- Updated dependencies [358683e]
- Updated dependencies [eeabdce]
  - @ai-sdk/anthropic@3.0.125

## 4.0.207

### Patch Changes

- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56
  - @ai-sdk/openai-compatible@2.0.80
  - @ai-sdk/anthropic@3.0.124
  - @ai-sdk/google@3.0.129

## 4.0.206

### Patch Changes

- 3983fea: fix(google): forward supported GCS tool result URLs as function response file data on Vertex Gemini 3 and later. Restrict forwarding to supported image, PDF, and text MIME types while preserving HTTP(S) downloads for tool results on all Gemini generations.
- Updated dependencies [3983fea]
- Updated dependencies [f04da68]
- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55
  - @ai-sdk/anthropic@3.0.123
  - @ai-sdk/google@3.0.128
  - @ai-sdk/openai-compatible@2.0.79

## 4.0.205

### Patch Changes

- f7f36d2: chore: enable dead code lint rules
- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/google@3.0.127
  - @ai-sdk/provider-utils@4.0.54
  - @ai-sdk/anthropic@3.0.122
  - @ai-sdk/openai-compatible@2.0.78

## 4.0.204

### Patch Changes

- d0c9d86: fix(amazon-bedrock): avoid forced structured-output tools for incompatible Claude models
- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/google@3.0.126
  - @ai-sdk/anthropic@3.0.121
  - @ai-sdk/openai-compatible@2.0.77
  - @ai-sdk/provider-utils@4.0.53

## 4.0.203

### Patch Changes

- Updated dependencies [bd8bf1f]
  - @ai-sdk/anthropic@3.0.120

## 4.0.202

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52
  - @ai-sdk/anthropic@3.0.119
  - @ai-sdk/google@3.0.125
  - @ai-sdk/openai-compatible@2.0.76

## 4.0.201

### Patch Changes

- Updated dependencies [9548d8e]
  - @ai-sdk/google@3.0.124

## 4.0.200

### Patch Changes

- Updated dependencies [c36c87c]
  - @ai-sdk/google@3.0.123

## 4.0.199

### Patch Changes

- Updated dependencies [c11f450]
  - @ai-sdk/anthropic@3.0.118

## 4.0.198

### Patch Changes

- 1a4dbb1: Retry unclassified empty image results, preserve retry-attempt accounting, add provider-independent result retryability classification, preserve it through the AI Gateway, and mark Google and Google Vertex content-filtered results as terminal.
- Updated dependencies [f3c1980]
- Updated dependencies [1336501]
- Updated dependencies [1a4dbb1]
  - @ai-sdk/openai-compatible@2.0.75
  - @ai-sdk/google@3.0.122
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/anthropic@3.0.117
  - @ai-sdk/provider-utils@4.0.51

## 4.0.197

### Patch Changes

- 13507cb: feat(google): add gemini-3.8-flash model
- Updated dependencies [13507cb]
  - @ai-sdk/google@3.0.121

## 4.0.196

### Patch Changes

- Updated dependencies [57d88f5]
  - @ai-sdk/anthropic@3.0.116

## 4.0.195

### Patch Changes

- Updated dependencies [daaa769]
  - @ai-sdk/google@3.0.120

## 4.0.194

### Patch Changes

- Updated dependencies [1912e88]
- Updated dependencies [6d44462]
- Updated dependencies [cc23556]
  - @ai-sdk/google@3.0.119
  - @ai-sdk/openai-compatible@2.0.74
  - @ai-sdk/provider-utils@4.0.50
  - @ai-sdk/anthropic@3.0.115

## 4.0.193

### Patch Changes

- Updated dependencies [35430d7]
  - @ai-sdk/google@3.0.118

## 4.0.192

### Patch Changes

- Updated dependencies [b068651]
  - @ai-sdk/google@3.0.117

## 4.0.191

### Patch Changes

- cfdc8df: feat (provider/google, provider/google-vertex): Gemini 3.5 Transcribe support — unary transcription (`gemini-3.5-transcribe`) via generateContent with language detection, speaker diarization, word timestamps, custom vocabulary, and `mode: 'VERBATIM' | 'SMART'` transcription formatting
- Updated dependencies [9a1656e]
- Updated dependencies [cfdc8df]
  - @ai-sdk/google@3.0.116

## 4.0.190

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49
  - @ai-sdk/anthropic@3.0.114
  - @ai-sdk/google@3.0.115
  - @ai-sdk/openai-compatible@2.0.73

## 4.0.189

### Patch Changes

- Updated dependencies [1df2ced]
  - @ai-sdk/google@3.0.114

## 4.0.188

### Patch Changes

- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48
  - @ai-sdk/anthropic@3.0.113
  - @ai-sdk/google@3.0.113
  - @ai-sdk/openai-compatible@2.0.72

## 4.0.187

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47
  - @ai-sdk/anthropic@3.0.112
  - @ai-sdk/google@3.0.112
  - @ai-sdk/openai-compatible@2.0.71

## 4.0.186

### Patch Changes

- Updated dependencies [c79dd10]
  - @ai-sdk/openai-compatible@2.0.70

## 4.0.185

### Patch Changes

- Updated dependencies [c715588]
  - @ai-sdk/google@3.0.111

## 4.0.184

### Patch Changes

- Updated dependencies [7440d89]
  - @ai-sdk/openai-compatible@2.0.69

## 4.0.183

### Patch Changes

- Updated dependencies [8533108]
- Updated dependencies [31205a4]
  - @ai-sdk/anthropic@3.0.111
  - @ai-sdk/provider-utils@4.0.46
  - @ai-sdk/google@3.0.110
  - @ai-sdk/openai-compatible@2.0.68

## 4.0.182

### Patch Changes

- 71e94ad: feat(google): add `gemini-3.7-flash` model
- Updated dependencies [71e94ad]
  - @ai-sdk/google@3.0.109

## 4.0.181

### Patch Changes

- Updated dependencies [dd7ecd7]
  - @ai-sdk/google@3.0.108

## 4.0.180

### Patch Changes

- Updated dependencies [c29b64f]
- Updated dependencies [b2a4d5a]
  - @ai-sdk/google@3.0.107
  - @ai-sdk/provider-utils@4.0.45
  - @ai-sdk/anthropic@3.0.110
  - @ai-sdk/openai-compatible@2.0.67

## 4.0.179

### Patch Changes

- Updated dependencies [de18066]
- Updated dependencies [2171d15]
  - @ai-sdk/openai-compatible@2.0.66
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/anthropic@3.0.109
  - @ai-sdk/google@3.0.106
  - @ai-sdk/provider-utils@4.0.44

## 4.0.178

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43
  - @ai-sdk/anthropic@3.0.108
  - @ai-sdk/google@3.0.105
  - @ai-sdk/openai-compatible@2.0.65

## 4.0.177

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42
  - @ai-sdk/anthropic@3.0.107
  - @ai-sdk/google@3.0.104
  - @ai-sdk/openai-compatible@2.0.64

## 4.0.176

### Patch Changes

- Updated dependencies [b74e654]
  - @ai-sdk/anthropic@3.0.106

## 4.0.175

### Patch Changes

- Updated dependencies [0a295e3]
  - @ai-sdk/anthropic@3.0.105

## 4.0.174

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41
  - @ai-sdk/anthropic@3.0.104
  - @ai-sdk/google@3.0.103
  - @ai-sdk/openai-compatible@2.0.63

## 4.0.173

### Patch Changes

- Updated dependencies [e728a98]
  - @ai-sdk/google@3.0.102

## 4.0.172

### Patch Changes

- Updated dependencies [7865a71]
  - @ai-sdk/anthropic@3.0.103

## 4.0.171

### Patch Changes

- Updated dependencies [326887b]
  - @ai-sdk/google@3.0.101

## 4.0.170

### Patch Changes

- Updated dependencies [b4c4426]
- Updated dependencies [b4c4426]
- Updated dependencies [b4c4426]
  - @ai-sdk/anthropic@3.0.102

## 4.0.169

### Patch Changes

- dae771a: feat(provider/google): default unknown Gemini model IDs to the newest supported capabilities
- Updated dependencies [dae771a]
- Updated dependencies [0608dca]
  - @ai-sdk/google@3.0.100
  - @ai-sdk/anthropic@3.0.101

## 4.0.168

### Patch Changes

- Updated dependencies [2886d22]
- Updated dependencies [b7afc80]
  - @ai-sdk/google@3.0.99
  - @ai-sdk/anthropic@3.0.100

## 4.0.167

### Patch Changes

- a09f944: feat(google): add `gemini-3.6-flash` and `gemini-3.5-flash-lite` models
- Updated dependencies [a09f944]
  - @ai-sdk/google@3.0.98

## 4.0.166

### Patch Changes

- Updated dependencies [db8cff6]
- Updated dependencies [a6cb3c1]
- Updated dependencies [94d0f86]
  - @ai-sdk/anthropic@3.0.99
  - @ai-sdk/google@3.0.97

## 4.0.165

### Patch Changes

- Updated dependencies [0d51472]
  - @ai-sdk/google@3.0.96

## 4.0.164

### Patch Changes

- Updated dependencies [19093fd]
- Updated dependencies [10366a2]
  - @ai-sdk/provider-utils@4.0.40
  - @ai-sdk/anthropic@3.0.98
  - @ai-sdk/google@3.0.95
  - @ai-sdk/openai-compatible@2.0.62

## 4.0.163

### Patch Changes

- Updated dependencies [020836c]
  - @ai-sdk/google@3.0.94

## 4.0.162

### Patch Changes

- Updated dependencies [94fda5c]
  - @ai-sdk/openai-compatible@2.0.61

## 4.0.161

### Patch Changes

- Updated dependencies [cfba690]
  - @ai-sdk/google@3.0.93

## 4.0.160

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39
  - @ai-sdk/anthropic@3.0.97
  - @ai-sdk/google@3.0.92
  - @ai-sdk/openai-compatible@2.0.60

## 4.0.159

### Patch Changes

- e1af05f: feat (video): support video (not just image) reference inputs in `inputReferences` for reference-to-video generation
- Updated dependencies [bbac4da]
- Updated dependencies [3fda3bc]
- Updated dependencies [e1af05f]
  - @ai-sdk/google@3.0.91
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/anthropic@3.0.96
  - @ai-sdk/openai-compatible@2.0.59
  - @ai-sdk/provider-utils@4.0.38

## 4.0.158

### Patch Changes

- 1825ecc: Backport `vertex.interactions()` for the Gemini Interactions API on Vertex AI for AI SDK v6.
- Updated dependencies [4d4e176]
- Updated dependencies [bef93ae]
- Updated dependencies [d559de9]
- Updated dependencies [b585445]
- Updated dependencies [1825ecc]
- Updated dependencies [afee362]
- Updated dependencies [327642b]
  - @ai-sdk/openai-compatible@2.0.58
  - @ai-sdk/provider-utils@4.0.37
  - @ai-sdk/google@3.0.90
  - @ai-sdk/anthropic@3.0.95

## 4.0.157

### Patch Changes

- Updated dependencies [0952964]
- Updated dependencies [764baab]
- Updated dependencies [f0bfb31]
  - @ai-sdk/anthropic@3.0.94
  - @ai-sdk/google@3.0.89
  - @ai-sdk/provider-utils@4.0.36
  - @ai-sdk/openai-compatible@2.0.57

## 4.0.156

### Patch Changes

- Updated dependencies [4241b49]
  - @ai-sdk/anthropic@3.0.93

## 4.0.155

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35
  - @ai-sdk/anthropic@3.0.92
  - @ai-sdk/google@3.0.88
  - @ai-sdk/openai-compatible@2.0.56

## 4.0.154

### Patch Changes

- 95bc6fd: feat (provider/anthropic): add `claude-sonnet-5` model id
- fa850e6: feat (video): add first-class `frameImages` and `inputReferences` call options for video generation
- Updated dependencies [95bc6fd]
- Updated dependencies [fa850e6]
  - @ai-sdk/anthropic@3.0.91
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/google@3.0.87
  - @ai-sdk/openai-compatible@2.0.55
  - @ai-sdk/provider-utils@4.0.34

## 4.0.153

### Patch Changes

- Updated dependencies [28ff5a7]
  - @ai-sdk/anthropic@3.0.90

## 4.0.152

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33
  - @ai-sdk/anthropic@3.0.89
  - @ai-sdk/google@3.0.86
  - @ai-sdk/openai-compatible@2.0.54

## 4.0.151

### Patch Changes

- f19334d: feat (video): add first-class `generateAudio` call option
- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/anthropic@3.0.88
  - @ai-sdk/google@3.0.85
  - @ai-sdk/openai-compatible@2.0.53
  - @ai-sdk/provider-utils@4.0.32

## 4.0.150

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/anthropic@3.0.87
  - @ai-sdk/google@3.0.84
  - @ai-sdk/openai-compatible@2.0.52
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 4.0.149

### Patch Changes

- Updated dependencies [6086c60]
  - @ai-sdk/anthropic@3.0.86

## 4.0.148

### Patch Changes

- 402f7ca: Route `gemini-embedding-2` / `gemini-embedding-2-preview` to the `:embedContent` endpoint, which is the only one those models support (`:predict` returns 400 FAILED_PRECONDITION)

## 4.0.147

### Patch Changes

- 454d804: feat(provider/google-vertex): add Google Cloud Speech-to-Text transcription model support

## 4.0.146

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30
  - @ai-sdk/anthropic@3.0.85
  - @ai-sdk/google@3.0.83
  - @ai-sdk/openai-compatible@2.0.51

## 4.0.145

### Patch Changes

- Updated dependencies [3258f22]
- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/google@3.0.82
  - @ai-sdk/provider-utils@4.0.29
  - @ai-sdk/anthropic@3.0.84
  - @ai-sdk/openai-compatible@2.0.50

## 4.0.144

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28
  - @ai-sdk/anthropic@3.0.83
  - @ai-sdk/google@3.0.81
  - @ai-sdk/openai-compatible@2.0.49

## 4.0.143

### Patch Changes

- 2a91a17: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- Updated dependencies [2a91a17]
  - @ai-sdk/anthropic@3.0.82

## 4.0.142

### Patch Changes

- 099de46: fix(google-vertex): support regional endpoints for vertex MaaS

## 4.0.141

### Patch Changes

- 8584f2e: fix(vertex-anthropic): support eu/us multi-region anthropic endpoints
- e96b286: fix(google-vertex): support for eu/us multi region gemini endpoints

## 4.0.140

### Patch Changes

- 4084fcd: feat(provider/anthropic): add support for `claude-opus-4-8`
- Updated dependencies [4084fcd]
  - @ai-sdk/anthropic@3.0.81

## 4.0.139

### Patch Changes

- Updated dependencies [f62ffe0]
  - @ai-sdk/google@3.0.80

## 4.0.138

### Patch Changes

- Updated dependencies [263d3e6]
  - @ai-sdk/anthropic@3.0.80

## 4.0.137

### Patch Changes

- Updated dependencies [e40e1d4]
  - @ai-sdk/openai-compatible@2.0.48

## 4.0.136

### Patch Changes

- Updated dependencies [d61a788]
  - @ai-sdk/anthropic@3.0.79

## 4.0.135

### Patch Changes

- Updated dependencies [cfa0cb2]
  - @ai-sdk/google@3.0.79

## 4.0.134

### Patch Changes

- Updated dependencies [cf63828]
  - @ai-sdk/google@3.0.78

## 4.0.133

### Patch Changes

- Updated dependencies [0f9f9bf]
  - @ai-sdk/google@3.0.77

## 4.0.132

### Patch Changes

- 756fec1: feat(provider/google): add `gemini-3.5-flash`
- Updated dependencies [f259bd1]
- Updated dependencies [756fec1]
  - @ai-sdk/google@3.0.76

## 4.0.131

### Patch Changes

- 00bd77f: fix(google-vertex): propagate project-id set in provider instance creation

## 4.0.130

### Patch Changes

- Updated dependencies [ab15576]
  - @ai-sdk/google@3.0.75

## 4.0.129

### Patch Changes

- Updated dependencies [3ca0daa]
- Updated dependencies [6e28d25]
  - @ai-sdk/google@3.0.74
  - @ai-sdk/anthropic@3.0.78

## 4.0.128

### Patch Changes

- Updated dependencies [bb1eb98]
  - @ai-sdk/google@3.0.73

## 4.0.127

### Patch Changes

- Updated dependencies [d53314d]
  - @ai-sdk/anthropic@3.0.77

## 4.0.126

### Patch Changes

- Updated dependencies [b3642fe]
  - @ai-sdk/google@3.0.72

## 4.0.125

### Patch Changes

- Updated dependencies [59530cf]
  - @ai-sdk/google@3.0.71

## 4.0.124

### Patch Changes

- Updated dependencies [4f3f564]
  - @ai-sdk/google@3.0.70

## 4.0.123

### Patch Changes

- Updated dependencies [f591416]
- Updated dependencies [bb377ba]
  - @ai-sdk/provider-utils@4.0.27
  - @ai-sdk/google@3.0.69
  - @ai-sdk/anthropic@3.0.76
  - @ai-sdk/openai-compatible@2.0.47

## 4.0.122

### Patch Changes

- Updated dependencies [e0f8c9e]
  - @ai-sdk/google@3.0.68

## 4.0.121

### Patch Changes

- Updated dependencies [3f06680]
  - @ai-sdk/anthropic@3.0.75

## 4.0.120

### Patch Changes

- 5859749: fix(google-vertex): include CJS output for xai sub-module build

## 4.0.119

### Patch Changes

- Updated dependencies [38966ab]
  - @ai-sdk/openai-compatible@2.0.46

## 4.0.118

### Patch Changes

- 7452642: fix(provider/google-vertex): avoid recreating Node GoogleAuth clients for repeated requests

  Create Google auth token generators per provider instance instead of using a
  module-level shared `GoogleAuth` cache. This avoids unnecessary `GoogleAuth`
  recreation when `googleAuthOptions` are omitted or when multiple provider
  instances use equivalent auth settings.

## 4.0.117

### Patch Changes

- 6043d24: feat(vertex): add grok models to vertex provider
- Updated dependencies [6043d24]
  - @ai-sdk/openai-compatible@2.0.45

## 4.0.116

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26
  - @ai-sdk/anthropic@3.0.74
  - @ai-sdk/google@3.0.67
  - @ai-sdk/openai-compatible@2.0.44

## 4.0.115

### Patch Changes

- 7639240: feat(provider/google-vertex): allow overriding Vertex Anthropic auth token generation

## 4.0.114

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [f8c9ae4]
- Updated dependencies [a727da4]
  - @ai-sdk/anthropic@3.0.73
  - @ai-sdk/openai-compatible@2.0.43
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10
  - @ai-sdk/google@3.0.66

## 4.0.113

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
- Updated dependencies [408a2ad]
  - @ai-sdk/anthropic@3.0.72
  - @ai-sdk/google@3.0.65
  - @ai-sdk/openai-compatible@2.0.42
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 4.0.112

### Patch Changes

- Updated dependencies [95b4fe0]
  - @ai-sdk/anthropic@3.0.71

## 4.0.111

### Patch Changes

- 2ff8d57: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- Updated dependencies [2ff8d57]
  - @ai-sdk/anthropic@3.0.70

## 4.0.110

### Patch Changes

- 71c52e0: chore(provider/google): update available models
- Updated dependencies [71c52e0]
  - @ai-sdk/google@3.0.64

## 4.0.109

### Patch Changes

- Updated dependencies [1e1a5ab]
  - @ai-sdk/google@3.0.63

## 4.0.108

### Patch Changes

- Updated dependencies [46a3584]
  - @ai-sdk/google@3.0.62

## 4.0.107

### Patch Changes

- Updated dependencies [61f1a61]
  - @ai-sdk/anthropic@3.0.69

## 4.0.106

### Patch Changes

- Updated dependencies [03a04f6]
  - @ai-sdk/google@3.0.61

## 4.0.105

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs
- Updated dependencies [d42076d]
  - @ai-sdk/anthropic@3.0.68
  - @ai-sdk/google@3.0.60
  - @ai-sdk/openai-compatible@2.0.41

## 4.0.104

### Patch Changes

- Updated dependencies [01c9c16]
  - @ai-sdk/openai-compatible@2.0.40

## 4.0.103

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23
  - @ai-sdk/google@3.0.59
  - @ai-sdk/anthropic@3.0.67
  - @ai-sdk/openai-compatible@2.0.39

## 4.0.102

### Patch Changes

- Updated dependencies [f20ba77]
  - @ai-sdk/google@3.0.58

## 4.0.101

### Patch Changes

- Updated dependencies [0f2b2f1]
  - @ai-sdk/google@3.0.57

## 4.0.100

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22
  - @ai-sdk/anthropic@3.0.66
  - @ai-sdk/google@3.0.56
  - @ai-sdk/openai-compatible@2.0.38

## 4.0.99

### Patch Changes

- Updated dependencies [94aed06]
  - @ai-sdk/anthropic@3.0.65

## 4.0.98

### Patch Changes

- Updated dependencies [bdde9d4]
  - @ai-sdk/google@3.0.55

## 4.0.97

### Patch Changes

- afb6886: feat (provider/google-vertex): add support for maas models

## 4.0.96

### Patch Changes

- Updated dependencies [4e22c2c]
  - @ai-sdk/google@3.0.54

## 4.0.95

### Patch Changes

- Updated dependencies [05b8ca2]
  - @ai-sdk/anthropic@3.0.64

## 4.0.94

### Patch Changes

- Updated dependencies [2e5adff]
  - @ai-sdk/google@3.0.53

## 4.0.93

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
- Updated dependencies [47114a3]
  - @ai-sdk/provider-utils@4.0.21
  - @ai-sdk/anthropic@3.0.63
  - @ai-sdk/google@3.0.52

## 4.0.92

### Patch Changes

- a00fe62: feat(google-vertex): add the anthropic tool search tools

## 4.0.91

### Patch Changes

- Updated dependencies [41c6a56]
  - @ai-sdk/anthropic@3.0.62

## 4.0.90

### Patch Changes

- 2381567: fix(vertex): throw warning when strict: true for vertexAnthropic
- Updated dependencies [2381567]
  - @ai-sdk/anthropic@3.0.61

## 4.0.89

### Patch Changes

- Updated dependencies [8901054]
  - @ai-sdk/google@3.0.51

## 4.0.88

### Patch Changes

- 5ffb1ad: feat(provider/google): add `gemini-embedding-2-preview` and fix multimodal embedding support with `embedMany`
- Updated dependencies [5ffb1ad]
  - @ai-sdk/google@3.0.50

## 4.0.87

### Patch Changes

- Updated dependencies [85f4bb4]
  - @ai-sdk/google@3.0.49

## 4.0.86

### Patch Changes

- Updated dependencies [35c46d1]
  - @ai-sdk/google@3.0.48

## 4.0.85

### Patch Changes

- Updated dependencies [9d46b93]
  - @ai-sdk/google@3.0.47

## 4.0.84

### Patch Changes

- Updated dependencies [ffe0f90]
  - @ai-sdk/anthropic@3.0.60

## 4.0.83

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20
  - @ai-sdk/anthropic@3.0.59
  - @ai-sdk/google@3.0.46

## 4.0.82

### Patch Changes

- Updated dependencies [e2a59ef]
  - @ai-sdk/google@3.0.45

## 4.0.81

### Patch Changes

- Updated dependencies [45d71c3]
  - @ai-sdk/google@3.0.44

## 4.0.80

### Patch Changes

- Updated dependencies [7ba09a4]
  - @ai-sdk/google@3.0.43

## 4.0.79

### Patch Changes

- Updated dependencies [ad4cfc2]
- Updated dependencies [3fb4e70]
  - @ai-sdk/provider-utils@4.0.19
  - @ai-sdk/anthropic@3.0.58
  - @ai-sdk/google@3.0.42

## 4.0.78

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - @ai-sdk/anthropic@3.0.57
  - @ai-sdk/google@3.0.41

## 4.0.77

### Patch Changes

- Updated dependencies [89d8b45]
  - @ai-sdk/google@3.0.40

## 4.0.76

### Patch Changes

- Updated dependencies [2565e70]
  - @ai-sdk/google@3.0.39

## 4.0.75

### Patch Changes

- Updated dependencies [e49c34d]
- Updated dependencies [e49c34d]
- Updated dependencies [2291047]
  - @ai-sdk/anthropic@3.0.56
  - @ai-sdk/google@3.0.38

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

- 10bec50: feat(provider/google): add `gemini-3.1-flash-lite-preview`
- Updated dependencies [10bec50]
  - @ai-sdk/google@3.0.37

## 4.0.71

### Patch Changes

- Updated dependencies [89caf28]
  - @ai-sdk/anthropic@3.0.53

## 4.0.70

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - @ai-sdk/anthropic@3.0.52
  - @ai-sdk/google@3.0.36

## 4.0.69

### Patch Changes

- 64a8fae: chore: remove obsolete model IDs for Anthropic, Google, OpenAI, xAI
- Updated dependencies [64a8fae]
  - @ai-sdk/anthropic@3.0.51
  - @ai-sdk/google@3.0.35

## 4.0.68

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16
  - @ai-sdk/anthropic@3.0.50
  - @ai-sdk/google@3.0.34

## 4.0.67

### Patch Changes

- Updated dependencies [d98d9ba]
  - @ai-sdk/anthropic@3.0.49

## 4.0.66

### Patch Changes

- Updated dependencies [2164cdf]
  - @ai-sdk/anthropic@3.0.48

## 4.0.65

### Patch Changes

- Updated dependencies [1ece97a]
  - @ai-sdk/google@3.0.33

## 4.0.64

### Patch Changes

- 45f0a7f: feat(provider/google): add support for gemini-3.1-flash-image-preview
- Updated dependencies [45f0a7f]
  - @ai-sdk/google@3.0.32

## 4.0.63

### Patch Changes

- Updated dependencies [17978c6]
  - @ai-sdk/anthropic@3.0.47

## 4.0.62

### Patch Changes

- Updated dependencies [2fa3ca8]
  - @ai-sdk/google@3.0.31

## 4.0.61

### Patch Changes

- Updated dependencies [b094c07]
  - @ai-sdk/anthropic@3.0.46

## 4.0.60

### Patch Changes

- 765b013: feat(provider/google): add support for `gemini-3.1-pro-preview`
- Updated dependencies [765b013]
  - @ai-sdk/google@3.0.30

## 4.0.59

### Patch Changes

- 2a1c664: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model
- Updated dependencies [2a1c664]
  - @ai-sdk/anthropic@3.0.45

## 4.0.58

### Patch Changes

- Updated dependencies [23ac4a3]
  - @ai-sdk/anthropic@3.0.44

## 4.0.57

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15
  - @ai-sdk/anthropic@3.0.43
  - @ai-sdk/google@3.0.29

## 4.0.56

### Patch Changes

- 5a307f5: feat(provider/google-vertex): allow using Gemini image models with `generateImage`
- Updated dependencies [5a307f5]
  - @ai-sdk/google@3.0.28

## 4.0.55

### Patch Changes

- Updated dependencies [051361b]
  - @ai-sdk/google@3.0.27

## 4.0.54

### Patch Changes

- a8835e9: fix (provider/google-vertex): pass mime type with i2v video generation

## 4.0.53

### Patch Changes

- Updated dependencies [4c27179]
  - @ai-sdk/google@3.0.26

## 4.0.52

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported
- Updated dependencies [99fbed8]
  - @ai-sdk/anthropic@3.0.42
  - @ai-sdk/google@3.0.25

## 4.0.51

### Patch Changes

- Updated dependencies [3b3e32f]
  - @ai-sdk/google@3.0.24

## 4.0.50

### Patch Changes

- Updated dependencies [c60b393]
  - @ai-sdk/anthropic@3.0.41

## 4.0.49

### Patch Changes

- Updated dependencies [8c2b1e1]
  - @ai-sdk/anthropic@3.0.40

## 4.0.48

### Patch Changes

- Updated dependencies [ba98c56]
  - @ai-sdk/google@3.0.23

## 4.0.47

### Patch Changes

- Updated dependencies [0a0d29c]
  - @ai-sdk/anthropic@3.0.39

## 4.0.46

### Patch Changes

- 90a41e3: feat (provider/google-vertex): update model ids and add video generation docs

## 4.0.45

### Patch Changes

- 7168375: feat (ai, provider): default global provider video model resolution
- Updated dependencies [7168375]
  - @ai-sdk/google@3.0.22
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/anthropic@3.0.38
  - @ai-sdk/provider-utils@4.0.14

## 4.0.44

### Patch Changes

- Updated dependencies [e288302]
  - @ai-sdk/anthropic@3.0.37

## 4.0.43

### Patch Changes

- Updated dependencies [ae30443]
  - @ai-sdk/google@3.0.21

## 4.0.42

### Patch Changes

- Updated dependencies [1652320]
  - @ai-sdk/anthropic@3.0.36

## 4.0.41

### Patch Changes

- 53f6731: feat (ai, provider): experimental generate video support
- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/google@3.0.20
  - @ai-sdk/anthropic@3.0.35
  - @ai-sdk/provider-utils@4.0.13

## 4.0.40

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12
  - @ai-sdk/anthropic@3.0.34
  - @ai-sdk/google@3.0.19

## 4.0.39

### Patch Changes

- Updated dependencies [445cbe3]
  - @ai-sdk/anthropic@3.0.33

## 4.0.38

### Patch Changes

- Updated dependencies [c33343b]
  - @ai-sdk/anthropic@3.0.32

## 4.0.37

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6
  - @ai-sdk/anthropic@3.0.31
  - @ai-sdk/google@3.0.18

## 4.0.36

### Patch Changes

- 1524271: chore: add skill information to README files
- Updated dependencies [1524271]
  - @ai-sdk/anthropic@3.0.30
  - @ai-sdk/google@3.0.17

## 4.0.35

### Patch Changes

- Updated dependencies [b9d105f]
  - @ai-sdk/anthropic@3.0.29

## 4.0.34

### Patch Changes

- Updated dependencies [97b3ebb]
  - @ai-sdk/google@3.0.16

## 4.0.33

### Patch Changes

- Updated dependencies [2445da4]
  - @ai-sdk/anthropic@3.0.28

## 4.0.32

### Patch Changes

- Updated dependencies [572ea12]
  - @ai-sdk/anthropic@3.0.27

## 4.0.31

### Patch Changes

- Updated dependencies [2c70b90]
  - @ai-sdk/anthropic@3.0.26
  - @ai-sdk/google@3.0.15

## 4.0.30

### Patch Changes

- Updated dependencies [0bb9bcd]
  - @ai-sdk/anthropic@3.0.25

## 4.0.29

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10
  - @ai-sdk/anthropic@3.0.24
  - @ai-sdk/google@3.0.14

## 4.0.28

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/anthropic@3.0.23
  - @ai-sdk/google@3.0.13
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 4.0.27

### Patch Changes

- Updated dependencies [8ccf04b]
  - @ai-sdk/anthropic@3.0.22

## 4.0.26

### Patch Changes

- Updated dependencies [662d359]
  - @ai-sdk/anthropic@3.0.21

## 4.0.25

### Patch Changes

- 2b8369d: chore: add docs to package dist
- Updated dependencies [2b8369d]
  - @ai-sdk/anthropic@3.0.20
  - @ai-sdk/google@3.0.12

## 4.0.24

### Patch Changes

- 8dc54db: chore: add src folders to package bundle
- Updated dependencies [8dc54db]
  - @ai-sdk/anthropic@3.0.19
  - @ai-sdk/google@3.0.11

## 4.0.23

### Patch Changes

- Updated dependencies [c10bd49]
  - @ai-sdk/anthropic@3.0.18

## 4.0.22

### Patch Changes

- 689557c: set Google Vertex Express API key as header instead of URL argument

## 4.0.21

### Patch Changes

- Updated dependencies [4729bed]
  - @ai-sdk/anthropic@3.0.17

## 4.0.20

### Patch Changes

- 827f52a: fix(google-vertex): lazy load the env vars for vertexAnthropic

## 4.0.19

### Patch Changes

- 20828dc: fix(google-vertex): add type safety for allowed tools

## 4.0.18

### Patch Changes

- Updated dependencies [d36fa72]
  - @ai-sdk/anthropic@3.0.16

## 4.0.17

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/anthropic@3.0.15
  - @ai-sdk/google@3.0.10
  - @ai-sdk/provider-utils@4.0.8

## 4.0.16

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7
  - @ai-sdk/anthropic@3.0.14
  - @ai-sdk/google@3.0.9

## 4.0.15

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3
  - @ai-sdk/anthropic@3.0.13
  - @ai-sdk/google@3.0.8

## 4.0.14

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5
  - @ai-sdk/anthropic@3.0.12
  - @ai-sdk/google@3.0.7

## 4.0.13

### Patch Changes

- Updated dependencies [8c1c6e3]
  - @ai-sdk/anthropic@3.0.11

## 4.0.12

### Patch Changes

- Updated dependencies [02d9b68]
  - @ai-sdk/anthropic@3.0.10

## 4.0.11

### Patch Changes

- Updated dependencies [de2399b]
  - @ai-sdk/anthropic@3.0.9

## 4.0.10

### Patch Changes

- Updated dependencies [2043612]
  - @ai-sdk/google@3.0.6

## 4.0.9

### Patch Changes

- Updated dependencies [bee4f82]
  - @ai-sdk/anthropic@3.0.8

## 4.0.8

### Patch Changes

- Updated dependencies [3be4d81]
  - @ai-sdk/google@3.0.5

## 4.0.7

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/anthropic@3.0.7
  - @ai-sdk/google@3.0.4
  - @ai-sdk/provider-utils@4.0.4

## 4.0.6

### Patch Changes

- Updated dependencies [2231e84]
  - @ai-sdk/anthropic@3.0.6

## 4.0.5

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3
  - @ai-sdk/anthropic@3.0.5
  - @ai-sdk/google@3.0.3

## 4.0.4

### Patch Changes

- Updated dependencies [bf39dac]
  - @ai-sdk/anthropic@3.0.4

## 4.0.3

### Patch Changes

- Updated dependencies [77b760d]
  - @ai-sdk/anthropic@3.0.3

## 4.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/anthropic@3.0.2
  - @ai-sdk/google@3.0.2
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 4.0.1

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1
  - @ai-sdk/anthropic@3.0.1
  - @ai-sdk/google@3.0.1

## 4.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- 47a88a1: Remove duplicate gemini-1.0-pro-001 model ID
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- 32a6c13: Add Google Maps grounding tool support for location-aware Gemini responses
- 95f65c2: chore: use import \* from zod/v4
- 0b92881: Add Google Vertex RAG Engine grounding provider tool
- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- 0c4822d: feat: `EmbeddingModelV3`
- f8c981f: Fix adding google search along with url context in vertex ai
- 00dfa76: feat(provider/google-vertex): Add support for the imageSize provider option
- 0e29b86: Add claude-opus-4-5@20251101 to Google Vertex Anthropic models
- e8109d3: feat: tool execution approval
- 87db851: fix(vertex/anthropic): passing beta header only for structured outputs
- ed329cb: feat: `Provider-V3`
- 3bd2689: feat: extended token usage
- 1cad0ab: feat: add provider version to user-agent header
- 024e778: feat(provider/vertext): add express mode support
- 8dac895: feat: `LanguageModelV3`
- 82ceb49: Add claude sonnet 4.5 in google vertex anthropic provider
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- 0ad470b: feat(provider/google): add enterpriseWebSearch tool
- 9061dc0: feat: image editing
- ee8cd23: fix(vertex): allow 'vertex' as a key for providerOptions
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- 2825757: Add Google File search tool
- 4616b86: chore: update zod peer depenedency version
- 33d9327: add `gemini-3-pro-preview` and `gemini-3-pro-image-preview` model IDs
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

- 522f6b8: feat: `ImageModelV3`
- 870297d: feat(google): gemini-3-flash
- cdb463a: update google-auth-library to ^10.5.0
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- 4d2e88e: fix(google,google-vertex): update known model IDs
- e833473: chore (provider/google): Add preview modelIds for gemini 2.5 flash and lite
- Updated dependencies
  - @ai-sdk/anthropic@3.0.0
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/google@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 4.0.0-beta.135

### Patch Changes

- Updated dependencies [218bba1]
  - @ai-sdk/google@3.0.0-beta.90

## 4.0.0-beta.134

### Patch Changes

- Updated dependencies [2049c5b]
  - @ai-sdk/anthropic@3.0.0-beta.98

## 4.0.0-beta.133

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/anthropic@3.0.0-beta.97
  - @ai-sdk/google@3.0.0-beta.89
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 4.0.0-beta.132

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/anthropic@3.0.0-beta.96
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/google@3.0.0-beta.88
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 4.0.0-beta.131

### Patch Changes

- Updated dependencies [cbf52cd]
  - @ai-sdk/anthropic@3.0.0-beta.95
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/google@3.0.0-beta.87
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 4.0.0-beta.130

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/anthropic@3.0.0-beta.94
  - @ai-sdk/google@3.0.0-beta.86
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 4.0.0-beta.129

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55
  - @ai-sdk/anthropic@3.0.0-beta.93
  - @ai-sdk/google@3.0.0-beta.85

## 4.0.0-beta.128

### Patch Changes

- Updated dependencies [fd788ce]
  - @ai-sdk/google@3.0.0-beta.84

## 4.0.0-beta.127

### Patch Changes

- Updated dependencies [166b6d7]
  - @ai-sdk/google@3.0.0-beta.83

## 4.0.0-beta.126

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28
  - @ai-sdk/google@3.0.0-beta.82
  - @ai-sdk/anthropic@3.0.0-beta.92

## 4.0.0-beta.125

### Patch Changes

- 0ad470b: feat(provider/google): add enterpriseWebSearch tool
- Updated dependencies [0ad470b]
  - @ai-sdk/google@3.0.0-beta.81

## 4.0.0-beta.124

### Patch Changes

- Updated dependencies [d129d89]
  - @ai-sdk/anthropic@3.0.0-beta.91

## 4.0.0-beta.123

### Patch Changes

- 870297d: feat(google): gemini-3-flash
- Updated dependencies [870297d]
  - @ai-sdk/google@3.0.0-beta.80

## 4.0.0-beta.122

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/anthropic@3.0.0-beta.90
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/google@3.0.0-beta.79
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 4.0.0-beta.121

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52
  - @ai-sdk/anthropic@3.0.0-beta.89
  - @ai-sdk/google@3.0.0-beta.78

## 4.0.0-beta.120

### Patch Changes

- 87db851: fix(vertex/anthropic): passing beta header only for structured outputs
- Updated dependencies [87db851]
  - @ai-sdk/anthropic@3.0.0-beta.88

## 4.0.0-beta.119

### Patch Changes

- 32a6c13: Add Google Maps grounding tool support for location-aware Gemini responses
- Updated dependencies [32a6c13]
  - @ai-sdk/google@3.0.0-beta.77

## 4.0.0-beta.118

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51
  - @ai-sdk/anthropic@3.0.0-beta.87
  - @ai-sdk/google@3.0.0-beta.76

## 4.0.0-beta.117

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50
  - @ai-sdk/anthropic@3.0.0-beta.86
  - @ai-sdk/google@3.0.0-beta.75

## 4.0.0-beta.116

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49
  - @ai-sdk/anthropic@3.0.0-beta.85
  - @ai-sdk/google@3.0.0-beta.74

## 4.0.0-beta.115

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48
  - @ai-sdk/anthropic@3.0.0-beta.84
  - @ai-sdk/google@3.0.0-beta.73

## 4.0.0-beta.114

### Patch Changes

- 47a88a1: Remove duplicate gemini-1.0-pro-001 model ID

## 4.0.0-beta.113

### Patch Changes

- Updated dependencies [6c38080]
  - @ai-sdk/anthropic@3.0.0-beta.83

## 4.0.0-beta.112

### Patch Changes

- ee8cd23: fix(vertex): allow 'vertex' as a key for providerOptions
- Updated dependencies [ee8cd23]
  - @ai-sdk/google@3.0.0-beta.72

## 4.0.0-beta.111

### Patch Changes

- Updated dependencies [49e2b6a]
  - @ai-sdk/google@3.0.0-beta.71

## 4.0.0-beta.110

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47
  - @ai-sdk/anthropic@3.0.0-beta.82
  - @ai-sdk/google@3.0.0-beta.70

## 4.0.0-beta.109

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46
  - @ai-sdk/anthropic@3.0.0-beta.81
  - @ai-sdk/google@3.0.0-beta.69

## 4.0.0-beta.108

### Patch Changes

- Updated dependencies [05d5b9a]
  - @ai-sdk/anthropic@3.0.0-beta.80

## 4.0.0-beta.107

### Patch Changes

- 024e778: feat(provider/vertext): add express mode support

## 4.0.0-beta.106

### Patch Changes

- 3bd2689: feat: extended token usage
- Updated dependencies [3bd2689]
  - @ai-sdk/anthropic@3.0.0-beta.79
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/google@3.0.0-beta.68
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 4.0.0-beta.105

### Patch Changes

- Updated dependencies [9e1e758]
  - @ai-sdk/anthropic@3.0.0-beta.78

## 4.0.0-beta.104

### Patch Changes

- 4d2e88e: fix(google,google-vertex): update known model IDs
- Updated dependencies [4d2e88e]
  - @ai-sdk/google@3.0.0-beta.67

## 4.0.0-beta.103

### Patch Changes

- Updated dependencies [b2dbfbf]
  - @ai-sdk/anthropic@3.0.0-beta.77

## 4.0.0-beta.102

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/anthropic@3.0.0-beta.76
  - @ai-sdk/google@3.0.0-beta.66
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 4.0.0-beta.101

### Patch Changes

- Updated dependencies [0ae783e]
  - @ai-sdk/anthropic@3.0.0-beta.75

## 4.0.0-beta.100

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/anthropic@3.0.0-beta.74
  - @ai-sdk/provider@3.0.0-beta.24
  - @ai-sdk/google@3.0.0-beta.65

## 4.0.0-beta.99

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42
  - @ai-sdk/anthropic@3.0.0-beta.73
  - @ai-sdk/google@3.0.0-beta.64

## 4.0.0-beta.98

### Patch Changes

- Updated dependencies [a5f77a6]
  - @ai-sdk/anthropic@3.0.0-beta.72

## 4.0.0-beta.97

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/anthropic@3.0.0-beta.71
  - @ai-sdk/provider@3.0.0-beta.23
  - @ai-sdk/google@3.0.0-beta.63

## 4.0.0-beta.96

### Patch Changes

- 00dfa76: feat(provider/google-vertex): Add support for the imageSize provider option

## 4.0.0-beta.95

### Patch Changes

- Updated dependencies [f13958c]
  - @ai-sdk/anthropic@3.0.0-beta.70

## 4.0.0-beta.94

### Patch Changes

- Updated dependencies [589a4ee]
  - @ai-sdk/anthropic@3.0.0-beta.69

## 4.0.0-beta.93

### Patch Changes

- Updated dependencies [9e35785]
  - @ai-sdk/anthropic@3.0.0-beta.68

## 4.0.0-beta.92

### Patch Changes

- Updated dependencies [eb56fc6]
  - @ai-sdk/anthropic@3.0.0-beta.67

## 4.0.0-beta.91

### Patch Changes

- cdb463a: update google-auth-library to ^10.5.0

## 4.0.0-beta.90

### Patch Changes

- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/anthropic@3.0.0-beta.66
  - @ai-sdk/provider@3.0.0-beta.22
  - @ai-sdk/google@3.0.0-beta.62

## 4.0.0-beta.89

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/anthropic@3.0.0-beta.65
  - @ai-sdk/provider@3.0.0-beta.21
  - @ai-sdk/google@3.0.0-beta.61

## 4.0.0-beta.88

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.38
  - @ai-sdk/anthropic@3.0.0-beta.64
  - @ai-sdk/google@3.0.0-beta.60

## 4.0.0-beta.87

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/anthropic@3.0.0-beta.63
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/google@3.0.0-beta.59
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 4.0.0-beta.86

### Patch Changes

- 0e29b86: Add claude-opus-4-5@20251101 to Google Vertex Anthropic models

## 4.0.0-beta.85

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
  - @ai-sdk/google@3.0.0-beta.58
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 4.0.0-beta.84

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/anthropic@3.0.0-beta.61
  - @ai-sdk/google@3.0.0-beta.57
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 4.0.0-beta.83

### Patch Changes

- Updated dependencies [6fc35cb]
  - @ai-sdk/anthropic@3.0.0-beta.60

## 4.0.0-beta.82

### Patch Changes

- Updated dependencies [2109385]
  - @ai-sdk/anthropic@3.0.0-beta.59

## 4.0.0-beta.81

### Patch Changes

- Updated dependencies [83aaad8]
  - @ai-sdk/anthropic@3.0.0-beta.58

## 4.0.0-beta.80

### Patch Changes

- Updated dependencies [e300a3b]
  - @ai-sdk/google@3.0.0-beta.56

## 4.0.0-beta.79

### Patch Changes

- Updated dependencies [b8ea36e]
  - @ai-sdk/anthropic@3.0.0-beta.57

## 4.0.0-beta.78

### Patch Changes

- Updated dependencies [983e394]
  - @ai-sdk/anthropic@3.0.0-beta.56

## 4.0.0-beta.77

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/google@3.0.0-beta.55
  - @ai-sdk/anthropic@3.0.0-beta.55
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 4.0.0-beta.76

### Patch Changes

- Updated dependencies [bb28cac]
  - @ai-sdk/google@3.0.0-beta.54

## 4.0.0-beta.75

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

## 4.0.0-beta.74

### Patch Changes

- 33d9327: add `gemini-3-pro-preview` and `gemini-3-pro-image-preview` model IDs
- Updated dependencies [33d9327]
  - @ai-sdk/google@3.0.0-beta.53

## 4.0.0-beta.73

### Patch Changes

- Updated dependencies [fff8d59]
  - @ai-sdk/google@3.0.0-beta.52

## 4.0.0-beta.72

### Patch Changes

- Updated dependencies [8370068]
  - @ai-sdk/google@3.0.0-beta.51

## 4.0.0-beta.71

### Patch Changes

- Updated dependencies [9be07c8]
  - @ai-sdk/google@3.0.0-beta.50

## 4.0.0-beta.70

### Patch Changes

- Updated dependencies [8ee8edc]
  - @ai-sdk/google@3.0.0-beta.49

## 4.0.0-beta.69

### Patch Changes

- Updated dependencies [6078060]
  - @ai-sdk/google@3.0.0-beta.48

## 4.0.0-beta.68

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@3.0.0-beta.47

## 4.0.0-beta.67

### Patch Changes

- Updated dependencies [1d15673]
  - @ai-sdk/anthropic@3.0.0-beta.54

## 4.0.0-beta.66

### Patch Changes

- 0b92881: Add Google Vertex RAG Engine grounding provider tool
- Updated dependencies [0b92881]
  - @ai-sdk/google@3.0.0-beta.46

## 4.0.0-beta.65

### Patch Changes

- Updated dependencies [9b17031]
  - @ai-sdk/google@3.0.0-beta.45

## 4.0.0-beta.64

### Patch Changes

- Updated dependencies [0cfae4c]
  - @ai-sdk/google@3.0.0-beta.44

## 4.0.0-beta.63

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/anthropic@3.0.0-beta.53
  - @ai-sdk/google@3.0.0-beta.43
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 4.0.0-beta.62

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32
  - @ai-sdk/anthropic@3.0.0-beta.52
  - @ai-sdk/google@3.0.0-beta.42

## 4.0.0-beta.61

### Patch Changes

- Updated dependencies [1742445]
  - @ai-sdk/anthropic@3.0.0-beta.51
  - @ai-sdk/google@3.0.0-beta.41

## 4.0.0-beta.60

### Patch Changes

- 2825757: Add Google File search tool
- Updated dependencies [2825757]
  - @ai-sdk/google@3.0.0-beta.40

## 4.0.0-beta.59

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/anthropic@3.0.0-beta.50
  - @ai-sdk/google@3.0.0-beta.39
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 4.0.0-beta.58

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30
  - @ai-sdk/anthropic@3.0.0-beta.49
  - @ai-sdk/google@3.0.0-beta.38

## 4.0.0-beta.57

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/anthropic@3.0.0-beta.48
  - @ai-sdk/google@3.0.0-beta.37
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 4.0.0-beta.56

### Patch Changes

- Updated dependencies [c8003fb]
  - @ai-sdk/google@3.0.0-beta.36

## 4.0.0-beta.55

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28
  - @ai-sdk/anthropic@3.0.0-beta.47
  - @ai-sdk/google@3.0.0-beta.35

## 4.0.0-beta.54

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/anthropic@3.0.0-beta.46
  - @ai-sdk/google@3.0.0-beta.34
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 4.0.0-beta.53

### Patch Changes

- Updated dependencies [f4e4a95]
  - @ai-sdk/anthropic@3.0.0-beta.45

## 4.0.0-beta.52

### Patch Changes

- Updated dependencies [cf4e2a9]
  - @ai-sdk/anthropic@3.0.0-beta.44

## 4.0.0-beta.51

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/anthropic@3.0.0-beta.43
  - @ai-sdk/google@3.0.0-beta.33
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 4.0.0-beta.50

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/anthropic@3.0.0-beta.42
  - @ai-sdk/google@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 4.0.0-beta.49

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/anthropic@3.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/google@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 4.0.0-beta.48

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/anthropic@3.0.0-beta.40
  - @ai-sdk/google@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 4.0.0-beta.47

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22
  - @ai-sdk/anthropic@3.0.0-beta.39
  - @ai-sdk/google@3.0.0-beta.29

## 4.0.0-beta.46

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21
  - @ai-sdk/anthropic@3.0.0-beta.38
  - @ai-sdk/google@3.0.0-beta.28

## 4.0.0-beta.45

### Patch Changes

- Updated dependencies [7c4328e]
  - @ai-sdk/anthropic@3.0.0-beta.37

## 4.0.0-beta.44

### Patch Changes

- Updated dependencies [21f378c]
  - @ai-sdk/anthropic@3.0.0-beta.36

## 4.0.0-beta.43

### Patch Changes

- Updated dependencies [80894b3]
  - @ai-sdk/anthropic@3.0.0-beta.35

## 4.0.0-beta.42

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20
  - @ai-sdk/anthropic@3.0.0-beta.34
  - @ai-sdk/google@3.0.0-beta.27

## 4.0.0-beta.41

### Patch Changes

- Updated dependencies [0e38a79]
  - @ai-sdk/anthropic@3.0.0-beta.33

## 4.0.0-beta.40

### Patch Changes

- Updated dependencies [f4db7b5]
  - @ai-sdk/anthropic@3.0.0-beta.32

## 4.0.0-beta.39

### Patch Changes

- Updated dependencies [ca07285]
  - @ai-sdk/anthropic@3.0.0-beta.31

## 4.0.0-beta.38

### Patch Changes

- Updated dependencies [9354297]
  - @ai-sdk/anthropic@3.0.0-beta.30

## 4.0.0-beta.37

### Patch Changes

- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/anthropic@3.0.0-beta.29
  - @ai-sdk/provider@3.0.0-beta.8
  - @ai-sdk/google@3.0.0-beta.26

## 4.0.0-beta.36

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@3.0.0-beta.28
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/google@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 4.0.0-beta.35

### Patch Changes

- Updated dependencies [4c5a6be]
  - @ai-sdk/anthropic@3.0.0-beta.27

## 4.0.0-beta.34

### Patch Changes

- Updated dependencies [f33a018]
  - @ai-sdk/anthropic@3.0.0-beta.26

## 4.0.0-beta.33

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17
  - @ai-sdk/anthropic@3.0.0-beta.25
  - @ai-sdk/google@3.0.0-beta.24

## 4.0.0-beta.32

### Patch Changes

- Updated dependencies [d08308b]
  - @ai-sdk/anthropic@3.0.0-beta.24

## 4.0.0-beta.31

### Patch Changes

- Updated dependencies [6f845b4]
  - @ai-sdk/anthropic@3.0.0-beta.23

## 4.0.0-beta.30

### Patch Changes

- f8c981f: Fix adding google search along with url context in vertex ai
- Updated dependencies [f8c981f]
  - @ai-sdk/google@3.0.0-beta.23

## 4.0.0-beta.29

### Patch Changes

- Updated dependencies [09ba2dd]
  - @ai-sdk/google@3.0.0-beta.22

## 4.0.0-beta.28

### Patch Changes

- Updated dependencies [ed537e1]
  - @ai-sdk/anthropic@3.0.0-beta.22

## 4.0.0-beta.27

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16
  - @ai-sdk/anthropic@3.0.0-beta.21
  - @ai-sdk/google@3.0.0-beta.21

## 4.0.0-beta.26

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15
  - @ai-sdk/anthropic@3.0.0-beta.20
  - @ai-sdk/google@3.0.0-beta.20

## 4.0.0-beta.25

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14
  - @ai-sdk/anthropic@3.0.0-beta.19
  - @ai-sdk/google@3.0.0-beta.19

## 4.0.0-beta.24

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13
  - @ai-sdk/anthropic@3.0.0-beta.18
  - @ai-sdk/google@3.0.0-beta.18

## 4.0.0-beta.23

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12
  - @ai-sdk/anthropic@3.0.0-beta.17
  - @ai-sdk/google@3.0.0-beta.17

## 4.0.0-beta.22

### Patch Changes

- Updated dependencies [ee50cc5]
  - @ai-sdk/google@3.0.0-beta.16

## 4.0.0-beta.21

### Patch Changes

- Updated dependencies [9cff587]
  - @ai-sdk/anthropic@3.0.0-beta.16

## 4.0.0-beta.20

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11
  - @ai-sdk/anthropic@3.0.0-beta.15
  - @ai-sdk/google@3.0.0-beta.15

## 4.0.0-beta.19

### Patch Changes

- 82ceb49: Add claude sonnet 4.5 in google vertex anthropic provider

## 4.0.0-beta.18

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/anthropic@3.0.0-beta.14
  - @ai-sdk/google@3.0.0-beta.14
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 3.1.0-beta.17

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9
  - @ai-sdk/anthropic@2.1.0-beta.13
  - @ai-sdk/google@2.1.0-beta.13

## 3.1.0-beta.16

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8
  - @ai-sdk/anthropic@2.1.0-beta.12
  - @ai-sdk/google@2.1.0-beta.12

## 3.1.0-beta.15

### Patch Changes

- Updated dependencies [9a728c8]
  - @ai-sdk/google@2.1.0-beta.11

## 3.1.0-beta.14

### Patch Changes

- e8109d3: feat: tool execution approval
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/provider-utils@3.1.0-beta.7
  - @ai-sdk/anthropic@2.1.0-beta.11
  - @ai-sdk/google@2.1.0-beta.10

## 3.1.0-beta.13

### Patch Changes

- Updated dependencies [dedf206]
  - @ai-sdk/anthropic@2.1.0-beta.10

## 3.1.0-beta.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/anthropic@2.1.0-beta.9
  - @ai-sdk/provider@2.1.0-beta.4
  - @ai-sdk/google@2.1.0-beta.9

## 3.1.0-beta.11

### Patch Changes

- Updated dependencies [7728ac5]
  - @ai-sdk/google@2.1.0-beta.8

## 3.1.0-beta.10

### Patch Changes

- Updated dependencies [a5a8db4]
  - @ai-sdk/anthropic@2.1.0-beta.8

## 3.1.0-beta.9

### Patch Changes

- Updated dependencies [e1e2821]
  - @ai-sdk/anthropic@2.1.0-beta.7

## 3.1.0-beta.8

### Patch Changes

- 8dac895: feat: `LanguageModelV3`
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/anthropic@2.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.3
  - @ai-sdk/google@2.1.0-beta.7

## 3.1.0-beta.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.1.0-beta.5

## 3.1.0-beta.6

### Patch Changes

- e833473: chore (provider/google): Add preview modelIds for gemini 2.5 flash and lite
- Updated dependencies [e833473]
  - @ai-sdk/google@2.1.0-beta.6

## 3.1.0-beta.5

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4
  - @ai-sdk/anthropic@2.1.0-beta.4
  - @ai-sdk/google@2.1.0-beta.5

## 3.1.0-beta.4

### Patch Changes

- ed329cb: feat: `Provider-V3`
- 522f6b8: feat: `ImageModelV3`
- Updated dependencies
  - @ai-sdk/anthropic@2.1.0-beta.3
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/google@2.1.0-beta.4
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 3.1.0-beta.3

### Patch Changes

- 0c4822d: feat: `EmbeddingModelV3`
- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/google@2.1.0-beta.3
  - @ai-sdk/anthropic@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 3.1.0-beta.2

### Patch Changes

- Updated dependencies [7dea60e]
  - @ai-sdk/google@2.1.0-beta.2

## 3.1.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1
  - @ai-sdk/anthropic@2.1.0-beta.1
  - @ai-sdk/google@2.1.0-beta.1

## 3.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/anthropic@2.1.0-beta.0
  - @ai-sdk/google@2.1.0-beta.0
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 3.0.27

### Patch Changes

- Updated dependencies [da92132]
  - @ai-sdk/anthropic@2.0.17

## 3.0.26

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9
  - @ai-sdk/anthropic@2.0.16
  - @ai-sdk/google@2.0.14

## 3.0.25

### Patch Changes

- Updated dependencies [c8aab0a]
  - @ai-sdk/anthropic@2.0.15

## 3.0.24

### Patch Changes

- Updated dependencies [2338c79]
  - @ai-sdk/anthropic@2.0.14

## 3.0.23

### Patch Changes

- 1887c53: feat(provider/google-vertex): add support for urlContext, googleSearch and codeExecution tools

## 3.0.22

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.13
  - @ai-sdk/google@2.0.13

## 3.0.21

### Patch Changes

- e2b7558: added the title parameter for embeddings through the google vertex provider

## 3.0.20

### Patch Changes

- 921186b: chore (provider/vertex): update GoogleVertexModelId

## 3.0.19

### Patch Changes

- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8
  - @ai-sdk/anthropic@2.0.12
  - @ai-sdk/google@2.0.12

## 3.0.18

### Patch Changes

- Updated dependencies [c7fee29]
  - @ai-sdk/anthropic@2.0.11

## 3.0.17

### Patch Changes

- Updated dependencies [c152ef7]
  - @ai-sdk/anthropic@2.0.10

## 3.0.16

### Patch Changes

- Updated dependencies [cdc6b7a]
  - @ai-sdk/anthropic@2.0.9

## 3.0.15

### Patch Changes

- Updated dependencies [a14fc2b]
  - @ai-sdk/google@2.0.11

## 3.0.14

### Patch Changes

- a8a73c5: Update Claude model IDs in Google Vertex Anthropic provider and documentation link
- Updated dependencies [886e7cd]
  - @ai-sdk/provider-utils@3.0.7
  - @ai-sdk/anthropic@2.0.8
  - @ai-sdk/google@2.0.10

## 3.0.13

### Patch Changes

- Updated dependencies [1b5a3d3]
  - @ai-sdk/provider-utils@3.0.6
  - @ai-sdk/anthropic@2.0.7
  - @ai-sdk/google@2.0.9

## 3.0.12

### Patch Changes

- d09caa5: The taskType parameter now properly maps to snake case in the final payload.

## 3.0.11

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5
  - @ai-sdk/anthropic@2.0.6
  - @ai-sdk/google@2.0.8

## 3.0.10

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4
  - @ai-sdk/anthropic@2.0.5
  - @ai-sdk/google@2.0.7

## 3.0.9

### Patch Changes

- Updated dependencies [ae859ce]
  - @ai-sdk/anthropic@2.0.4

## 3.0.8

### Patch Changes

- 9010126: add autoTruncate support for google vertex
- c0a9d12: fix(provider/vertex): pass taskType for each content value. taskType needs to be passed in instances and not parameters for google-vertex

## 3.0.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3
  - @ai-sdk/anthropic@2.0.3
  - @ai-sdk/google@2.0.6

## 3.0.6

### Patch Changes

- Updated dependencies [38ac190]
  - @ai-sdk/provider-utils@3.0.2
  - @ai-sdk/anthropic@2.0.2
  - @ai-sdk/google@2.0.5

## 3.0.5

### Patch Changes

- Updated dependencies [961dda1]
  - @ai-sdk/google@2.0.4

## 3.0.4

### Patch Changes

- Updated dependencies [9fb0252]
  - @ai-sdk/google@2.0.3

## 3.0.3

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1
  - @ai-sdk/anthropic@2.0.1
  - @ai-sdk/google@2.0.2

## 3.0.2

### Patch Changes

- b9cd900: feat(providers/google-vertex) Add TaskType support for Text Embedding Model
- Updated dependencies [f5464aa]
  - @ai-sdk/google@2.0.1

## 3.0.1

### Patch Changes

- 11e3ba4: Make revisedPrompt nullish in schema

## 3.0.0

### Major Changes

- d5f588f: AI SDK 5
- 516be5b: ### Move Image Model Settings into generate options

  Image Models no longer have settings. Instead, `maxImagesPerCall` can be passed directly to `generateImage()`. All other image settings can be passed to `providerOptions[provider]`.

  Before

  ```js
  await generateImage({
    model: luma.image("photon-flash-1", {
      maxImagesPerCall: 5,
      pollIntervalMillis: 500,
    }),
    prompt,
    n: 10,
  });
  ```

  After

  ```js
  await generateImage({
    model: luma.image("photon-flash-1"),
    prompt,
    n: 10,
    maxImagesPerCall: 5,
    providerOptions: {
      luma: { pollIntervalMillis: 5 },
    },
  });
  ```

  Pull Request: https://github.com/vercel/ai/pull/6180

### Minor Changes

- 6ca44f2: Fixed global region for vertex provider

### Patch Changes

- 8e171f5: feat (provider/google-vertex): add imagen-3.0-generate-002
- cea5997: chore(providers/google-vertex): update embedding model to use providerOptions
- 9ccce3a: feat (google-vertex): Set `.providerMetaData` for image model responses
- e2aceaf: feat: add raw chunk support
- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- 5c9eec4: chore(providers/anthropic): switch to providerOptions
- 66962ed: fix(packages): export node10 compatible types
- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- 7378473: chore(providers/google): switch to providerOptions
- 779d916: feat: add provider option schemas for vertex imagegen and google genai
- 91715e5: fix (provider/google-vertex): fix anthropic support for image urls in messages
- d1a034f: feature: using Zod 4 for internal stuff
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- 205077b: fix: improve Zod compatibility
- bb13f18: Add reasoning token output support for gemini models via Vertex AI Provider
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0
  - @ai-sdk/google@2.0.0
  - @ai-sdk/anthropic@2.0.0

## 3.0.0-beta.21

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10
  - @ai-sdk/anthropic@2.0.0-beta.13
  - @ai-sdk/google@2.0.0-beta.19

## 3.0.0-beta.20

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@2.0.0-beta.18
  - @ai-sdk/anthropic@2.0.0-beta.12
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 3.0.0-beta.19

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-beta.11
  - @ai-sdk/google@2.0.0-beta.17
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 3.0.0-beta.18

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.7
  - @ai-sdk/anthropic@2.0.0-beta.10
  - @ai-sdk/google@2.0.0-beta.16

## 3.0.0-beta.17

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-beta.9
  - @ai-sdk/provider-utils@3.0.0-beta.6
  - @ai-sdk/google@2.0.0-beta.15

## 3.0.0-beta.16

### Patch Changes

- Updated dependencies [75f03b1]
  - @ai-sdk/google@2.0.0-beta.14

## 3.0.0-beta.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5
  - @ai-sdk/anthropic@2.0.0-beta.8
  - @ai-sdk/google@2.0.0-beta.13

## 3.0.0-beta.14

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies [205077b]
  - @ai-sdk/provider-utils@3.0.0-beta.4
  - @ai-sdk/anthropic@2.0.0-beta.7
  - @ai-sdk/google@2.0.0-beta.12

## 3.0.0-beta.13

### Patch Changes

- Updated dependencies [6a16dcf]
  - @ai-sdk/google@2.0.0-beta.11

## 3.0.0-beta.12

### Minor Changes

- 6ca44f2: Fixed global region for vertex provider

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.3
  - @ai-sdk/google@2.0.0-beta.10
  - @ai-sdk/anthropic@2.0.0-beta.6

## 3.0.0-beta.11

### Patch Changes

- Updated dependencies [8af9e03]
  - @ai-sdk/google@2.0.0-beta.9

## 3.0.0-beta.10

### Patch Changes

- Updated dependencies [b9ddcdd]
  - @ai-sdk/anthropic@2.0.0-beta.5

## 3.0.0-beta.9

### Patch Changes

- Updated dependencies [2e06f14]
  - @ai-sdk/google@2.0.0-beta.8

## 3.0.0-beta.8

### Patch Changes

- Updated dependencies [19a4336]
  - @ai-sdk/google@2.0.0-beta.7

## 3.0.0-beta.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-beta.4

## 3.0.0-beta.6

### Patch Changes

- Updated dependencies [878bf45]
  - @ai-sdk/google@2.0.0-beta.6

## 3.0.0-beta.5

### Patch Changes

- Updated dependencies [42fcd32]
  - @ai-sdk/google@2.0.0-beta.5

## 3.0.0-beta.4

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@2.0.0-beta.4

## 3.0.0-beta.3

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2
  - @ai-sdk/anthropic@2.0.0-beta.3
  - @ai-sdk/google@2.0.0-beta.3

## 3.0.0-beta.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@2.0.0-beta.2
  - @ai-sdk/anthropic@2.0.0-beta.2

## 3.0.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1
  - @ai-sdk/anthropic@2.0.0-beta.1
  - @ai-sdk/google@2.0.0-beta.1

## 3.0.0-alpha.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15
  - @ai-sdk/anthropic@2.0.0-alpha.15
  - @ai-sdk/google@2.0.0-alpha.15

## 3.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/anthropic@2.0.0-alpha.14
  - @ai-sdk/google@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 3.0.0-alpha.13

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-alpha.13
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/google@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 3.0.0-alpha.12

### Patch Changes

- e2aceaf: feat: add raw chunk support
- Updated dependencies [e2aceaf]
  - @ai-sdk/anthropic@2.0.0-alpha.12
  - @ai-sdk/google@2.0.0-alpha.12
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 3.0.0-alpha.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-alpha.11
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/google@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 3.0.0-alpha.10

### Patch Changes

- bb13f18: Add reasoning token output support for gemini models via Vertex AI Provider
- Updated dependencies
  - @ai-sdk/google@2.0.0-alpha.10
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/anthropic@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 3.0.0-alpha.9

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-alpha.9
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/google@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 3.0.0-alpha.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-alpha.8
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/google@2.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8

## 3.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/anthropic@2.0.0-alpha.7
  - @ai-sdk/google@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 3.0.0-alpha.6

### Patch Changes

- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/anthropic@2.0.0-alpha.6
  - @ai-sdk/google@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 3.0.0-alpha.4

### Patch Changes

- 9ccce3a: feat (google-vertex): Set `.providerMetaData` for image model responses
- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.4
  - @ai-sdk/anthropic@2.0.0-alpha.4
  - @ai-sdk/google@2.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 3.0.0-alpha.3

### Patch Changes

- Updated dependencies [6b98118]
  - @ai-sdk/provider@2.0.0-alpha.3
  - @ai-sdk/anthropic@2.0.0-alpha.3
  - @ai-sdk/google@2.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 3.0.0-alpha.2

### Patch Changes

- Updated dependencies [26535e0]
  - @ai-sdk/provider@2.0.0-alpha.2
  - @ai-sdk/anthropic@2.0.0-alpha.2
  - @ai-sdk/google@2.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 3.0.0-alpha.1

### Patch Changes

- Updated dependencies [3f2f00c]
  - @ai-sdk/provider@2.0.0-alpha.1
  - @ai-sdk/anthropic@2.0.0-alpha.1
  - @ai-sdk/google@2.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 3.0.0-canary.20

### Patch Changes

- Updated dependencies [faf8446]
  - @ai-sdk/provider-utils@3.0.0-canary.19
  - @ai-sdk/anthropic@2.0.0-canary.19
  - @ai-sdk/google@2.0.0-canary.20

## 3.0.0-canary.19

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18
  - @ai-sdk/anthropic@2.0.0-canary.18
  - @ai-sdk/google@2.0.0-canary.19

## 3.0.0-canary.18

### Major Changes

- 516be5b: ### Move Image Model Settings into generate options

  Image Models no longer have settings. Instead, `maxImagesPerCall` can be passed directly to `generateImage()`. All other image settings can be passed to `providerOptions[provider]`.

  Before

  ```js
  await generateImage({
    model: luma.image("photon-flash-1", {
      maxImagesPerCall: 5,
      pollIntervalMillis: 500,
    }),
    prompt,
    n: 10,
  });
  ```

  After

  ```js
  await generateImage({
    model: luma.image("photon-flash-1"),
    prompt,
    n: 10,
    maxImagesPerCall: 5,
    providerOptions: {
      luma: { pollIntervalMillis: 5 },
    },
  });
  ```

  Pull Request: https://github.com/vercel/ai/pull/6180

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@2.0.0-canary.18
  - @ai-sdk/provider-utils@3.0.0-canary.17
  - @ai-sdk/anthropic@2.0.0-canary.17

## 3.0.0-canary.17

### Patch Changes

- Updated dependencies [87b828f]
  - @ai-sdk/provider-utils@3.0.0-canary.16
  - @ai-sdk/anthropic@2.0.0-canary.16
  - @ai-sdk/google@2.0.0-canary.17

## 3.0.0-canary.16

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14
  - @ai-sdk/anthropic@2.0.0-canary.15
  - @ai-sdk/google@2.0.0-canary.16

## 3.0.0-canary.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13
  - @ai-sdk/anthropic@2.0.0-canary.14
  - @ai-sdk/google@2.0.0-canary.15

## 3.0.0-canary.14

### Patch Changes

- 8e171f5: feat (provider/google-vertex): add imagen-3.0-generate-002
- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- Updated dependencies
  - @ai-sdk/google@2.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13
  - @ai-sdk/anthropic@2.0.0-canary.13

## 3.0.0-canary.13

### Patch Changes

- 5c9eec4: chore(providers/anthropic): switch to providerOptions
- 7378473: chore(providers/google): switch to providerOptions
- Updated dependencies
  - @ai-sdk/anthropic@2.0.0-canary.12
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/google@2.0.0-canary.13
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 3.0.0-canary.12

### Patch Changes

- 66962ed: fix(packages): export node10 compatible types
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- Updated dependencies
  - @ai-sdk/google@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.11
  - @ai-sdk/anthropic@2.0.0-canary.11
  - @ai-sdk/provider@2.0.0-canary.10

## 3.0.0-canary.11

### Patch Changes

- Updated dependencies [e86be6f]
  - @ai-sdk/provider@2.0.0-canary.9
  - @ai-sdk/anthropic@2.0.0-canary.10
  - @ai-sdk/google@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.10

## 3.0.0-canary.10

### Patch Changes

- cea5997: chore(providers/google-vertex): update embedding model to use providerOptions
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/google@2.0.0-canary.10
  - @ai-sdk/anthropic@2.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 3.0.0-canary.9

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7
  - @ai-sdk/anthropic@2.0.0-canary.8
  - @ai-sdk/google@2.0.0-canary.9

## 3.0.0-canary.8

### Patch Changes

- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.6
  - @ai-sdk/google@2.0.0-canary.8
  - @ai-sdk/anthropic@2.0.0-canary.7
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 3.0.0-canary.7

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.5
  - @ai-sdk/anthropic@2.0.0-canary.6
  - @ai-sdk/google@2.0.0-canary.7
  - @ai-sdk/provider-utils@3.0.0-canary.6

## 3.0.0-canary.6

### Patch Changes

- Updated dependencies [6f6bb89]
  - @ai-sdk/provider@2.0.0-canary.4
  - @ai-sdk/anthropic@2.0.0-canary.5
  - @ai-sdk/google@2.0.0-canary.6
  - @ai-sdk/provider-utils@3.0.0-canary.5

## 3.0.0-canary.5

### Patch Changes

- Updated dependencies [d1a1aa1]
  - @ai-sdk/provider@2.0.0-canary.3
  - @ai-sdk/anthropic@2.0.0-canary.4
  - @ai-sdk/google@2.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.4

## 3.0.0-canary.4

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2
  - @ai-sdk/anthropic@2.0.0-canary.3
  - @ai-sdk/google@2.0.0-canary.4

## 3.0.0-canary.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.1
  - @ai-sdk/anthropic@2.0.0-canary.2
  - @ai-sdk/google@2.0.0-canary.3
  - @ai-sdk/provider-utils@3.0.0-canary.2

## 3.0.0-canary.2

### Patch Changes

- Updated dependencies [5cf30ea]
  - @ai-sdk/google@2.0.0-canary.2

## 3.0.0-canary.1

### Patch Changes

- 779d916: feat: add provider option schemas for vertex imagegen and google genai
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.1
  - @ai-sdk/google@2.0.0-canary.1
  - @ai-sdk/anthropic@2.0.0-canary.1

## 3.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- 91715e5: fix (provider/google-vertex): fix anthropic support for image urls in messages
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.0
  - @ai-sdk/anthropic@2.0.0-canary.0
  - @ai-sdk/google@2.0.0-canary.0
  - @ai-sdk/provider@2.0.0-canary.0

## 2.2.7

### Patch Changes

- Updated dependencies [28be004]
  - @ai-sdk/provider-utils@2.2.3
  - @ai-sdk/anthropic@1.2.4
  - @ai-sdk/google@1.2.5

## 2.2.6

### Patch Changes

- Updated dependencies [b01120e]
  - @ai-sdk/provider-utils@2.2.2
  - @ai-sdk/anthropic@1.2.3
  - @ai-sdk/google@1.2.4

## 2.2.5

### Patch Changes

- 9507f7e: fix (provider/google-vertex): pass through auth options for vertex provider

## 2.2.4

### Patch Changes

- Updated dependencies [aeaa92b]
  - @ai-sdk/anthropic@1.2.2

## 2.2.3

### Patch Changes

- Updated dependencies [871df87]
  - @ai-sdk/google@1.2.3

## 2.2.2

### Patch Changes

- Updated dependencies [f10f0fa]
  - @ai-sdk/provider-utils@2.2.1
  - @ai-sdk/anthropic@1.2.1
  - @ai-sdk/google@1.2.2

## 2.2.1

### Patch Changes

- Updated dependencies [994a13b]
  - @ai-sdk/google@1.2.1

## 2.2.0

### Minor Changes

- 5bc638d: AI SDK 4.2

### Patch Changes

- Updated dependencies [5bc638d]
  - @ai-sdk/anthropic@1.2.0
  - @ai-sdk/google@1.2.0
  - @ai-sdk/provider@1.1.0
  - @ai-sdk/provider-utils@2.2.0

## 2.1.31

### Patch Changes

- Updated dependencies [d0c4659]
  - @ai-sdk/provider-utils@2.1.15
  - @ai-sdk/google@1.1.27
  - @ai-sdk/anthropic@1.1.19

## 2.1.30

### Patch Changes

- Updated dependencies [0bd5bc6]
  - @ai-sdk/provider@1.0.12
  - @ai-sdk/google@1.1.26
  - @ai-sdk/anthropic@1.1.18
  - @ai-sdk/provider-utils@2.1.14

## 2.1.29

### Patch Changes

- Updated dependencies [2e1101a]
  - @ai-sdk/provider@1.0.11
  - @ai-sdk/anthropic@1.1.17
  - @ai-sdk/google@1.1.25
  - @ai-sdk/provider-utils@2.1.13

## 2.1.28

### Patch Changes

- Updated dependencies [5261762]
  - @ai-sdk/google@1.1.24

## 2.1.27

### Patch Changes

- Updated dependencies [413f5a7]
  - @ai-sdk/google@1.1.23

## 2.1.26

### Patch Changes

- Updated dependencies [62f46fd]
  - @ai-sdk/google@1.1.22

## 2.1.25

### Patch Changes

- Updated dependencies [1531959]
  - @ai-sdk/provider-utils@2.1.12
  - @ai-sdk/anthropic@1.1.16
  - @ai-sdk/google@1.1.21

## 2.1.24

### Patch Changes

- Updated dependencies [e1d3d42]
  - @ai-sdk/anthropic@1.1.15
  - @ai-sdk/provider@1.0.10
  - @ai-sdk/google@1.1.20
  - @ai-sdk/provider-utils@2.1.11

## 2.1.23

### Patch Changes

- Updated dependencies
  - @ai-sdk/google@1.1.19
  - @ai-sdk/anthropic@1.1.14

## 2.1.22

### Patch Changes

- Updated dependencies [5c8f512]
  - @ai-sdk/google@1.1.18

## 2.1.21

### Patch Changes

- Updated dependencies [3004b14]
  - @ai-sdk/anthropic@1.1.13

## 2.1.20

### Patch Changes

- Updated dependencies [b3e5a15]
  - @ai-sdk/anthropic@1.1.12

## 2.1.19

### Patch Changes

- Updated dependencies
  - @ai-sdk/anthropic@1.1.11

## 2.1.18

### Patch Changes

- Updated dependencies [ddf9740]
  - @ai-sdk/anthropic@1.1.10
  - @ai-sdk/provider@1.0.9
  - @ai-sdk/google@1.1.17
  - @ai-sdk/provider-utils@2.1.10

## 2.1.17

### Patch Changes

- Updated dependencies [1b2e2a0]
  - @ai-sdk/google@1.1.16

## 2.1.16

### Patch Changes

- Updated dependencies [2761f06]
  - @ai-sdk/provider@1.0.8
  - @ai-sdk/anthropic@1.1.9
  - @ai-sdk/google@1.1.15
  - @ai-sdk/provider-utils@2.1.9

## 2.1.15

### Patch Changes

- Updated dependencies [08a3641]
  - @ai-sdk/google@1.1.14

## 2.1.14

### Patch Changes

- Updated dependencies [2e898b4]
  - @ai-sdk/provider-utils@2.1.8
  - @ai-sdk/anthropic@1.1.8
  - @ai-sdk/google@1.1.13

## 2.1.13

### Patch Changes

- Updated dependencies [3ff4ef8]
  - @ai-sdk/provider-utils@2.1.7
  - @ai-sdk/anthropic@1.1.7
  - @ai-sdk/google@1.1.12

## 2.1.12

### Patch Changes

- Updated dependencies [6eb7fc4]
  - @ai-sdk/google@1.1.11

## 2.1.11

### Patch Changes

- 4da908a: feat (provider/google-vertex): add new gemini models

## 2.1.10

### Patch Changes

- Updated dependencies [e5567f7]
  - @ai-sdk/google@1.1.10

## 2.1.9

### Patch Changes

- Updated dependencies [b2573de]
  - @ai-sdk/google@1.1.9

## 2.1.8

### Patch Changes

- d89c3b9: feat (provider): add image model support to provider specification
- Updated dependencies [d89c3b9]
  - @ai-sdk/provider@1.0.7
  - @ai-sdk/anthropic@1.1.6
  - @ai-sdk/google@1.1.8
  - @ai-sdk/provider-utils@2.1.6

## 2.1.7

### Patch Changes

- d399f25: feat (provider/google-vertex): support public file urls in messages
- Updated dependencies [d399f25]
  - @ai-sdk/google@1.1.7

## 2.1.6

### Patch Changes

- Updated dependencies [e012cd8]
  - @ai-sdk/google@1.1.6

## 2.1.5

### Patch Changes

- Updated dependencies [3a602ca]
  - @ai-sdk/provider-utils@2.1.5
  - @ai-sdk/anthropic@1.1.5
  - @ai-sdk/google@1.1.5

## 2.1.4

### Patch Changes

- Updated dependencies [066206e]
  - @ai-sdk/provider-utils@2.1.4
  - @ai-sdk/anthropic@1.1.4
  - @ai-sdk/google@1.1.4

## 2.1.3

### Patch Changes

- Updated dependencies [39e5c1f]
  - @ai-sdk/provider-utils@2.1.3
  - @ai-sdk/anthropic@1.1.3
  - @ai-sdk/google@1.1.3

## 2.1.2

### Patch Changes

- 3a58a2e: feat (ai/core): throw NoImageGeneratedError from generateImage when no predictions are returned.
- Updated dependencies
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/provider@1.0.6
  - @ai-sdk/anthropic@1.1.2
  - @ai-sdk/google@1.1.2

## 2.1.1

### Patch Changes

- b284e2c: feat (provider/google-vertex): support prompt caching for Anthropic Claude models
- Updated dependencies
  - @ai-sdk/provider-utils@2.1.1
  - @ai-sdk/anthropic@1.1.1
  - @ai-sdk/provider@1.0.5
  - @ai-sdk/google@1.1.1

## 2.1.0

### Minor Changes

- 62ba5ad: release: AI SDK 4.1

### Patch Changes

- Updated dependencies [62ba5ad]
  - @ai-sdk/anthropic@1.1.0
  - @ai-sdk/google@1.1.0
  - @ai-sdk/provider-utils@2.1.0

## 2.0.19

### Patch Changes

- Updated dependencies [00114c5]
  - @ai-sdk/provider-utils@2.0.8
  - @ai-sdk/anthropic@1.0.9
  - @ai-sdk/google@1.0.17

## 2.0.18

### Patch Changes

- 218d001: feat (provider): Add maxImagesPerCall setting to all image providers.

## 2.0.17

### Patch Changes

- Updated dependencies [4eb9b41]
  - @ai-sdk/google@1.0.16

## 2.0.16

### Patch Changes

- Updated dependencies [7611964]
  - @ai-sdk/google@1.0.15

## 2.0.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.7
  - @ai-sdk/anthropic@1.0.8
  - @ai-sdk/google@1.0.14

## 2.0.14

### Patch Changes

- 19a2ce7: feat (ai/core): add aspectRatio and seed options to generateImage
- 6337688: feat: change image generation errors to warnings
- Updated dependencies
  - @ai-sdk/provider@1.0.4
  - @ai-sdk/provider-utils@2.0.6
  - @ai-sdk/anthropic@1.0.7
  - @ai-sdk/google@1.0.13

## 2.0.13

### Patch Changes

- e6ed588: feat (provider/google-vertex): Allow arbitrary image model ids.
- 6612561: fix (provider/google-vertex): Use optional fetch in embed and streamline config.

## 2.0.12

### Patch Changes

- 5ed5e45: chore (config): Use ts-library.json tsconfig for no-UI libs.
- Updated dependencies [5ed5e45]
  - @ai-sdk/provider-utils@2.0.5
  - @ai-sdk/anthropic@1.0.6
  - @ai-sdk/provider@1.0.3
  - @ai-sdk/google@1.0.12

## 2.0.11

### Patch Changes

- 5feec50: feat (provider/google-vertex): Add imagen support.

## 2.0.10

### Patch Changes

- d32abbd: feat (provider/google-vertex): Add gemini 2 models.

## 2.0.9

### Patch Changes

- Updated dependencies [db31e74]
  - @ai-sdk/google@1.0.11

## 2.0.8

### Patch Changes

- e07439a: feat (provider/google): Include safety ratings response detail.
- 4017b0f: feat (provider/google-vertex): Enhance grounding metadata response detail.
- a9df182: feat (provider/google): Add support for search grounding.
- Updated dependencies
  - @ai-sdk/google@1.0.10

## 2.0.7

### Patch Changes

- Updated dependencies [c0b1c7e]
  - @ai-sdk/google@1.0.9

## 2.0.6

### Patch Changes

- b7372dc: feat (provider/google): Include optional response grounding metadata.
- 8224964: feat (provider/google-vertex): Add support for baseURL in API calls.
- Updated dependencies [b7372dc]
  - @ai-sdk/google@1.0.8

## 2.0.5

### Patch Changes

- Updated dependencies [09a9cab]
  - @ai-sdk/provider@1.0.2
  - @ai-sdk/anthropic@1.0.5
  - @ai-sdk/google@1.0.7
  - @ai-sdk/provider-utils@2.0.4

## 2.0.4

### Patch Changes

- 3cfcd0a: fix (provider/google-vertex): Remove unsupported cache control setting from Vertex Anthropic.

## 2.0.3

### Patch Changes

- Updated dependencies [9e54403]
  - @ai-sdk/google@1.0.6

## 2.0.2

### Patch Changes

- 5b0366e: fix (provider/vertex): fix internal reference

## 2.0.1

### Patch Changes

- bcd892e: feat (provider/google-vertex): Add support for Anthropic models.
- Updated dependencies [bcd892e]
  - @ai-sdk/anthropic@1.0.4

## 2.0.0

### Major Changes

- 0984f0b: feat (provider/google-vertex): Rewrite for Edge runtime support.

### Patch Changes

- 0984f0b: chore (providers/google-vertex): Remove unref'd base default provider.
- Updated dependencies
  - @ai-sdk/google@1.0.5
  - @ai-sdk/provider-utils@2.0.3

## 1.0.4

### Patch Changes

- 6373c60: fix (provider/google): send json schema into provider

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
- 8c5daa3: chore (provider/vertex): remove topK model setting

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

### Major Changes

- 8c5daa3: chore (provider/vertex): remove topK model setting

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

## 0.0.43

### Patch Changes

- 4360e2d: feat (provider/vertex): expose search grounding metadata
- e7823a3: feat (provider/vertex): add embedding support

## 0.0.42

### Patch Changes

- aa98cdb: chore: more flexible dependency versioning
- 1486128: feat: add supportsUrl to language model specification
- 1486128: feat (provider/google): support native file URLs without download
- 3b1b69a: feat: provider-defined tools
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.22
  - @ai-sdk/provider@0.0.26

## 0.0.41

### Patch Changes

- Updated dependencies [b9b0d7b]
  - @ai-sdk/provider@0.0.25
  - @ai-sdk/provider-utils@1.0.21

## 0.0.40

### Patch Changes

- 8efa1c5: chore (provider/vertex): update GoogleVertexModelId

## 0.0.39

### Patch Changes

- 465189a: feat (provider/vertex): add schema support
- 33ba542: feat (provider/vertex): support frequencyPenalty setting
- 20ffa73: feat (provider/vertex): tool choice support & object generation with tool mode

## 0.0.38

### Patch Changes

- d595d0d: feat (ai/core): file content parts
- Updated dependencies [d595d0d]
  - @ai-sdk/provider@0.0.24
  - @ai-sdk/provider-utils@1.0.20

## 0.0.37

### Patch Changes

- Updated dependencies [273f696]
  - @ai-sdk/provider-utils@1.0.19

## 0.0.36

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.18
  - @ai-sdk/provider@0.0.23

## 0.0.35

### Patch Changes

- 26515cb: feat (ai/provider): introduce ProviderV1 specification
- Updated dependencies [26515cb]
  - @ai-sdk/provider@0.0.22
  - @ai-sdk/provider-utils@1.0.17

## 0.0.34

### Patch Changes

- Updated dependencies [09f895f]
  - @ai-sdk/provider-utils@1.0.16

## 0.0.33

### Patch Changes

- Updated dependencies [d67fa9c]
  - @ai-sdk/provider-utils@1.0.15

## 0.0.32

### Patch Changes

- Updated dependencies [f2c025e]
  - @ai-sdk/provider@0.0.21
  - @ai-sdk/provider-utils@1.0.14

## 0.0.31

### Patch Changes

- 04af64f: fix (provider/google-vertex): fix broken tool calling

## 0.0.30

### Patch Changes

- Updated dependencies [6ac355e]
  - @ai-sdk/provider@0.0.20
  - @ai-sdk/provider-utils@1.0.13

## 0.0.29

### Patch Changes

- Updated dependencies [dd712ac]
  - @ai-sdk/provider-utils@1.0.12

## 0.0.28

### Patch Changes

- 89b18ca: fix (ai/provider): send finish reason 'unknown' by default
- Updated dependencies [dd4a0f5]
  - @ai-sdk/provider@0.0.19
  - @ai-sdk/provider-utils@1.0.11

## 0.0.27

### Patch Changes

- 48f618d: feat (provider/google): add search grounding support

## 0.0.26

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.10
  - @ai-sdk/provider@0.0.18

## 0.0.25

### Patch Changes

- 1e94ed8: feat (provider/google-vertex): support json mode object generation

## 0.0.24

### Patch Changes

- 39b827a: feat (provider/google-vertex): support json mode object generation

## 0.0.23

### Patch Changes

- Updated dependencies [029af4c]
  - @ai-sdk/provider@0.0.17
  - @ai-sdk/provider-utils@1.0.9

## 0.0.22

### Patch Changes

- Updated dependencies [d58517b]
  - @ai-sdk/provider@0.0.16
  - @ai-sdk/provider-utils@1.0.8

## 0.0.21

### Patch Changes

- Updated dependencies [96aed25]
  - @ai-sdk/provider@0.0.15
  - @ai-sdk/provider-utils@1.0.7

## 0.0.20

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.6

## 0.0.19

### Patch Changes

- a8d1c9e9: feat (ai/core): parallel image download
- Updated dependencies [a8d1c9e9]
  - @ai-sdk/provider-utils@1.0.5
  - @ai-sdk/provider@0.0.14

## 0.0.18

### Patch Changes

- Updated dependencies [4f88248f]
  - @ai-sdk/provider-utils@1.0.4

## 0.0.17

### Patch Changes

- 2b9da0f0: feat (core): support stopSequences setting.
- a5b58845: feat (core): support topK setting
- 4aa8deb3: feat (provider): support responseFormat setting in provider api
- 13b27ec6: chore (ai/core): remove grammar mode
- Updated dependencies
  - @ai-sdk/provider@0.0.13
  - @ai-sdk/provider-utils@1.0.3

## 0.0.16

### Patch Changes

- 0eabc798: feat (provider/google-vertex): change vertexai library into peer dependency

## 0.0.15

### Patch Changes

- bb584330: feat (provider/google-vertex): use systemInstruction content parts

## 0.0.14

### Patch Changes

- Updated dependencies [b7290943]
  - @ai-sdk/provider@0.0.12
  - @ai-sdk/provider-utils@1.0.2

## 0.0.13

### Patch Changes

- Updated dependencies [d481729f]
  - @ai-sdk/provider-utils@1.0.1

## 0.0.12

### Patch Changes

- 5edc6110: feat (ai/core): add custom request header support
- Updated dependencies
  - @ai-sdk/provider@0.0.11
  - @ai-sdk/provider-utils@1.0.0

## 0.0.11

### Patch Changes

- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16

## 0.0.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@0.0.15

## 0.0.9

### Patch Changes

- 4728c37f: feat (core): add text embedding model support to provider registry
- Updated dependencies [7910ae84]
  - @ai-sdk/provider-utils@0.0.14

## 0.0.8

### Patch Changes

- Updated dependencies [102ca22f]
  - @ai-sdk/provider@0.0.10
  - @ai-sdk/provider-utils@0.0.13

## 0.0.7

### Patch Changes

- 09295e2e: feat (@ai-sdk/google-vertex): automatically download image URLs
- Updated dependencies
  - @ai-sdk/provider@0.0.9
  - @ai-sdk/provider-utils@0.0.12

## 0.0.6

### Patch Changes

- 3a7a4ab6: fix (provider/vertex): fix undefined parts handling

## 0.0.5

### Patch Changes

- 7cab5e9c: feat (provider/vertex): add safety setting option on models

## 0.0.4

### Patch Changes

- f727d197: fix (provider/vertex): correct assistant message conversion
- f727d197: feat (provider/vertex): add tool call support
- 94c60cd3: feat (provider/google): add googleAuthOptions provider configuration setting

## 0.0.3

### Patch Changes

- f39c0dd2: feat (provider): implement toolChoice support
- Updated dependencies [f39c0dd2]
  - @ai-sdk/provider@0.0.8
  - @ai-sdk/provider-utils@0.0.11

## 0.0.2

### Patch Changes

- 24683b72: fix (provider/google-vertex): zod is not a dependency
- Updated dependencies [8e780288]
  - @ai-sdk/provider@0.0.7
  - @ai-sdk/provider-utils@0.0.10

## 0.0.1

### Patch Changes

- 6a50ac4: feat (provider/google-vertex): add Google Vertex provider (text generation and streaming only)
- Updated dependencies
  - @ai-sdk/provider@0.0.6
  - @ai-sdk/provider-utils@0.0.9
