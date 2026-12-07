---
'@ai-sdk/harness-acp': patch
---

fix(harness-acp): give the first prompt of a session more time to load the host tool catalog

The first prompt of a session waited 10 seconds for the agent to load the host tools and then failed the turn. An agent that starts its MCP servers once it is prompted, such as Cursor, can take longer than that on a cold sandbox. The first prompt now waits up to 60 seconds. A refresh before a later prompt still waits 10 seconds. When the wait does time out, later turns of that bridge still fail, as before.

An abort during that wait now reaches the agent at once and ends the turn. The next prompt then waits for the host tools like a first prompt.
