---
'@ai-sdk/alibaba': patch
---

fix(provider/alibaba): accept video resolution tiers in any letter case

A resolution tier written in lowercase (`720p`, `1080p`, and `480p` on wan3) was not recognized. On wan2.6 image-to-video it was sent unchanged, and the API failed the task with `resolution 720p is not supported, available ones are ['720P', '1080P']`. On wan2.7 and wan3 it was dropped with an unsupported warning, and the video was generated at the model's default resolution. A tier that differs from a supported one only by letter case is now sent in the API's form. `WIDTHxHEIGHT` values and unsupported tiers behave as before.
