---
'@ai-sdk/harness-claude-code': patch
---

Resolve and validate Claude Code file tool paths and Glob patterns using Windows path semantics on `win32` so `allow-reads` does not trigger host approval prompts inside the working directory.
