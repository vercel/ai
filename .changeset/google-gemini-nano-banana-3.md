---
'@ai-sdk/google': patch
---

feat(google): add Gemini Nano Banana 3

- Add `gemini-nano-banana-3` to the Google model catalog for language, Interactions and image models, with its thinking levels (`minimal`, `medium`, `high`), so `reasoning: 'low'` maps to `minimal` instead of sending a level the model rejects.
- Interactions: `background` and `imageSize: '8K'` on `responseFormat` image entries, `imageTask` (`'upscale'`, `'svg_layering'`), and a `referenceType` file option (`'base_image'`, `'mask'`) for mask-constrained edits.
- GenerateContent: `imageConfig.background`, `imageConfig.task` and `imageConfig.imageSize: '8K'`, and an `imageMetadata.referenceType` file option.
