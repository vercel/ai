---
'@ai-sdk/otel': patch
---

fix(otel): stop setting GenAI metric names as chat span attributes and record time to first chunk as `gen_ai.response.time_to_first_chunk`
