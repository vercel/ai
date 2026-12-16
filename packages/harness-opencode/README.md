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
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
} from 'ai';

const agent = new HarnessAgent({
  harness: openCode,
  getSandboxSession: ({ sandboxId }) =>
    getSandbox({ provider: vercelSandbox, sandboxId }),
});

const sandbox = await createSandbox({
  provider: vercelSandbox,
  providerOptions: {
    vercel: {
      runtime: 'node24',
    },
  },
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

See the [OpenCode Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/opencode) for more information.
