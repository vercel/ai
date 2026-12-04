---
'@ai-sdk/mcp': patch
---

fix(mcp): send `notifications/cancelled` when a request is aborted or times out

Aborting an in-flight MCP request (for example a tool call through `abortSignal`) or hitting its timeout only rejected the promise on the client. The server was never told, so over stdio it kept running the cancelled work to the end. The client now sends `notifications/cancelled` with the request ID, as the MCP specification requires for stdio. `initialize` and `server/discover` are not cancelled. Transports whose abort already closes the request's stream can set the new optional `MCPTransport.cancelsRequestOnAbort`; the Streamable HTTP transport does, so on modern protocol versions it relies on closing the stream.
