---
'@ai-sdk/anthropic': patch
---

feat(provider/anthropic): support `allowedCallers` on web search and web fetch tools

Adds optional `allowedCallers` (`allowed_callers`) support to `webSearch_20250305`, `webSearch_20260209`, `webSearch_20260318`, `webFetch_20250910`, `webFetch_20260209`, and `webFetch_20260318` so callers can configure direct invocation (for example, `allowedCallers: ['direct']` to disable dynamic filtering).
