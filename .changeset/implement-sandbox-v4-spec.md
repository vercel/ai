---
'@ai-sdk/provider': patch
'@ai-sdk/provider-utils': patch
'ai': patch
'@ai-sdk/sandbox-vercel': patch
'@ai-sdk/sandbox-just-bash': patch
'@ai-sdk/tool-bash': patch
'@ai-sdk/anthropic': patch
'@ai-sdk/workflow': patch
'@ai-sdk/tui': patch
'@ai-sdk/harness': patch
'@ai-sdk/harness-acp': patch
'@ai-sdk/harness-ai-sdk': patch
'@ai-sdk/harness-claude-code': patch
'@ai-sdk/harness-cline': patch
'@ai-sdk/harness-codex': patch
'@ai-sdk/harness-deepagents': patch
'@ai-sdk/harness-fx': patch
'@ai-sdk/harness-grok-build': patch
'@ai-sdk/harness-opencode': patch
'@ai-sdk/harness-pi': patch
'@ai-sdk/workflow-harness': patch
---

feat(sandbox): implement unified Sandbox V4 specification across provider spec, core runtime, sandbox providers, tools, harnesses, and workflows

Updates experimental sandbox APIs to the Sandbox V4 specification:
- Adds `Experimental_SandboxProviderV4`, `Experimental_SandboxNotFoundError`, and `Experimental_SandboxNotRunningError` in `@ai-sdk/provider`, and `experimental_createSandbox`, `experimental_lazySandbox`, `experimental_getSandbox`, `experimental_listSandboxes`, `experimental_stopSandbox`, `experimental_resumeSandbox`, and `experimental_deleteSandbox` in `ai`.
- Replaces `Experimental_SandboxSession` with `Experimental_Sandbox` / `Experimental_SandboxWorkspace`, renames tool execution's `experimental_sandbox` option to `experimental_sandboxWorkspace`, and removes `sandbox.description`.
- Migrates `@ai-sdk/sandbox-vercel` (`createVercelSandbox` / `vercelSandbox`) and `@ai-sdk/sandbox-just-bash` (`createJustBashSandbox` / `justBashSandbox`) to `Experimental_SandboxProviderV4`, removing legacy `*SandboxSession` exports and their `@ai-sdk/harness` dependency.
- Renames `sandboxSession` to `sandbox` across `@ai-sdk/harness`, all harness adapters, and `@ai-sdk/workflow-harness`, and defaults bridge ports to `4319`.
