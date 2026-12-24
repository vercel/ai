# AI SDK - OpenCode Harness

`HarnessV2` adapter backed by [`@opencode/core`](https://www.npmjs.com/package/@opencode/core) that drives durable `HarnessAgent` sessions with OpenCode. The runtime runs in the host process while built-in tools operate on the session's sandbox.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-opencode @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

const agent = new HarnessAgent({
  harness: openCode,
  getSandboxSession: ({ sandboxId }) =>
    resumeVercelNetworkSandboxSession({ sandboxId }),
});

const sandboxSession = await createVercelNetworkSandboxSession({
  runtime: 'node24',
});
const session = await agent.createSession({ sandboxSession });

const result = await agent.generate({
  session,
  prompt: 'Read README.md and summarise the goals.',
});
console.log(result.text);
```

See the [OpenCode Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/opencode) for more information.
