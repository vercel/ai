---
'@ai-sdk/openai': patch
'@ai-sdk/provider-utils': patch
---

refactor(openai): read typed `providerOptions` without runtime schema parsing. Invalid options may now be rejected by the OpenAI API instead of the SDK.

Add the synchronous `getProviderOptions` helper to `@ai-sdk/provider-utils` and deprecate `parseProviderOptions` and `resolveProviderOptions`.
