# AI SDK - Codex Harness

`HarnessV2` adapter backed by [`@openai/codex`](https://www.npmjs.com/package/@openai/codex) that drives durable `HarnessAgent` sessions with [Codex](https://developers.openai.com/codex). The adapter runs `codex app-server` inside the session's sandbox and communicates with it from the host process.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-codex @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

const agent = new HarnessAgent({
  harness: codex,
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

See the [Codex Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/codex) for more information.
