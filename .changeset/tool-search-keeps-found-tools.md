---
"ai": patch
---

fix(ai): keep tools found by `toolSearch()` in earlier turns loaded, so a new generation sends the same tool list and keeps the provider's prompt cache
