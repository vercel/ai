# AI SDK - Deep Agents Harness

A [HarnessV1](../harness) adapter that runs [Deep Agents](https://github.com/langchain-ai/deepagentsjs)
(LangChain's LangGraph-based agent harness) as a coding-agent runtime inside an
AI SDK sandbox.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-deepagents @ai-sdk/harness @ai-sdk/sandbox-vercel
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { deepAgents } from '@ai-sdk/harness-deepagents';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox as createSandbox } from 'ai';

const agent = new HarnessAgent({
  harness: deepAgents,
});
const sandbox = await createSandbox({
  provider: vercelSandbox,
  ports: [4319],
  template: await agent.getSandboxTemplate(),
  providerOptions: {
    vercel: {
      runtime: 'node24',
    },
  },
});
const session = await agent.createSession({ sandbox });
try {
  console.log(
    (await agent.generate({ session, prompt: 'Inspect this project.' })).text,
  );
} finally {
  await session.destroy();
  await sandbox.delete();
}
```

See the [Deep Agents Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/deepagents) for more information.
