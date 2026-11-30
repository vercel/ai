---
'@ai-sdk/mcp': patch
---

fix(mcp): send MCP tool results with `isError` to the model as error output

MCP tool results with `isError: true` were sent to the model as normal `content`, so providers such as Anthropic did not mark the tool result as failed. They are now sent as `error-text` (text-only content) or `error-json` (other content, or `structuredContent` when there is no content).
