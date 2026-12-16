---
'ai': patch
'@ai-sdk/otel': patch
---

Add telemetry to all five experimental batch APIs. Each call emits one operation span, with request counts by model on submission and aggregate outcomes when the results stream finishes.
