---
'@ai-sdk/gateway': patch
---

fix(provider/gateway): advertise no provider options for router models in the gateway model catalog

`gatewayModelCapabilities` reports router models such as `vercel/auto` with no providers and no per-model options, since the model that serves a request varies. `gateway` provider options can still be passed to them.
