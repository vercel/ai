---
'@ai-sdk/mcp': patch
---

fix(mcp): validate authorization endpoint scheme and fail closed on missing stored OAuth state

`startAuthorization` now rejects metadata `authorization_endpoint` values that are not HTTPS (HTTP(S) on the configured loopback origin is still allowed), so untrusted metadata cannot hand `redirectToAuthorization` a `javascript:`, `data:`, `file:` or custom-scheme URL. During code exchange, a provider that implements `storedState` but returns `undefined` now fails state validation instead of silently skipping the CSRF check; providers that do not implement `storedState` are unaffected.
