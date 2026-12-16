# AI SDK - AI SDK Harness (HarnessV2)

`HarnessV2` adapter that drives durable `HarnessAgent` sessions with AI SDK's `ToolLoopAgent`, running in the host process. Supports custom base instructions, custom built-in tools (including optional ready-made sandbox tools via `@ai-sdk/harness-ai-sdk/builtin-tools`), skills (`loadSkill`), Streamable HTTP MCP servers (`@ai-sdk/mcp`), vision, steering, and full log-reconstructed message history with `openai.store = false`.

> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-ai-sdk @ai-sdk/harness @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
} from 'ai';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';

const agent = new HarnessAgent({
  harness: createAiSdk({
    defaultModel: 'anthropic/claude-sonnet-4.6',
    tools: createAiSdkBuiltinTools(),
  }),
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

const result = await agent.generate({
  session,
  prompt: 'Read README.md and summarise the goals.',
});
console.log(result.text);
```

See the [AI SDK Harnesses documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses) and the [Building Agents guide](https://ai-sdk.dev/docs/agents/building-agents) for more information.
