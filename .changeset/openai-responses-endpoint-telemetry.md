---
'@ai-sdk/openai': patch
'@ai-sdk/azure': patch
'@ai-sdk/amazon-bedrock': patch
---

Report the HTTP request URL from `OpenAIResponsesLanguageModel` (also used by Azure Responses and Bedrock Mantle Responses) so OpenTelemetry spans record `server.address` and `server.port`.
