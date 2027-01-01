---
'@ai-sdk/anthropic': patch
---

Drop thinking, redacted thinking, connector text, client tool calls, and unanswered server tool calls before the final `fallback` block when sending an assistant turn back, as Anthropic requires after a mid-output fallback.
