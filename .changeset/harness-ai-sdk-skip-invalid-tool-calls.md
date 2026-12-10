---
'@ai-sdk/harness-ai-sdk': patch
---

fix(harness-ai-sdk): skip tool calls whose input failed schema validation

The AI SDK adapter recorded tool calls without the marker the AI SDK sets when a
call's input fails the tool's `inputSchema`, and then dispatched every recorded
call. Built-in tools that validate with a schema, such as custom built-ins passed
to `createAiSdk({ tools })` or `loadSkill`, therefore executed with input their
schema rejected, bypassing restrictions expressed in that schema, and the step
ended up with two tool results for the same tool call. Recorded calls now keep
the validation failure, and the drive does not dispatch such a call for any tool
kind (built-in, host, MCP, or client-side), live or when replaying a recorded
step. The AI SDK's validation error remains the only tool result for that call,
and the next step receives exactly one result per call.
