---
'@ai-sdk/deepgram': patch
---

feat(deepgram): return audio intelligence, entities and speaker labels as provider metadata

Transcription results now include `providerMetadata.deepgram` with the summary, topics, intents, sentiments, entities, speaker labels and utterances that Deepgram returns, and the per-feature usage Deepgram reports for its audio intelligence features (`inputTokens`, `outputTokens`). Live final transcript parts carry speaker labels and entities. Each feature is parsed on its own, so an unexpected shape drops that feature without failing the transcription. Features Deepgram accepts but does not run (for example for an unsupported language) are reported as `unsupported` warnings on the result. The shape is exported as `DeepgramTranscriptionProviderMetadata`.
