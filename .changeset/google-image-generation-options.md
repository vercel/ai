---
'@ai-sdk/google': patch
---

feat(google): add image background, image task, mask reference and 8K options

- Interactions: `background` and `imageSize: '8K'` on `responseFormat` image entries, `imageTask` (`'upscale'`, `'svg_layering'`), and a `referenceType` file option (`'base_image'`, `'mask'`) for mask-constrained edits.
- GenerateContent: `imageConfig.background`, `imageConfig.task` and `imageConfig.imageSize: '8K'`, and an `imageMetadata.referenceType` file option.
