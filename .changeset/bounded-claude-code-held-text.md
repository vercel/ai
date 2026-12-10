---
'@ai-sdk/harness-claude-code-v2': patch
---

fix(harness-claude-code-v2): bound the structured-output text the host holds back

In a turn that asks for structured output, the adapter holds back the text of a message until it ends, so that it can drop the text around the answer. Every streamed text delta grew that text without a limit, so the Claude Code process in the sandbox could exhaust the memory of the host process that drives the session by streaming many small deltas in a block it never ends: the guard on a stdout protocol line bounds a single line, not the text of a message. The adapter now holds back at most 4 MiB of structured-output text at once across the blocks of a message, and at most as many blocks as a message may have open, and fails the turn with an error and stops the sandbox process once either limit would be exceeded, so that nothing more accumulates. A realistic structured output stays far below both limits.
