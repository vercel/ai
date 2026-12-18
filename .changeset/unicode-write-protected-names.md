---
'@ai-sdk/harness': patch
---

fix(harness): stop requiring approval for writes to non-ASCII names that cannot match a protected path

When a write protection check had no filesystem identity for one side of a name comparison, any non-ASCII top-level name matched every protected path, so writes such as `résumé.md` or `新文件.txt` asked for approval. When one of the two names is ASCII, they are now compared after Unicode compatibility normalization, removal of default-ignorable code points, and case folding, which map every case, normalization or ignorable-character spelling of an ASCII name to that name. Case and Unicode variants of protected paths, and any two different non-ASCII names, still require approval.
