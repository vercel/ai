---
'@ai-sdk/black-forest-labs': patch
---

feat(black-forest-labs): add FLUX 3.1 Video with fast and quality modes

`flux-3.1-video` now uses its own request format, which also becomes the default for unknown video model IDs; `flux-3-video` is unchanged. The new `mode` provider option (`'fast'` or `'quality'`) selects the endpoint's speed and quality trade-off, `resolution` accepts `qhd` and `uhd`, and `aspectRatio` accepts `9:21`. `image` or a `first_frame` is sent as `start_frame`, and `inputReferences` are sent as typed image, video, and audio `references`. Options the endpoint does not accept (`keyframes`, `draft`, `draftCache`, a `last_frame`, and `generateAudio: false`) are omitted with warnings.
