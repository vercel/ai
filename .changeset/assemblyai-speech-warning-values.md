---
'@ai-sdk/assemblyai': patch
---

fix(assemblyai): escape control characters in speech warnings that repeat caller values

The text-to-speech warnings for an unknown `outputFormat` or `language` repeated the caller's value verbatim, so a value containing control characters could add text to the AI SDK's warning log output. Control characters are now escaped in those messages.
