---
'@ai-sdk/harness-claude-code': patch
'@ai-sdk/harness': patch
---

fix(harness-claude-code): a host tool call that the bridge's MCP server rejected was still executed by the host, so Claude's retry ran the tool a second time. The host is now only asked to execute calls the MCP server accepts. A host tool result that arrives after the runtime already settled the call no longer keeps later steps of the turn from ending.
