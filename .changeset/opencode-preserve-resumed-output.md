---
'@ai-sdk/harness-opencode': patch
---

Preserve new text and tool calls when resuming an OpenCode turn after a compaction summary request or a model retry.

Let active turns finish on the old version before switching workers. If a worker crashed before the upgrade, check for completed tool actions before retrying the turn.
