---
'ai': patch
---

canonicalJSON: give non-JSON values distinct encodings so approval signature digests stay injective.

Previously `NaN`, `Infinity` and `undefined` array elements hashed like `null`, `Date` hashed like an empty object, and `-0` hashed like `0`. Values that cannot be encoded distinctly are now rejected.
