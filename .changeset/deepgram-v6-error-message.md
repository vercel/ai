---
'@ai-sdk/deepgram': patch
---

fix(deepgram): show Deepgram's error message on failed requests

Deepgram answers failed requests with `{ "err_code", "err_msg", "request_id" }`. The provider did not recognize that shape, so an `APICallError` carried only the HTTP status text (for example `Bad Request`) and no `data`. It now uses `err_msg` as the error message (for example `Invalid 'model' value of 'aura-2'.`) and exposes the parsed body as `data`. The nested `{ "error": { "message", "code" } }` shape is still read as before.
