---
'ai': patch
---

Fix `getTextFromDataUrl` to percent-decode non-base64 text data URLs, preserve commas in the payload, and only base64-decode when the header has the `;base64` marker.
