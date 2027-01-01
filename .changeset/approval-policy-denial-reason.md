---
'ai': patch
---

fix(ai): record a server-side approval policy denial of a client-approved tool call, with its reason, in UI messages. When the policy omits a reason, `generateText`, `streamText`, and `WorkflowAgent` no longer reuse the client’s approval note as the denial reason.
