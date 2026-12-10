---
"@ai-sdk/harness-codex": patch
---

fix(harness-codex): keep the turn open for spawned sub-agents and prompt the agent when background work finishes

A turn that spawned a sub-agent through `spawn_agent` still ended at the parent
thread's `turn/completed`, so the host stopped the session while the sub-agent
was running. The bridge now tracks spawned sub-agents and holds the turn until
each one ends, either through a `subAgentActivity` completion on the parent
thread or through the sub-agent thread's own failed `turn/completed`.

Background terminals and sub-agents that finish while Codex is idle now also
prompt the agent: the bridge sends one follow-up `turn/start` on the same thread
naming what finished (command, status and exit code for a terminal; thread and
status for a sub-agent), and streams that turn as further steps of the same host
turn. Completions that land together share one follow-up, and the follow-up does
not repeat the terminal output or the sub-agent's result text, which are already
in the thread.
