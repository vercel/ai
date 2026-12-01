---
'@ai-sdk/fish-audio': patch
---

feat(fish-audio): suggest `drama-3` and `s3-pro`, and stop suggesting the deprecated `s1` speech model

`drama-3` and `s3-pro` are now suggested speech model IDs; `drama-3` is declared as multi-speaker. `s1` is no longer suggested, but `fishAudio.speech('s1')` works as before, including the warning when `normalizeLoudness` is set.
