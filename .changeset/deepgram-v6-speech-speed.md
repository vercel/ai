---
'@ai-sdk/deepgram': patch
---

feat(deepgram): pass the `speed` speech option to Deepgram

The `generateSpeech` `speed` option is now sent as Deepgram's `speed` query parameter, for Aura and Flux TTS models alike. Before, it was dropped with an `unsupported` warning ("Deepgram TTS REST API does not support speed adjustment"); that warning is removed. Deepgram supports `speed` on Aura-2 voices in English and Spanish (0.7 to 1.5) and on Flux TTS in English (0.5 to 1.5, in 0.05 steps), and rejects every other request with a 400 error: Aura-1 voices and Aura-2 voices in other languages get `Requested model does not support the 'speed' parameter.`, and a value outside the range gets `'speed' must be within documented range.`. A call that passed `speed` and got audio plus a warning before now gets audio at that pace on a supported voice, and is rejected by Deepgram on any other voice or with an out-of-range value. Remove the option to keep the previous request.
