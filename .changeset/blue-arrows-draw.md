---
'@ai-sdk/quiverai': patch
'@ai-sdk/gateway': patch
---

Add Arrow 2.5 and Arrow 2.5 Telos to QuiverAI and AI Gateway. Both models support language requests and the direct QuiverAI provider's SVG generation, vectorization, editing, and animation operations.

Report QuiverAI SVG images as `image/svg+xml` so `generateImage` no longer labels them as PNGs.
