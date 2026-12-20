---
'ai': patch
---

Drain the pending tool queue when dispatching it so a repeated finish event cannot execute an already dispatched tool call again.
