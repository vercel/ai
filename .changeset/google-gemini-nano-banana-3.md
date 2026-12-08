---
'@ai-sdk/google': patch
---

feat(google): add Gemini Nano Banana 3

- Add `gemini-nano-banana-3` to the Google language, Interactions and image model IDs.
- Interactions: `background` and `imageSize: '8K'` on `responseFormat` image entries, `imageTask` (`'upscale'`, `'svg_layering'`), and a `referenceType` file option (`'base_image'`, `'mask'`) for mask-constrained edits.
- GenerateContent: `imageConfig.background`, `imageConfig.task` and `imageConfig.imageSize: '8K'`, and an `imageMetadata.referenceType` file option.
