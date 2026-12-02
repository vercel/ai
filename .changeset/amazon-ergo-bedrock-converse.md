---
'@ai-sdk/amazon-bedrock': patch
---

feat(amazon-bedrock): add Amazon Ergo 1.0 (`us.amazon.ergo-1.0`, `global.amazon.ergo-1.0`) on the Converse API. `reasoningConfig.maxReasoningEffort` is sent as `reasoning.effort`, and the `temperature`, `topP`, and `stopSequences` settings that the model rejects are removed with a warning.
