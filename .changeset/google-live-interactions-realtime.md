---
'@ai-sdk/google': patch
---

feat(google): add Gemini Live Interactions API realtime model for `gemini-live-1` and `gemini-live-duplex-1`

`google.experimental_realtime(modelId, { api: 'interactions' })` returns a server-side WebSocket realtime model for the Gemini Live Interactions API. It defaults to turn-based conversations (`gemini-live-1`); pass `conversation: 'continuous'` for full-duplex conversations (`gemini-live-duplex-1`). Without `api: 'interactions'`, the factory still returns the Gemini Live API model.
