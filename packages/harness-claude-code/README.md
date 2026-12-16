# AI SDK - Claude Code Harness

`HarnessV2` adapter backed by [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) that drives durable `HarnessAgent` sessions with [Claude Code](https://code.claude.com). The SDK runs in the host process while the `claude` binary is installed and runs inside the session's sandbox.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-claude-code @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
} from 'ai';

const agent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getSandbox({ provider: vercelSandbox, sandboxId, abortSignal }),
});

const sandbox = await createSandbox({
  provider: vercelSandbox,
  ports: [4319],
});
const session = await agent.createSession({ sandbox });

try {
  const result = await agent.generate({
    session,
    prompt: 'Read README.md and summarise the goals.',
  });
  console.log(result.text);
} finally {
  await sandbox.delete();
}
```

See the [Claude Code Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/claude-code) for more information.
