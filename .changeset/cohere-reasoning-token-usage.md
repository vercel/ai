---
'@ai-sdk/cohere': patch
---

fix(cohere): report reasoning tokens in the usage

Cohere reports the reasoning tokens of a response in `usage.tokens.reasoning_tokens`, but they were not mapped. `usage.outputTokenDetails.reasoningTokens` was always `undefined` and `textTokens` included the reasoning tokens. Reasoning tokens are now reported, and excluded from the text tokens.
