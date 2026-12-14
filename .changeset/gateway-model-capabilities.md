---
'@ai-sdk/gateway': patch
---

feat(provider/gateway): export `gatewayModelCapabilities` to look up a model's capabilities, serving providers, and supported provider options. The lookup returns only public catalog fields and options. Callers can modify the returned capabilities and provider options without affecting later lookups.
