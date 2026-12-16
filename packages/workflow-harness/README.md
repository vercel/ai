# AI SDK - Workflow Harness

Run an AI SDK `HarnessAgent` (Claude Code, Codex, Pi) as a **durable workflow**
using the [Workflow DevKit](https://www.npmjs.com/package/workflow). A turn can
be divided into time slices or semantic agent steps.

> **Note**: This package is deprecated. Durability is now built directly into `HarnessAgent` in `@ai-sdk/harness`.

## Setup

```bash
npm i ai @ai-sdk/workflow-harness workflow @ai-sdk/harness @ai-sdk/harness-claude-code @ai-sdk/sandbox-vercel zod
```

## Usage

```ts
import {
  runHarnessAgentStep,
  type HarnessWorkflowState,
} from '@ai-sdk/workflow-harness';

export async function agentStep(
  state: HarnessWorkflowState,
): Promise<HarnessWorkflowState> {
  'use step';

  const { HarnessAgent } = await import('@ai-sdk/harness/agent');
  const { claudeCode } = await import('@ai-sdk/harness-claude-code');
  const {
    experimental_createSandbox: createSandbox,
    experimental_getSandbox: getSandbox,
    stepCountIs,
  } = await import('ai');
  const { vercelSandbox } = await import('@ai-sdk/sandbox-vercel');
  const steppedAgent = new HarnessAgent({
    harness: claudeCode,
    stopWhen: stepCountIs(1),
  });
  const sandboxId = `harness-${state.sessionId}`;
  let sandbox;
  if (state.resumeFrom == null && state.continueFrom == null) {
    sandbox = await createSandbox({
      provider: vercelSandbox,
      ports: [4319],
      template: await steppedAgent.getSandboxTemplate(),
      providerOptions: {
        vercel: {
          name: sandboxId,
          runtime: 'node24',
        },
      },
    });
  } else {
    sandbox = await getSandbox({ provider: vercelSandbox, sandboxId });
    await sandbox.resume();
  }

  return runHarnessAgentStep({ agent: steppedAgent, state, sandbox });
}
```

See the [Workflow Utilities documentation](https://ai-sdk.dev/docs/ai-sdk-harnesses/workflow-utilities) for more information.
