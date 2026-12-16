---
'ai': patch
---

Fix quadratic memory usage in `streamText` with `Output.array()` by sharing array storage across replayed updates and copying each partial array only when read.
