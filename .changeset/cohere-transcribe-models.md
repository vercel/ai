---
'@ai-sdk/cohere': patch
---

feat(cohere): add transcription models

`cohere.transcription()` creates models for the Cohere audio transcriptions API, including Cohere Transcribe 2 (`cohere-transcribe-2.0` and `cohere-transcribe-2.0-nano`). Transcribe 2 models detect the language by default and report the audio duration. The `language`, `temperature`, `transcriptMode`, and `timestampGranularities` provider options are available through `providerOptions.cohere`. With `timestampGranularities: ['word']`, Transcribe 2 models return word-level timestamps in `segments`.
