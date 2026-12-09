---
'@ai-sdk/langchain': patch
---

Fix duplicate and historical reasoning blocks (and historical citations) emitted by `toUIMessageStream` with `@langchain/openai` >=1.8.0 and `@langchain/core` >=1.3.x.

- Distinguish incremental reasoning deltas from complete response snapshots on streaming chunks so terminal `response.completed` chunks only fill in reasoning when none was streamed.
- Record each LangGraph namespace's initial `values` snapshot as input state so prior turns' reasoning and citations are not re-emitted on follow-up turns or interrupt resumes.
