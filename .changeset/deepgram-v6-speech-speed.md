---
'@ai-sdk/deepgram': patch
---

feat(deepgram): pass the `speed` speech option to Deepgram

The `generateSpeech` `speed` option is now sent as Deepgram's `speed` query parameter, for Aura and Flux TTS models alike. Before, it was dropped with an `unsupported` warning ("Deepgram TTS REST API does not support speed adjustment"); that warning is removed. Deepgram validates the value: Aura accepts 0.7 to 1.5 and Flux TTS 0.5 to 1.5 in 0.05 steps, other values are rejected with a 400 error, and speed is not supported for every language. A caller who already passes `speed` now gets a request with it, and the audio's pace changes; remove the option to keep the previous request.
