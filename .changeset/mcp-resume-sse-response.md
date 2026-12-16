---
'@ai-sdk/mcp': patch
---

fix(mcp): resume a Streamable HTTP response with `Last-Event-ID` when the server closes the connection before it answers, and skip SSE priming events instead of reporting a parse error
