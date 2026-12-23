---
'@ai-sdk/elevenlabs': patch
---

feat(elevenlabs): add the `numbersFormat` and `secondaryLanguageCodes` transcription options. `numbersFormat` (`'digits'` or `'words'`) is sent as `numbers_format`, and `secondaryLanguageCodes` as repeated `secondary_language_codes` form fields. ElevenLabs supports them on `scribe_v3`; they are sent for any model id, and ElevenLabs returns an error for models that do not support them.
