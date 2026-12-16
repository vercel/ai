---
'@ai-sdk/openai': patch
'@ai-sdk/provider': patch
'ai': patch
---

Route `gpt-live-1.1` to the Live API by default and support speech-triggered standby for Live WebRTC sessions with `wakePolicy` and `idleTimeoutSeconds`. Expose active and paused seconds when reported by the provider.
