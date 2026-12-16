---
'ai': patch
---

Fix `streamText` to reject responses that violate a `required` or specifically selected `toolChoice` with a `ToolChoiceViolationError`, matching `generateText`. Tool calls in such a response are no longer executed and no longer request approval.
