# AI SDK - OpenCode Harness (HarnessV2)

`HarnessV2` adapter that drives durable `HarnessAgent` sessions with OpenCode 2.x running in the host process, with OpenCode's built-in tools (`shell`, `read`, `write`, `edit`, `patch`, `glob`, `grep`, `skill`) operating on the session's sandbox. Models are reached through AI Gateway (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`).

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-opencode-v2 @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode-v2';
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
