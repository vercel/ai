---
'@ai-sdk/code-mode': patch
---

fix(code-mode): preserve field types and example values for nested or reused JSON Schema references and objects with constraint-only `oneOf`, `anyOf`, or `allOf` branches

Bound the size of code mode catalogs in both discovery modes and use TypeScript aliases for large shared schemas.
