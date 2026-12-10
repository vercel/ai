---
'@ai-sdk/deepgram': patch
---

feat(deepgram): entity `rawValue`, a streaming metadata type, and catalog and docs corrections

- Entities in `providerMetadata.deepgram` carry `rawValue` (the entity as spoken, before formatting) when Deepgram returns `raw_value`. A malformed `raw_value` is left out without dropping the entity.
- Export `DeepgramStreamingTranscriptionProviderMetadata`, the `providerMetadata` of a live Nova transcript part: `speechFinal`, plus `speakerLabels` and `entities` on final parts.
- The model catalog lists `detectEntities` as batch only on the Base models, which Deepgram does not support for streaming entity detection.
- The model catalog lists `keyterm` as supported on the Nova-3 models and Flux only, matching Deepgram's keyterm prompting support; `deepgramModelCapabilities()` now reports it as unsupported on Nova, Nova-2, Enhanced and Base models. Requests are unchanged: the option is still sent to whichever model is selected.
- Speaker labels validate only the words that carry a speaker; the result is unchanged.
- The provider docs say `keyterm` is supported on Nova-3 and Flux only, and that `providerMetadata.deepgram`, not `providerMetadata`, is absent when no feature was returned.
