---
'ai': patch
---

feat(ai): add `experimental_connectRealtime` for server-owned realtime connections

Opens a server-side WebSocket connection to a realtime model, sends the startup event, and returns `send()`, `close()` and an async iterable of normalized server events.
