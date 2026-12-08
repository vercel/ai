---
'@ai-sdk/cohere': patch
---

feat(cohere): add safety mode, citation, strict tools, logprobs and priority options for chat models

Cohere chat models accept the new provider options `safetyMode`, `citationOptions`, `strictTools`, `logprobs` and `priority` through `providerOptions.cohere`. Log probabilities are returned in `providerMetadata.cohere.logprobs` for `generateText` and `streamText`. `cohereModelCapabilities()` reports which models accept each option.
