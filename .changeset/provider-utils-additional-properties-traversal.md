---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): add `additionalProperties: false` to object schemas nested under `patternProperties`, `contains`, `not`, `if`/`then`/`else`, `additionalItems`, `propertyNames`, and schema-valued `dependencies`, and visit nested objects when the parent schema omits `type`
