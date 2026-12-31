---
'@ai-sdk/deepgram': patch
---

fix(deepgram): accept full voice names such as `aura-2-thalia-en` as `voice` and use a default English voice for the `aura`, `aura-2` and `flux` model IDs when `voice` is omitted and no other language is requested
