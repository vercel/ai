---
'@ai-sdk/harness': patch
'@ai-sdk/harness-codex': patch
'@ai-sdk/harness-fx': patch
---

fix(harness-codex, harness-fx): read Codex keyring credentials on Windows by hashing the extended-length home path Codex uses for the keyring account
