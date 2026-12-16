---
'@ai-sdk/harness-claude-code': patch
---

fix(harness-claude-code): read Claude Code's macOS Keychain credentials from the `claude-code-user` account and the `CLAUDE_CONFIG_DIR`-specific service, and write refreshed tokens back to the same item
