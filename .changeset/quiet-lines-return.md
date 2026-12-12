---
'@ai-sdk/provider-utils': patch
---

Fix `extractLines` returning lines from the file when a negative `endLine` should produce an empty range.
