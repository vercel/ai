---
'@ai-sdk/google': patch
---

fix(provider/google): use `toolResponse.id` directly for server-side tool results to preserve distinct IDs across parallel calls
