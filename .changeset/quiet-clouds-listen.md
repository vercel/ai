---
'@ai-sdk/anthropic': patch
---

Fix streaming failures when resumed Anthropic responses include server tool results in `message_start` content. Process these results like standalone content blocks, preserving tool results and sources.
