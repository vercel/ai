---
'@ai-sdk/anthropic': patch
'@ai-sdk/amazon-bedrock': patch
---

Fix Claude Opus and Sonnet 5.6 rejecting strict tool schemas with unsupported keywords. The providers preserve supported constraints and warn when they adapt a schema. Use Zod or a `jsonSchema` validator to enforce the original constraints locally.
