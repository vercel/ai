---
'@ai-sdk/elevenlabs': patch
---

Support the Scribe v3 transcription models. `scribe_v3` and `scribe_v3_live` are added to the model catalog and the transcription model ids, and `scribe_v3_live` streams through `streamTranscription`; it was previously rejected as a non-streaming model. The `streaming.commitStrategy` option accepts `turn_prediction`, which the catalog declares as the `turnPrediction` transcription capability; a model whose catalog entry does not predict turns rejects it before connecting, and an `invalid_request` event from the realtime endpoint now errors the stream with the provider's message.
