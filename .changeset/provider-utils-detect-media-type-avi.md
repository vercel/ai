---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): detectMediaType no longer misidentifies WAV and WebP as AVI when filtering for video

The `video/x-msvideo` (AVI) signature previously matched only the leading
`RIFF` bytes, so `detectMediaType` with `topLevelType: 'video'` returned
`video/x-msvideo` for WAV (RIFF…WAVE) and WebP (RIFF…WEBP) data. The
signature now also requires the `AVI ` fourcc at bytes 8-11, matching the
existing RIFF-based WebP signature.
