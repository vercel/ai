---
'@ai-sdk/workflow': patch
---

perf(workflow): store the conversation of a `WorkflowAgent` once per run instead of once per model step, on workflow runtimes that store frozen values as changes
