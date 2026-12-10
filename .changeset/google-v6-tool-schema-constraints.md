---
'@ai-sdk/google': patch
---

fix(google): keep `minItems`, `maxItems`, `minimum`, `maximum`, `maxLength` and `pattern` in tool input schemas

Tool input schemas sent to Gemini lost every constraint except `minLength`, so the model wrote tool calls that the tool's own schema then rejected, such as 30 items for an array limited to 16. The constraints that Google's schema format supports are now kept in function declarations. Structured output schemas are unchanged.
