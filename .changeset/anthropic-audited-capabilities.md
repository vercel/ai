---
'@ai-sdk/anthropic': patch
---

Correct audited Claude capabilities: convert rejected budget thinking to adaptive thinking for Opus 4.7, Opus 4.8, Opus 5, and Sonnet 5; declare verified effort levels and fast-mode support; document computer protocol and structured-output restrictions; and correct sampling, compaction, task-budget, inference-geography, and mid-conversation system-message support.

Hide unavailable Opus 4.0, Opus 4.1, and Sonnet 4.0 IDs from the advertised catalog while retaining their request settings. Note that their historical capabilities could not be revalidated and may be outdated.
