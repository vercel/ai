---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add streaming speech for Aura models

`experimental_streamSpeech` now streams Aura and Aura-2 voices over Deepgram's `/v1/speak` WebSocket, in addition to Flux TTS. The model ID is composed from the family, voice and language as for `generateSpeech`, and model IDs that are neither Flux nor Aura voices still throw before connecting. Text parts are sent as `Speak` messages, the end of the text flushes, and usage reports the number of characters sent, since the Aura socket reports none.
