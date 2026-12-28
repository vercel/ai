---
'@ai-sdk/provider-utils': patch
---

Require the AVI form type in RIFF headers so `detectMediaType` no longer identifies WAV files, WebP images, or truncated RIFF headers as AVI videos.
