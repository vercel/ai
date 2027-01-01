---
'@ai-sdk/deepseek': patch
---

Preserve status and retry metadata for known DeepSeek Responses error events so transient errors received before output can use the configured retry budget. Keep quota and authentication errors non-retryable, and leave unknown error event codes unclassified.
