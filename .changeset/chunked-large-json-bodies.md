---
'@ai-sdk/provider-utils': patch
'@ai-sdk/alibaba': patch
'@ai-sdk/google': patch
'@ai-sdk/groq': patch
'@ai-sdk/openai': patch
'@ai-sdk/prodia': patch
'@ai-sdk/tencent': patch
'@ai-sdk/typesafe-ai': patch
'@ai-sdk/xai': patch
---

fix(provider-utils): serialize large JSON request bodies without aborting the process

Serializing a request body that contains a very large string with `JSON.stringify` can abort the Node.js process (nodejs/node#66489). `postJsonToApi` now uses the new `serializeJsonBody` helper. Bodies of plain objects, arrays and primitives with an estimated size up to `LARGE_JSON_BODY_THRESHOLD` (32 MiB of characters) are serialized with `JSON.stringify` as before. Other bodies use `JSON.stringify` with a replacer, which avoids the fast path that aborts. That covers larger bodies and bodies with getters, `toJSON` methods, or values that aren't plain objects or arrays. String values of 64 Ki characters or more in them are encoded in chunks straight into the request bytes.

A custom `fetch` therefore receives a `Uint8Array` body, holding the same JSON as UTF-8, when such a body contains a string of 64 Ki characters or more. Other bodies are still strings.

The Tencent Cloud API request, the Groq and Alibaba request metadata, the OpenAI, xAI and Google batch input files, and the Prodia and TypeSafe AI request JSON use the same helper.
