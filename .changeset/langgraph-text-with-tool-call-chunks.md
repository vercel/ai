---
'@ai-sdk/langchain': patch
---

fix(langchain): keep the text of a LangGraph message chunk that also carries tool call chunks

`toUIMessageStream` returned right after handling `tool_call_chunks`, so the text, reasoning and citations of the same message chunk were never emitted. They are now handled before the tool call chunks.
