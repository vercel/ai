---
'@ai-sdk/harness': patch
---

fix(harness): deny host tool calls that tool filtering excludes in HarnessV2 agents

`activeTools`, `inactiveTools` and a per-turn `prepareCall` only shaped the tool specs advertised to the runtime, while the executor kept every configured host tool runnable. A runtime that controls the tool call it reports, such as a sandboxed CLI forwarding its own hook payload, could therefore have a host tool run that the app excluded. `executeHostTool()` now checks each call against the host tools of the turn before asking for approval and before running the tool, and returns a denied tool result with the reason `Tool '<name>' is disabled by tool filtering.` instead, the same way filtered built-in tools are denied. A call whose effect already finished still replays its recorded result, so durable replay is unaffected.
