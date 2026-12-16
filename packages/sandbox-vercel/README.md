# AI SDK - Vercel Sandbox

Sandbox provider implementation for [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox).

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/sandbox-vercel
```

## Usage

```ts
import { experimental_createSandbox as createSandbox } from 'ai';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';

const sandbox = await createSandbox({
  provider: vercelSandbox,
  ports: [3000],
  providerOptions: {
    vercel: {
      runtime: 'node24',
    },
  },
});

try {
  await sandbox.workspace.writeFiles({
    files: [{ path: 'hello.txt', content: 'hi' }],
  });

  const { stdout } = await sandbox.workspace.run({
    command: 'cat hello.txt',
  });
  console.log(stdout); // "hi"
} finally {
  await sandbox.delete();
}
```

Sandbox providers are typically used in combination with [first-party tools](https://ai-sdk.dev/docs/ai-sdk-core/tools) or [the `HarnessAgent` layer](https://ai-sdk.dev/docs/ai-sdk-harnesses/harness-agent). See these docs for more information.
