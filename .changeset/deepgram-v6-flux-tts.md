---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add Flux TTS speech models

`deepgram.speech('flux')` composes a Flux TTS voice from the `voice` and `language` options (`voice: 'haley'` selects `flux-haley-en`), and full Flux voice IDs such as `flux-haley-en` work too. Flux voices are sent to Deepgram's `POST /v2/speak`, which serves them; before, they were sent to `/v1/speak`, which does not. Flux accepts `linear16` at 44100 Hz and more `mp3` bit rates (8000 to 48000) than Aura, and takes the new `expressivity` provider option (an integer from -2 to 2). Aura models keep their output limits and ignore `expressivity` with a warning.
