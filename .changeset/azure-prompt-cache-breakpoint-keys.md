---
'@ai-sdk/openai': patch
'@ai-sdk/azure': patch
---

fix(azure): read `promptCacheBreakpoint` on messages and content parts under both `providerOptions.azure` and `providerOptions.openai` for Azure OpenAI models. Responses models ignored a breakpoint under `openai`, and chat models ignored one under `azure`, so the breakpoint was not sent.
