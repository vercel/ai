---
'@ai-sdk/mcp': patch
---

fix(mcp): do not resend tool calls that may already have run when `maxRetries` is set

Transient HTTP and network failures are now retried only for tools annotated with `readOnlyHint: true` or `idempotentHint: true`. Other tools, and direct `callTool()` calls, are retried only when a top-level error code confirms the connection could not be opened.
