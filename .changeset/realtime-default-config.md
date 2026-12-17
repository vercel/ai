---
'ai': patch
---

Start realtime sessions with an empty configuration when `experimental_connectRealtime` is called without `sessionConfig`. If you send the startup event manually, pass `sessionConfig: false` to avoid sending it twice.
