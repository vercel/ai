---
'@ai-sdk/deepgram': patch
---

feat(deepgram): add the `mipOptOut` transcription provider option

`providerOptions.deepgram.mipOptOut` opts a transcription request out of the Deepgram Model Improvement Program, sent as `mip_opt_out`. Before, transcription dropped the option without sending it. It is omitted when unset or `null`, so existing requests are unchanged.
