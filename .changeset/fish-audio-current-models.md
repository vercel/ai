---
'@ai-sdk/fish-audio': patch
---

feat(fish-audio): suggest `s3-pro` and `drama-3`, and stop suggesting the deprecated `s1` speech model

`s3-pro`, the model Fish Audio recommends, and `drama-3` are now suggested speech model IDs. `s3-pro` is declared with multi-speaker and loudness normalization support, `drama-3` as multi-speaker. `s1` is no longer suggested, but `fishAudio.speech('s1')` works as before, including the warning when `normalizeLoudness` is set.
