---
"@ai-sdk/rsc": patch
---

fix(rsc): prevent heap OOM during `createAI` `done()` state diffing by replacing quadratic LCS array diffing with linear positional diffing and consistent cycle-safe state cloning (preserving `Date` values instead of stringifying them)
