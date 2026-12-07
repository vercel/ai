---
'@ai-sdk/provider-utils': patch
'ai': patch
---

feat(ai): add `metadata` field to `ModelMessage`, preserve `UIMessage.metadata` in `convertToModelMessages`, and add summary message helpers (`markSummaryMessage`, `createSummaryMessage`, `isSummaryMessage`, `getSummaryMetadata`, `extractSummary`)
