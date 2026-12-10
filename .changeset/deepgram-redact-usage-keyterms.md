---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add `redactUsage` and `keyterm` lists

- Add the `redactUsage` transcription option, sent as `redact_usage` on pre-recorded (`/v1/listen`), live Nova (`/v1/listen` WebSocket) and Flux (`/v2/listen` WebSocket) transcription. Deepgram then stores `[REDACTED]` in its usage records in place of user-supplied text parameters such as `keyterm`, `replace` and `search`.
- `keyterm` accepts an array of strings. Each entry is sent as its own `keyterm` query parameter on all three routes; a single string is sent as before.
- Correct the `replace` description: it is Deepgram's find and replace (`find:replacement`).
