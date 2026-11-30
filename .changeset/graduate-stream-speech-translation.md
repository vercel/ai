---
'ai': patch
'@ai-sdk/openai': patch
'@ai-sdk/google': patch
---

Promote `streamSpeechTranslation` (formerly `experimental_streamTranslate`), `StreamSpeechTranslationResult`, `SpeechTranslationStreamPart`, the OpenAI and Google speech translation model exports, and the `speechTranslation()` provider shortcut to stable. The experimental names and `translation()` remain as deprecated aliases.
