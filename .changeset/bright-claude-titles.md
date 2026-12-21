---
'@ai-sdk/anthropic': patch
'@ai-sdk/amazon-bedrock': patch
'@ai-sdk/google-vertex': patch
'@ai-sdk/gateway': patch
---

Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking and automatic recovery from thinking prefix mismatches. Support streaming titles and estimated thinking tokens. Preserve strict tool input constraints on Anthropic and Bedrock Converse and prevent failed schema enforcement from returning executable tool calls.
