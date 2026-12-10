---
'@ai-sdk/harness-pi': patch
---

fix(harness-pi): match `fileToolPathPolicy.deniedRoots` using filesystem identity (`-ef` / `find -samefile`) and folded missing-path checks on case-insensitive and Unicode-normalizing filesystems
