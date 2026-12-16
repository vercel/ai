# AI SDK - just-bash Sandbox

Sandbox provider implementation for [`just-bash`](https://github.com/vercel-labs/just-bash), an in-process JavaScript bash environment with a virtual filesystem.

-> **Note**: This package is experimental.

## Setup

```bash
npm i ai @ai-sdk/sandbox-just-bash
```

## Usage

```ts
import { experimental_createSandbox as createSandbox } from 'ai';
import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';

const sandbox = await createSandbox({
  provider: justBashSandbox,
  providerOptions: {
    justBash: {
      cwd: '/work',
    },
  },
});

try {
  await sandbox.workspace.writeFiles({
    files: [{ path: '/work/hello.txt', content: 'hi' }],
  });

  const { stdout } = await sandbox.workspace.run({
    command: 'cat /work/hello.txt',
  });
  console.log(stdout); // "hi"
} finally {
  await sandbox.delete();
}
```

Sandbox providers are typically used in combination with [first-party tools](https://ai-sdk.dev/docs/ai-sdk-core/tools) or [the `HarnessAgent` layer](https://ai-sdk.dev/docs/ai-sdk-harnesses/harness-agent). See these docs for more information.
