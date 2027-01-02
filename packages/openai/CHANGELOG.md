# @ai-sdk/openai

## 3.0.151

### Patch Changes

- 7d6f745: fix(openai): preserve Code Interpreter calls and outputs in follow-up Responses requests when `store` is false

## 3.0.150

### Patch Changes

- ec5ec0e: fix(azure): read `promptCacheBreakpoint` on messages and content parts under both `providerOptions.azure` and `providerOptions.openai` for Azure OpenAI Responses models. A breakpoint under `openai` was ignored, so it was not sent.
- 6ab4428: fix(openai): leave prompt cache breakpoints out of requests to models that do not support them. OpenAI rejects `prompt_cache_breakpoint` on models before GPT-5.6, so a prompt with a `promptCacheBreakpoint` failed with a 400 error on those models. The breakpoints are now removed and a warning is returned. Model IDs that are not recognized as OpenAI models, such as custom deployment names, are not affected.

## 3.0.149

### Patch Changes

- e2da4bf: Add OpenAI Responses API audio understanding support for `gpt-6.3-astra`.
- 1813680: Add the GPT-6.3 Astra model ID to OpenAI and AI Gateway.
- 54d2aab: Add OpenAI Responses API video understanding support for `gpt-6.3-astra`.

## 3.0.148

### Patch Changes

- d97e656: Omit the submitted request body from errors raised by OpenAI streams before output begins.

## 3.0.147

### Patch Changes

- 9e7f32b: fix(openai): accept OpenAI Responses stream events larger than 64 MiB

  `createEventSourceResponseHandler` has a new `maxEventSize` option. The OpenAI Responses language model uses it to accept events of up to 512 MiB, because `response.completed` repeats every output item, including base64 image generation results. Streams with several large generated images exceeded the default limit and failed after all images were delivered.

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69

## 3.0.146

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68

## 3.0.145

### Patch Changes

- 4acbcc9: feat(openai): add GPT-6.2 Astra and GPT-6.2 Sol model support

## 3.0.144

### Patch Changes

- 7be5eed: fix(openai): send `additionalTools` definitions only for tools registered in the request

  `additionalTools` entries can come from replayed, client-supplied conversation history. The Responses provider now uses an entry only to select a tool registered in the call's `tools` and sends the definition derived from that tool: its description, input schema, `strict` setting, and `deferLoading` option instead of the values in the history. Entries for tools that are not registered are dropped with a warning, and a namespace entry loads only the registered tools it names.

- Updated dependencies [d59eee0]
  - @ai-sdk/provider-utils@4.0.67

## 3.0.143

### Patch Changes

- 61c32d9: feat(openai): support Responses contextManagement and compaction items

## 3.0.142

### Patch Changes

- 5a14668: feat(openai): add positioned additionalTools and accept custom and namespace tools
- 5a14668: feat(openai): support ordered 'additional_tools' from tool results

## 3.0.141

### Patch Changes

- cbfe771: Support positioned Responses API format updates so changing structured output schemas can preserve earlier reasoning and prompt cache reuse. Add a stable request-level text format override and expose prompt cache comparison diagnostics for generation and streaming results.

## 3.0.140

### Patch Changes

- e38b209: Avoid repeating the complete parallel-tool wrapper input in every expanded tool call's metadata while preserving wrapper reconstruction for follow-up Responses API requests.
- Updated dependencies [88bb257]
  - @ai-sdk/provider-utils@4.0.66

## 3.0.139

### Patch Changes

- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65

## 3.0.138

### Patch Changes

- c6d995a: fix(openai): surface Chat Completions refusals as text content

  The Chat Completions model ignored `message.refusal` (non-streaming) and `delta.refusal` (streaming). When the model refused to answer, `content` was `null`, so the AI SDK returned empty text with a `stop` finish reason and silently dropped the refusal. Refusal text is now emitted as text content in both `generateText` and `streamText` results, and it is emitted in addition to content when the API returns both. A refusal with a `stop` finish reason is now reported as a `content-filter` finish reason, matching the Anthropic provider and the Responses API.

- 98eb47b: fix(openai,openai-compatible): surface refusal logprobs and openai-compatible refusals

  `@ai-sdk/openai`: Chat Completions responses that contain a refusal can return `logprobs.refusal` next to `logprobs.content`. The provider previously read only `logprobs.content`, so `providerMetadata.openai.logprobs` was empty or missing for refusals. Refusal logprobs are now included in emission order (content logprobs followed by refusal logprobs) in both `generateText` and `streamText`.

  Streaming logprobs are now collected across all chunks in `streamText`: previously only the logprobs of the last streamed chunk were reported. This applies to content logprobs as well, so `providerMetadata.openai.logprobs` now contains the logprobs of every streamed token instead of only the last chunk's tokens. Explicitly empty logprobs (`logprobs: { content: [], refusal: null }`) are reported as an empty array, as before.

  A refusal that arrives in the same streamed chunk as the `finish_reason` is now taken into account: such a response is reported with a `content-filter` finish reason instead of `stop`.

  `@ai-sdk/openai-compatible`: Chat Completions responses that carry `message.refusal` (non-streaming) or `delta.refusal` (streaming) were ignored, so providers such as OpenAI served through `createOpenAICompatible` lost the refusal text and reported an empty `stop` response. Refusals are now returned as text content after any content text, and a non-empty refusal with a `stop` finish reason is reported as a `content-filter` finish reason. This also applies when the refusal and the finish reason arrive in the same streamed chunk. Non-string refusals (for example `refusal: false` from servers that use booleans) are ignored instead of failing the response.

- c21fadf: fix(openai): handle refusal content parts in the Responses API

  The Responses API returns a `refusal` content part instead of `output_text` when the model declines a request. The response schema rejected these parts, so non-streaming calls failed with an `APICallError` ("Invalid JSON response"), and streamed `response.refusal.delta` / `response.refusal.done` events were dropped, producing empty text. Refusal content parts and stream events are now parsed: the refusal explanation is surfaced as text and the finish reason is mapped to `content-filter`. When the response also contains a client-side function call, the finish reason stays `tool-calls` so the tools are still executed.

## 3.0.137

### Patch Changes

- afde897: feat(openai): support GPT Image 2.6 models with `complexity`, markup-guided edits (`markup`), animated GIF output (`outputFormat: 'gif'`, `frameCount`, `frameDurationMs`), and `safetyIdentifier` for image models

## 3.0.136

### Patch Changes

- d900e58: fix(openai): preserve valid JSON string tool arguments and serialize BigInt and cycles in tool calls and results, retaining malformed argument replay fallbacks
- d900e58: Forward `languages` and `keywords` transcription hints as repeated multipart fields instead of silently dropping them.
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/provider-utils@4.0.64

## 3.0.135

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63

## 3.0.134

### Patch Changes

- 84a2231: fix(openai): report unfinished web searches as tool errors
- 84a2231: Report failed and incomplete web searches as tool errors instead of successful tool results in OpenAI Responses API calls.

## 3.0.133

### Patch Changes

- 90fad7b: feat(openai): add GPT-6.1 Terra model support
- 529492f: Fix `gpt-transcribe` REST transcription. Requests with OpenAI provider options now use `response_format: 'json'` for `gpt-transcribe` and dated `gpt-4o-mini-transcribe` snapshots, which reject `verbose_json`. `durationInSeconds` is read from `usage.seconds` when a duration-billed response has no top-level `duration`.

## 3.0.132

### Patch Changes

- 766eebd: add azure.tools.toolSearch and support azure provider options on responses function tools

## 3.0.131

### Patch Changes

- 6afa8a8: Defer validation schema construction until first use to reduce provider import time.
- aad3b66: feat(openai): support 12h prompt cache writes and cache prewarming
- Updated dependencies [1183cc4]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62

## 3.0.130

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61

## 3.0.129

### Patch Changes

- 739e9f6: Restore raw OpenAI custom-tool input deltas for consumers that forward them to Responses API clients. Mark streamed input with `inputEncoding: 'text'` so UI clients can display it progressively without JSON parsing. Preserve the encoding when partial UI messages are saved and resumed. Final provider tool-call inputs remain JSON-encoded.
- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/provider-utils@4.0.60

## 3.0.128

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59

## 3.0.127

### Patch Changes

- 347b939: fix(openai): send assistant text with content instead of an item reference when its reasoning was removed

  With reasoning models, pruning reasoning (e.g. `pruneMessages({ reasoning: 'all' })`) caused follow-up requests to fail with "Item 'msg\_...' of type 'message' was provided without its required 'reasoning' item". Assistant text parts are now only sent as item references, or with their item id, when they are preceded by reasoning in the same assistant message.

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58

## 3.0.126

### Patch Changes

- e8ce454: fix(openai): JSON-encode custom tool input deltas for progressive UI updates

## 3.0.125

### Patch Changes

- ce4202b: fix(openai): replay web search results when response storage is disabled
- fde0b6c: fix(openai): classify Responses stream errors with null codes

## 3.0.124

### Patch Changes

- d131a3b: fix(openai): rewrite recursive Zod schemas that use `allOf` wrappers

## 3.0.123

### Patch Changes

- f56545c: feat(openai): add support for ultrafast service tier

## 3.0.122

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57

## 3.0.121

### Patch Changes

- 4972874: feat(openai): add GPT-6.1 Sol model support

## 3.0.120

### Patch Changes

- 29dc427: fix(provider-utils): preserve streamed tool calls with unreliable IDs and indices
- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56

## 3.0.119

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55

## 3.0.118

### Patch Changes

- 0fb3a22: The OpenAI Responses provider now accepts `providerOptions.openai.reasoningEffortUpdate` on empty system messages and sends each update at its position in the conversation. This lets applications change reasoning effort during a conversation while preserving the prompt prefix for caching.

## 3.0.117

### Patch Changes

- a3e970b: fix(openai): expose Chat Completions audio transcripts as generated text
- f7f36d2: chore: enable dead code lint rules
- 57256a0: fix(openai): preserve retryability for early stream errors
- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/provider-utils@4.0.54

## 3.0.116

### Patch Changes

- ad8de8d: fix(openai): accept `incomplete` function_call and custom_tool_call items on the Responses stream, so a call truncated by `max_output_tokens` finishes with `length` instead of a `TypeValidationError`
- 0b9d00b: feat: GPT-6 Sol and Luna model IDs
- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/provider-utils@4.0.53

## 3.0.115

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52

## 3.0.114

### Patch Changes

- e53d917: fix(openai): preserve provider file references in Responses tool results

## 3.0.113

### Patch Changes

- 90757ce: fix(openai): report apply patch responses with a tool-calls finish reason

## 3.0.112

### Patch Changes

- 1336501: fix(openai): return an AI SDK error for empty chat completion choices
- Updated dependencies [1a4dbb1]
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/provider-utils@4.0.51

## 3.0.111

### Patch Changes

- 1f75808: Include explicit message item types in Azure AI Foundry Responses requests.
- 65150c2: feat(openai): add GPT Image 2.5 Flare and Sunburst model IDs

## 3.0.110

### Patch Changes

- 447ba18: feat(openai): add async tool calling
- 46c6820: Add `xhigh` and `max` quality support for GPT Image 2.5 Flare and Sunburst in image generation, image editing, and the Responses API image generation tool.

## 3.0.109

### Patch Changes

- 7f3b8f0: feat(openai): add GPT-6 reasoning configuration updates

## 3.0.108

### Patch Changes

- 019eec8: feat(openai): add support for the gpt-6-astra

## 3.0.107

### Patch Changes

- 8844beb: fix(openai): flatten mid-stream Responses error events
- cf1ba03: fix(openai): preserve complete Responses API raw usage objects

## 3.0.106

### Patch Changes

- 85ba0b0: Preserve explicit prompt cache breakpoints on scalar Responses tool results.

## 3.0.105

### Patch Changes

- Updated dependencies [cc23556]
  - @ai-sdk/provider-utils@4.0.50

## 3.0.104

### Patch Changes

- 426c9b3: Normalize non-object replayed Chat Completions tool arguments to empty objects.
- 34d045d: Fix Responses history serialization for regular functions named `tool_search`.

## 3.0.103

### Patch Changes

- 9a521b9: Split OpenAI and Azure OpenAI embedding requests by a conservative UTF-8 byte budget derived from their aggregate token limit, in addition to input count limits.
- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49

## 3.0.102

### Patch Changes

- 087d7e2: Signal schema-invalid known Responses stream events and preserve the error finish reason.

## 3.0.101

### Patch Changes

- 313a441: Prevent negative text output token counts when providers report reasoning tokens. Perplexity reasoning tokens are now treated as separate from completion tokens.
- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48

## 3.0.100

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47

## 3.0.99

### Patch Changes

- f40afcf: fix(openai): expand internal parallel tool call wrappers from the Responses API while preserving stateful continuation and streaming fallbacks

## 3.0.98

### Patch Changes

- 91880b9: fix(openai): support built-in and provider-defined tools in the Responses `allowedTools` option

  `allowedTools` emitted every allow-list entry as `{ type: 'function', name }`, but OpenAI identifies
  built-in tools by type. Allow-listing a declared provider-defined tool (web search, image generation,
  MCP, custom, ...) therefore failed with `Tool choice '<name>' not found in 'tools' parameter`. Entries
  are now derived from the declared tool, including the MCP server label and custom tool name.

  Tools that OpenAI cannot allow-list (the tool search tool, deferred tools, and namespaced tools) are
  dropped from the allow-list with a warning, and an error is thrown if that would leave the allow-list
  empty rather than silently sending an unrestricted request.

  Ambiguous names are now reported instead of resolved silently. A name that matches both a declared tool
  and another tool's provider tool name resolves to the declared tool and warns; a provider tool name
  shared by several tools in the same request (two MCP servers, for example) is dropped with a warning.
  A name that matches no declared tool keeps its existing behavior and is now warned about.

## 3.0.97

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46

## 3.0.96

### Patch Changes

- 64facff: Reconstruct provider-executed shell calls when continuing OpenAI Responses with storage disabled.

## 3.0.95

### Patch Changes

- bdb46fe: Avoid duplicate MCP approval request references when continuing stored OpenAI Responses.

## 3.0.94

### Patch Changes

- d3247d7: Keep client-executed function calls paired with their outputs when chaining OpenAI Responses with a previous response ID.
- Updated dependencies [b2a4d5a]
  - @ai-sdk/provider-utils@4.0.45

## 3.0.93

### Patch Changes

- f471a1c: Accept `serviceTier: 'fast'` on OpenAI chat and responses models. OpenAI renamed priority processing to Fast mode and accepts `service_tier: 'fast'` and `'priority'` interchangeably, so `'fast'` is now passed through verbatim and gated on the same model capability as `'priority'`.
- Updated dependencies [2171d15]
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/provider-utils@4.0.44

## 3.0.92

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43

## 3.0.91

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42

## 3.0.90

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41

## 3.0.89

### Patch Changes

- 23632b1: Add blocked domain filters to the OpenAI and Azure Responses API web search tools.

## 3.0.88

### Patch Changes

- 8100830: Apply reasoning, service tier, and image defaults to recognizable future OpenAI model family versions.

## 3.0.87

### Patch Changes

- 2f11af1: Preserve stored tool search output item IDs from provider metadata.

## 3.0.86

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40

## 3.0.85

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39

## 3.0.84

### Patch Changes

- 356918c: feat(provider/openai): add GPT-5.6 reasoning and prompt cache controls

## 3.0.83

### Patch Changes

- 34b5acc: feat(provider/openai,provider/gateway): add gpt-5.6 model ids
- Updated dependencies [e1af05f]
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/provider-utils@4.0.38

## 3.0.82

### Patch Changes

- bef93ae: fix(security): prevent streaming tool calls from finalizing on parsable partial JSON

  Streaming tool call arguments were finalized using `isParsableJson()` as a heuristic for completion. If partial accumulated JSON happened to be valid JSON before all chunks arrived, the tool call would be executed with incomplete arguments. Tool call finalization now only occurs in `flush()` after the stream is fully consumed.

- 327642b: fix: more precise default message for tool execution denial
- ae00aeb: fix(openai): throw retryable errors for OpenAI stream failures before output starts
- Updated dependencies [d559de9]
  - @ai-sdk/provider-utils@4.0.37

## 3.0.81

### Patch Changes

- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36

## 3.0.80

### Patch Changes

- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35

## 3.0.79

### Patch Changes

- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/provider-utils@4.0.34

## 3.0.78

### Patch Changes

- 64a701d: Return a helpful error when the Responses stream parser receives Chat Completions chunks.

## 3.0.77

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33

## 3.0.76

### Patch Changes

- 2ee1700: feat(openai): add support for web_search_call.results include option
- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/provider-utils@4.0.32

## 3.0.75

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 3.0.74

### Patch Changes

- 466544d: feat(openai): add orchestration token usage details to Responses API usage

## 3.0.73

### Patch Changes

- 1274c07: fix(provider/openai): send client-executed tool calls as full function_call items in the Responses API so they pair with their function_call_output by call_id

## 3.0.72

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30

## 3.0.71

### Patch Changes

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29

## 3.0.70

### Patch Changes

- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28

## 3.0.69

### Patch Changes

- 9a55f6d: feat(openai): add namespaces for tool definitions

## 3.0.68

### Patch Changes

- c65c952: fix(openai): round-trip `namespace` on function_call input items

  When `tool_search` dispatches a deferred tool, the resulting `function_call` carries a `namespace` field identifying which deferred-tool group the model picked. `#14789` preserved this on the read side (`providerMetadata.openai.namespace`), but the write side still serialized `function_call` input items without `namespace`. Multi-step / multi-turn conversations then failed with `Missing namespace for function_call '<name>'. ... Round-trip the model's function_call item with its namespace field included.`

  `convert-to-openai-responses-input.ts` now reads `namespace` from `providerOptions.openai.namespace` (or `providerMetadata.openai.namespace`) on `tool-call` parts and includes it on the serialized `function_call` item, mirroring how `itemId` is round-tripped.

## 3.0.67

### Patch Changes

- c679fec: feat(provider/azure):web search tool in the Azure OpenAI Responses API.

## 3.0.66

### Patch Changes

- c82ab42: feat(openai): forward `web_search_call.action.queries` from Responses API

## 3.0.65

### Patch Changes

- eb52378: fix(openai): skip passing reasoning items when using previous response id

## 3.0.64

### Patch Changes

- b7ed8bd: feat(openai): add opt-in pass-through for unsupported file media types

## 3.0.63

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27

## 3.0.62

### Patch Changes

- 65edcca: feat: add allowedTools provider option for OpenAI Responses

## 3.0.61

### Patch Changes

- b93f9b4: feat(provider/openai): forward imageDetail providerOptions on tool-result image content

## 3.0.60

### Patch Changes

- 6dcd8e6: feat(openai): add GPT-5.5 chat model IDs

## 3.0.59

### Patch Changes

- 38966ab: fix(openai, openai-compatible): only send null content for assistant messages with tool calls

## 3.0.58

### Patch Changes

- 2370948: feat(openai): preserve `namespace` on function_call output items

## 3.0.57

### Patch Changes

- d33e7cc: chore(provider/openai): add type for image model options for type-safe processing

## 3.0.56

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26

## 3.0.55

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [a727da4]
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10

## 3.0.54

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- 408a2ad: patch - send content: null instead of empty string for tool-only assistant messages
- c71ad14: feat(provider/openai): add gpt-image-2 model support
- Updated dependencies [a7f3c72]
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 3.0.53

### Patch Changes

- 953385d: fix(openai): default undefined tool-call input to empty object before serializing tool arguments

## 3.0.52

### Patch Changes

- d42076d: Add AI Gateway hint to provider READMEs

## 3.0.51

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23

## 3.0.50

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22

## 3.0.49

### Patch Changes

- bc01093: fix(openai): support file-url parts in tool output content

## 3.0.48

### Patch Changes

- 9c548de: Add `gpt-5.4-mini`, `gpt-5.4-mini-2026-03-17`, `gpt-5.4-nano`, and `gpt-5.4-nano-2026-03-17` models.
- bcb04df: fix(openai): preserve raw finish reason for failed responses stream events

  Handle `response.failed` chunks in Responses API streaming so `finishReason.raw` is preserved from `incomplete_details.reason` (e.g. `max_output_tokens`), and map failed-without-reason cases to unified `error` instead of `other`.

## 3.0.47

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21

## 3.0.46

### Patch Changes

- 75fc0e7: feat(openai): add new tool search tool

## 3.0.45

### Patch Changes

- 023088c: feat(provider/openai): add `gpt-5.3-chat-latest`

## 3.0.44

### Patch Changes

- f4a734a: fix(provider/openai): drop reasoning parts without encrypted content when store: false

## 3.0.43

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20

## 3.0.42

### Patch Changes

- 2589004: feat(provider/openai): add GPT-5.4 model support

## 3.0.41

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19

## 3.0.40

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18

## 3.0.39

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17

## 3.0.38

### Patch Changes

- 64a8fae: chore: remove obsolete model IDs for Anthropic, Google, OpenAI, xAI

## 3.0.37

### Patch Changes

- 58bc42d: feat(provider/openai): support custom tools with alias mapping
- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16

## 3.0.36

### Patch Changes

- 53bdfa5: fix(openai): allow null/undefined type in streaming tool call deltas

  Azure AI Foundry and Mistral deployed on Azure omit the `type` field in
  streaming tool_calls deltas. The chat stream parser now accepts a missing
  `type` field (treating it as `"function"`) instead of throwing
  `InvalidResponseDataError: Expected 'function' type.`

  Fixes #12770

## 3.0.35

### Patch Changes

- 5e18272: fix(openai): include reasoning parts without itemId when encrypted_content is present

  When `providerOptions.openai.itemId` is absent on a reasoning content part,
  the converter now uses `encrypted_content` as a fallback instead of silently
  skipping the part with a warning. The OpenAI Responses API accepts reasoning
  items without an `id` when `encrypted_content` is supplied, enabling
  multi-turn reasoning even when item IDs are stripped from provider options.

  Also makes the `id` field optional on the `OpenAIResponsesReasoning` type to
  reflect that the API does not require it.

  Fixes #12853

## 3.0.34

### Patch Changes

- 66a374c: Support `phase` parameter on Responses API message items. The `phase` field (`'commentary'` or `'final_answer'`) is returned by models like `gpt-5.3-codex` on assistant message output items and must be preserved when sending follow-up requests. The phase value is available in `providerMetadata.openai.phase` on text parts and is automatically included on assistant messages sent back to the API.

## 3.0.33

### Patch Changes

- 624e651: Added missing model IDs to OpenAIChatModelId, OpenAIResponsesModelId, OpenAIImageModelId, OpenAISpeechModelId, OpenAITranscriptionModelId, and OpenAICompletionModelId types for better autocomplete support.

## 3.0.32

### Patch Changes

- 0c9395b: feat(provider/openai): add `gpt-5.3-codex`

## 3.0.31

### Patch Changes

- d5f7312: fix(openai): change web search tool action to be optional

## 3.0.30

### Patch Changes

- ff12133: feat(provider/openai): support native skills and hosted shell

## 3.0.29

### Patch Changes

- e2ee705: feat: differentiate text vs image input tokens

## 3.0.28

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15

## 3.0.27

### Patch Changes

- 99fbed8: feat: normalize provider specific model options type names and ensure they are exported

## 3.0.26

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/provider-utils@4.0.14

## 3.0.25

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/provider-utils@4.0.13

## 3.0.24

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12

## 3.0.23

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6

## 3.0.22

### Patch Changes

- 1524271: chore: add skill information to README files

## 3.0.21

### Patch Changes

- 2c70b90: chore: update provider docs

## 3.0.20

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10

## 3.0.19

### Patch Changes

- 04c89b1: Provide Responses API providerMetadata types at the message / reasoning level.

  - Export the following types for use in client code:
    - `OpenaiResponsesProviderMetadata`
    - `OpenaiResponsesReasoningProviderMetadata`
    - `AzureResponsesProviderMetadata`
    - `AzureResponsesReasoningProviderMetadata`

## 3.0.18

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 3.0.17

### Patch Changes

- 4218f86: fix(openai): preserve tool id for apply patch tool

## 3.0.16

### Patch Changes

- 2b8369d: chore: add docs to package dist

## 3.0.15

### Patch Changes

- 8dc54db: chore: add src folders to package bundle

## 3.0.14

### Patch Changes

- d21d016: feat(openai): add o4-mini model to OpenAIChatModelId type

## 3.0.13

### Patch Changes

- 000fa96: fix(openai): filter duplicate items when passing conversationID

## 3.0.12

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/provider-utils@4.0.8

## 3.0.11

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7

## 3.0.10

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3

## 3.0.9

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5

## 3.0.8

### Patch Changes

- 330bd92: Fix Responses `code_interpreter` annotations and add typed providerMetadata

  - Align Responses API `code_interpreter` annotation types with the official spec.
  - Add tests to ensure the overlapping parts of the Zod schemas used by `doGenerate` and `doStream` stay in sync.
  - Export the following types for use in client code:
    - `OpenaiResponsesTextProviderMetadata`
    - `OpenaiResponsesSourceDocumentProviderMetadata`
    - `AzureResponsesTextProviderMetadata`
    - `AzureResponsesSourceDocumentProviderMetadata`

## 3.0.7

### Patch Changes

- 89202fb: fix(openai/azure): passing response_format correctly

## 3.0.6

### Patch Changes

- dc87517: Fix handling of `image-url` tool result content type in OpenAI Responses API conversion

## 3.0.5

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/provider-utils@4.0.4

## 3.0.4

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3

## 3.0.3

### Patch Changes

- 55cd1a4: fix(azure): allow 'azure' as a key for providerOptions

## 3.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 3.0.1

### Patch Changes

- 29264a3: feat: add MCP tool approval
- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1

## 3.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- 4920119: fix the "incomplete_details" key from nullable to nullish for openai compatibility
- 0adc679: feat(provider): shared spec v3
- 92c6241: feat(openai): additional settings for file search tool
- 88fc415: feat(openai): add the new provider 'apply_patch' tool
- 817e601: fix(openai); fix url_citation schema in chat api
- dae2185: fix(openai): extract meta data from first chunk that contains any
- 046aa3b: feat(provider): speech model v3 spec
- f1277fe: feat(provider/openai): send assistant text and tool call parts as reference ids when store: true
- 8d9e8ad: chore(provider): remove generics from EmbeddingModelV3

  Before

  ```ts
  model.textEmbeddingModel("my-model-id");
  ```

  After

  ```ts
  model.embeddingModel("my-model-id");
  ```

- 60f4775: fix: remove code for unsuported o1-mini and o1-preview models
- 9a51b92: support OPENAI_BASE_URL env
- d64ece9: enables image_generation capabilities in the Azure provider through the Responses API.
- 2625a04: feat(openai); update spec for mcp approval
- 2e86082: feat(provider/openai): `OpenAIChatLanguageModelOptions` type

  ```ts
  import { openai, type OpenAIChatLanguageModelOptions } from "@ai-sdk/openai";
  import { generateText } from "ai";

  await generateText({
    model: openai.chat("gpt-4o"),
    prompt: "Invent a new holiday and describe its traditions.",
    providerOptions: {
      openai: {
        user: "user-123",
      } satisfies OpenAIChatLanguageModelOptions,
    },
  });
  ```

- 0877683: feat(provider/openai): support conversations api
- d0f1baf: feat(openai): Add support for 'promptCacheRetention: 24h' for gpt5.1 series
- 831b6cc: feat(openai): adding provider mcp tool for openai
- 95f65c2: chore: use import \* from zod/v4
- edc5548: feat(provider/openai): automatically add reasoning.encrypted_content include when store = false
- 954c356: feat(openai): allow custom names for provider-defined tools
- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- 77f2b20: enables code_interpreter and file_search capabilities in the Azure provider through the Responses API
- 0c4822d: feat: `EmbeddingModelV3`
- 73d9883: chore(openai): enable strict json by default
- d2039d7: feat(provider/openai): add GPT 5.1 Codex Max to OpenAI Responses model IDs list
- 88edc28: feat (provider/openai): include more image generation response metadata
- e8109d3: feat: tool execution approval
- ed329cb: feat: `Provider-V3`
- 3bd2689: feat: extended token usage
- 1cad0ab: feat: add provider version to user-agent header
- e85fa2f: feat(openai): add sources in web-search actions
- 423ba08: Set the annotations from the Responses API to doStream
- 401f561: fix(provider/openai): fix web search tool input types
- 4122d2a: feat(provider/openai): add gpt-5-codex model id
- 0153bfa: fix(openai): fix parameter exclusion logic
- 8dac895: feat: `LanguageModelV3`
- 304222e: Add streaming support for apply_patch partial diffs.
- 23f132b: fix: error schema for Responses API
- 1d0de66: refactoring(provider/openai): simplify code
- 000e87b: fix(provider/openai): add providerExecuted flag to tool start chunks
- 2c0a758: chore(openai): add JSDoc to responses options
- 1b982e6: feat(openai): preserve file_id when converting file citations
- b82987c: feat(openai): support openai code-interpreter annotations
- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- b681d7d: feat: expose usage tokens for 'generateImage' function
- 79b4e46: feat(openai): add 'gpt-5.1' modelID
- 3997a42: feat(provider/openai): local shell tool
- 348fd10: fix(openai): treat unknown models as reasoning
- 9061dc0: feat: image editing
- fe49278: feat(provider/openai): only send item references for reasoning when store: true
- cb4d238: The built in Code Interpreter tool input code is streamed in `tool-input-<start/delta/end>` chunks.
- 357cfd7: feat(provider/openai): add new model IDs `gpt-image-1-mini`, `gpt-5-pro`, `gpt-5-pro-2025-10-06`
- 38a4035: added support for external_web_access parameter on web_search tool
- 40d5419: feat(openai): add `o3-deep-research` and `o4-mini-deep-research` models
- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- 2b0caef: feat(provider/openai): preview image generation results
- b60d2e2: fix(openai): allow open_page action type url to be nullish
- fd47df5: fix(openai): revised_prompt sometimes returns null, causing errors
- 4616b86: chore: update zod peer depenedency version
- 7756857: fix(provider/openai): add truncation parameter support for Responses API
- cad6445: feat(openai); adding OpenAI's new shell tool
- 64aa48f: Azure OpenAI enabled web-search-preview
- 0b9fdd5: fix(provider/openai): end reasoning parts earlier
- 61c52dc: feat (provider/openai): add gpt-image-1.5 model support
- ef739fa: fix(openai): refactor apply-patch tool
- 3220329: fix openai responses input: process all provider tool outputs (shell/apply_patch) so parallel tool results aren’t dropped and apply_patch outputs are forwarded.
- d270a5d: chore(openai): update tests for apply-patch tool to use snapshots
- f18ef7f: feat(openai): add gpt-5.2 models
- 21e20c0: feat(provider): transcription model v3 spec
- 522f6b8: feat: `ImageModelV3`
- 484aa93: Add 'default' as service tier
- 88574c1: Change `isReasoningModel` detection from blocklist to allowlist and add override option
- 68c6187: feat(provider/openai): support file and image tool results
- 3794514: feat: flexible tool output content support
- cbf52cd: feat: expose raw finish reason
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- 5648ec0: Add GPT-5.2 support for non-reasoning parameters (temperature, topP, logProbs) when reasoningEffort is none.
- 78f813e: fix(openai): allow temperature etc setting when reasoning effort is none for gpt-5.1
- 40dc7fa: fix(openai): change find action type to find_in_page action type
- 0273b74: fix(openai): add support for sources type 'api'
- 5bf101a: feat(provider/openai): add support for OpenAI xhigh reasoning effort
- 1bd7d32: feat: tool-specific strict mode
- d86b52f: distinguish between OpenAI and Azure in Responses API providerMetadata
- 95f65c2: chore: load zod schemas lazily
- 59561f8: fix(openai); fix url_citation schema in chat api
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 3.0.0-beta.112

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 3.0.0-beta.111

### Patch Changes

- 304222e: Add streaming support for apply_patch partial diffs.

## 3.0.0-beta.110

### Patch Changes

- 2625a04: feat(openai); update spec for mcp approval
- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 3.0.0-beta.109

### Patch Changes

- cbf52cd: feat: expose raw finish reason
- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 3.0.0-beta.108

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 3.0.0-beta.107

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55

## 3.0.0-beta.106

### Patch Changes

- 9061dc0: feat: image editing
- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28

## 3.0.0-beta.105

### Patch Changes

- 88574c1: Change `isReasoningModel` detection from blocklist to allowlist and add override option

## 3.0.0-beta.104

### Patch Changes

- 61c52dc: feat (provider/openai): add gpt-image-1.5 model support

## 3.0.0-beta.103

### Patch Changes

- 366f50b: chore(provider): add deprecated textEmbeddingModel and textEmbedding aliases
- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 3.0.0-beta.102

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52

## 3.0.0-beta.101

### Patch Changes

- 3220329: fix openai responses input: process all provider tool outputs (shell/apply_patch) so parallel tool results aren’t dropped and apply_patch outputs are forwarded.
- 5648ec0: Add GPT-5.2 support for non-reasoning parameters (temperature, topP, logProbs) when reasoningEffort is none.

## 3.0.0-beta.100

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51

## 3.0.0-beta.99

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50

## 3.0.0-beta.98

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49

## 3.0.0-beta.97

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48

## 3.0.0-beta.96

### Patch Changes

- 817e601: fix(openai); fix url_citation schema in chat api
- 59561f8: fix(openai); fix url_citation schema in chat api

## 3.0.0-beta.95

### Patch Changes

- 40dc7fa: fix(openai): change find action type to find_in_page action type

## 3.0.0-beta.94

### Patch Changes

- f18ef7f: feat(openai): add gpt-5.2 models

## 3.0.0-beta.93

### Patch Changes

- d2039d7: feat(provider/openai): add GPT 5.1 Codex Max to OpenAI Responses model IDs list

## 3.0.0-beta.92

### Patch Changes

- 5bf101a: feat(provider/openai): add support for OpenAI xhigh reasoning effort

## 3.0.0-beta.91

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47

## 3.0.0-beta.90

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46

## 3.0.0-beta.89

### Patch Changes

- 3bd2689: feat: extended token usage
- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 3.0.0-beta.88

### Patch Changes

- 92c6241: feat(openai): additional settings for file search tool

## 3.0.0-beta.87

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 3.0.0-beta.86

### Patch Changes

- 0153bfa: fix(openai): fix parameter exclusion logic

## 3.0.0-beta.85

### Patch Changes

- 78f813e: fix(openai): allow temperature etc setting when reasoning effort is none for gpt-5.1

## 3.0.0-beta.84

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24

## 3.0.0-beta.83

### Patch Changes

- ef739fa: fix(openai): refactor apply-patch tool

## 3.0.0-beta.82

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42

## 3.0.0-beta.81

### Patch Changes

- cad6445: feat(openai); adding OpenAI's new shell tool

## 3.0.0-beta.80

### Patch Changes

- b60d2e2: fix(openai): allow open_page action type url to be nullish

## 3.0.0-beta.79

### Patch Changes

- 1bd7d32: feat: tool-specific strict mode
- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23

## 3.0.0-beta.78

### Patch Changes

- 2c0a758: chore(openai): add JSDoc to responses options

## 3.0.0-beta.77

### Patch Changes

- d270a5d: chore(openai): update tests for apply-patch tool to use snapshots

## 3.0.0-beta.76

### Patch Changes

- 88edc28: feat (provider/openai): include more image generation response metadata

## 3.0.0-beta.75

### Patch Changes

- 73d9883: chore(openai): enable strict json by default

## 3.0.0-beta.74

### Patch Changes

- 88fc415: feat(openai): add the new provider 'apply_patch' tool

## 3.0.0-beta.73

### Patch Changes

- 544d4e8: chore(specification): rename v3 provider defined tool to provider tool
- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22

## 3.0.0-beta.72

### Patch Changes

- 954c356: feat(openai): allow custom names for provider-defined tools
- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21

## 3.0.0-beta.71

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38

## 3.0.0-beta.70

### Patch Changes

- 457318b: chore(provider,ai): switch to SharedV3Warning and unified warnings
- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 3.0.0-beta.69

### Patch Changes

- 1d0de66: refactoring(provider/openai): simplify code

## 3.0.0-beta.68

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

## 3.0.0-beta.67

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 3.0.0-beta.66

### Patch Changes

- d86b52f: distinguish between OpenAI and Azure in Responses API providerMetadata

## 3.0.0-beta.65

### Patch Changes

- 38a4035: added support for external_web_access parameter on web_search tool

## 3.0.0-beta.64

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 3.0.0-beta.63

### Patch Changes

- 423ba08: Set the annotations from the Responses API to doStream

## 3.0.0-beta.62

### Patch Changes

- 64aa48f: Azure OpenAI enabled web-search-preview

## 3.0.0-beta.61

### Patch Changes

- 23f132b: fix: error schema for Responses API

## 3.0.0-beta.60

### Patch Changes

- 0877683: feat(provider/openai): support conversations api

## 3.0.0-beta.59

### Patch Changes

- d0f1baf: feat(openai): Add support for 'promptCacheRetention: 24h' for gpt5.1 series

## 3.0.0-beta.58

### Patch Changes

- 79b4e46: feat(openai): add 'gpt-5.1' modelID

## 3.0.0-beta.57

### Patch Changes

- b681d7d: feat: expose usage tokens for 'generateImage' function
- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 3.0.0-beta.56

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32

## 3.0.0-beta.55

### Patch Changes

- 831b6cc: feat(openai): adding provider mcp tool for openai

## 3.0.0-beta.54

### Patch Changes

- 40d5419: feat(openai): add `o3-deep-research` and `o4-mini-deep-research` models

## 3.0.0-beta.53

### Patch Changes

- dae2185: fix(openai): extract meta data from first chunk that contains any

## 3.0.0-beta.52

### Patch Changes

- 348fd10: fix(openai): treat unknown models as reasoning

## 3.0.0-beta.51

### Patch Changes

- b82987c: feat(openai): support openai code-interpreter annotations

## 3.0.0-beta.50

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 3.0.0-beta.49

### Patch Changes

- 0273b74: fix(openai): add support for sources type 'api'

## 3.0.0-beta.48

### Patch Changes

- 60f4775: fix: remove code for unsuported o1-mini and o1-preview models

## 3.0.0-beta.47

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30

## 3.0.0-beta.46

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 3.0.0-beta.45

### Patch Changes

- fd47df5: fix(openai): revised_prompt sometimes returns null, causing errors

## 3.0.0-beta.44

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28

## 3.0.0-beta.43

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 3.0.0-beta.42

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 3.0.0-beta.41

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 3.0.0-beta.40

### Patch Changes

- 1b982e6: feat(openai): preserve file_id when converting file citations

## 3.0.0-beta.39

### Patch Changes

- 0c3b58b: fix(provider): add specificationVersion to ProviderV3
- Updated dependencies [0c3b58b]
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 3.0.0-beta.38

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 3.0.0-beta.37

### Patch Changes

- e85fa2f: feat(openai): add sources in web-search actions

## 3.0.0-beta.36

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22

## 3.0.0-beta.35

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21

## 3.0.0-beta.34

### Patch Changes

- Updated dependencies [fca786b]
  - @ai-sdk/provider-utils@4.0.0-beta.20

## 3.0.0-beta.33

### Patch Changes

- 7756857: fix(provider/openai): add truncation parameter support for Responses API

## 3.0.0-beta.32

### Patch Changes

- 3794514: feat: flexible tool output content support
- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - @ai-sdk/provider@3.0.0-beta.8

## 3.0.0-beta.31

### Patch Changes

- Updated dependencies [81d4308]
  - @ai-sdk/provider@3.0.0-beta.7
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 3.0.0-beta.30

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17

## 3.0.0-beta.29

### Patch Changes

- 0b9fdd5: fix(provider/openai): end reasoning parts earlier

## 3.0.0-beta.28

### Patch Changes

- 401f561: fix(provider/openai): fix web search tool input types

## 3.0.0-beta.27

### Patch Changes

- f1277fe: feat(provider/openai): send assistant text and tool call parts as reference ids when store: true

## 3.0.0-beta.26

### Patch Changes

- edc5548: feat(provider/openai): automatically add reasoning.encrypted_content include when store = false

## 3.0.0-beta.25

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16

## 3.0.0-beta.24

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15

## 3.0.0-beta.23

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14

## 3.0.0-beta.22

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13

## 3.0.0-beta.21

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12

## 3.0.0-beta.20

### Patch Changes

- 68c6187: feat(provider/openai): support file and image tool results

## 3.0.0-beta.19

### Patch Changes

- 484aa93: Add 'default' as service tier

## 3.0.0-beta.18

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- 95f65c2: chore: load zod schemas lazily
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11

## 3.0.0-beta.17

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - @ai-sdk/provider@3.0.0-beta.6
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 2.1.0-beta.16

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9

## 2.1.0-beta.15

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8

## 2.1.0-beta.14

### Patch Changes

- 000e87b: fix(provider/openai): add providerExecuted flag to tool start chunks

## 2.1.0-beta.13

### Patch Changes

- 357cfd7: feat(provider/openai): add new model IDs `gpt-image-1-mini`, `gpt-5-pro`, `gpt-5-pro-2025-10-06`

## 2.1.0-beta.12

### Patch Changes

- 046aa3b: feat(provider): speech model v3 spec
- e8109d3: feat: tool execution approval
- 21e20c0: feat(provider): transcription model v3 spec
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.5
  - @ai-sdk/provider-utils@3.1.0-beta.7

## 2.1.0-beta.11

### Patch Changes

- 0adc679: feat(provider): shared spec v3
- 2b0caef: feat(provider/openai): preview image generation results
- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - @ai-sdk/provider@2.1.0-beta.4

## 2.1.0-beta.10

### Patch Changes

- d64ece9: enables image_generation capabilities in the Azure provider through the Responses API.

## 2.1.0-beta.9

### Patch Changes

- 9a51b92: support OPENAI_BASE_URL env

## 2.1.0-beta.8

### Patch Changes

- 4122d2a: feat(provider/openai): add gpt-5-codex model id
- 3997a42: feat(provider/openai): local shell tool
- cb4d238: The built in Code Interpreter tool input code is streamed in `tool-input-<start/delta/end>` chunks.

## 2.1.0-beta.7

### Patch Changes

- 77f2b20: enables code_interpreter and file_search capabilities in the Azure provider through the Responses API
- 8dac895: feat: `LanguageModelV3`
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies [8dac895]
  - @ai-sdk/provider-utils@3.1.0-beta.5
  - @ai-sdk/provider@2.1.0-beta.3

## 2.1.0-beta.6

### Patch Changes

- fe49278: feat(provider/openai): only send item references for reasoning when store: true

## 2.1.0-beta.5

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4

## 2.1.0-beta.4

### Patch Changes

- ed329cb: feat: `Provider-V3`
- 522f6b8: feat: `ImageModelV3`
- Updated dependencies
  - @ai-sdk/provider@2.1.0-beta.2
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 2.1.0-beta.3

### Patch Changes

- 2e86082: feat(provider/openai): `OpenAIChatLanguageModelOptions` type

  ```ts
  import { openai, type OpenAIChatLanguageModelOptions } from "@ai-sdk/openai";
  import { generateText } from "ai";

  await generateText({
    model: openai.chat("gpt-4o"),
    prompt: "Invent a new holiday and describe its traditions.",
    providerOptions: {
      openai: {
        user: "user-123",
      } satisfies OpenAIChatLanguageModelOptions,
    },
  });
  ```

## 2.1.0-beta.2

### Patch Changes

- 4920119: fix the "incomplete_details" key from nullable to nullish for openai compatibility
- 0c4822d: feat: `EmbeddingModelV3`
- 1cad0ab: feat: add provider version to user-agent header
- Updated dependencies [0c4822d]
  - @ai-sdk/provider@2.1.0-beta.1
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 2.1.0-beta.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1

## 2.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - @ai-sdk/provider@2.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 2.0.32

### Patch Changes

- 1cf857d: fix(provider/openai): remove provider-executed tools from chat completions model
- 01de47f: feat(provider/openai): rework file search tool

## 2.0.31

### Patch Changes

- bb94467: feat(provider/openai): add maxToolCalls provider option
- 4a2b70e: feat(provider/openai): send item references for provider-executed tool results
- 643711d: feat (provider/openai): provider defined image generation tool support

## 2.0.30

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9

## 2.0.29

### Patch Changes

- 4235eb3: feat(provider/openai): code interpreter tool calls and results

## 2.0.28

### Patch Changes

- 4c2bb77: fix (provider/openai): send sources action as include
- 561e8b0: fix (provider/openai): fix code interpreter tool in doGenerate

## 2.0.27

### Patch Changes

- 2338c79: feat (provider/openai): add jsdoc for openai tools

## 2.0.26

### Patch Changes

- 5819aec: fix (provider/openai): only send tool calls finish reason for tools that are not provider-executed
- af8c6bb: feat (provider/openai): add web_search tool

## 2.0.25

### Patch Changes

- fb45ade: fix timestamp granularities support for openai transcription

## 2.0.24

### Patch Changes

- ad57512: fix(provider/openai): safe practice to include filename and fileExtension to avoid `experimental_transcribe` fails with valid Buffer
- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8

## 2.0.23

### Patch Changes

- a9a61b7: Add serviceTier to provider metadata for OpenAI responses

## 2.0.22

### Patch Changes

- 0e272ae: fix(provider/openai): make file_citation annotation fields optional for responses api compatibility
- Updated dependencies [886e7cd]
  - @ai-sdk/provider-utils@3.0.7

## 2.0.21

### Patch Changes

- d18856a: fix(provider/openai): support websearch tool results without query property
- 15271d6: fix(provider/openai): do not set `response_format` to `verbose_json` if model is `gpt-4o-transcribe` or `gpt-4o-mini-transcribe`

  These two models do not support it:
  https://platform.openai.com/docs/api-reference/audio/createTranscription#audio_createtranscription-response_format

- Updated dependencies [1b5a3d3]
  - @ai-sdk/provider-utils@3.0.6

## 2.0.20

### Patch Changes

- 974de40: fix(provider/ai): do not set `.providerMetadata.openai.logprobs` to an array of empty arrays when using `streamText()`

## 2.0.19

### Patch Changes

- Updated dependencies [0857788]
  - @ai-sdk/provider-utils@3.0.5

## 2.0.18

### Patch Changes

- 5e47d00: Support Responses API input_file file_url passthrough for PDFs.

  This adds:

  - file_url variant to OpenAIResponses user content
  - PDF URL mapping to input_file with file_url in Responses converter
  - PDF URL support in supportedUrls to avoid auto-download

## 2.0.17

### Patch Changes

- 70bb696: fix(provider/openai): correct web search tool input

## 2.0.16

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4

## 2.0.15

### Patch Changes

- a4bef93: feat(provider/openai): expose web search queries in responses api
- 6ed34cb: refactor(openai): consolidate model config into `getResponsesModelConfig()`

  https://github.com/vercel/ai/pull/8038

## 2.0.14

### Patch Changes

- 7f47105: fix(provider/openai): support file_citation annotations in responses api

## 2.0.13

### Patch Changes

- ddc9d99: Implements `logprobs` for OpenAI `providerOptions` and `providerMetaData` in `OpenAIResponsesLanguageModel`

  You can now set `providerOptions.openai.logprobs` when using `generateText()` and retrieve logprobs from the response via `result.providerMetadata?.openai`

## 2.0.12

### Patch Changes

- ec336a1: feat(provider/openai): add response_format to be supported by default
- 2935ec7: fix(provider/openai): exclude gpt-5-chat from reasoning model
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3

## 2.0.11

### Patch Changes

- 097b452: feat(openai, azure): add configurable file ID prefixes for Responses API

  - Added `fileIdPrefixes` option to OpenAI Responses API configuration
  - Azure OpenAI now supports `assistant-` prefixed file IDs (replacing previous `file-` prefix support)
  - OpenAI maintains backward compatibility with default `file-` prefix
  - File ID detection is disabled when `fileIdPrefixes` is undefined, gracefully falling back to base64 processing

- 87cf954: feat(provider/openai): add support for prompt_cache_key
- a3d98a9: feat(provider/openai): add support for safety_identifier
- 110d167: fix(openai): add missing file_search_call handlers in responses streaming
- 8d3c747: chore(openai): remove deprecated GPT-4.5-preview models and improve autocomplete control
- Updated dependencies [38ac190]
  - @ai-sdk/provider-utils@3.0.2

## 2.0.10

### Patch Changes

- a274b01: refactor(provider/openai): restructure files
- b48e0ff: feat(provider/openai): add code interpreter tool (responses api)

## 2.0.9

### Patch Changes

- 8f8a521: fix(providers): use convertToBase64 for Uint8Array image parts to produce valid data URLs; keep mediaType normalization and URL passthrough

## 2.0.8

### Patch Changes

- 57fb959: feat(openai): add verbosity parameter support for chat api
- 2a3fbe6: allow `minimal` in `reasoningEffort` for openai chat

## 2.0.7

### Patch Changes

- 4738f18: feat(openai): add flex processing support for gpt-5 models
- 013d747: feat(openai): add verbosity parameter support for responses api
- 35feee8: feat(openai): add priority processing support for gpt-5 models

## 2.0.6

### Patch Changes

- ad2255f: chore(docs): added gpt 5 models + removed deprecated models
- 64bcb66: feat(provider/openai): models ids on chat
- 1d42ff2: feat(provider/openai): models ids

## 2.0.5

### Patch Changes

- 6753a2e: feat(examples): add gpt-5 model examples and e2e tests
- 6cba06a: feat (provider/openai): add reasoning model config

## 2.0.4

### Patch Changes

- c9e0f52: Files from the OpenAI Files API are now supported, mirroring functionality of OpenAI Chat and Responses API, respectively. Also, the AI SDK supports URLs for PDFs in the responses API the same way it did for completions.

## 2.0.3

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1

## 2.0.2

### Patch Changes

- 63e2016: fix(openai): missing url citations from web search tools

## 2.0.1

### Patch Changes

- bc45e29: feat(openai): add file_search_call support to responses api

## 2.0.0

### Major Changes

- d5f588f: AI SDK 5
- cc62234: chore (provider/openai): switch default to openai responses api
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

- efc3a62: fix (provider/openai): default strict mode to false

### Patch Changes

- 948b755: chore(providers/openai): convert to providerOptions
- d63bcbc: feat (provider/openai): o4 updates for responses api
- 3bd3c0b: chore(providers/openai): update embedding model to use providerOptions
- 5d959e7: refactor: updated openai + anthropic tool use server side
- 0eee6a8: Fix streaming and reconstruction of reasoning summary parts
- 177526b: chore(providers/openai-transcription): switch to providerOptions
- 2f542fa: Add reasoning-part-finish parts for reasoning models in the responses API
- c15dfbf: feat (providers/openai): add gpt-image-1 model id to image settings
- 3b1ea10: adding support for gpt-4o-search-preview and handling unsupported parameters
- e2aceaf: feat: add raw chunk support
- d2af019: feat (providers/openai): add gpt-4.1 models
- eb173f1: chore (providers): remove model shorthand deprecation warnings
- 209256d: Add missing file_search tool support to OpenAI Responses API
- faea29f: fix (provider/openai): multi-step reasoning with text
- 7032dc5: feat(openai): add priority processing service tier support
- 870c5c0: feat (providers/openai): add o3 and o4-mini models
- db72adc: chore(providers/openai): update completion model to use providerOptions
- a166433: feat: add transcription with experimental_transcribe
- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- 8d12da5: feat(provider/openai): add serviceTier option for flex processing
- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- d521cda: feat(openai): add file_search filters and update field names
- 66962ed: fix(packages): export node10 compatible types
- 442be08: fix: propagate openai transcription fixes
- 0059ee2: fix(openai): update file_search fields to match API changes
- 8493141: feat (providers/openai): add support for reasoning summaries
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- 0a87932: core (ai): change transcription model mimeType to mediaType
- 8aa9e20: feat: add speech with experimental_generateSpeech
- 4617fab: chore(embedding-models): remove remaining settings
- b5a0e32: fix (provider/openai): correct default for chat model strict mode
- 136819b: chore(providers/openai): re-introduce logprobs as providerMetadata
- 52ce942: chore(providers/openai): remove & enable strict compatibility by default
- db64cbe: fix (provider/openai): multi-step reasoning with tool calls
- b3c3450: feat (provider/openai): add support for encrypted_reasoning to responses api
- 48249c4: Do not warn if empty text is the first part of a reasoning sequence
- c7d3b2e: fix (provider/openai): push first reasoning chunk in output item added event
- ad2a3d5: feat(provider/openai): add missing reasoning models to responses API
- 9943464: feat(openai): add file_search_call.results support to include parameter
- 0fa7414: chore (provider/openai): standardize on itemId in provider metadata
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

- fa758ea: feat(provider/openai): add o3 & o4-mini with developer systemMessageMode
- d1a034f: feature: using Zod 4 for internal stuff
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- e497698: fix (provider/openai): handle responses api errors
- 928fadf: fix(providers/openai): logprobs for stream alongside completion model
- 0a87932: fix (provider/openai): increase transcription model resilience
- 5147e6e: chore(openai): remove simulateStreaming
- 06bac05: fix (openai): structure output for responses model
- 205077b: fix: improve Zod compatibility
- c2b92cc: chore(openai): remove legacy function calling
- 284353f: fix(providers/openai): zod parse error with function
- 6f231db: fix(providers): always use optional instead of mix of nullish for providerOptions
- f10304b: feat(tool-calling): don't require the user to have to pass parameters
- 4af5233: Fix PDF file parts when passed as a string url or Uint8Array
- 7df7a25: feat (providers/openai): support gpt-image-1 image generation
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0
  - @ai-sdk/provider@2.0.0

## 2.0.0-beta.16

### Patch Changes

- Updated dependencies [88a8ee5]
  - @ai-sdk/provider-utils@3.0.0-beta.10

## 2.0.0-beta.15

### Patch Changes

- 9943464: feat(openai): add file_search_call.results support to include parameter
- Updated dependencies [27deb4d]
  - @ai-sdk/provider@2.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 2.0.0-beta.14

### Patch Changes

- eb173f1: chore (providers): remove model shorthand deprecation warnings
- 7032dc5: feat(openai): add priority processing service tier support
- Updated dependencies [dd5fd43]
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 2.0.0-beta.13

### Patch Changes

- Updated dependencies [e7fcc86]
  - @ai-sdk/provider-utils@3.0.0-beta.7

## 2.0.0-beta.12

### Patch Changes

- d521cda: feat(openai): add file_search filters and update field names
- 0059ee2: fix(openai): update file_search fields to match API changes
- Updated dependencies [ac34802]
  - @ai-sdk/provider-utils@3.0.0-beta.6

## 2.0.0-beta.11

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.5

## 2.0.0-beta.10

### Patch Changes

- 0fa7414: chore (provider/openai): standardize on itemId in provider metadata
- 205077b: fix: improve Zod compatibility
- Updated dependencies [205077b]
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 2.0.0-beta.9

### Patch Changes

- faea29f: fix (provider/openai): multi-step reasoning with text

## 2.0.0-beta.8

### Patch Changes

- db64cbe: fix (provider/openai): multi-step reasoning with tool calls
- Updated dependencies [05d2819]
  - @ai-sdk/provider-utils@3.0.0-beta.3

## 2.0.0-beta.7

### Patch Changes

- 209256d: Add missing file_search tool support to OpenAI Responses API

## 2.0.0-beta.6

### Patch Changes

- 0eee6a8: Fix streaming and reconstruction of reasoning summary parts
- b5a0e32: fix (provider/openai): correct default for chat model strict mode
- c7d3b2e: fix (provider/openai): push first reasoning chunk in output item added event

## 2.0.0-beta.5

### Patch Changes

- 48249c4: Do not warn if empty text is the first part of a reasoning sequence
- e497698: fix (provider/openai): handle responses api errors

## 2.0.0-beta.4

### Patch Changes

- b3c3450: feat (provider/openai): add support for encrypted_reasoning to responses api
- ad2a3d5: feat(provider/openai): add missing reasoning models to responses API

## 2.0.0-beta.3

### Major Changes

- efc3a62: fix (provider/openai): default strict mode to false

## 2.0.0-beta.2

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 2.0.0-beta.1

### Major Changes

- cc62234: chore (provider/openai): switch default to openai responses api

### Patch Changes

- 5d959e7: refactor: updated openai + anthropic tool use server side
- Updated dependencies
  - @ai-sdk/provider@2.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 2.0.0-alpha.15

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 2.0.0-alpha.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 2.0.0-alpha.13

### Patch Changes

- Updated dependencies [68ecf2f]
  - @ai-sdk/provider@2.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 2.0.0-alpha.12

### Patch Changes

- 2f542fa: Add reasoning-part-finish parts for reasoning models in the responses API
- e2aceaf: feat: add raw chunk support
- Updated dependencies [e2aceaf]
  - @ai-sdk/provider@2.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 2.0.0-alpha.11

### Patch Changes

- 8d12da5: feat(provider/openai): add serviceTier option for flex processing
- Updated dependencies [c1e6647]
  - @ai-sdk/provider@2.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 2.0.0-alpha.10

### Patch Changes

- Updated dependencies [c4df419]
  - @ai-sdk/provider@2.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 2.0.0-alpha.9

### Patch Changes

- Updated dependencies [811dff3]
  - @ai-sdk/provider@2.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 2.0.0-alpha.8

### Patch Changes

- 4af5233: Fix PDF file parts when passed as a string url or Uint8Array
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - @ai-sdk/provider@2.0.0-alpha.8

## 2.0.0-alpha.7

### Patch Changes

- Updated dependencies [5c56081]
  - @ai-sdk/provider@2.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 2.0.0-alpha.6

### Patch Changes

- Updated dependencies [0d2c085]
  - @ai-sdk/provider@2.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 2.0.0-alpha.4

### Patch Changes

- Updated dependencies [dc714f3]
  - @ai-sdk/provider@2.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 2.0.0-alpha.3

### Patch Changes

- Updated dependencies [6b98118]
  - @ai-sdk/provider@2.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 2.0.0-alpha.2

### Patch Changes

- Updated dependencies [26535e0]
  - @ai-sdk/provider@2.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 2.0.0-alpha.1

### Patch Changes

- Updated dependencies [3f2f00c]
  - @ai-sdk/provider@2.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 2.0.0-canary.20

### Patch Changes

- Updated dependencies [faf8446]
  - @ai-sdk/provider-utils@3.0.0-canary.19

## 2.0.0-canary.19

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18

## 2.0.0-canary.18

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

- Updated dependencies [ea7a7c9]
  - @ai-sdk/provider-utils@3.0.0-canary.17

## 2.0.0-canary.17

### Patch Changes

- 52ce942: chore(providers/openai): remove & enable strict compatibility by default
- Updated dependencies [87b828f]
  - @ai-sdk/provider-utils@3.0.0-canary.16

## 2.0.0-canary.16

### Patch Changes

- 928fadf: fix(providers/openai): logprobs for stream alongside completion model
- 6f231db: fix(providers): always use optional instead of mix of nullish for providerOptions
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - @ai-sdk/provider@2.0.0-canary.14

## 2.0.0-canary.15

### Patch Changes

- 136819b: chore(providers/openai): re-introduce logprobs as providerMetadata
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

- 284353f: fix(providers/openai): zod parse error with function
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.14
  - @ai-sdk/provider@2.0.0-canary.13

## 2.0.0-canary.14

### Patch Changes

- fa758ea: feat(provider/openai): add o3 & o4-mini with developer systemMessageMode
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.12
  - @ai-sdk/provider-utils@3.0.0-canary.13

## 2.0.0-canary.13

### Patch Changes

- 177526b: chore(providers/openai-transcription): switch to providerOptions
- c15dfbf: feat (providers/openai): add gpt-image-1 model id to image settings
- 9bf7291: chore(providers/openai): enable structuredOutputs by default & switch to provider option
- 4617fab: chore(embedding-models): remove remaining settings
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 2.0.0-canary.12

### Patch Changes

- db72adc: chore(providers/openai): update completion model to use providerOptions
- 66962ed: fix(packages): export node10 compatible types
- 9301f86: refactor (image-model): rename `ImageModelV1` to `ImageModelV2`
- 7df7a25: feat (providers/openai): support gpt-image-1 image generation
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.11
  - @ai-sdk/provider@2.0.0-canary.10

## 2.0.0-canary.11

### Patch Changes

- 8493141: feat (providers/openai): add support for reasoning summaries
- Updated dependencies [e86be6f]
  - @ai-sdk/provider@2.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.10

## 2.0.0-canary.10

### Patch Changes

- 3bd3c0b: chore(providers/openai): update embedding model to use providerOptions
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.8
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 2.0.0-canary.9

### Patch Changes

- d63bcbc: feat (provider/openai): o4 updates for responses api
- d2af019: feat (providers/openai): add gpt-4.1 models
- 870c5c0: feat (providers/openai): add o3 and o4-mini models
- 06bac05: fix (openai): structure output for responses model

## 2.0.0-canary.8

### Patch Changes

- 8aa9e20: feat: add speech with experimental_generateSpeech
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.8
  - @ai-sdk/provider@2.0.0-canary.7

## 2.0.0-canary.7

### Patch Changes

- 26735b5: chore(embedding-model): add v2 interface
- 443d8ec: feat(embedding-model-v2): add response body field
- fd65bc6: chore(embedding-model-v2): rename rawResponse to response
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.6
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 2.0.0-canary.6

### Patch Changes

- 948b755: chore(providers/openai): convert to providerOptions
- 3b1ea10: adding support for gpt-4o-search-preview and handling unsupported parameters
- 442be08: fix: propagate openai transcription fixes
- 5147e6e: chore(openai): remove simulateStreaming
- c2b92cc: chore(openai): remove legacy function calling
- f10304b: feat(tool-calling): don't require the user to have to pass parameters
- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.6

## 2.0.0-canary.5

### Patch Changes

- Updated dependencies [6f6bb89]
  - @ai-sdk/provider@2.0.0-canary.4
  - @ai-sdk/provider-utils@3.0.0-canary.5

## 2.0.0-canary.4

### Patch Changes

- Updated dependencies [d1a1aa1]
  - @ai-sdk/provider@2.0.0-canary.3
  - @ai-sdk/provider-utils@3.0.0-canary.4

## 2.0.0-canary.3

### Patch Changes

- a166433: feat: add transcription with experimental_transcribe
- 0a87932: core (ai): change transcription model mimeType to mediaType
- 0a87932: fix (provider/openai): increase transcription model resilience
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/provider@2.0.0-canary.2

## 2.0.0-canary.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@2.0.0-canary.1
  - @ai-sdk/provider-utils@3.0.0-canary.2

## 2.0.0-canary.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.1

## 2.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5

### Patch Changes

- Updated dependencies [d5f588f]
  - @ai-sdk/provider-utils@3.0.0-canary.0
  - @ai-sdk/provider@2.0.0-canary.0

## 1.3.6

### Patch Changes

- Updated dependencies [28be004]
  - @ai-sdk/provider-utils@2.2.3

## 1.3.5

### Patch Changes

- 52ed95f: fix (provider/openai): force web search tool
- Updated dependencies [b01120e]
  - @ai-sdk/provider-utils@2.2.2

## 1.3.4

### Patch Changes

- b520dba: feat (provider/openai): add chatgpt-4o-latest model

## 1.3.3

### Patch Changes

- 24befd8: feat (provider/openai): add instructions to providerOptions

## 1.3.2

### Patch Changes

- db15028: feat (provider/openai): expose type for validating OpenAI responses provider options

## 1.3.1

### Patch Changes

- Updated dependencies [f10f0fa]
  - @ai-sdk/provider-utils@2.2.1

## 1.3.0

### Minor Changes

- 5bc638d: AI SDK 4.2

### Patch Changes

- Updated dependencies [5bc638d]
  - @ai-sdk/provider@1.1.0
  - @ai-sdk/provider-utils@2.2.0

## 1.2.8

### Patch Changes

- 9f4f1bc: feat (provider/openai): pdf support for chat language models

## 1.2.7

### Patch Changes

- Updated dependencies [d0c4659]
  - @ai-sdk/provider-utils@2.1.15

## 1.2.6

### Patch Changes

- Updated dependencies [0bd5bc6]
  - @ai-sdk/provider@1.0.12
  - @ai-sdk/provider-utils@2.1.14

## 1.2.5

### Patch Changes

- 2e1101a: feat (provider/openai): pdf input support
- Updated dependencies [2e1101a]
  - @ai-sdk/provider@1.0.11
  - @ai-sdk/provider-utils@2.1.13

## 1.2.4

### Patch Changes

- 523f128: feat (provider/openai): add strictSchemas option to responses model

## 1.2.3

### Patch Changes

- Updated dependencies [1531959]
  - @ai-sdk/provider-utils@2.1.12

## 1.2.2

### Patch Changes

- e3a389e: feat (provider/openai): support responses api

## 1.2.1

### Patch Changes

- e1d3d42: feat (ai): expose raw response body in generateText and generateObject
- Updated dependencies [e1d3d42]
  - @ai-sdk/provider@1.0.10
  - @ai-sdk/provider-utils@2.1.11

## 1.2.0

### Minor Changes

- ede6d1b: feat (provider/azure): Add Azure image model support

## 1.1.15

### Patch Changes

- d8216f8: feat (provider/openai): add gpt-4.5-preview to model id set

## 1.1.14

### Patch Changes

- Updated dependencies [ddf9740]
  - @ai-sdk/provider@1.0.9
  - @ai-sdk/provider-utils@2.1.10

## 1.1.13

### Patch Changes

- Updated dependencies [2761f06]
  - @ai-sdk/provider@1.0.8
  - @ai-sdk/provider-utils@2.1.9

## 1.1.12

### Patch Changes

- ea159cb: chore (provider/openai): remove default streaming simulation for o1

## 1.1.11

### Patch Changes

- Updated dependencies [2e898b4]
  - @ai-sdk/provider-utils@2.1.8

## 1.1.10

### Patch Changes

- Updated dependencies [3ff4ef8]
  - @ai-sdk/provider-utils@2.1.7

## 1.1.9

### Patch Changes

- c55b81a: fix (provider/openai): fix o3-mini streaming

## 1.1.8

### Patch Changes

- 161be90: fix (provider/openai): fix model id typo

## 1.1.7

### Patch Changes

- 0a2f026: feat (provider/openai): add o3-mini

## 1.1.6

### Patch Changes

- d89c3b9: feat (provider): add image model support to provider specification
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

- 3a58a2e: feat (ai/core): throw NoImageGeneratedError from generateImage when no predictions are returned.
- Updated dependencies
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/provider@1.0.6

## 1.1.1

### Patch Changes

- e7a9ec9: feat (provider-utils): include raw value in json parse results
- Updated dependencies
  - @ai-sdk/provider-utils@2.1.1
  - @ai-sdk/provider@1.0.5

## 1.1.0

### Minor Changes

- 62ba5ad: release: AI SDK 4.1

### Patch Changes

- Updated dependencies [62ba5ad]
  - @ai-sdk/provider-utils@2.1.0

## 1.0.20

### Patch Changes

- Updated dependencies [00114c5]
  - @ai-sdk/provider-utils@2.0.8

## 1.0.19

### Patch Changes

- 218d001: feat (provider): Add maxImagesPerCall setting to all image providers.

## 1.0.18

### Patch Changes

- fe816e4: fix (provider/openai): streamObject with o1

## 1.0.17

### Patch Changes

- ba62cf2: feat (provider/openai): automatically map maxTokens to max_completion_tokens for reasoning models
- 3c3fae8: fix (provider/openai): add o1-mini-2024-09-12 and o1-preview-2024-09-12 configurations

## 1.0.16

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.7

## 1.0.15

### Patch Changes

- f8c6acb: feat (provider/openai): automatically simulate streaming for reasoning models
- d0041f7: feat (provider/openai): improved system message support for reasoning models
- 4d2f97b: feat (provider/openai): improve automatic setting removal for reasoning models

## 1.0.14

### Patch Changes

- 19a2ce7: feat (ai/core): add aspectRatio and seed options to generateImage
- 6337688: feat: change image generation errors to warnings
- Updated dependencies
  - @ai-sdk/provider@1.0.4
  - @ai-sdk/provider-utils@2.0.6

## 1.0.13

### Patch Changes

- b19aa82: feat (provider/openai): add predicted outputs token usage

## 1.0.12

### Patch Changes

- a4241ff: feat (provider/openai): add o3 reasoning model support

## 1.0.11

### Patch Changes

- 5ed5e45: chore (config): Use ts-library.json tsconfig for no-UI libs.
- Updated dependencies [5ed5e45]
  - @ai-sdk/provider-utils@2.0.5
  - @ai-sdk/provider@1.0.3

## 1.0.10

### Patch Changes

- d4fad4e: fix (provider/openai): fix reasoning model detection

## 1.0.9

### Patch Changes

- 3fab0fb: feat (provider/openai): support reasoning_effort setting
- e956eed: feat (provider/openai): update model list and add o1
- 6faab13: feat (provider/openai): simulated streaming setting

## 1.0.8

### Patch Changes

- 09a9cab: feat (ai/core): add experimental generateImage function
- Updated dependencies [09a9cab]
  - @ai-sdk/provider@1.0.2
  - @ai-sdk/provider-utils@2.0.4

## 1.0.7

### Patch Changes

- Updated dependencies [0984f0b]
  - @ai-sdk/provider-utils@2.0.3

## 1.0.6

### Patch Changes

- a9a19cb: fix (provider/openai,groq): prevent sending duplicate tool calls

## 1.0.5

### Patch Changes

- fc18132: feat (ai/core): experimental output for generateText

## 1.0.4

### Patch Changes

- Updated dependencies [b446ae5]
  - @ai-sdk/provider@1.0.1
  - @ai-sdk/provider-utils@2.0.2

## 1.0.3

### Patch Changes

- b748dfb: feat (providers): update model lists

## 1.0.2

### Patch Changes

- Updated dependencies [c3ab5de]
  - @ai-sdk/provider-utils@2.0.1

## 1.0.1

### Patch Changes

- 5e6419a: feat (provider/openai): support streaming for reasoning models

## 1.0.0

### Major Changes

- 66060f7: chore (release): bump major version to 4.0
- 79644e9: chore (provider/openai): remove OpenAI facade
- 0d3d3f5: chore (providers): remove baseUrl option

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

- 79644e9: chore (provider/openai): remove OpenAI facade
- 0d3d3f5: chore (providers): remove baseUrl option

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

## 0.0.72

### Patch Changes

- 0bc4115: feat (provider/openai): support predicted outputs

## 0.0.71

### Patch Changes

- 54a3a59: fix (provider/openai): support object-json mode without schema

## 0.0.70

### Patch Changes

- 3b1b69a: feat: provider-defined tools
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.22
  - @ai-sdk/provider@0.0.26

## 0.0.69

### Patch Changes

- b9b0d7b: feat (ai): access raw request body
- Updated dependencies [b9b0d7b]
  - @ai-sdk/provider@0.0.25
  - @ai-sdk/provider-utils@1.0.21

## 0.0.68

### Patch Changes

- 741ca51: feat (provider/openai): support mp3 and wav audio inputs

## 0.0.67

### Patch Changes

- 39fccee: feat (provider/openai): provider name can be changed for 3rd party openai compatible providers

## 0.0.66

### Patch Changes

- 3f29c10: feat (provider/openai): support metadata field for distillation

## 0.0.65

### Patch Changes

- e8aed44: Add OpenAI cached prompt tokens to experimental_providerMetadata for generateText and streamText

## 0.0.64

### Patch Changes

- 5aa576d: feat (provider/openai): support store parameter for distillation

## 0.0.63

### Patch Changes

- Updated dependencies [d595d0d]
  - @ai-sdk/provider@0.0.24
  - @ai-sdk/provider-utils@1.0.20

## 0.0.62

### Patch Changes

- 7efa867: feat (provider/openai): simulated streaming for reasoning models

## 0.0.61

### Patch Changes

- 8132a60: feat (provider/openai): support reasoning token usage and max_completion_tokens

## 0.0.60

### Patch Changes

- Updated dependencies [273f696]
  - @ai-sdk/provider-utils@1.0.19

## 0.0.59

### Patch Changes

- a0991ec: feat (provider/openai): add o1-preview and o1-mini models

## 0.0.58

### Patch Changes

- e0c36bd: feat (provider/openai): support image detail

## 0.0.57

### Patch Changes

- d1aaeae: feat (provider/openai): support ai sdk image download

## 0.0.56

### Patch Changes

- 03313cd: feat (ai): expose response id, response model, response timestamp in telemetry and api
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.18
  - @ai-sdk/provider@0.0.23

## 0.0.55

### Patch Changes

- 28cbf2e: fix (provider/openai): support tool call deltas when arguments are sent in the first chunk

## 0.0.54

### Patch Changes

- 26515cb: feat (ai/provider): introduce ProviderV1 specification
- Updated dependencies [26515cb]
  - @ai-sdk/provider@0.0.22
  - @ai-sdk/provider-utils@1.0.17

## 0.0.53

### Patch Changes

- Updated dependencies [09f895f]
  - @ai-sdk/provider-utils@1.0.16

## 0.0.52

### Patch Changes

- d5b6a15: feat (provider/openai): support partial usage information

## 0.0.51

### Patch Changes

- Updated dependencies [d67fa9c]
  - @ai-sdk/provider-utils@1.0.15

## 0.0.50

### Patch Changes

- Updated dependencies [f2c025e]
  - @ai-sdk/provider@0.0.21
  - @ai-sdk/provider-utils@1.0.14

## 0.0.49

### Patch Changes

- f42d9bd: fix (provider/openai): support OpenRouter streaming errors

## 0.0.48

### Patch Changes

- Updated dependencies [6ac355e]
  - @ai-sdk/provider@0.0.20
  - @ai-sdk/provider-utils@1.0.13

## 0.0.47

### Patch Changes

- 4ffbaee: fix (provider/openai): fix strict flag for structured outputs with tools
- dd712ac: fix: use FetchFunction type to prevent self-reference
- Updated dependencies [dd712ac]
  - @ai-sdk/provider-utils@1.0.12

## 0.0.46

### Patch Changes

- 89b18ca: fix (ai/provider): send finish reason 'unknown' by default
- Updated dependencies [dd4a0f5]
  - @ai-sdk/provider@0.0.19
  - @ai-sdk/provider-utils@1.0.11

## 0.0.45

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.10
  - @ai-sdk/provider@0.0.18

## 0.0.44

### Patch Changes

- 029af4c: feat (ai/core): support schema name & description in generateObject & streamObject
- Updated dependencies [029af4c]
  - @ai-sdk/provider@0.0.17
  - @ai-sdk/provider-utils@1.0.9

## 0.0.43

### Patch Changes

- d58517b: feat (ai/openai): structured outputs
- c0a73ee: feat (provider/openai): add gpt-4o-2024-08-06 to list of supported models
- Updated dependencies [d58517b]
  - @ai-sdk/provider@0.0.16
  - @ai-sdk/provider-utils@1.0.8

## 0.0.42

### Patch Changes

- Updated dependencies [96aed25]
  - @ai-sdk/provider@0.0.15
  - @ai-sdk/provider-utils@1.0.7

## 0.0.41

### Patch Changes

- 7a2eb27: feat (provider/openai): make role nullish to enhance provider support
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.6

## 0.0.40

### Patch Changes

- Updated dependencies [a8d1c9e9]
  - @ai-sdk/provider-utils@1.0.5
  - @ai-sdk/provider@0.0.14

## 0.0.39

### Patch Changes

- Updated dependencies [4f88248f]
  - @ai-sdk/provider-utils@1.0.4

## 0.0.38

### Patch Changes

- 2b9da0f0: feat (core): support stopSequences setting.
- 909b9d27: feat (ai/openai): Support legacy function calls
- a5b58845: feat (core): support topK setting
- 4aa8deb3: feat (provider): support responseFormat setting in provider api
- 13b27ec6: chore (ai/core): remove grammar mode
- Updated dependencies
  - @ai-sdk/provider@0.0.13
  - @ai-sdk/provider-utils@1.0.3

## 0.0.37

### Patch Changes

- 89947fc5: chore (provider/openai): update model list for type-ahead support

## 0.0.36

### Patch Changes

- b7290943: feat (ai/core): add token usage to embed and embedMany
- Updated dependencies [b7290943]
  - @ai-sdk/provider@0.0.12
  - @ai-sdk/provider-utils@1.0.2

## 0.0.35

### Patch Changes

- Updated dependencies [d481729f]
  - @ai-sdk/provider-utils@1.0.1

## 0.0.34

### Patch Changes

- 5edc6110: feat (ai/core): add custom request header support
- Updated dependencies
  - @ai-sdk/provider@0.0.11
  - @ai-sdk/provider-utils@1.0.0

## 0.0.33

### Patch Changes

- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16

## 0.0.32

### Patch Changes

- 1b37b8b9: fix (@ai-sdk/openai): only send logprobs settings when logprobs are requested

## 0.0.31

### Patch Changes

- eba071dd: feat (@ai-sdk/azure): add azure openai completion support
- 1ea890fe: feat (@ai-sdk/azure): add azure openai completion support

## 0.0.30

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@0.0.15

## 0.0.29

### Patch Changes

- 4728c37f: feat (core): add text embedding model support to provider registry
- 7910ae84: feat (providers): support custom fetch implementations
- Updated dependencies [7910ae84]
  - @ai-sdk/provider-utils@0.0.14

## 0.0.28

### Patch Changes

- f9db8fd6: feat (@ai-sdk/openai): add parallelToolCalls setting

## 0.0.27

### Patch Changes

- fc9552ec: fix (@ai-sdk/azure): allow for nullish delta

## 0.0.26

### Patch Changes

- 7530f861: fix (@ai-sdk/openai): add internal dist to bundle

## 0.0.25

### Patch Changes

- 8b1362a7: chore (@ai-sdk/openai): expose models under /internal for reuse in other providers

## 0.0.24

### Patch Changes

- 0e78960c: fix (@ai-sdk/openai): make function name and arguments nullish

## 0.0.23

### Patch Changes

- a68fe74a: fix (@ai-sdk/openai): allow null tool_calls value.

## 0.0.22

### Patch Changes

- Updated dependencies [102ca22f]
  - @ai-sdk/provider@0.0.10
  - @ai-sdk/provider-utils@0.0.13

## 0.0.21

### Patch Changes

- fca7d026: feat (provider/openai): support streaming tool calls that are sent in one chunk
- Updated dependencies
  - @ai-sdk/provider@0.0.9
  - @ai-sdk/provider-utils@0.0.12

## 0.0.20

### Patch Changes

- a1d08f3e: fix (provider/openai): handle error chunks when streaming

## 0.0.19

### Patch Changes

- beb8b739: fix (provider/openai): return unknown finish reasons as unknown

## 0.0.18

### Patch Changes

- fb42e760: feat (provider/openai): send user message content as text when possible

## 0.0.17

### Patch Changes

- f39c0dd2: feat (provider): implement toolChoice support
- Updated dependencies [f39c0dd2]
  - @ai-sdk/provider@0.0.8
  - @ai-sdk/provider-utils@0.0.11

## 0.0.16

### Patch Changes

- 2b18fa11: fix (provider/openai): remove object type validation

## 0.0.15

### Patch Changes

- 24683b72: fix (providers): Zod is required dependency
- Updated dependencies [8e780288]
  - @ai-sdk/provider@0.0.7
  - @ai-sdk/provider-utils@0.0.10

## 0.0.14

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider@0.0.6
  - @ai-sdk/provider-utils@0.0.9

## 0.0.13

### Patch Changes

- 4e3c922: fix (provider/openai): introduce compatibility mode in which "stream_options" are not sent

## 0.0.12

### Patch Changes

- 6f48839: feat (provider/openai): add gpt-4o to the list of supported models
- 1009594: feat (provider/openai): set stream_options/include_usage to true when streaming
- 0f6bc4e: feat (ai/core): add embed function
- Updated dependencies [0f6bc4e]
  - @ai-sdk/provider@0.0.5
  - @ai-sdk/provider-utils@0.0.8

## 0.0.11

### Patch Changes

- Updated dependencies [325ca55]
  - @ai-sdk/provider@0.0.4
  - @ai-sdk/provider-utils@0.0.7

## 0.0.10

### Patch Changes

- Updated dependencies [276f22b]
  - @ai-sdk/provider-utils@0.0.6

## 0.0.9

### Patch Changes

- Updated dependencies [41d5736]
  - @ai-sdk/provider@0.0.3
  - @ai-sdk/provider-utils@0.0.5

## 0.0.8

### Patch Changes

- Updated dependencies [56ef84a]
  - @ai-sdk/provider-utils@0.0.4

## 0.0.7

### Patch Changes

- 0833e19: Allow optional content to support Fireworks function calling.

## 0.0.6

### Patch Changes

- d6431ae: ai/core: add logprobs support (thanks @SamStenner for the contribution)
- 25f3350: ai/core: add support for getting raw response headers.
- Updated dependencies
  - @ai-sdk/provider@0.0.2
  - @ai-sdk/provider-utils@0.0.3

## 0.0.5

### Patch Changes

- eb150a6: ai/core: remove scaling of setting values (breaking change). If you were using the temperature, frequency penalty, or presence penalty settings, you need to update the providers and adjust the setting values.
- Updated dependencies [eb150a6]
  - @ai-sdk/provider-utils@0.0.2
  - @ai-sdk/provider@0.0.1

## 0.0.4

### Patch Changes

- c6fc35b: Add custom header and OpenAI project support.

## 0.0.3

### Patch Changes

- ab60b18: Simplified model construction by directly calling provider functions. Add create... functions to create provider instances.

## 0.0.2

### Patch Changes

- 2bff460: Fix build for release.

## 0.0.1

### Patch Changes

- 7b8791d: Support streams with 'chat.completion' objects.
- 7b8791d: Rename baseUrl to baseURL. Automatically remove trailing slashes.
- Updated dependencies [7b8791d]
  - @ai-sdk/provider-utils@0.0.1
