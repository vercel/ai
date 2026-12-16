# AI SDK - Harness Specification and Agent

`HarnessAgent` implementation plus the underlying harness specification for running coding-agent harnesses inside AI SDK sandboxes.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness @ai-sdk/harness-claude-code @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox as createSandbox, tool } from 'ai';
import { z } from 'zod/v4';

const agent = new HarnessAgent({
  harness: claudeCode,
  id: 'auth-agent',
  model: 'claude-sonnet-4-5',
  instructions:
    'You are a careful refactoring assistant. Prefer minimal diffs.',
  sandboxConfig: {
    bootstrapHash: 'ripgrep-v1',
    onBootstrap: async ({ workspace, abortSignal }) => {
      const result = await workspace.run({
        command:
          'command -v rg >/dev/null || (apt-get update && apt-get install -y ripgrep)',
        abortSignal,
      });
      if (result.exitCode !== 0) {
        throw new Error(`Failed to install ripgrep: ${result.stderr}`);
      }
    },
    onSession: async ({ workspace, sessionWorkDir, abortSignal }) => {
      await workspace.writeFiles({
        files: [
          {
            path: `${sessionWorkDir}/README.md`,
            content: 'Workspace notes for this session.',
          },
        ],
        abortSignal,
      });
    },
  },
  tools: {
    deploy: tool({
      description: 'Deploy to a target environment',
      inputSchema: z.object({ env: z.enum(['staging', 'production']) }),
      execute: async ({ env }) => ({ url: `https://${env}.example.com` }),
    }),
  },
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
  const generateResult = await agent.generate({
    session,
    prompt: 'Fix the failing test in src/auth.ts',
  });
  console.log(generateResult.text);

  // Streaming
  const streamResult = await agent.stream({
    session,
    prompt: 'Now write a regression test',
  });
  for await (const part of streamResult.stream) {
    if (part.type === 'text-delta') {
      process.stdout.write(part.text);
    }
  }
} finally {
  await session.destroy();
  await sandbox.delete();
}
```

See the [Harness Specification and Agent documentation](https://ai-sdk.dev/docs/ai-sdk-harnesses) for more information.
