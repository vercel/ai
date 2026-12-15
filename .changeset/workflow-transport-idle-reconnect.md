---
'@ai-sdk/workflow': patch
---

fix(workflow): `WorkflowChatTransport` no longer counts a reconnect that stayed open and received SSE keep-alive comments as an error while the run is silent
