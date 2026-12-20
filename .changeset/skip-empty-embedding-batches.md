---
'ai': patch
---

Return empty embeddings and zero tokens without calling the provider when `embedMany` receives an empty input, including on models with no finite batch limit.
