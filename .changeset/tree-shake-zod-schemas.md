---
'ai': patch
'@ai-sdk/provider-utils': patch
---

perf(ai): make all top-level Zod schemas tree-shakeable in dist/index.js and remove leaked Zod imports from .d.ts
