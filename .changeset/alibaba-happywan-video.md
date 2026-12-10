---
'@ai-sdk/alibaba': patch
---

feat(alibaba): HappyWan video models, audio references, and wan3 task options

- Add `happywan`, `happywan-prime`, and `happywan-prime-us` to the video model catalog (2-45 s, 480P to 1080P).
- `inputReferences` are typed by their media type, or by file extension for URLs without one, so audio references (`audio/*`, `.mp3`, `.wav`) are sent as `reference_audio` on wan3 models instead of `reference_image`. Inline audio is sent as a data URI. wan2.7 skips audio references with a warning.
- New wan3 provider options: `referenceTaskType` (`auto`, `reference`, `edit`, `extend`) for video editing and extension, `returnLastFrame`, returned as `providerMetadata.alibaba.lastFrameUrl`, and `outputFormat` (`mp4` or `mov`, returned as `video/quicktime`). Older models ignore them with a warning.
- `ratio` accepts `21:9`.
