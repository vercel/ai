---
'@ai-sdk/tool-web-fetch': patch
---

Fix `webFetch` starting a continuation chunk on a lone low surrogate when the `offset` lands between the halves of a surrogate pair.
