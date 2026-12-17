---
'@ai-sdk/workflow': patch
---

Limit `WorkflowAgent` approval replay to 1,000 responses per continuation and run up to 16 approved local calls concurrently by default. Cancelling replay skips queued calls and invokes `onAbort`. New model-generated calls keep their existing concurrency default.

Tools and callbacks now share a shallow-frozen conversation array per step. Mutating the shared array in place throws a `TypeError`. Copy it with `[...messages]` before modifying it.
