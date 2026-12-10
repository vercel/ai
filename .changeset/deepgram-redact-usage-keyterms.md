---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add `redactUsage`, `keyterm` lists and streaming entity detection

- Add the `redactUsage` transcription option, sent as `redact_usage` on pre-recorded (`/v1/listen`), live Nova (`/v1/listen` WebSocket) and Flux (`/v2/listen` WebSocket) transcription. Deepgram then stores `[REDACTED]` in its usage records in place of user-supplied text parameters such as `keyterm`, `replace` and `search`.
- `keyterm` accepts an array of strings. Each entry is sent as its own `keyterm` query parameter on all three routes; a single string is sent as before.
- Send `detectEntities` as `detect_entities` on live Nova transcription, where Deepgram returns `entities` on final `Results` messages. It was dropped with a warning before; Flux, which has no entity detection, keeps the warning.
- Correct the `replace` description: it is Deepgram's find and replace (`find:replacement`).
