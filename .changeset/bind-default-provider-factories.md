---
'ai': patch
---

fix(ai): call speech translation, video, and reranking model factories with the default provider as their receiver when resolving model IDs, so class-based providers that read instance state no longer fail
