# @ai-sdk/google-vertex

## 3.0.198

### Patch Changes

- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49
  - @ai-sdk/anthropic@2.0.119
  - @ai-sdk/google@2.0.117
  - @ai-sdk/openai-compatible@1.0.66

## 3.0.197

### Patch Changes

- 8022bac: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens, and prevent failed schema enforcement from returning executable tool calls.
- Updated dependencies [8022bac]
  - @ai-sdk/anthropic@2.0.118

## 3.0.196

### Patch Changes

- 1787ea5: Add Gemini Helium with minimal through xhigh thinking levels and support automatic video processing in the Google APIs.
- Updated dependencies [1787ea5]
  - @ai-sdk/google@2.0.116

## 3.0.195

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48
  - @ai-sdk/anthropic@2.0.117
  - @ai-sdk/google@2.0.115
  - @ai-sdk/openai-compatible@1.0.65

## 3.0.194

### Patch Changes

- Updated dependencies [d4deb3b]
- Updated dependencies [e1b69ce]
  - @ai-sdk/provider-utils@3.0.47
  - @ai-sdk/google@2.0.114
  - @ai-sdk/anthropic@2.0.116
  - @ai-sdk/openai-compatible@1.0.64

## 3.0.193

### Patch Changes

- Updated dependencies [d34511f]
  - @ai-sdk/google@2.0.113

## 3.0.192

### Patch Changes

- Updated dependencies [9ba6eea]
  - @ai-sdk/google@2.0.112

## 3.0.191

### Patch Changes

- 71955f0: Add support for the `gemini-4-carbon` model with the same capabilities as `gemini-4-argon`.
- Updated dependencies [71955f0]
  - @ai-sdk/google@2.0.111

## 3.0.190

### Patch Changes

- Updated dependencies [c31e0a2]
  - @ai-sdk/provider-utils@3.0.46
  - @ai-sdk/anthropic@2.0.115
  - @ai-sdk/google@2.0.110
  - @ai-sdk/openai-compatible@1.0.63

## 3.0.189

### Patch Changes

- e0eb120: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2` and `us.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, no sampling parameters, no forced tool use, and native structured outputs by default

- Updated dependencies [e0eb120]
  - @ai-sdk/anthropic@2.0.114

## 3.0.188

### Patch Changes

- 5eaea4b: Omit Google provider-defined tools, including File Search and Vertex RAG Store, when `toolChoice` is `none` so disabled tools cannot retrieve data or execute server-side. Preserve function declarations needed by conversation history while disabling function calling.
- Updated dependencies [49c554d]
- Updated dependencies [db18e4f]
- Updated dependencies [16b4736]
- Updated dependencies [ce27f15]
- Updated dependencies [b753c03]
- Updated dependencies [5eaea4b]
  - @ai-sdk/provider-utils@3.0.45
  - @ai-sdk/openai-compatible@1.0.62
  - @ai-sdk/anthropic@2.0.113
  - @ai-sdk/google@2.0.109

## 3.0.187

### Patch Changes

- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
  - @ai-sdk/anthropic@2.0.112
  - @ai-sdk/google@2.0.108
  - @ai-sdk/openai-compatible@1.0.61
  - @ai-sdk/provider-utils@3.0.44

## 3.0.186

### Patch Changes

- Updated dependencies [a1a772f]
  - @ai-sdk/provider-utils@3.0.43
  - @ai-sdk/anthropic@2.0.111
  - @ai-sdk/google@2.0.107
  - @ai-sdk/openai-compatible@1.0.60

## 3.0.185

### Patch Changes

- Updated dependencies [0cc3740]
  - @ai-sdk/google@2.0.106

## 3.0.184

### Patch Changes

- fd9835a: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [d7b0ffa]
- Updated dependencies [a7c0108]
- Updated dependencies [36a19fd]
- Updated dependencies [9944649]
- Updated dependencies [58cb8c9]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42
  - @ai-sdk/anthropic@2.0.110
  - @ai-sdk/google@2.0.105
  - @ai-sdk/openai-compatible@1.0.59

## 3.0.183

### Patch Changes

- Updated dependencies [1275533]
  - @ai-sdk/google@2.0.104

## 3.0.182

### Patch Changes

- 7c28815: feat(google): add `gemini-4-argon` model id and long decode support: requests that reach the per-request cap (`CONTINUATION`) are continued automatically with usage summed across requests and the first request's prompt token count exposed as `providerMetadata.google.initialPromptTokenCount`, and the `continuationToken` provider option / provider metadata resume responses that used up their `maxOutputTokens` budget
- Updated dependencies [7c28815]
  - @ai-sdk/google@2.0.103

## 3.0.181

### Patch Changes

- 4a65dd5: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning

- 95c921d: feat(google): add the 'gemini-nano-banana-2.1' model ID
- Updated dependencies [4a65dd5]
- Updated dependencies [95c921d]
  - @ai-sdk/anthropic@2.0.109
  - @ai-sdk/google@2.0.102

## 3.0.180

### Patch Changes

- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/google@2.0.101
  - @ai-sdk/provider-utils@3.0.41
  - @ai-sdk/anthropic@2.0.108
  - @ai-sdk/openai-compatible@1.0.58

## 3.0.179

### Patch Changes

- 6dc04c5: feat(anthropic): add Claude Sonnet 5.5 support

  - add the `claude-sonnet-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-sonnet-5-5` and `us.anthropic.claude-sonnet-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-sonnet-5.5` to `@ai-sdk/gateway`
  - add the `between_tools` thinking type (`thinking: { type: 'between_tools' }`), the lowest thinking setting on `claude-sonnet-5-5`; `xhigh` and `max` effort are lowered to `high` with a warning because the API rejects them with `between_tools`
  - `claude-sonnet-5-5` rejects disabled thinking: `thinking: { type: 'disabled' }` is replaced with `between_tools` thinking (with a warning), and budget-based thinking is converted to adaptive thinking
  - `claude-sonnet-5-5` rejects forced tool use: `required` and named tool choices fall back to `auto`, and `structuredOutputMode: 'jsonTool'` falls back to native structured outputs, each with a warning

- Updated dependencies [6dc04c5]
- Updated dependencies [14810cb]
  - @ai-sdk/anthropic@2.0.107
  - @ai-sdk/provider-utils@3.0.40
  - @ai-sdk/openai-compatible@1.0.57
  - @ai-sdk/google@2.0.100

## 3.0.178

### Patch Changes

- Updated dependencies [214d440]
  - @ai-sdk/anthropic@2.0.106

## 3.0.177

### Patch Changes

- bf29419: chore: enable dead code lint rules
- Updated dependencies [bf29419]
  - @ai-sdk/anthropic@2.0.105
  - @ai-sdk/provider-utils@3.0.39
  - @ai-sdk/google@2.0.99
  - @ai-sdk/openai-compatible@1.0.56

## 3.0.176

### Patch Changes

- dc710c5: fix(amazon-bedrock): avoid forced structured-output tools for incompatible Claude models
- Updated dependencies [594787e]
- Updated dependencies [dc710c5]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/google@2.0.98
  - @ai-sdk/anthropic@2.0.104
  - @ai-sdk/openai-compatible@1.0.55
  - @ai-sdk/provider-utils@3.0.38

## 3.0.175

### Patch Changes

- Updated dependencies [79c34cc]
  - @ai-sdk/anthropic@2.0.103

## 3.0.174

### Patch Changes

- c2089a9: Retry unclassified empty image results, preserve completed-attempt diagnostics, add provider-independent result retryability classification, preserve it through the AI Gateway, and mark Google Vertex RAI-filtered results as terminal.
- Updated dependencies [fd889a3]
- Updated dependencies [c2089a9]
- Updated dependencies [ab3990f]
  - @ai-sdk/openai-compatible@1.0.54
  - @ai-sdk/provider@2.0.4
  - @ai-sdk/provider-utils@3.0.37
  - @ai-sdk/anthropic@2.0.102
  - @ai-sdk/google@2.0.97

## 3.0.173

### Patch Changes

- cfa33a0: feat(google): add gemini-3.8-flash model
- Updated dependencies [cfa33a0]
  - @ai-sdk/google@2.0.96

## 3.0.172

### Patch Changes

- Updated dependencies [78a29c2]
  - @ai-sdk/anthropic@2.0.101

## 3.0.171

### Patch Changes

- Updated dependencies [cd8f35c]
- Updated dependencies [26165ee]
  - @ai-sdk/anthropic@2.0.100
  - @ai-sdk/provider-utils@3.0.36
  - @ai-sdk/google@2.0.95
  - @ai-sdk/openai-compatible@1.0.53

## 3.0.170

### Patch Changes

- Updated dependencies [c43ba7d]
- Updated dependencies [78c7304]
- Updated dependencies [7a292cd]
  - @ai-sdk/google@2.0.94
  - @ai-sdk/anthropic@2.0.99

## 3.0.169

### Patch Changes

- Updated dependencies [a3fe2a8]
  - @ai-sdk/google@2.0.93

## 3.0.168

### Patch Changes

- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35
  - @ai-sdk/anthropic@2.0.98
  - @ai-sdk/google@2.0.92
  - @ai-sdk/openai-compatible@1.0.52

## 3.0.167

### Patch Changes

- Updated dependencies [e264a35]
  - @ai-sdk/openai-compatible@1.0.51

## 3.0.166

### Patch Changes

- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
- Updated dependencies [b616db6]
  - @ai-sdk/provider-utils@3.0.34
  - @ai-sdk/google@2.0.91
  - @ai-sdk/anthropic@2.0.97
  - @ai-sdk/openai-compatible@1.0.50

## 3.0.165

### Patch Changes

- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33
  - @ai-sdk/anthropic@2.0.96
  - @ai-sdk/google@2.0.90
  - @ai-sdk/openai-compatible@1.0.49

## 3.0.164

### Patch Changes

- Updated dependencies [1284605]
  - @ai-sdk/google@2.0.89

## 3.0.163

### Patch Changes

- df0cbe9: feat(google): add `gemini-3.7-flash` model
- Updated dependencies [df0cbe9]
  - @ai-sdk/google@2.0.88

## 3.0.162

### Patch Changes

- Updated dependencies [1f51a4b]
- Updated dependencies [0e51b7b]
  - @ai-sdk/google@2.0.87
  - @ai-sdk/provider-utils@3.0.32
  - @ai-sdk/anthropic@2.0.95
  - @ai-sdk/openai-compatible@1.0.48

## 3.0.161

### Patch Changes

- Updated dependencies [e7afc18]
  - @ai-sdk/anthropic@2.0.94

## 3.0.160

### Patch Changes

- Updated dependencies [950eec8]
  - @ai-sdk/anthropic@2.0.93

## 3.0.159

### Patch Changes

- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31
  - @ai-sdk/anthropic@2.0.92
  - @ai-sdk/google@2.0.86
  - @ai-sdk/openai-compatible@1.0.47

## 3.0.158

### Patch Changes

- Updated dependencies [0ab9755]
- Updated dependencies [0ab9755]
- Updated dependencies [0ab9755]
  - @ai-sdk/anthropic@2.0.91

## 3.0.157

### Patch Changes

- 5e9957e: feat(provider/google): default unknown Gemini model IDs to the newest supported capabilities
- Updated dependencies [5e9957e]
- Updated dependencies [db28434]
  - @ai-sdk/google@2.0.85
  - @ai-sdk/anthropic@2.0.90

## 3.0.156

### Patch Changes

- Updated dependencies [1b0e540]
- Updated dependencies [5bb3ae4]
  - @ai-sdk/anthropic@2.0.89

## 3.0.155

### Patch Changes

- b05bffb: feat(google): add `gemini-3.6-flash` and `gemini-3.5-flash-lite` models
- Updated dependencies [b05bffb]
  - @ai-sdk/google@2.0.84

## 3.0.154

### Patch Changes

- Updated dependencies [30c69e6]
  - @ai-sdk/anthropic@2.0.88

## 3.0.153

### Patch Changes

- Updated dependencies [e5f1c62]
  - @ai-sdk/google@2.0.83

## 3.0.152

### Patch Changes

- Updated dependencies [2fd6076]
- Updated dependencies [5082ee8]
  - @ai-sdk/provider-utils@3.0.30
  - @ai-sdk/anthropic@2.0.87
  - @ai-sdk/google@2.0.82
  - @ai-sdk/openai-compatible@1.0.46

## 3.0.151

### Patch Changes

- Updated dependencies [21eef03]
  - @ai-sdk/openai-compatible@1.0.45

## 3.0.150

### Patch Changes

- Updated dependencies [c6552b9]
  - @ai-sdk/google@2.0.81

## 3.0.149

### Patch Changes

- Updated dependencies [514775f]
  - @ai-sdk/openai-compatible@1.0.44

## 3.0.148

### Patch Changes

- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29
  - @ai-sdk/anthropic@2.0.86
  - @ai-sdk/google@2.0.80
  - @ai-sdk/openai-compatible@1.0.43

## 3.0.147

### Patch Changes

- Updated dependencies [af229e7]
  - @ai-sdk/google@2.0.79

## 3.0.146

### Patch Changes

- Updated dependencies [8260f89]
  - @ai-sdk/google@2.0.78

## 3.0.145

### Patch Changes

- f236836: feat (provider/anthropic): add `claude-sonnet-5` model id
- Updated dependencies [f236836]
  - @ai-sdk/anthropic@2.0.85

## 3.0.144

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28
  - @ai-sdk/anthropic@2.0.84
  - @ai-sdk/google@2.0.77
  - @ai-sdk/openai-compatible@1.0.42

## 3.0.143

### Patch Changes

- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27
  - @ai-sdk/anthropic@2.0.83
  - @ai-sdk/google@2.0.76
  - @ai-sdk/openai-compatible@1.0.41

## 3.0.142

### Patch Changes

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26
  - @ai-sdk/google@2.0.75
  - @ai-sdk/anthropic@2.0.82
  - @ai-sdk/openai-compatible@1.0.40

## 3.0.141

### Patch Changes

- 518f0c3: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- Updated dependencies [518f0c3]
  - @ai-sdk/anthropic@2.0.81

## 3.0.140

### Patch Changes

- 0e2aaaa: feat(provider/anthropic): add support for `claude-opus-4-8`
- Updated dependencies [0e2aaaa]
  - @ai-sdk/anthropic@2.0.80

## 3.0.139

### Patch Changes

- 00a1e93: feat(provider/google): add `gemini-3.5-flash`
- Updated dependencies [00a1e93]
  - @ai-sdk/google@2.0.74

## 3.0.138

### Patch Changes

- Updated dependencies [f081ba8]
  - @ai-sdk/google@2.0.73

## 3.0.137

### Patch Changes

- 5ee88f6: fix(google-vertex): include CJS output for xai sub-module build

## 3.0.136

### Patch Changes

- cb61408: feat(vertex): add grok models to vertex provider
- Updated dependencies [cb61408]
  - @ai-sdk/openai-compatible@1.0.39

## 3.0.135

### Patch Changes

- a8ff5b9: feat(provider/google-vertex): allow overriding Vertex Anthropic auth token generation

## 3.0.134

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [783fa6c]
- Updated dependencies [8ddc817]
  - @ai-sdk/openai-compatible@1.0.38
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/anthropic@2.0.79
  - @ai-sdk/provider@2.0.3
  - @ai-sdk/google@2.0.72

## 3.0.133

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- Updated dependencies [0a00b9b]
  - @ai-sdk/anthropic@2.0.78
  - @ai-sdk/google@2.0.71
  - @ai-sdk/openai-compatible@1.0.37
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 3.0.132

### Patch Changes

- 5543cd1: Add AI Gateway hint to provider READMEs
- Updated dependencies [5543cd1]
- Updated dependencies [6eeeb6f]
- Updated dependencies [e1ed246]
  - @ai-sdk/anthropic@2.0.77
  - @ai-sdk/google@2.0.70
  - @ai-sdk/openai-compatible@1.0.36

## 3.0.131

### Patch Changes

- Updated dependencies [2fe3997]
  - @ai-sdk/anthropic@2.0.76

## 3.0.130

### Patch Changes

- 4b40033: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- Updated dependencies [4b40033]
  - @ai-sdk/anthropic@2.0.75

## 3.0.129

### Patch Changes

- bfaafad: chore(provider/google): update available models
- Updated dependencies [bfaafad]
  - @ai-sdk/google@2.0.69

## 3.0.128

### Patch Changes

- Updated dependencies [4c10694]
  - @ai-sdk/google@2.0.68

## 3.0.127

### Patch Changes

- Updated dependencies [84bbfee]
  - @ai-sdk/google@2.0.67

## 3.0.126

### Patch Changes

- Updated dependencies [d634323]
  - @ai-sdk/google@2.0.66

## 3.0.125

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23
  - @ai-sdk/anthropic@2.0.74
  - @ai-sdk/google@2.0.65
  - @ai-sdk/openai-compatible@1.0.35

## 3.0.124

### Patch Changes

- Updated dependencies [42bc840]
  - @ai-sdk/anthropic@2.0.73

## 3.0.123

### Patch Changes

- Updated dependencies [98bd0e2]
  - @ai-sdk/anthropic@2.0.72

## 3.0.122

### Patch Changes

- b0a2029: feat (provider/google-vertex): add support for maas models

## 3.0.121

### Patch Changes

- Updated dependencies [fd3f1d3]
  - @ai-sdk/google@2.0.64

## 3.0.120

### Patch Changes

- Updated dependencies [b0a0821]
  - @ai-sdk/anthropic@2.0.71

## 3.0.119

### Patch Changes

- Updated dependencies [7655bcf]
  - @ai-sdk/google@2.0.63

## 3.0.118

### Patch Changes

- a608d48: feat(provider/google): add `gemini-embedding-2-preview` and fix multimodal embedding support with `embedMany`
- Updated dependencies [a608d48]
  - @ai-sdk/google@2.0.62

## 3.0.117

### Patch Changes

- Updated dependencies [3399b61]
  - @ai-sdk/google@2.0.61

## 3.0.116

### Patch Changes

- Updated dependencies [3f0102b]
  - @ai-sdk/google@2.0.60

## 3.0.115

### Patch Changes

- Updated dependencies [8cf6b86]
  - @ai-sdk/google@2.0.59

## 3.0.114

### Patch Changes

- Updated dependencies [a9a7f73]
  - @ai-sdk/anthropic@2.0.70

## 3.0.113

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22
  - @ai-sdk/anthropic@2.0.69
  - @ai-sdk/google@2.0.58

## 3.0.112

### Patch Changes

- Updated dependencies [4dda2a3]
  - @ai-sdk/google@2.0.57

## 3.0.111

### Patch Changes

- Updated dependencies [63bf188]
  - @ai-sdk/anthropic@2.0.68

## 3.0.110

### Patch Changes

- Updated dependencies [a1c0208]
  - @ai-sdk/google@2.0.56

## 3.0.109

### Patch Changes

- 3749ed6: feat(provider/google): add support for gemini-3.1-flash-image-preview
- Updated dependencies [3749ed6]
  - @ai-sdk/google@2.0.55

## 3.0.108

### Patch Changes

- Updated dependencies [e1b08a6]
  - @ai-sdk/anthropic@2.0.67

## 3.0.107

### Patch Changes

- Updated dependencies [b153525]
  - @ai-sdk/anthropic@2.0.66

## 3.0.106

### Patch Changes

- 5e921ed: feat(provider/google): add support for `gemini-3.1-pro-preview`
- Updated dependencies [5e921ed]
  - @ai-sdk/google@2.0.54

## 3.0.105

### Patch Changes

- fe42fd3: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model
- Updated dependencies [fe42fd3]
  - @ai-sdk/anthropic@2.0.65

## 3.0.104

### Patch Changes

- Updated dependencies [9d5c1b1]
  - @ai-sdk/anthropic@2.0.64

## 3.0.103

### Patch Changes

- Updated dependencies [e551c84]
  - @ai-sdk/anthropic@2.0.63

## 3.0.102

### Patch Changes

- Updated dependencies [20565b8]
  - @ai-sdk/provider-utils@3.0.21
  - @ai-sdk/anthropic@2.0.62
  - @ai-sdk/google@2.0.53

## 3.0.101

### Patch Changes

- Updated dependencies [af58c05]
  - @ai-sdk/anthropic@2.0.61

## 3.0.100

### Patch Changes

- Updated dependencies [368f270]
  - @ai-sdk/anthropic@2.0.60

## 3.0.99

### Patch Changes

- Updated dependencies [ca1f53a]
  - @ai-sdk/anthropic@2.0.59

## 3.0.98

### Patch Changes

- Updated dependencies [8479fe8]
- Updated dependencies [008ce2f]
  - @ai-sdk/anthropic@2.0.58

## 3.0.97

### Patch Changes

- 526fe8d: fix: trigger new release for `@ai-v5` dist-tag
- Updated dependencies [526fe8d]
  - @ai-sdk/anthropic@2.0.57
  - @ai-sdk/google@2.0.52
  - @ai-sdk/provider@2.0.1
  - @ai-sdk/provider-utils@3.0.20

## 3.0.96

### Patch Changes

- Updated dependencies [cbc2dba]
  - @ai-sdk/google@2.0.51

## 3.0.95

### Patch Changes

- Updated dependencies [7c30c1d]
  - @ai-sdk/google@2.0.50

## 3.0.94

### Patch Changes

- 3ea80e7: feat(provider/google): add enterpriseWebSearch tool
- Updated dependencies [3ea80e7]
  - @ai-sdk/google@2.0.49

## 3.0.93

### Patch Changes

- 1bcc2d7: feat(google): gemini-3-flash
- Updated dependencies [1bcc2d7]
  - @ai-sdk/google@2.0.48

## 3.0.92

### Patch Changes

- 0e182c5: Add Google Maps grounding tool support for location-aware Gemini responses
- Updated dependencies [0e182c5]
  - @ai-sdk/google@2.0.47

## 3.0.91

### Patch Changes

- 97c861d: Remove duplicate gemini-1.0-pro-001 model ID

## 3.0.90

### Patch Changes

- Updated dependencies [3716d34]
  - @ai-sdk/anthropic@2.0.56

## 3.0.89

### Patch Changes

- Updated dependencies [ef6d784]
  - @ai-sdk/provider-utils@3.0.19
  - @ai-sdk/anthropic@2.0.55
  - @ai-sdk/google@2.0.46

## 3.0.88

### Patch Changes

- Updated dependencies [ccf34f3]
  - @ai-sdk/anthropic@2.0.54

## 3.0.87

### Patch Changes

- 363b1f5: fix(google,google-vertex): update known model IDs
- Updated dependencies [363b1f5]
  - @ai-sdk/google@2.0.45

## 3.0.86

### Patch Changes

- 3197891: feat(provider/google-vertex): Add support for the imageSize provider option

## 3.0.85

### Patch Changes

- Updated dependencies [65dee10]
  - @ai-sdk/anthropic@2.0.53

## 3.0.84

### Patch Changes

- Updated dependencies [518e786]
  - @ai-sdk/anthropic@2.0.52

## 3.0.83

### Patch Changes

- Updated dependencies [a54839c]
  - @ai-sdk/anthropic@2.0.51

## 3.0.82

### Patch Changes

- 922ecce: update google-auth-library to ^10.5.0

## 3.0.81

### Patch Changes

- Updated dependencies [d1dbe5d]
- Updated dependencies [d1dbe5d]
  - @ai-sdk/provider-utils@3.0.18
  - @ai-sdk/anthropic@2.0.50
  - @ai-sdk/google@2.0.44

## 3.0.80

### Patch Changes

- 4c4713d: Add claude-opus-4-5@20251101 to Google Vertex Anthropic models

## 3.0.79

### Patch Changes

- Updated dependencies [dcdfeb7]
  - @ai-sdk/anthropic@2.0.49

## 3.0.78

### Patch Changes

- Updated dependencies [f2c6cbd]
  - @ai-sdk/anthropic@2.0.48

## 3.0.77

### Patch Changes

- Updated dependencies [3a7a427]
  - @ai-sdk/anthropic@2.0.47

## 3.0.76

### Patch Changes

- Updated dependencies [54a0480]
  - @ai-sdk/anthropic@2.0.46

## 3.0.75

### Patch Changes

- Updated dependencies [7b2c30f]
  - @ai-sdk/google@2.0.43

## 3.0.74

### Patch Changes

- Updated dependencies [b60216b]
  - @ai-sdk/google@2.0.42

## 3.0.73

### Patch Changes

- 3438163: add `gemini-3-pro-preview` and `gemini-3-pro-image-preview` model IDs
- 708df55: feat(provider/amazon-bedrock,provider/google-vertex-anthropic): add support for tool calling with structured output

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

- Updated dependencies [3438163]
  - @ai-sdk/google@2.0.41

## 3.0.72

### Patch Changes

- Updated dependencies [733c6b3]
  - @ai-sdk/google@2.0.40

## 3.0.71

### Patch Changes

- Updated dependencies [c89268c]
  - @ai-sdk/google@2.0.39

## 3.0.70

### Patch Changes

- Updated dependencies [42a6339]
  - @ai-sdk/google@2.0.38

## 3.0.69

### Patch Changes

- Updated dependencies [6de29ca]
  - @ai-sdk/google@2.0.37

## 3.0.68

### Patch Changes

- Updated dependencies [9df7698]
  - @ai-sdk/google@2.0.36

## 3.0.67

### Patch Changes

- Updated dependencies [f641e1b]
  - @ai-sdk/google@2.0.35

## 3.0.66

### Patch Changes

- Updated dependencies [54b7c08]
  - @ai-sdk/anthropic@2.0.45

## 3.0.65

### Patch Changes

- 9a66892: Add Google Vertex RAG Engine grounding provider tool
- Updated dependencies [9a66892]
  - @ai-sdk/google@2.0.34

## 3.0.64

### Patch Changes

- Updated dependencies [30a7d54]
  - @ai-sdk/google@2.0.33

## 3.0.63

### Patch Changes

- Updated dependencies [0ac13cc]
  - @ai-sdk/google@2.0.32

## 3.0.62

### Patch Changes

- Updated dependencies [056c471]
  - @ai-sdk/provider-utils@3.0.17
  - @ai-sdk/anthropic@2.0.44
  - @ai-sdk/google@2.0.31

## 3.0.61

### Patch Changes

- Updated dependencies [e2dac8b]
  - @ai-sdk/anthropic@2.0.43
  - @ai-sdk/google@2.0.30

## 3.0.60

### Patch Changes

- Updated dependencies [035b927]
  - @ai-sdk/anthropic@2.0.42

## 3.0.59

### Patch Changes

- a929a32: Add Google File search tool
- Updated dependencies [a929a32]
  - @ai-sdk/google@2.0.29

## 3.0.58

### Patch Changes

- Updated dependencies [9a999c4]
  - @ai-sdk/google@2.0.28

## 3.0.57

### Patch Changes

- 51aa5de: backport: test server
- Updated dependencies [51aa5de]
  - @ai-sdk/provider-utils@3.0.16
  - @ai-sdk/anthropic@2.0.41
  - @ai-sdk/google@2.0.27

## 3.0.56

### Patch Changes

- Updated dependencies [f2da310]
  - @ai-sdk/provider-utils@3.0.15
  - @ai-sdk/anthropic@2.0.40
  - @ai-sdk/google@2.0.26

## 3.0.55

### Patch Changes

- Updated dependencies [949718b]
  - @ai-sdk/provider-utils@3.0.14
  - @ai-sdk/anthropic@2.0.39
  - @ai-sdk/google@2.0.25

## 3.0.54

### Patch Changes

- Updated dependencies [1e05490]
  - @ai-sdk/provider-utils@3.0.13
  - @ai-sdk/anthropic@2.0.38
  - @ai-sdk/google@2.0.24

## 3.0.53

### Patch Changes

- Updated dependencies [de1d309]
  - @ai-sdk/anthropic@2.0.37

## 3.0.52

### Patch Changes

- Updated dependencies [5a46f11]
  - @ai-sdk/anthropic@2.0.36

## 3.0.51

### Patch Changes

- Updated dependencies [1091a20]
  - @ai-sdk/anthropic@2.0.35

## 3.0.50

### Patch Changes

- Updated dependencies [65f2628]
  - @ai-sdk/anthropic@2.0.34

## 3.0.49

### Patch Changes

- Updated dependencies [28c9c6a]
  - @ai-sdk/anthropic@2.0.33

## 3.0.48

### Patch Changes

- Updated dependencies [492b1ee]
  - @ai-sdk/anthropic@2.0.32

## 3.0.47

### Patch Changes

- Updated dependencies [b73ba90]
  - @ai-sdk/anthropic@2.0.31

## 3.0.46

### Patch Changes

- Updated dependencies [650287f]
  - @ai-sdk/anthropic@2.0.30

## 3.0.45

### Patch Changes

- Updated dependencies [4dd53dd]
  - @ai-sdk/anthropic@2.0.29

## 3.0.44

### Patch Changes

- Updated dependencies [07274ad]
  - @ai-sdk/anthropic@2.0.28

## 3.0.43

### Patch Changes

- 8a1d648: Fix adding google search along with url context in vertex ai
- Updated dependencies [8a1d648]
  - @ai-sdk/google@2.0.23

## 3.0.42

### Patch Changes

- Updated dependencies [f8da995]
  - @ai-sdk/google@2.0.22

## 3.0.41

### Patch Changes

- Updated dependencies [53f53c1]
  - @ai-sdk/google@2.0.21

## 3.0.40

### Patch Changes

- Updated dependencies [069b370]
  - @ai-sdk/anthropic@2.0.27

## 3.0.39

### Patch Changes

- d66a7c5: Add claude sonnet 4.5 in google vertex anthropic provider

## 3.0.38

### Patch Changes

- Updated dependencies [17f9872]
  - @ai-sdk/provider-utils@3.0.12
  - @ai-sdk/anthropic@2.0.26
  - @ai-sdk/google@2.0.20

## 3.0.37

### Patch Changes

- Updated dependencies [a107843]
  - @ai-sdk/google@2.0.19

## 3.0.36

### Patch Changes

- Updated dependencies [b2b4837]
  - @ai-sdk/anthropic@2.0.25

## 3.0.35

### Patch Changes

- 6f0644c: chore: use import \* from zod/v4
- Updated dependencies [6f0644c]
- Updated dependencies [6f0644c]
  - @ai-sdk/provider-utils@3.0.11
  - @ai-sdk/anthropic@2.0.24
  - @ai-sdk/google@2.0.18

## 3.0.34

### Patch Changes

- Updated dependencies [d78faa7]
  - @ai-sdk/anthropic@2.0.23

## 3.0.33

### Patch Changes

- Updated dependencies [f969579]
  - @ai-sdk/anthropic@2.0.22

## 3.0.32

### Patch Changes

- Updated dependencies [62b5f1a]
  - @ai-sdk/anthropic@2.0.21

## 3.0.31

### Patch Changes

- Updated dependencies [8e08229]
- Updated dependencies [f77cc8c]
- Updated dependencies [9398a72]
- Updated dependencies [a80ea09]
- Updated dependencies [53afb19]
  - @ai-sdk/anthropic@2.0.20

## 3.0.30

### Patch Changes

- bc5ed71: chore: update zod peer depenedency version
- 356c1f2: chore (provider/google): Add preview modelIds for gemini 2.5 flash and lite
- Updated dependencies [bc5ed71]
- Updated dependencies [356c1f2]
  - @ai-sdk/provider-utils@3.0.10
  - @ai-sdk/anthropic@2.0.19
  - @ai-sdk/google@2.0.17

## 3.0.29

### Patch Changes

- 322901b: feat: add provider version to user-agent header
- Updated dependencies [322901b]
  - @ai-sdk/anthropic@2.0.18
  - @ai-sdk/google@2.0.16

## 3.0.28

### Patch Changes

- Updated dependencies [967c463]
  - @ai-sdk/google@2.0.15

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

- Updated dependencies [cd458a8]
- Updated dependencies [5a3ef3a]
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

- Updated dependencies [034e229]
- Updated dependencies [f25040d]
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
- Updated dependencies [a571d6e]
- Updated dependencies [742b7be]
- Updated dependencies [e7fcc86]
- Updated dependencies [78e7fa9]
- Updated dependencies [7cddb72]
- Updated dependencies [ccce59b]
- Updated dependencies [e2b9e4b]
- Updated dependencies [95857aa]
- Updated dependencies [45c1ea2]
- Updated dependencies [6f6bb89]
- Updated dependencies [ad66c0e]
- Updated dependencies [f916255]
- Updated dependencies [060370c]
- Updated dependencies [dc714f3]
- Updated dependencies [b5da06a]
- Updated dependencies [8f2854f]
- Updated dependencies [d1a1aa1]
- Updated dependencies [63f9e9b]
- Updated dependencies [5d142ab]
- Updated dependencies [d5f588f]
- Updated dependencies [e025824]
- Updated dependencies [19a4336]
- Updated dependencies [0571b98]
- Updated dependencies [5d959e7]
- Updated dependencies [8af9e03]
- Updated dependencies [b6b43c7]
- Updated dependencies [4fef487]
- Updated dependencies [48d257a]
- Updated dependencies [0c0c0b3]
- Updated dependencies [0d2c085]
- Updated dependencies [1a635b5]
- Updated dependencies [40acf9b]
- Updated dependencies [888b750]
- Updated dependencies [9222aeb]
- Updated dependencies [3259565]
- Updated dependencies [8dfcb11]
- Updated dependencies [9f73965]
- Updated dependencies [e2aceaf]
- Updated dependencies [411e483]
- Updated dependencies [8ba77a7]
- Updated dependencies [fdff8a4]
- Updated dependencies [eb173f1]
- Updated dependencies [4f26d59]
- Updated dependencies [25f3454]
- Updated dependencies [6a16dcf]
- Updated dependencies [a85c85f]
- Updated dependencies [7b3ae3f]
- Updated dependencies [a166433]
- Updated dependencies [26735b5]
- Updated dependencies [5cf30ea]
- Updated dependencies [443d8ec]
- Updated dependencies [5c9eec4]
- Updated dependencies [a8c8bd5]
- Updated dependencies [abf9a79]
- Updated dependencies [14c9410]
- Updated dependencies [e86be6f]
- Updated dependencies [9bf7291]
- Updated dependencies [c68931f]
- Updated dependencies [2e13791]
- Updated dependencies [9f95b35]
- Updated dependencies [66962ed]
- Updated dependencies [0d06df6]
- Updated dependencies [472524a]
- Updated dependencies [dd3ff01]
- Updated dependencies [a313780]
- Updated dependencies [d9c98f4]
- Updated dependencies [05d2819]
- Updated dependencies [9301f86]
- Updated dependencies [fd98925]
- Updated dependencies [0a87932]
- Updated dependencies [c4a2fec]
- Updated dependencies [957b739]
- Updated dependencies [79457bd]
- Updated dependencies [a3f768e]
- Updated dependencies [cb787ac]
- Updated dependencies [7378473]
- Updated dependencies [7435eb5]
- Updated dependencies [f07a6d4]
- Updated dependencies [8aa9e20]
- Updated dependencies [4617fab]
- Updated dependencies [075711d]
- Updated dependencies [75f03b1]
- Updated dependencies [779d916]
- Updated dependencies [ac34802]
- Updated dependencies [0054544]
- Updated dependencies [269683f]
- Updated dependencies [581a9be]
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
- Updated dependencies [2e06f14]
- Updated dependencies [3f2f00c]
- Updated dependencies [d601ed9]
- Updated dependencies [bfdca8d]
- Updated dependencies [0ff02bb]
- Updated dependencies [b9ddcdd]
- Updated dependencies [91715e5]
- Updated dependencies [7979f7f]
- Updated dependencies [ca8aac6]
- Updated dependencies [39a4fab]
- Updated dependencies [44f4aba]
- Updated dependencies [61ab528]
- Updated dependencies [84577c8]
- Updated dependencies [9bd5ab5]
- Updated dependencies [57edfcb]
- Updated dependencies [faf8446]
- Updated dependencies [7ea4132]
- Updated dependencies [8e6b69d]
- Updated dependencies [42fcd32]
- Updated dependencies [d1a034f]
- Updated dependencies [5c56081]
- Updated dependencies [fd65bc6]
- Updated dependencies [023ba40]
- Updated dependencies [ea7a7c9]
- Updated dependencies [26535e0]
- Updated dependencies [e030615]
- Updated dependencies [6392f60]
- Updated dependencies [878bf45]
- Updated dependencies [5e57fae]
- Updated dependencies [393138b]
- Updated dependencies [c57e248]
- Updated dependencies [0f05690]
- Updated dependencies [7badba2]
- Updated dependencies [88a8ee5]
- Updated dependencies [41fa418]
- Updated dependencies [205077b]
- Updated dependencies [71f938d]
- Updated dependencies [3795467]
- Updated dependencies [28a5ed5]
- Updated dependencies [7182d14]
- Updated dependencies [ee5a9c0]
- Updated dependencies [f418dd7]
- Updated dependencies [c1e6647]
- Updated dependencies [1766ede]
- Updated dependencies [362b048]
- Updated dependencies [399e056]
- Updated dependencies [0b678b2]
- Updated dependencies [811dff3]
- Updated dependencies [f10304b]
- Updated dependencies [dd5fd43]
- Updated dependencies [a753b3a]
- Updated dependencies [33f4a6a]
- Updated dependencies [383cbfa]
- Updated dependencies [27deb4d]
- Updated dependencies [c4df419]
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

- Updated dependencies [78e7fa9]
- Updated dependencies [0f05690]
- Updated dependencies [f418dd7]
- Updated dependencies [27deb4d]
  - @ai-sdk/google@2.0.0-beta.18
  - @ai-sdk/anthropic@2.0.0-beta.12
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 3.0.0-beta.19

### Patch Changes

- Updated dependencies [eb173f1]
- Updated dependencies [dd5fd43]
  - @ai-sdk/anthropic@2.0.0-beta.11
  - @ai-sdk/google@2.0.0-beta.17
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 3.0.0-beta.18

### Patch Changes

- Updated dependencies [e7fcc86]
- Updated dependencies [269683f]
  - @ai-sdk/provider-utils@3.0.0-beta.7
  - @ai-sdk/anthropic@2.0.0-beta.10
  - @ai-sdk/google@2.0.0-beta.16

## 3.0.0-beta.17

### Patch Changes

- Updated dependencies [4f26d59]
- Updated dependencies [ac34802]
- Updated dependencies [a753b3a]
  - @ai-sdk/anthropic@2.0.0-beta.9
  - @ai-sdk/provider-utils@3.0.0-beta.6
  - @ai-sdk/google@2.0.0-beta.15

## 3.0.0-beta.16

### Patch Changes

- Updated dependencies [75f03b1]
  - @ai-sdk/google@2.0.0-beta.14

## 3.0.0-beta.15

### Patch Changes

- Updated dependencies [57edfcb]
- Updated dependencies [383cbfa]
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

- Updated dependencies [05d2819]
- Updated dependencies [7badba2]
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

- Updated dependencies [fdff8a4]
- Updated dependencies [84577c8]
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

- Updated dependencies [c68931f]
- Updated dependencies [8e6b69d]
  - @ai-sdk/google@2.0.0-beta.4

## 3.0.0-beta.3

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies [0571b98]
- Updated dependencies [a85c85f]
- Updated dependencies [cb787ac]
- Updated dependencies [39a4fab]
- Updated dependencies [d1a034f]
- Updated dependencies [0b678b2]
  - @ai-sdk/provider-utils@3.0.0-beta.2
  - @ai-sdk/anthropic@2.0.0-beta.3
  - @ai-sdk/google@2.0.0-beta.3

## 3.0.0-beta.2

### Patch Changes

- Updated dependencies [a313780]
- Updated dependencies [d601ed9]
  - @ai-sdk/google@2.0.0-beta.2
  - @ai-sdk/anthropic@2.0.0-beta.2

## 3.0.0-beta.1

### Patch Changes

- Updated dependencies [742b7be]
- Updated dependencies [7cddb72]
- Updated dependencies [ccce59b]
- Updated dependencies [e2b9e4b]
- Updated dependencies [45c1ea2]
- Updated dependencies [8f2854f]
- Updated dependencies [e025824]
- Updated dependencies [5d959e7]
- Updated dependencies [9f73965]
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
- Updated dependencies [399e056]
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1
  - @ai-sdk/anthropic@2.0.0-beta.1
  - @ai-sdk/google@2.0.0-beta.1

## 3.0.0-alpha.15

### Patch Changes

- Updated dependencies [48d257a]
- Updated dependencies [8ba77a7]
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15
  - @ai-sdk/anthropic@2.0.0-alpha.15
  - @ai-sdk/google@2.0.0-alpha.15

## 3.0.0-alpha.14

### Patch Changes

- Updated dependencies [b5da06a]
- Updated dependencies [63f9e9b]
- Updated dependencies [2e13791]
- Updated dependencies [6392f60]
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/anthropic@2.0.0-alpha.14
  - @ai-sdk/google@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 3.0.0-alpha.13

### Patch Changes

- Updated dependencies [8dfcb11]
- Updated dependencies [68ecf2f]
- Updated dependencies [ee5a9c0]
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

- Updated dependencies [25f3454]
- Updated dependencies [c1e6647]
  - @ai-sdk/anthropic@2.0.0-alpha.11
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/google@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 3.0.0-alpha.10

### Patch Changes

- bb13f18: Add reasoning token output support for gemini models via Vertex AI Provider
- Updated dependencies [581a9be]
- Updated dependencies [c4df419]
  - @ai-sdk/google@2.0.0-alpha.10
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/anthropic@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 3.0.0-alpha.9

### Patch Changes

- Updated dependencies [362b048]
- Updated dependencies [811dff3]
  - @ai-sdk/anthropic@2.0.0-alpha.9
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/google@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 3.0.0-alpha.8

### Patch Changes

- Updated dependencies [ad66c0e]
- Updated dependencies [4fef487]
- Updated dependencies [1a635b5]
- Updated dependencies [9222aeb]
- Updated dependencies [075711d]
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
- Updated dependencies [dc714f3]
- Updated dependencies [ca8aac6]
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

- Updated dependencies [f07a6d4]
- Updated dependencies [ea7a7c9]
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

- Updated dependencies [a571d6e]
- Updated dependencies [a8c8bd5]
- Updated dependencies [7979f7f]
- Updated dependencies [41fa418]
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14
  - @ai-sdk/anthropic@2.0.0-canary.15
  - @ai-sdk/google@2.0.0-canary.16

## 3.0.0-canary.15

### Patch Changes

- Updated dependencies [957b739]
- Updated dependencies [9bd5ab5]
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13
  - @ai-sdk/anthropic@2.0.0-canary.14
  - @ai-sdk/google@2.0.0-canary.15

## 3.0.0-canary.14

### Patch Changes

- 8e171f5: feat (provider/google-vertex): add imagen-3.0-generate-002
- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- Updated dependencies [f916255]
- Updated dependencies [7b3ae3f]
- Updated dependencies [0ff02bb]
  - @ai-sdk/google@2.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13
  - @ai-sdk/anthropic@2.0.0-canary.13

## 3.0.0-canary.13

### Patch Changes

- 5c9eec4: chore(providers/anthropic): switch to providerOptions
- 7378473: chore(providers/google): switch to providerOptions
- Updated dependencies [5c9eec4]
- Updated dependencies [9bf7291]
- Updated dependencies [7378473]
- Updated dependencies [4617fab]
- Updated dependencies [e030615]
  - @ai-sdk/anthropic@2.0.0-canary.12
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/google@2.0.0-canary.13
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 3.0.0-canary.12

### Patch Changes

- 66962ed: fix(packages): export node10 compatible types
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- Updated dependencies [888b750]
- Updated dependencies [66962ed]
- Updated dependencies [9301f86]
- Updated dependencies [a3f768e]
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
- Updated dependencies [95857aa]
- Updated dependencies [3259565]
- Updated dependencies [fd98925]
- Updated dependencies [7ea4132]
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/google@2.0.0-canary.10
  - @ai-sdk/anthropic@2.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 3.0.0-canary.9

### Patch Changes

- Updated dependencies [5d142ab]
- Updated dependencies [b6b43c7]
- Updated dependencies [8aa9e20]
- Updated dependencies [3795467]
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7
  - @ai-sdk/anthropic@2.0.0-canary.8
  - @ai-sdk/google@2.0.0-canary.9

## 3.0.0-canary.8

### Patch Changes

- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- Updated dependencies [26735b5]
- Updated dependencies [443d8ec]
- Updated dependencies [14c9410]
- Updated dependencies [d9c98f4]
- Updated dependencies [c4a2fec]
- Updated dependencies [0054544]
- Updated dependencies [9e9c809]
- Updated dependencies [32831c6]
- Updated dependencies [d0f9495]
- Updated dependencies [fd65bc6]
- Updated dependencies [393138b]
- Updated dependencies [7182d14]
  - @ai-sdk/provider@2.0.0-canary.6
  - @ai-sdk/google@2.0.0-canary.8
  - @ai-sdk/anthropic@2.0.0-canary.7
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 3.0.0-canary.7

### Patch Changes

- Updated dependencies [411e483]
- Updated dependencies [79457bd]
- Updated dependencies [ad80501]
- Updated dependencies [1766ede]
- Updated dependencies [f10304b]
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

- Updated dependencies [a166433]
- Updated dependencies [abf9a79]
- Updated dependencies [9f95b35]
- Updated dependencies [0a87932]
- Updated dependencies [6dc848c]
- Updated dependencies [61ab528]
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2
  - @ai-sdk/anthropic@2.0.0-canary.3
  - @ai-sdk/google@2.0.0-canary.4

## 3.0.0-canary.3

### Patch Changes

- Updated dependencies [c57e248]
- Updated dependencies [33f4a6a]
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
- Updated dependencies [060370c]
- Updated dependencies [0c0c0b3]
- Updated dependencies [779d916]
- Updated dependencies [63d791d]
  - @ai-sdk/provider-utils@3.0.0-canary.1
  - @ai-sdk/google@2.0.0-canary.1
  - @ai-sdk/anthropic@2.0.0-canary.1

## 3.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- 91715e5: fix (provider/google-vertex): fix anthropic support for image urls in messages
- Updated dependencies [d5f588f]
- Updated dependencies [91715e5]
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

- Updated dependencies [2c27583]
- Updated dependencies [0e8b66c]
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

- Updated dependencies [00276ae]
- Updated dependencies [a4f8714]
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
- Updated dependencies [ed012d2]
- Updated dependencies [3a58a2e]
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/provider@1.0.6
  - @ai-sdk/anthropic@1.1.2
  - @ai-sdk/google@1.1.2

## 2.1.1

### Patch Changes

- b284e2c: feat (provider/google-vertex): support prompt caching for Anthropic Claude models
- Updated dependencies [e7a9ec9]
- Updated dependencies [858f934]
- Updated dependencies [b284e2c]
- Updated dependencies [0a699f1]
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

- Updated dependencies [90fb95a]
- Updated dependencies [e6dfef4]
- Updated dependencies [6636db6]
  - @ai-sdk/provider-utils@2.0.7
  - @ai-sdk/anthropic@1.0.8
  - @ai-sdk/google@1.0.14

## 2.0.14

### Patch Changes

- 19a2ce7: feat (ai/core): add aspectRatio and seed options to generateImage
- 6337688: feat: change image generation errors to warnings
- Updated dependencies [19a2ce7]
- Updated dependencies [19a2ce7]
- Updated dependencies [6337688]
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
- Updated dependencies [e07439a]
- Updated dependencies [4017b0f]
- Updated dependencies [a9df182]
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
- Updated dependencies [0984f0b]
- Updated dependencies [0984f0b]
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

- Updated dependencies [b469a7e]
- Updated dependencies [dce4158]
- Updated dependencies [c0ddc24]
- Updated dependencies [b1da952]
- Updated dependencies [dce4158]
- Updated dependencies [8426f55]
- Updated dependencies [db46ce5]
  - @ai-sdk/provider-utils@2.0.0
  - @ai-sdk/provider@1.0.0

## 1.0.0-canary.3

### Patch Changes

- Updated dependencies [8426f55]
  - @ai-sdk/provider-utils@2.0.0-canary.3

## 1.0.0-canary.2

### Patch Changes

- Updated dependencies [dce4158]
- Updated dependencies [dce4158]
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

- Updated dependencies [b469a7e]
- Updated dependencies [c0ddc24]
- Updated dependencies [db46ce5]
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
- Updated dependencies [aa98cdb]
- Updated dependencies [1486128]
- Updated dependencies [7b937c5]
- Updated dependencies [3b1b69a]
- Updated dependencies [811a317]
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

- Updated dependencies [03313cd]
- Updated dependencies [3be7c1c]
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

- Updated dependencies [4bd27a9]
- Updated dependencies [845754b]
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

- Updated dependencies [9614584]
- Updated dependencies [0762a22]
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
- Updated dependencies [2b9da0f0]
- Updated dependencies [a5b58845]
- Updated dependencies [4aa8deb3]
- Updated dependencies [13b27ec6]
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
- Updated dependencies [5edc6110]
- Updated dependencies [5edc6110]
- Updated dependencies [5edc6110]
  - @ai-sdk/provider@0.0.11
  - @ai-sdk/provider-utils@1.0.0

## 0.0.11

### Patch Changes

- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16

## 0.0.10

### Patch Changes

- Updated dependencies [85712895]
- Updated dependencies [85712895]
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
- Updated dependencies [09295e2e]
- Updated dependencies [09295e2e]
- Updated dependencies [043a5de2]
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
- Updated dependencies [6a50ac4]
- Updated dependencies [6a50ac4]
  - @ai-sdk/provider@0.0.6
  - @ai-sdk/provider-utils@0.0.9
