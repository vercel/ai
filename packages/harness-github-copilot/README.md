# AI SDK - GitHub Copilot Harness

The **[@ai-sdk/harness-github-copilot](https://www.npmjs.com/package/@ai-sdk/harness-github-copilot)** package runs GitHub Copilot CLI through its Agent Client Protocol server and the AI SDK harness abstraction.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness-github-copilot @ai-sdk/harness @ai-sdk/sandbox-vercel
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { githubCopilot } from '@ai-sdk/harness-github-copilot';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox as createSandbox } from 'ai';

const agent = new HarnessAgent({
  harness: githubCopilot,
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
  const result = await agent.generate({
    session,
    prompt: 'Inspect this project and summarize its purpose.',
  });
  console.log(result.text);
} finally {
  await session.destroy();
  await sandbox.delete();
}
```

See the [GitHub Copilot Harness documentation](https://ai-sdk.dev/providers/ai-sdk-harnesses/github-copilot) for more information.
