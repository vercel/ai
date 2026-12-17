---
'ai': patch
---

perf(ai): lazily initialize internal Zod Mini schemas, remove leaked Zod imports from `.d.ts`, and harden `uiMessageChunkSchema` with single-pass `normalizeJsonValue`
