---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): detect MP3s whose ID3v2.4 tag has a footer

`detectMediaType` skipped the ID3v2 header and tag body but not the optional 10-byte ID3v2.4 footer (flag bit 4), which is not counted in the tag size. For tagged MP3s with a footer, signature matching started at the footer (`3DI...`) instead of the first audio frame, so detection returned `undefined`. The footer is now skipped when the flag is set.
