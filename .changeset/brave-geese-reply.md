---
"@ai-sdk/gateway": patch
---

feat(gateway): add `openai/gpt-live-1.2` as a Live model and accept the `speechEagerness` OpenAI Live option

OpenAI Live rows no longer advertise or type `providerOptions.openai.client`, which Gateway's WebSocket-only Live route always rejected.
