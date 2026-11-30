---
'@ai-sdk/deepgram': patch
---

fix(deepgram): apply downstream backpressure to streaming speech

`experimental_streamSpeech` with Deepgram Flux TTS now stops submitting `Speak` text while more than 1 MiB of audio is queued for the consumer, and resumes when the consumer reads. Previously the adapter kept sending text and enqueuing every audio frame regardless of demand, so a slow consumer of an unbounded text stream could accumulate raw audio in memory without bound.
