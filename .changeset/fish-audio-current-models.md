---
'@ai-sdk/fish-audio': patch
---

feat(fish-audio): add `drama-3` and drop the deprecated `s1` from the speech model catalog

`drama-3` is now suggested as a speech model ID and declared as multi-speaker. Fish Audio retires `s1` on December 31, 2026 and then serves `s1` requests with `s2.1-pro`, so `s1` is no longer suggested and is passed through like any other model ID; `normalizeLoudness` is now sent for it instead of being dropped with a warning.
