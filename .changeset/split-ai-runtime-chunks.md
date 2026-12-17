---
'ai': patch
'@ai-sdk/provider-utils': patch
---

perf(ai): emit a pure re-export `dist/index.js` barrel with split runtime chunks so bundlers tree-shake unused Zod schemas without `@__PURE__` annotations, and lazily initialize `generateId`
