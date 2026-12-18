---
'ai': patch
---

Report the effective approval response when a client-approved tool call is denied by the current server-side approval policy in `streamText`. The stream now emits `tool-approval-response` with `approved: false` and the denial reason before `tool-output-denied`, so UI messages no longer keep a stale `approved: true` approval and the denial reason is preserved.
