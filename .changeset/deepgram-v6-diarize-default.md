---
'@ai-sdk/deepgram': minor
---

fix(deepgram): send `diarize` only when it is set

Transcription requests no longer send `diarize=true` by default. Before, every request asked Deepgram for speaker diarization unless `providerOptions.deepgram.diarize` was `false`; now the parameter is sent only when the option is set, like the other Deepgram request options, and Deepgram's own default (no diarization) applies otherwise.

This changes requests that leave `diarize` unset (or set it to `null`): the raw Deepgram response (`response.body`) no longer carries speaker labels for them, such as `speaker` and `speaker_confidence` on each word. The text, segments, language and duration that `transcribe` returns are built from fields that diarization does not add. To keep the previous behaviour, set the option explicitly:

```ts
providerOptions: { deepgram: { diarize: true } }
```
