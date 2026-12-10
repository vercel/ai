---
'@ai-sdk/deepgram': patch
---

feat(deepgram): entity `rawValue` in provider metadata, and a docs correction

- Entities in `providerMetadata.deepgram` carry `rawValue` (the entity as spoken, before formatting) when Deepgram returns `raw_value`. A malformed `raw_value` is left out without dropping the entity.
- Speaker labels validate only the words that carry a speaker; the result is unchanged.
- The provider docs say that `providerMetadata.deepgram`, not `providerMetadata`, is absent when no feature was returned.
