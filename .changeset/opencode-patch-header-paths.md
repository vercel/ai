---
'@ai-sdk/harness-opencode-v2': patch
---

Translate `patch` tool call header paths from OpenCode's virtual workspace directory to the session work directory before the adapter evaluates `fileEdits` approval rules. Add, update, move-to, and delete headers now authorize the file that the sandbox writes, so a patch that addresses a protected file through the virtual path is denied or held for approval instead of being applied. Translated paths stay anchored to the work directory, including for workspace names that are only whitespace or start with `~`, so neither the approval engine nor the header reader can reinterpret them as another file.
