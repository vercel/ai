---
'@ai-sdk/deepgram': patch
---

fix(deepgram): handle empty transcription results and repeated list options

Pre-recorded transcription of audio without samples, which Deepgram answers with no channels, threw a `TypeError` instead of returning a result; it now returns an empty transcript with no segments and the duration Deepgram reports. A `redact` list was sent as one comma-joined value (`redact=pci%2Cssn`), which Deepgram rejects with a 400; each entry is now sent as its own `redact` parameter, as the streaming paths already do. The Flux speech-to-text entries in the model catalog now list `mipOptOut` as supported.
