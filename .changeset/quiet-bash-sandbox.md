---
'@ai-sdk/tool-bash': patch
'@ai-sdk/harness': patch
---

Use the sandbox supplied through `experimental_sandbox` for bash tool execution and descriptions. `createBashTool()` now returns synchronously without requiring a sandbox, and creates custom working directories during execution in the current sandbox.

Resolve dynamic tool descriptions in `HarnessAgent` using the current tool context and sandbox before sending them to the runtime.
