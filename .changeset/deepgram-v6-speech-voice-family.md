---
'@ai-sdk/deepgram': patch
---

fix(deepgram): compose the speech model ID from a voice family, `voice` and `language`

`deepgram.speech('aura-2')` and `deepgram.speech('aura')` now compose the Deepgram model ID as `<family>-<voice>-<language>` from the `voice` and `language` options (language defaults to `en`; `language: 'auto'` uses `en` with a warning), so `voice: 'thalia'` selects `aura-2-thalia-en`. Before, the bare family ID was sent as the model and Deepgram rejected the request. A family ID without a `voice` now throws before any request. Full voice model IDs such as `aura-2-helena-en` work exactly as before, including the warnings for an ignored `voice` or `language`.
