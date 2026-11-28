---
'@ai-sdk/mcp': patch
---

Backport of #25179 to the v6 line: reject pending HTTP MCP requests when their SSE response stream closes or disconnects before delivering the matching JSON-RPC response, preventing tool calls from hanging indefinitely. Fixes #25586.
