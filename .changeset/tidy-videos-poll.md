---
'ai': patch
---

Prefer the start/status flow for video models that implement it, so retryable status-check failures retry only the status request instead of submitting another generation order.
