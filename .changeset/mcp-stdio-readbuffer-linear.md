---
'@ai-sdk/mcp': patch
---

fix(mcp): read large stdio messages in linear time

The stdio transport concatenated its whole buffer on every chunk and searched it for a newline from the start, so reading one large message took time quadratic in its size (an 80 MB tool result took about 10 s). It now keeps the chunks of the current line and searches only the new ones, so each byte is copied and searched once.
