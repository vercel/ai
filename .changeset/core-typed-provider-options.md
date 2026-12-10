---
'ai': patch
'@ai-sdk/provider': patch
---

Add model-aware `providerOptions` typing helpers (`WithProviderOptions`, `InferModelProviderOptions`, `ModelProviderOptionsInput`, `NarrowProviderOptions`, `NarrowByOptionConditions`, `ResolveCatalogModelRow`) to `@ai-sdk/provider` and wire `ModelProviderOptionsInput` across all AI SDK model-calling functions.
