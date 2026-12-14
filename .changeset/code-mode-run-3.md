---
'@ai-sdk/code-mode': patch
---

chore(code-mode): upgrade `run` to 3.0.0. Each invocation now uses a separate native process. Linux requires Bubblewrap and user and network namespaces. Bundled deployments must include the platform executable.
