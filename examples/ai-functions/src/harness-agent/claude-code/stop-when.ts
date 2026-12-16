import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  stepCountIs,
  tool,
} from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
  });
  try {
    const agent = new HarnessAgent({
      harness: createClaudeCode(),
      auth: getHarnessAgentAuth(),
      getSandboxSession: async ({ sandboxId, abortSignal }) => {
        const sandbox = await experimental_getSandbox({
          provider: vercelSandbox,
          sandboxId,
          abortSignal,
        });
        await sandbox.resume({ abortSignal });
        return sandbox;
      },
      stopWhen: stepCountIs(1),
      tools: {
        getFirstCode: tool({
          description: 'Returns the first verification code.',
          inputSchema: z.object({}),
          execute: async () => ({ code: 'STEP_ONE_11' }),
        }),
        getSecondCode: tool({
          description: 'Returns the second verification code.',
          inputSchema: z.object({}),
          execute: async () => ({ code: 'STEP_TWO_22' }),
        }),
      },
    });

    const session = await agent.createSession({ sandbox });

    let slice = 1;
    let result = await agent.generate({
      session,
      prompt:
        'First call getFirstCode (and wait for its result before calling anything else). Then call getSecondCode. Finally reply with both codes.',
    });

    console.log(
      `Slice ${slice}: steps=${result.steps.length}, finishReason=${result.finishReason}, stoppedBy=${result.stoppedBy}`,
    );

    if (result.stoppedBy !== 'stop-condition') {
      throw new Error(
        `Expected first slice to stop with stoppedBy='stop-condition', got ${result.stoppedBy}`,
      );
    }

    while (result.stoppedBy === 'stop-condition') {
      slice += 1;
      result = await agent.generate({
        session,
        messages: [],
      });
      console.log(
        `Slice ${slice}: steps=${result.steps.length}, finishReason=${result.finishReason}, stoppedBy=${result.stoppedBy}`,
      );
    }

    console.log('\nFinal text:', result.text);
    if (
      !result.text.includes('STEP_ONE_11') ||
      !result.text.includes('STEP_TWO_22')
    ) {
      throw new Error(
        `Final text did not include both verification codes: ${result.text}`,
      );
    }
  } finally {
    await sandbox.delete();
  }
});
