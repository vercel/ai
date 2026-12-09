---
'@ai-sdk/anthropic': patch
---

feat(provider/anthropic): support `allowedCallers` on web search and web fetch tools

Adds optional `allowedCallers` (`allowed_callers`) support to `webSearch_20250305`, `webSearch_20260209`, `webFetch_20250910`, and `webFetch_20260209` so callers can configure direct invocation (for example, `allowedCallers: ['direct']` to disable dynamic filtering).
