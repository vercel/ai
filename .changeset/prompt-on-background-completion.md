---
"@ai-sdk/harness-codex": patch
---

fix(harness-codex): keep the turn open for spawned sub-agents and prompt the agent when background work finishes

A turn that spawned a sub-agent through `spawn_agent` still ended at the parent
thread's `turn/completed`, so the host stopped the session while the sub-agent
was running. The bridge now tracks spawned sub-agents and holds the turn until
each one ends, through a `subAgentActivity` completion on the parent thread or
through the sub-agent thread's own `turn/completed`.

Background terminals and sub-agents that finish while Codex is idle now also
prompt the agent: the bridge sends one follow-up `turn/start` on the same thread
naming what finished (command, status and exit code for a terminal; thread and
status for a sub-agent), and streams that turn as further steps of the same host
turn. The follow-up is sent once the turn's background work has finished, so a
slow terminal gates the report on faster completions, and completions that land
together share one follow-up.

The follow-up names only what finished. It does not include the terminal output
or the sub-agent's result text, because that content does not belong in the user
input that drives the next model turn; the prompt tells the agent when the output
is not available. Whether Codex makes a finished background terminal's final
output available to the model afterwards has not been verified, so the follow-up
makes no promise about it. Token usage reported on sub-agent threads is not added
to the turn's `totalUsage`.
