---
'@ai-sdk/deepgram': patch
---

fix(deepgram): keep caller-controlled warning values on one log line

Warnings echoed caller-controlled strings verbatim, so a voice or language preference (or a provider option value such as the container or bit rate) containing a line break could add forged lines to plain-text warning logs. Control characters in warning text are now rendered as visible escapes (`\n`, `\r`, `\u2028`), while plain values are unchanged.
