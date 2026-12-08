---
'@ai-sdk/cohere': patch
---

feat(cohere): support image and mixed inputs for embeddings

Cohere embedding models accept the new `content` provider option, which adds images to the values that are embedded. Embed v4.0 and newer models embed images, and text and images together. Embed v3.0 models embed single images with the new `image` input type. Image tokens are included in the reported usage.
