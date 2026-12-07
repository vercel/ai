---
'@ai-sdk/deepgram': patch
---

fix(deepgram): stop throwing a `TypeError` for audio without speech samples

Transcribing audio with no samples (for example a WAV header with no data) threw `TypeError: Cannot read properties of undefined (reading 'alternatives')`, because Deepgram answers it with no channels. A channel with no alternatives threw the same way. The transcription model now returns an empty result for both: `doGenerate` gives `text: ''`, no segments, and Deepgram's reported duration as `durationInSeconds` (`0` for audio with no samples). `transcribe()` treats an empty text as no transcript, so it now throws `NoTranscriptGeneratedError` instead of the `TypeError`.
