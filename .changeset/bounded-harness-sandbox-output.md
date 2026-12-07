---
'@ai-sdk/harness': patch
---

Bound sandbox output that the harness reads during automatic setup

`@ai-sdk/harness` setup now passes `maxOutputLength` to every sandbox command it runs on its own behalf and rejects truncated path output. Bootstrap marker checks probe for a marker's existence instead of reading its contents, so a reused or resumed sandbox cannot make the host buffer arbitrary shell output or file sizes.
