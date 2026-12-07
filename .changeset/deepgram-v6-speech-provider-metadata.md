---
'@ai-sdk/deepgram': patch
---

feat(deepgram): report Deepgram's speech response details in `providerMetadata`

Speech results now include `providerMetadata.deepgram`, read from Deepgram's response headers: `modelName`, `modelUuid`, `additionalModelUuids`, `charCount` (the billed character count), `breaksApplied`, `pronunciationsApplied`, `pronunciationWarnings` (when present) and `requestId`. A field is left out when its header is absent, so a response without these headers gives `{ deepgram: {} }`; before, speech results had no `providerMetadata`. The speech result in this version has no `usage` field, so the character count is reported only as `providerMetadata.deepgram.charCount`. `response.headers` is unchanged.
