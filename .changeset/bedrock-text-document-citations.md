---
'@ai-sdk/amazon-bedrock': patch
---

Send plain text documents as text when citations are enabled, because Bedrock rejects them as bytes.
