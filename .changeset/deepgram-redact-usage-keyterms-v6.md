---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add `redactUsage` and `keyterm` lists

- Add the `redactUsage` transcription option, sent as `redact_usage` on `/v1/listen`. Deepgram then stores `[REDACTED]` in its usage records in place of user-supplied text parameters such as `keyterm`, `replace` and `search`.
- `keyterm` accepts an array of strings. Each entry is sent as its own `keyterm` query parameter; a single string is sent as before.
