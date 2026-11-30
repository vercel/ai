---
'ai': patch
---

fix(ai): attach the provider error as the `cause` of `NoTranscriptGeneratedError` and `NoTranslationGeneratedError` when a streaming transcription or translation ends without a result after an error part, so result promise consumers can tell a provider failure from audio that produced no output
