---
'@ai-sdk/mcp': patch
---

fix(mcp): bound automatic tool pagination

`mcpClient.tools()` now rejects a repeated pagination cursor and stops after fetching 100 pages automatically, so a server that never terminates tool pagination can no longer keep the client requesting pages and retaining tool definitions indefinitely. Clients of such servers can paginate manually with `listTools({ params: { cursor } })` and `toolsFromDefinitions()`.
