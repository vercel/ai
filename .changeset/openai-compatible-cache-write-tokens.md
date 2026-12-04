---
'@ai-sdk/openai-compatible': patch
---

fix(provider/openai-compatible): map `prompt_tokens_details.cache_write_tokens` to `inputTokens.cacheWrite` and subtract cache write tokens from `inputTokens.noCache`
