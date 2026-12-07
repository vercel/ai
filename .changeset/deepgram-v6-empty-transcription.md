---
'@ai-sdk/deepgram': patch
---

fix(deepgram): return an empty transcript for audio without speech samples

Transcribing audio with no samples (for example a WAV header with no data) threw `TypeError: Cannot read properties of undefined (reading 'alternatives')`, because Deepgram answers it with no channels. A channel with no alternatives threw the same way. Both now return an empty transcript with no segments, and `durationInSeconds` is Deepgram's reported duration (`0` for audio with no samples).
