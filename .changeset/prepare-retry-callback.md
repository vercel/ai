---
'ai': patch
---

feat(ai): add `prepareRetry` callback to `generateText`, `streamText`, and `ToolLoopAgent` to control step retries (model switching, custom delays, per-attempt overrides, and stopping) and accept `maxRetries: Infinity`
