# AI SDK - Harness Specification and Agent

`HarnessAgent` implementation plus the underlying harness specification, including an expanded network session sandbox interface to support harness sandbox needs.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/harness @ai-sdk/harness-claude-code @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import {
  createHarnessSandboxTemplate,
  HarnessAgent,
} from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { tool } from 'ai';
import { z } from 'zod/v4';

const sandboxConfig = {
  bootstrapHash: 'ripgrep-v1',
  onBootstrap: async ({
    session,
    abortSignal,
  }: {
    session: {
      run: (opts: {
        command: string;
        abortSignal?: AbortSignal;
      }) => Promise<{ exitCode: number; stderr: string }>;
    };
    abortSignal?: AbortSignal;
  }) => {
    const result = await session.run({
      command:
        'command -v rg >/dev/null || (apt-get update && apt-get install -y ripgrep)',
      abortSignal,
    });
    if (result.exitCode !== 0) {
      throw new Error(`Failed to install ripgrep: ${result.stderr}`);
    }
  },
};

const agent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: async ({ sandboxId }) => {
    try {
      return await resumeVercelNetworkSandboxSession({ sandboxId });
    } catch {
      return await createVercelNetworkSandboxSession({
        sandboxId,
        runtime: 'node24',
        template: await createHarnessSandboxTemplate({
          harnesses: [claudeCode],
          sandboxConfig,
        }),
      });
    }
  },
  id: 'auth-agent',
  model: 'claude-sonnet-4-5',
  instructions:
    'You are a careful refactoring assistant. Prefer minimal diffs.',
  sandboxConfig: {
    ...sandboxConfig,
    onSession: async ({ session, sessionWorkDir, abortSignal }) => {
      await session.writeTextFile({
        path: `${sessionWorkDir}/README.md`,
        content: 'Workspace notes for this session.',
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

const session = await agent.createSession({ sandboxId: 'auth-agent-sandbox' });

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
for await (const part of streamResult.fullStream) {
  if (part.type === 'text-delta') {
    process.stdout.write(part.text);
  }
}
```

See the [Harness Specification and Agent documentation](https://ai-sdk.dev/docs/ai-sdk-harnesses) for more information.
