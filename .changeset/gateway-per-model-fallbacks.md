---
'ai': patch
'@ai-sdk/gateway': patch
---

perf(ai, gateway): resolve string model IDs through per-model-type Gateway fallbacks so bundlers drop unused Gateway models, saving about 80 KiB minified for `generateText` and `streamText`
