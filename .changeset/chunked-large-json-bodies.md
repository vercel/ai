---
'@ai-sdk/provider-utils': patch
'@ai-sdk/alibaba': patch
'@ai-sdk/groq': patch
'@ai-sdk/tencent': patch
---

fix(provider-utils): serialize large JSON request bodies in chunks

Serializing a request body that contains a very large string with `JSON.stringify` can abort the Node.js process (nodejs/node#66489). `postJsonToApi` now uses the new `serializeJsonBody` helper: bodies with an estimated size up to `LARGE_JSON_BODY_THRESHOLD` (32 MiB of characters) are serialized with `JSON.stringify` as before, and larger bodies are serialized in chunks into a `Uint8Array` holding the same JSON as UTF-8. The Tencent Cloud API request and the Groq and Alibaba request metadata use the same helper.
