---
'ai': patch
'@ai-sdk/provider-utils': patch
---

perf(ai): decouple runtime schema validation from JSON Schema converters and drop `zodSchema()` wrapper on internal UI Mini validators, reducing `DefaultChatTransport` / `WebSocketChatTransport` browser bundles by ~38 KiB
