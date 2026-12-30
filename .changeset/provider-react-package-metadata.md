---
'@ai-sdk/provider': patch
'@ai-sdk/react': patch
---

fix(provider,react): declare missing package metadata for strict pnpm linker

`@types/json-schema` is now a dependency of `@ai-sdk/provider` (its published declarations import `json-schema` types), and `@ai-sdk/react` forwards the `zod` peer dependency that `ai` and `@ai-sdk/provider-utils` require.
