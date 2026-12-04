---
'@ai-sdk/mcp': patch
---

feat(mcp): add `toolCallOptions` to set a default timeout for tool calls

`createMCPClient` accepts `toolCallOptions: { timeout, maxTotalTimeout }`, applied to tools from `tools()` and to `callTool` calls that do not set their own. Before, a tool from `tools()` waited forever when the server never answered.
