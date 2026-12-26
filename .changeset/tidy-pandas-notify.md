---
'@ai-sdk/code-mode': patch
---

fix(code-mode): keep required parent fields in tool signatures and example calls when `properties` sits next to a typed `anyOf`, `oneOf`, or `allOf`, parenthesise unions inside `allOf`, and sample an object for `allOf`-only schemas
