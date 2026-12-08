---
'@ai-sdk/cohere': patch
---

chore(cohere): remove retired embedding model IDs

Removed the model IDs `embed-english-v2.0`, `embed-english-light-v2.0`, and `embed-multilingual-v2.0`. Cohere removed these models on April 4, 2026 and its API rejects them.
