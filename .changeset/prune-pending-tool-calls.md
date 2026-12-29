---
'ai': patch
---

fix(ai): preserve unresolved pending tool calls (and their approval request/response) during windowed `pruneMessages` pruning, so pruned history still satisfies `validateModelMessages` with `previousMessages`
