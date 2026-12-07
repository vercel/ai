---
'@ai-sdk/deepgram': patch
---

fix(deepgram): send the `intents`, `keyterm`, `paragraphs`, `replace` and `sentiment` transcription options

These five `providerOptions.deepgram` options were accepted but never sent to Deepgram, so they had no effect. They are now sent as the `intents`, `keyterm`, `paragraphs`, `replace` and `sentiment` query parameters when set (`false` is sent; unset or `null` sends nothing).

A caller who already passes any of them will now get the feature: for example `sentiment: true` returns Deepgram's sentiment analysis in the raw response, and `replace` (Deepgram's find and replace, `find:replacement`) now changes the transcript text. Deepgram bills some of these as add-ons on top of transcription: Keyterm Prompting (`keyterm`), Intent Recognition (`intents`) and Sentiment Analysis (`sentiment`); see [Deepgram's pricing](https://deepgram.com/pricing). Remove the option to keep the previous request.
