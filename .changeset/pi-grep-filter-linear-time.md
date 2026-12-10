---
'@ai-sdk/harness-pi': patch
---

fix(harness-pi): filter grep fallback output in linear time

When `deniedRoots` is configured and the sandbox has no kernel filesystem identity (for example `just-bash`), `grep` output was filtered by normalizing one growing path prefix per `:LINE:`/`-LINE-` separator found in the streamed line. A single repository file with a long matching line of separator-like content could therefore block the host event loop for minutes before the output was truncated. The fallback filter now scans each line once and only folds the path segments that can still match a denied root, so a line whose file path is inside a denied root is still hidden while filtering stays linear in the size of the grep output.
