---
'@ai-sdk/assemblyai': patch
---

feat(assemblyai): add the `assemblyai-tts-1-1` speech model and its 25 languages

The `language` option of `generateSpeech` now maps the ISO 639-1 codes of all languages AssemblyAI text-to-speech supports (adding `af`, `ar`, `ca`, `da`, `fi`, `he`, `hi`, `ja`, `ko`, `nl`, `no`, `ro`, `ru`, `sv`, `tr`, `ur`, `vi`, `yue` and `zh`), instead of ignoring them with a warning. `assemblyai-tts-1` still speaks only English, Spanish, German, French, Italian and Portuguese, and the API refuses other languages for it.
