---
'@ai-sdk/deepgram': patch
---

Add the `mipOptOut` transcription provider option, which opts requests out of the Deepgram Model Improvement Program. It is sent as `mip_opt_out` on pre-recorded transcription (`/v1/listen`), Nova live transcription (the `/v1/listen` WebSocket) and Flux live transcription (the `/v2/listen` WebSocket), and omitted when unset.
