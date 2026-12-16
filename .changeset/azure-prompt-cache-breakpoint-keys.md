---
'@ai-sdk/openai': patch
'@ai-sdk/azure': patch
---

fix(azure): read `promptCacheBreakpoint` on messages and content parts under both `providerOptions.azure` and `providerOptions.openai` for Azure OpenAI Responses models. A breakpoint under `openai` was ignored, so it was not sent.
