---
"@ai-sdk/openai": patch
---

feat(openai): add `gpt-live-1.1` and `gpt-live-1.2` as known Live model IDs and the `speechEagerness` Live session option

`openai.experimental_realtime('gpt-live-1.1')` and `('gpt-live-1.2')` now use the Live API without `{ api: 'live' }`. Previously `gpt-live-1.1` without an `api` option routed to the Realtime API; pass `{ api: 'realtime' }` to keep that.
