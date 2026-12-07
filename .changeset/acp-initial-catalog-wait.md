---
'@ai-sdk/harness-acp': patch
---

fix(harness-acp): give the first prompt of a session more time to load the host tool catalog

The first prompt of a session waited 10 seconds for the agent to load the host tools and then failed the turn, and every later turn of that bridge with it. An agent that starts its MCP servers once it is prompted, such as Cursor, can take longer than that on a cold sandbox. The first prompt now waits up to 60 seconds. A refresh before a later prompt still waits 10 seconds.
