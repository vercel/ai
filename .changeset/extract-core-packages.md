---
'ai': patch
'@ai-sdk/core': patch
'@ai-sdk/provider-utils': patch
'@ai-sdk/provider-utils-core': patch
---

feat(core): publish `@ai-sdk/core` and `@ai-sdk/provider-utils-core` so consumers can use the AI SDK v7 core engine without `zod`, `@ai-sdk/gateway`, UI helpers, or realtime dependencies while keeping `ai` and `@ai-sdk/provider-utils` unchanged
