---
'@ai-sdk/gateway': patch
---

fix(provider/gateway): map `no_zdr_providers_available` and `no_providers_available` responses to `GatewayInvalidRequestError` and `GatewayForbiddenError`
