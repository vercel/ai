---
'@ai-sdk/provider': patch
'@ai-sdk/google': patch
'@ai-sdk/openai': patch
'@ai-sdk/xai': patch
---

feat(realtime): add `input-video-append` client event for streaming video frames to realtime models

The Google realtime model sends frames as Gemini Live realtime video input. OpenAI and xAI realtime models drop video frames, and other realtime models reject them as unsupported.
