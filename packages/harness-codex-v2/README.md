# AI SDK - Codex Harness (HarnessV2)

`HarnessV2` adapter that drives durable `HarnessAgent` sessions with [Codex](https://developers.openai.com/codex), whose `codex` binary the adapter installs from Codex's npm package and runs as `codex app-server` in the session's sandbox while the adapter talks to it from the host process, so the sandbox needs Node.js with npm. Codex reaches the model through the OpenAI API (`OPENAI_API_KEY`) or AI Gateway (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`) with the key added by the sandbox proxy, so the sandbox must support request transformations, as Vercel Sandbox does.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-codex-v2 @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';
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
