---
"@ai-sdk/harness-claude-code": patch
"@ai-sdk/harness-opencode": patch
"@ai-sdk/harness-ai-sdk": patch
"@ai-sdk/harness-codex": patch
"@ai-sdk/harness-fx": patch
"@ai-sdk/harness-pi": patch
"@ai-sdk/harness": patch
---

feat(harness): clean up `HarnessV2` spec to always use `harnessOptions` instead of `providerOptions` except for the case where it's actually referring to provider options
