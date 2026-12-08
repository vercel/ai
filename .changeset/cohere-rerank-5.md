---
'@ai-sdk/cohere': patch
---

feat(cohere): add Rerank 5 models and relevant spans

The `rerank-v5.0-pro` and `rerank-v5.0-fast` model IDs are now listed. The new `relevantSpans` provider option makes Rerank 5 models return the passages of each document that are most relevant to the query. The spans are available in `providerMetadata.cohere.relevantSpans`.
