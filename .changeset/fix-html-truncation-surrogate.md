---
'@ai-sdk/tool-web-fetch': patch
---

Fix `htmlToMarkdown()` leaving a lone surrogate in the converted content when the 2,000,000-character HTML limit falls between the halves of a surrogate pair.
