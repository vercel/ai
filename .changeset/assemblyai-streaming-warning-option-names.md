---
'@ai-sdk/assemblyai': patch
---

fix(assemblyai): stop echoing unknown provider option names in streaming transcription warnings

Streaming transcription warned about every non-streaming provider option by repeating its raw key, so a caller-supplied option name could add arbitrary text, including newlines, to the AI SDK's warning log output. The warnings are now built from the parsed provider options, which only contain the option names the provider defines.
