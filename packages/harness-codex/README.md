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
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
} from 'ai';

const agent = new HarnessAgent({
  harness: codex,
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

See the [Codex Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/codex) for more information.
