---
'@ai-sdk/cohere': patch
---

feat(cohere): add transcription models

`cohere.transcription()` creates models for the Cohere audio transcriptions API, including Cohere Transcribe 2 (`cohere-transcribe-2.0` and `cohere-transcribe-2.0-nano`). Transcribe 2 models detect the language by default, report the audio duration, and return word-level timestamps for `timestampGranularities: ['word']`. The `language`, `temperature`, and `transcriptMode` provider options are available through `providerOptions.cohere`.
