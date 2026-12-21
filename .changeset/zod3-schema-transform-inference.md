---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): infer the output type in `zodSchema` for Zod 3 schemas whose input and output types differ (e.g. `.transform()`, `.default()`, `z.preprocess()`)
