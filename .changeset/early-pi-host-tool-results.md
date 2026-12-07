---
'@ai-sdk/harness-pi': patch
---

fix(harness-pi): deliver host tool results submitted before Pi executes the tool call

Pi announces every tool call of a parallel batch before it executes the first one. A host tool that answered at once delivered its result before Pi was waiting for it, so the result was dropped and the step never finished. The result is now kept until Pi executes the call.
