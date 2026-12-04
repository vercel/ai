# AI SDK - Claude Code Harness (HarnessV2)

`HarnessV2` adapter that drives durable `HarnessAgent` sessions with [Claude Code](https://code.claude.com), whose `claude` binary the adapter installs from Claude Code's npm package and runs in the session's sandbox while the Claude Agent SDK runs in the host process, so the sandbox needs Node.js 22 or later with npm. Claude Code reaches the model through the Anthropic API (`ANTHROPIC_API_KEY`) or AI Gateway (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`) with the key added by the sandbox proxy, so the sandbox must support request transformations, as Vercel Sandbox does.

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

See the [Claude Code Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/claude-code) for more information.
