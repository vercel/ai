# AI SDK - Claude Code Harness (HarnessV2)

`HarnessV2` adapter that drives durable `HarnessAgent` sessions with [Claude Code](https://code.claude.com) running in the session's sandbox. The Claude Agent SDK runs in the host process and starts the `claude` binary in the sandbox, which the adapter's bootstrap recipe installs.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-claude-code-v2 @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code-v2';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

const agent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: ({ sandboxId }) =>
    resumeVercelNetworkSandboxSession({ sandboxId }),
});

const sandboxSession = await createVercelNetworkSandboxSession();
const session = await agent.createSession({ sandboxSession });

const result = await agent.generate({
  session,
  prompt: 'Read README.md and summarise the goals.',
});
console.log(result.text);
```

## Authentication

Claude Code reaches the model through the Anthropic API when `ANTHROPIC_API_KEY` is set, and through AI Gateway (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`) otherwise. Pass `createClaudeCode({ auth: 'anthropic' })` or `createClaudeCode({ auth: 'ai-gateway' })` to choose explicitly.

The key never enters the sandbox: the `claude` process gets a placeholder, and the sandbox proxy replaces it with the key on requests to the API. The sandbox must therefore support request transformations, as Vercel Sandbox does.

## Tools

- Claude Code's built-in tools `Bash`, `Read`, `Write`, `Edit`, `Glob`, `Grep` and `TodoWrite` run in the sandbox. The host gates every call before it runs and records its result.
- The agent's own tools run in the host process and reach Claude Code through an in-process MCP server. A tool that needs the user's approval suspends the turn; once the user responds, the next drive runs the call and resumes Claude Code with its outcome.
- Tools of the agent's `mcpServers` (Streamable HTTP) are called from the host as well.

## Skills

The agent's `skills` reach Claude Code as a plugin in the session's harness state directory, so Claude Code lists them as `harness:<name>` and loads them with its `Skill` tool, which the host gates like the other built-in tools. Claude Code's own settings sources stay off, so nothing in the sandbox changes how tool calls are gated.

## Sessions

Claude Code keeps its conversation in the sandbox and resumes it by session ID, so a session continues in any process as long as it reaches the same sandbox. Steering messages join the running turn at Claude Code's next opportunity, prompts queued while a turn runs start the next turn together, and a cancel stops the running turn.
