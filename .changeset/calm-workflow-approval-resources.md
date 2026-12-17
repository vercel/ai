---
'@ai-sdk/workflow': patch
---

Bound WorkflowAgent approval replay to 1,000 responses per continuation, default replay concurrency to 16, and share a lazily constructed conversation snapshot across tool calls in each step. Tool execution without messages or callbacks no longer builds unused history copies. New model-generated tool calls keep their existing concurrency default.
