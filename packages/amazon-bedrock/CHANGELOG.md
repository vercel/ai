# @ai-sdk/amazon-bedrock

## 3.0.150

### Patch Changes

- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49
  - @ai-sdk/anthropic@2.0.119

## 3.0.149

### Patch Changes

- 8022bac: Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens, and prevent failed schema enforcement from returning executable tool calls.
- Updated dependencies [8022bac]
  - @ai-sdk/anthropic@2.0.118

## 3.0.148

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48
  - @ai-sdk/anthropic@2.0.117

## 3.0.147

### Patch Changes

- Updated dependencies [d4deb3b]
  - @ai-sdk/provider-utils@3.0.47
  - @ai-sdk/anthropic@2.0.116

## 3.0.146

### Patch Changes

- Updated dependencies [c31e0a2]
  - @ai-sdk/provider-utils@3.0.46
  - @ai-sdk/anthropic@2.0.115

## 3.0.145

### Patch Changes

- e0eb120: feat(anthropic): add Claude Fable 5.2 support

  - add the `claude-fable-5-2` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-fable-5-2` and `us.anthropic.claude-fable-5-2` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-fable-5.2` to `@ai-sdk/gateway`
  - recognize `claude-fable-5-2` as a known model with the same capabilities as `claude-fable-5-1`: 128k max output tokens, always-on adaptive thinking, no sampling parameters, no forced tool use, and native structured outputs by default

- Updated dependencies [e0eb120]
  - @ai-sdk/anthropic@2.0.114

## 3.0.144

### Patch Changes

- Updated dependencies [49c554d]
- Updated dependencies [16b4736]
- Updated dependencies [b753c03]
  - @ai-sdk/provider-utils@3.0.45
  - @ai-sdk/anthropic@2.0.113

## 3.0.143

### Patch Changes

- 0a069bd: Enable native structured output for supported Claude 5 models on Bedrock. In automatic mode, Bedrock and Anthropic now fall back for schemas that native structured output cannot represent: recursive references, open objects, or more than ten optional properties. Anthropic uses the JSON response tool; Bedrock Converse uses the JSON tool or JSON instructions for models that reject forced tool use. The JSON-tool fallback excludes disabled and unselected application tools. Explicit `outputFormat` selection remains unchanged.
- 0a069bd: Default to disabling parallel tool use for named Anthropic tool choices on models that support forced tools. Preserve the complete function tool catalog and prompt cache compatibility. An explicit `providerOptions.anthropic.disableParallelToolUse: false` keeps parallel calls enabled.
- 0a069bd: fix(amazon-bedrock): parse JSON string tool inputs and safely serialize BigInt and cycles in tool outputs
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
  - @ai-sdk/anthropic@2.0.112
  - @ai-sdk/provider-utils@3.0.44

## 3.0.142

### Patch Changes

- Updated dependencies [a1a772f]
  - @ai-sdk/provider-utils@3.0.43
  - @ai-sdk/anthropic@2.0.111

## 3.0.141

### Patch Changes

- 1634a69: Defer validation schema construction until first use to reduce provider import time.
- Updated dependencies [d7b0ffa]
- Updated dependencies [a7c0108]
- Updated dependencies [58cb8c9]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42
  - @ai-sdk/anthropic@2.0.110

## 3.0.140

### Patch Changes

- 83ce55a: fix(amazon-bedrock,anthropic-aws): skip SigV4 signing for non-ASCII header values

## 3.0.139

### Patch Changes

- 4a65dd5: feat(anthropic): add Claude Haiku 5.5 support

  - add the `claude-haiku-5-5` model ID to `@ai-sdk/anthropic` and `@ai-sdk/google-vertex`, `anthropic.claude-haiku-5-5` and `us.anthropic.claude-haiku-5-5` to `@ai-sdk/amazon-bedrock`, and `anthropic/claude-haiku-5.5` to `@ai-sdk/gateway`
  - recognize `claude-haiku-5-5` as a known model with a 128k max output token limit and all five effort levels; thinking can be disabled up to `high` effort, and `xhigh` and `max` are lowered to `high` with a warning when thinking is disabled
  - `claude-haiku-5-5` does not support thinking token budgets: `thinking: { type: 'enabled', budgetTokens }` is converted to adaptive thinking with a warning

- Updated dependencies [4a65dd5]
  - @ai-sdk/anthropic@2.0.109

## 3.0.138

### Patch Changes

- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/provider-utils@3.0.41
  - @ai-sdk/anthropic@2.0.108

## 3.0.137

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

## 3.0.136

### Patch Changes

- Updated dependencies [214d440]
  - @ai-sdk/anthropic@2.0.106

## 3.0.135

### Patch Changes

- bf29419: chore: enable dead code lint rules
- Updated dependencies [bf29419]
  - @ai-sdk/anthropic@2.0.105
  - @ai-sdk/provider-utils@3.0.39

## 3.0.134

### Patch Changes

- dc710c5: fix(amazon-bedrock): avoid forced structured-output tools for incompatible Claude models
- Updated dependencies [594787e]
- Updated dependencies [dc710c5]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/anthropic@2.0.104
  - @ai-sdk/provider-utils@3.0.38

## 3.0.133

### Patch Changes

- Updated dependencies [79c34cc]
  - @ai-sdk/anthropic@2.0.103

## 3.0.132

### Patch Changes

- f6f8b61: fix(amazon-bedrock): enable Anthropic features for application inference profile chat models
- 8399d3e: fix(amazon-bedrock): preserve API error messages when the error type is omitted

## 3.0.131

### Patch Changes

- 24bda53: fix(amazon-bedrock): resolve endpoints for non-standard AWS partitions and endpoint overrides

## 3.0.130

### Patch Changes

- Updated dependencies [c2089a9]
- Updated dependencies [ab3990f]
  - @ai-sdk/provider@2.0.4
  - @ai-sdk/provider-utils@3.0.37
  - @ai-sdk/anthropic@2.0.102

## 3.0.129

### Patch Changes

- 1a80de8: fix(amazon-bedrock): return text from non-streaming citation responses

## 3.0.128

### Patch Changes

- Updated dependencies [78a29c2]
  - @ai-sdk/anthropic@2.0.101

## 3.0.127

### Patch Changes

- 27787e5: Add a structured output mode option and default Claude Sonnet 4.6 and Claude Haiku 4.5 to the JSON tool fallback.

## 3.0.126

### Patch Changes

- 07ef4be: Omit assistant messages when only cache points remain after unsigned reasoning is filtered.
- 0393692: Accept citation deltas in Amazon Bedrock streaming responses.
- Updated dependencies [cd8f35c]
- Updated dependencies [26165ee]
  - @ai-sdk/anthropic@2.0.100
  - @ai-sdk/provider-utils@3.0.36

## 3.0.125

### Patch Changes

- Updated dependencies [78c7304]
  - @ai-sdk/anthropic@2.0.99

## 3.0.124

### Patch Changes

- 7a7a971: Forward the Anthropic option for disabling parallel tool use through Amazon Bedrock without sending conflicting tool choice fields.

## 3.0.123

### Patch Changes

- 1f9e026: Omit assistant messages that become empty after unsupported reasoning content is removed.
- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35
  - @ai-sdk/anthropic@2.0.98

## 3.0.122

### Patch Changes

- 5f3c624: Send nested reasoning effort for CRIS-prefixed OpenAI GPT-5.x Converse requests while preserving the flat gpt-oss format.

## 3.0.121

### Patch Changes

- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
  - @ai-sdk/provider-utils@3.0.34
  - @ai-sdk/anthropic@2.0.97

## 3.0.120

### Patch Changes

- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33
  - @ai-sdk/anthropic@2.0.96

## 3.0.119

### Patch Changes

- 1cc3b4a: fix(amazon-bedrock): surface modeled event-stream exceptions

## 3.0.118

### Patch Changes

- 44081a8: fix (provider/amazon-bedrock): support `reasoningContent.redactedContent` from the Converse API and replay it on subsequent turns

## 3.0.117

### Patch Changes

- 834f16b: Reject Amazon Bedrock event streams that end with an incomplete buffered frame instead of completing normally with partial output.
- e108d16: Surface Amazon Bedrock event stream frame decoding and processing failures instead of silently completing the stream.

## 3.0.116

### Patch Changes

- 0ecface: fix(bedrock): wrap invalid tool input in object

## 3.0.115

### Patch Changes

- Updated dependencies [0e51b7b]
  - @ai-sdk/provider-utils@3.0.32
  - @ai-sdk/anthropic@2.0.95

## 3.0.114

### Patch Changes

- Updated dependencies [e7afc18]
  - @ai-sdk/anthropic@2.0.94

## 3.0.113

### Patch Changes

- Updated dependencies [950eec8]
  - @ai-sdk/anthropic@2.0.93

## 3.0.112

### Patch Changes

- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31
  - @ai-sdk/anthropic@2.0.92

## 3.0.111

### Patch Changes

- Updated dependencies [0ab9755]
- Updated dependencies [0ab9755]
- Updated dependencies [0ab9755]
  - @ai-sdk/anthropic@2.0.91

## 3.0.110

### Patch Changes

- Updated dependencies [db28434]
  - @ai-sdk/anthropic@2.0.90

## 3.0.109

### Patch Changes

- 1b0e540: Use native structured output on supported Bedrock Anthropic models when thinking is enabled instead of forcing a JSON tool call.
- a5065c5: Pass through `s3://` image URLs to Amazon Bedrock Converse as S3 image sources instead of downloading them.
- 503e809: fix(provider/amazon-bedrock): omit unsigned reasoning from conversation history
- de443c2: Sanitize invalid characters in replayed tool call names before sending conversation history to Amazon Bedrock.
- Updated dependencies [1b0e540]
- Updated dependencies [5bb3ae4]
  - @ai-sdk/anthropic@2.0.89

## 3.0.108

### Patch Changes

- Updated dependencies [30c69e6]
  - @ai-sdk/anthropic@2.0.88

## 3.0.107

### Patch Changes

- Updated dependencies [2fd6076]
- Updated dependencies [5082ee8]
  - @ai-sdk/provider-utils@3.0.30
  - @ai-sdk/anthropic@2.0.87

## 3.0.106

### Patch Changes

- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29
  - @ai-sdk/anthropic@2.0.86

## 3.0.105

### Patch Changes

- f236836: feat (provider/anthropic): add `claude-sonnet-5` model id
- Updated dependencies [f236836]
  - @ai-sdk/anthropic@2.0.85

## 3.0.104

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28
  - @ai-sdk/anthropic@2.0.84

## 3.0.103

### Patch Changes

- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27
  - @ai-sdk/anthropic@2.0.83

## 3.0.102

### Patch Changes

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26
  - @ai-sdk/anthropic@2.0.82

## 3.0.101

### Patch Changes

- 518f0c3: feat(provider/anthropic): add support for `claude-fable-5` and the `fallbacks` API parameter
- Updated dependencies [518f0c3]
  - @ai-sdk/anthropic@2.0.81

## 3.0.100

### Patch Changes

- 0e2aaaa: feat(provider/anthropic): add support for `claude-opus-4-8`
- Updated dependencies [0e2aaaa]
  - @ai-sdk/anthropic@2.0.80

## 3.0.99

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [783fa6c]
- Updated dependencies [8ddc817]
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/anthropic@2.0.79
  - @ai-sdk/provider@2.0.3

## 3.0.98

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- Updated dependencies [0a00b9b]
  - @ai-sdk/anthropic@2.0.78
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 3.0.97

### Patch Changes

- b446c83: fix(provider/amazon-bedrock): fix Anthropic reasoning behavior related to Opus 4.7

## 3.0.96

### Patch Changes

- 5543cd1: Add AI Gateway hint to provider READMEs
- Updated dependencies [5543cd1]
- Updated dependencies [e1ed246]
  - @ai-sdk/anthropic@2.0.77

## 3.0.95

### Patch Changes

- Updated dependencies [2fe3997]
  - @ai-sdk/anthropic@2.0.76

## 3.0.94

### Patch Changes

- 4b40033: feat(provider/anthropic): add support for Opus 4.7 and relevant API enhancements
- Updated dependencies [4b40033]
  - @ai-sdk/anthropic@2.0.75

## 3.0.93

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23
  - @ai-sdk/anthropic@2.0.74

## 3.0.92

### Patch Changes

- Updated dependencies [42bc840]
  - @ai-sdk/anthropic@2.0.73

## 3.0.91

### Patch Changes

- Updated dependencies [98bd0e2]
  - @ai-sdk/anthropic@2.0.72

## 3.0.90

### Patch Changes

- 0967b6c: fix(provider/amazon-bedrock): transform bedrock/anthropic error responses to anthropic format

## 3.0.89

### Patch Changes

- Updated dependencies [b0a0821]
  - @ai-sdk/anthropic@2.0.71

## 3.0.88

### Patch Changes

- af256b7: fix(provider/amazon-bedrock): fix base64 decoding

## 3.0.87

### Patch Changes

- Updated dependencies [a9a7f73]
  - @ai-sdk/anthropic@2.0.70

## 3.0.86

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22
  - @ai-sdk/anthropic@2.0.69

## 3.0.85

### Patch Changes

- 63bf188: feat(anthropic): expose anthropic.anthropicBeta to downstream providers
- Updated dependencies [63bf188]
  - @ai-sdk/anthropic@2.0.68

## 3.0.84

### Patch Changes

- Updated dependencies [e1b08a6]
  - @ai-sdk/anthropic@2.0.67

## 3.0.83

### Patch Changes

- Updated dependencies [b153525]
  - @ai-sdk/anthropic@2.0.66

## 3.0.82

### Patch Changes

- fe42fd3: feat(provider/anthropic): add support for new Claude Sonnet 4.6 model
- Updated dependencies [fe42fd3]
  - @ai-sdk/anthropic@2.0.65

## 3.0.81

### Patch Changes

- Updated dependencies [9d5c1b1]
  - @ai-sdk/anthropic@2.0.64

## 3.0.80

### Patch Changes

- Updated dependencies [e551c84]
  - @ai-sdk/anthropic@2.0.63

## 3.0.79

### Patch Changes

- Updated dependencies [20565b8]
  - @ai-sdk/provider-utils@3.0.21
  - @ai-sdk/anthropic@2.0.62

## 3.0.78

### Patch Changes

- Updated dependencies [af58c05]
  - @ai-sdk/anthropic@2.0.61

## 3.0.77

### Patch Changes

- Updated dependencies [368f270]
  - @ai-sdk/anthropic@2.0.60

## 3.0.76

### Patch Changes

- 18a97b2: feat(amazon-bedrock): add support for new Anthropic adaptive thinking and reasoning effort including max

## 3.0.75

### Patch Changes

- Updated dependencies [ca1f53a]
  - @ai-sdk/anthropic@2.0.59

## 3.0.74

### Patch Changes

- 8479fe8: trigger for backport release
- 3ffa24e: feat(provider/amazon-bedrock): add anthropic sub-provider using native invokemodel api
- Updated dependencies [8479fe8]
- Updated dependencies [008ce2f]
  - @ai-sdk/anthropic@2.0.58

## 3.0.73

### Patch Changes

- 526fe8d: fix: trigger new release for `@ai-v5` dist-tag
- Updated dependencies [526fe8d]
  - @ai-sdk/anthropic@2.0.57
  - @ai-sdk/provider@2.0.1
  - @ai-sdk/provider-utils@3.0.20

## 3.0.72

### Patch Changes

- 4f0e5af: Fix bedrock ConverseStream using /delta/stop_sequence

## 3.0.71

### Patch Changes

- 11cb33e: feat(provider/amazon-bedrock): expose stop_sequence in provider metadata

  The Bedrock provider now exposes the specific stop sequence that triggered generation to halt via `providerMetadata.bedrock.stopSequence`. This is implemented by:

  - Requesting `/stop_sequence` via `additionalModelResponseFieldPaths` in the API call
  - Parsing the value from `additionalModelResponseFields.stop_sequence` in both generate and stream responses
  - Exposing it as `stopSequence` in the provider metadata (returns `null` when no stop sequence was matched)

- 11cb33e: Add stop sequence support for amazon bedrock provider

## 3.0.70

### Patch Changes

- Updated dependencies [3716d34]
  - @ai-sdk/anthropic@2.0.56

## 3.0.69

### Patch Changes

- Updated dependencies [ef6d784]
  - @ai-sdk/provider-utils@3.0.19
  - @ai-sdk/anthropic@2.0.55

## 3.0.68

### Patch Changes

- Updated dependencies [ccf34f3]
  - @ai-sdk/anthropic@2.0.54

## 3.0.67

### Patch Changes

- 1887f82: fix(bedrock): send {} as tool input when streaming tool calls without arguments

## 3.0.66

### Patch Changes

- c36a1ad: feat(provider/bedrock): Support Nova 2 extended reasoning `maxReasoningEffort` field

## 3.0.65

### Patch Changes

- Updated dependencies [65dee10]
  - @ai-sdk/anthropic@2.0.53

## 3.0.64

### Patch Changes

- Updated dependencies [518e786]
  - @ai-sdk/anthropic@2.0.52

## 3.0.63

### Patch Changes

- Updated dependencies [a54839c]
  - @ai-sdk/anthropic@2.0.51

## 3.0.62

### Patch Changes

- Updated dependencies [d1dbe5d]
- Updated dependencies [d1dbe5d]
  - @ai-sdk/provider-utils@3.0.18
  - @ai-sdk/anthropic@2.0.50

## 3.0.61

### Patch Changes

- Updated dependencies [dcdfeb7]
  - @ai-sdk/anthropic@2.0.49

## 3.0.60

### Patch Changes

- Updated dependencies [f2c6cbd]
  - @ai-sdk/anthropic@2.0.48

## 3.0.59

### Patch Changes

- Updated dependencies [3a7a427]
  - @ai-sdk/anthropic@2.0.47

## 3.0.58

### Patch Changes

- Updated dependencies [54a0480]
  - @ai-sdk/anthropic@2.0.46

## 3.0.57

### Patch Changes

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

## 3.0.56

### Patch Changes

- f1f5804: fix(amazon-bedrock): clamp temperature to valid 0-1 range with warnings
- 9cb8436: fix(amazon-bedrock): move anthropic_beta to request body
- Updated dependencies [54b7c08]
  - @ai-sdk/anthropic@2.0.45

## 3.0.55

### Patch Changes

- cddda46: fix (provider/amazon-bedrock): deal gracefully with empty tool descriptions

## 3.0.54

### Patch Changes

- Updated dependencies [056c471]
  - @ai-sdk/provider-utils@3.0.17
  - @ai-sdk/anthropic@2.0.44

## 3.0.53

### Patch Changes

- Updated dependencies [e2dac8b]
  - @ai-sdk/anthropic@2.0.43

## 3.0.52

### Patch Changes

- Updated dependencies [035b927]
  - @ai-sdk/anthropic@2.0.42

## 3.0.51

### Patch Changes

- 51aa5de: backport: test server
- Updated dependencies [51aa5de]
  - @ai-sdk/provider-utils@3.0.16
  - @ai-sdk/anthropic@2.0.41

## 3.0.50

### Patch Changes

- Updated dependencies [f2da310]
  - @ai-sdk/provider-utils@3.0.15
  - @ai-sdk/anthropic@2.0.40

## 3.0.49

### Patch Changes

- Updated dependencies [949718b]
  - @ai-sdk/provider-utils@3.0.14
  - @ai-sdk/anthropic@2.0.39

## 3.0.48

### Patch Changes

- 1e05490: refactor: consolidate header normalization across packages, remove duplicates, preserve custom headers
- Updated dependencies [1e05490]
  - @ai-sdk/provider-utils@3.0.13
  - @ai-sdk/anthropic@2.0.38

## 3.0.47

### Patch Changes

- Updated dependencies [de1d309]
  - @ai-sdk/anthropic@2.0.37

## 3.0.46

### Patch Changes

- Updated dependencies [5a46f11]
  - @ai-sdk/anthropic@2.0.36

## 3.0.45

### Patch Changes

- Updated dependencies [1091a20]
  - @ai-sdk/anthropic@2.0.35

## 3.0.44

### Patch Changes

- Updated dependencies [65f2628]
  - @ai-sdk/anthropic@2.0.34

## 3.0.43

### Patch Changes

- Updated dependencies [28c9c6a]
  - @ai-sdk/anthropic@2.0.33

## 3.0.42

### Patch Changes

- Updated dependencies [492b1ee]
  - @ai-sdk/anthropic@2.0.32

## 3.0.41

### Patch Changes

- Updated dependencies [b73ba90]
  - @ai-sdk/anthropic@2.0.31

## 3.0.40

### Patch Changes

- b53d8fc: chore: add model ID for Haiku 4.5

## 3.0.39

### Patch Changes

- Updated dependencies [650287f]
  - @ai-sdk/anthropic@2.0.30

## 3.0.38

### Patch Changes

- Updated dependencies [4dd53dd]
  - @ai-sdk/anthropic@2.0.29

## 3.0.37

### Patch Changes

- Updated dependencies [07274ad]
  - @ai-sdk/anthropic@2.0.28

## 3.0.36

### Patch Changes

- 8107334: Fix reasoning with Bedrock when additionalModelRequestFields is used

## 3.0.35

### Patch Changes

- Updated dependencies [069b370]
  - @ai-sdk/anthropic@2.0.27

## 3.0.34

### Patch Changes

- Updated dependencies [17f9872]
  - @ai-sdk/provider-utils@3.0.12
  - @ai-sdk/anthropic@2.0.26

## 3.0.33

### Patch Changes

- Updated dependencies [b2b4837]
  - @ai-sdk/anthropic@2.0.25

## 3.0.32

### Patch Changes

- 6f0644c: chore: use import \* from zod/v4
- Updated dependencies [6f0644c]
- Updated dependencies [6f0644c]
  - @ai-sdk/provider-utils@3.0.11
  - @ai-sdk/anthropic@2.0.24

## 3.0.31

### Patch Changes

- 02ebf54: Support user provided filenames in amazon-bedrock-provider

## 3.0.30

### Patch Changes

- Updated dependencies [d78faa7]
  - @ai-sdk/anthropic@2.0.23

## 3.0.29

### Patch Changes

- 62d43ff: Support citations in amazon-bedrock-provider
- 559eef3: Add Claude Sonnet 4.5 (claude-sonnet-4-5-20250929-v1:0) model support

## 3.0.28

### Patch Changes

- ba7f149: fix(provider/amazon-bedrock): normalise headers and body if input is of instance Request

## 3.0.27

### Patch Changes

- Updated dependencies [f969579]
  - @ai-sdk/anthropic@2.0.22

## 3.0.26

### Patch Changes

- Updated dependencies [62b5f1a]
  - @ai-sdk/anthropic@2.0.21

## 3.0.25

### Patch Changes

- Updated dependencies [8e08229]
- Updated dependencies [f77cc8c]
- Updated dependencies [9398a72]
- Updated dependencies [a80ea09]
- Updated dependencies [53afb19]
  - @ai-sdk/anthropic@2.0.20

## 3.0.24

### Patch Changes

- bc5ed71: chore: update zod peer depenedency version
- Updated dependencies [bc5ed71]
  - @ai-sdk/provider-utils@3.0.10
  - @ai-sdk/anthropic@2.0.19

## 3.0.23

### Patch Changes

- 322901b: feat: add provider version to user-agent header
- Updated dependencies [322901b]
  - @ai-sdk/anthropic@2.0.18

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

- Updated dependencies [034e229]
- Updated dependencies [f25040d]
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
- Updated dependencies [a571d6e]
- Updated dependencies [742b7be]
- Updated dependencies [e7fcc86]
- Updated dependencies [7cddb72]
- Updated dependencies [ccce59b]
- Updated dependencies [e2b9e4b]
- Updated dependencies [95857aa]
- Updated dependencies [45c1ea2]
- Updated dependencies [6f6bb89]
- Updated dependencies [ad66c0e]
- Updated dependencies [060370c]
- Updated dependencies [dc714f3]
- Updated dependencies [b5da06a]
- Updated dependencies [8f2854f]
- Updated dependencies [d1a1aa1]
- Updated dependencies [63f9e9b]
- Updated dependencies [5d142ab]
- Updated dependencies [d5f588f]
- Updated dependencies [e025824]
- Updated dependencies [0571b98]
- Updated dependencies [5d959e7]
- Updated dependencies [b6b43c7]
- Updated dependencies [4fef487]
- Updated dependencies [48d257a]
- Updated dependencies [0c0c0b3]
- Updated dependencies [0d2c085]
- Updated dependencies [40acf9b]
- Updated dependencies [9222aeb]
- Updated dependencies [8dfcb11]
- Updated dependencies [9f73965]
- Updated dependencies [e2aceaf]
- Updated dependencies [411e483]
- Updated dependencies [8ba77a7]
- Updated dependencies [fdff8a4]
- Updated dependencies [eb173f1]
- Updated dependencies [4f26d59]
- Updated dependencies [25f3454]
- Updated dependencies [a85c85f]
- Updated dependencies [7b3ae3f]
- Updated dependencies [a166433]
- Updated dependencies [26735b5]
- Updated dependencies [443d8ec]
- Updated dependencies [5c9eec4]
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
- Updated dependencies [075711d]
- Updated dependencies [ac34802]
- Updated dependencies [0054544]
- Updated dependencies [269683f]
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
- Updated dependencies [d1a034f]
- Updated dependencies [5c56081]
- Updated dependencies [fd65bc6]
- Updated dependencies [023ba40]
- Updated dependencies [ea7a7c9]
- Updated dependencies [26535e0]
- Updated dependencies [e030615]
- Updated dependencies [6392f60]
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
  - @ai-sdk/anthropic@2.0.0

## 3.0.0-beta.15

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10
  - @ai-sdk/anthropic@2.0.0-beta.13

## 3.0.0-beta.14

### Patch Changes

- f418dd7: Added anthropic provider defined tool support to amazon bedrock
- Updated dependencies [f418dd7]
- Updated dependencies [27deb4d]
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

- Updated dependencies [57edfcb]
- Updated dependencies [383cbfa]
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
- Updated dependencies [0571b98]
- Updated dependencies [39a4fab]
- Updated dependencies [d1a034f]
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 3.0.0-beta.1

### Patch Changes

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

## 3.0.0-alpha.15

### Patch Changes

- Updated dependencies [48d257a]
- Updated dependencies [8ba77a7]
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 3.0.0-alpha.14

### Patch Changes

- Updated dependencies [b5da06a]
- Updated dependencies [63f9e9b]
- Updated dependencies [2e13791]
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

- Updated dependencies [4fef487]
- Updated dependencies [9222aeb]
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
- Updated dependencies [a571d6e]
- Updated dependencies [a8c8bd5]
- Updated dependencies [7979f7f]
- Updated dependencies [41fa418]
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14

## 3.0.0-canary.14

### Patch Changes

- Updated dependencies [957b739]
- Updated dependencies [9bd5ab5]
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13

## 3.0.0-canary.13

### Patch Changes

- d9209ca: fix (image-model): `specificationVersion: v1` -> `v2`
- Updated dependencies [7b3ae3f]
- Updated dependencies [0ff02bb]
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13

## 3.0.0-canary.12

### Patch Changes

- Updated dependencies [9bf7291]
- Updated dependencies [4617fab]
- Updated dependencies [e030615]
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 3.0.0-canary.11

### Patch Changes

- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- Updated dependencies [66962ed]
- Updated dependencies [9301f86]
- Updated dependencies [a3f768e]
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
- Updated dependencies [95857aa]
- Updated dependencies [7ea4132]
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 3.0.0-canary.8

### Patch Changes

- Updated dependencies [5d142ab]
- Updated dependencies [b6b43c7]
- Updated dependencies [8aa9e20]
- Updated dependencies [3795467]
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7

## 3.0.0-canary.7

### Patch Changes

- fa49207: feat(providers/openai-compatible): convert to providerOptions
- 26735b5: chore(embedding-model): add v2 interface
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
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 3.0.0-canary.6

### Patch Changes

- 97ea26f: chore(providers/bedrock): convert to providerOptions
- 97ea26f: chore(providers/bedrock): use camelCase for providerOptions
- Updated dependencies [411e483]
- Updated dependencies [79457bd]
- Updated dependencies [ad80501]
- Updated dependencies [1766ede]
- Updated dependencies [f10304b]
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

- Updated dependencies [a166433]
- Updated dependencies [abf9a79]
- Updated dependencies [9f95b35]
- Updated dependencies [0a87932]
- Updated dependencies [6dc848c]
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2

## 3.0.0-canary.2

### Patch Changes

- Updated dependencies [c57e248]
- Updated dependencies [33f4a6a]
  - @ai-sdk/provider@2.0.0-canary.1
  - @ai-sdk/provider-utils@3.0.0-canary.2

## 3.0.0-canary.1

### Patch Changes

- Updated dependencies [060370c]
- Updated dependencies [0c0c0b3]
- Updated dependencies [63d791d]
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

- Updated dependencies [ed012d2]
- Updated dependencies [3a58a2e]
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/provider@1.0.6

## 1.1.1

### Patch Changes

- Updated dependencies [e7a9ec9]
- Updated dependencies [0a699f1]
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

- Updated dependencies [90fb95a]
- Updated dependencies [e6dfef4]
- Updated dependencies [6636db6]
  - @ai-sdk/provider-utils@2.0.7

## 1.0.7

### Patch Changes

- Updated dependencies [19a2ce7]
- Updated dependencies [19a2ce7]
- Updated dependencies [6337688]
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
- Updated dependencies [aa98cdb]
- Updated dependencies [1486128]
- Updated dependencies [7b937c5]
- Updated dependencies [3b1b69a]
- Updated dependencies [811a317]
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

- Updated dependencies [03313cd]
- Updated dependencies [3be7c1c]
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

- Updated dependencies [4bd27a9]
- Updated dependencies [845754b]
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

- Updated dependencies [9614584]
- Updated dependencies [0762a22]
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
- Updated dependencies [2b9da0f0]
- Updated dependencies [a5b58845]
- Updated dependencies [4aa8deb3]
- Updated dependencies [13b27ec6]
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
- Updated dependencies [5edc6110]
- Updated dependencies [5edc6110]
- Updated dependencies [5edc6110]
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
