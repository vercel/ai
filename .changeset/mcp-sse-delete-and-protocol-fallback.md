---
'@ai-sdk/mcp': patch
---

Fix `@ai-sdk/mcp` HTTP transport inbound SSE deduplication, bound session teardown `DELETE` requests to 5 seconds when no abort signal is provided, and fall back to legacy `initialize` with the highest mutually supported legacy version on `-32022` discovery errors.
