---
'ai': patch
---

fix(ai): retry retryable provider stream errors that arrive before any output under `maxRetries`

Providers that hand the response stream over before the first output token can report a transient error in the stream, for example an OpenAI `server_is_overloaded` event that arrives after `response.in_progress`. `streamText` now retries such an error instead of surfacing an empty result, as long as the failed attempt produced no output, the error is retryable, and `maxRetries` has retries left. Request failures and pre-output stream errors share one `maxRetries` budget and the same backoff schedule, so one model call makes at most `maxRetries + 1` attempts. An explicit `streamRetries` or `onError` retry starts a new budget, as before.
