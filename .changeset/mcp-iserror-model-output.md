---
'@ai-sdk/mcp': patch
---

fix(mcp): convert MCP tool results with `isError: true` into error model output (`error-text` / `error-json`) so providers mark failed tool results accordingly
