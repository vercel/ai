---
'@ai-sdk/black-forest-labs': patch
---

feat(black-forest-labs): add FLUX 3.1 Image with fast and quality modes

`flux-3.1-image` now uses its own request format, which also becomes the default for unknown image model IDs; `flux-3-image-klein` IDs keep Klein's format. The new `mode` provider option (`'fast'` or `'quality'`) selects the endpoint's speed and quality trade-off, and `resolution` accepts FLUX 3.1's megapixel, `1k`/`2k`/`4k` and video-frame presets. Exact dimensions from `size` or `width`/`height` are sent as-is. `seed` and `steps`, which the endpoint rejects, are omitted with warnings.
