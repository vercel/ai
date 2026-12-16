# AI SDK - Bash Tool

A first-party, provider-independent bash tool for the [AI SDK](https://ai-sdk.dev/docs).

## Setup

```bash
npm i ai @ai-sdk/tool-bash @ai-sdk/sandbox-just-bash
```

## Usage

```ts
import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { createBashTool } from '@ai-sdk/tool-bash';
import {
  experimental_createSandbox as createSandbox,
  generateText,
  stepCountIs,
} from 'ai';

const bash = createBashTool();
const sandbox = await createSandbox({ provider: justBashSandbox });

try {
  await sandbox.workspace.writeFiles({
    files: [{ path: 'notes.txt', content: 'Apples: 10\nPears: 20\n' }],
  });

  const result = await generateText({
    model, // Your configured model with function calling support.
    tools: { bash },
    experimental_sandbox: sandbox,
    stopWhen: stepCountIs(5),
    prompt: 'Read notes.txt and write a summary to summary.txt.',
  });

  console.log(result.text);
  console.log(await sandbox.workspace.readTextFile({ path: 'summary.txt' }));
} finally {
  await sandbox.delete();
}
```

See the [Bash Tool documentation](https://ai-sdk.dev/docs/ai-sdk-core/tools#bash-tool) for more information.
