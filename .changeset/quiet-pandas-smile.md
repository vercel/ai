---
'@ai-sdk/provider-utils': patch
'@ai-sdk/mcp': patch
'@ai-sdk/tool-web-fetch': patch
---

Make trailing-dot hostname normalization linear time in `validateDownloadUrl`, MCP OAuth loopback detection, and web fetch domain filtering so hostnames with long runs of dots cannot block the event loop.
