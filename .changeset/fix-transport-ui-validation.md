---
'ai': patch
---

fix(ai): prevent a circular import when loading `DefaultChatTransport` in webpack development builds and preserve asynchronous validation with classic Zod errors for UI messages and stream chunks
