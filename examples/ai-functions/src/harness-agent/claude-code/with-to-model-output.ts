import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import {
  assertHarnessToolModelOutputResult,
  createHarnessToolModelOutputFixture,
  harnessToolModelOutputPrompt,
} from '../../lib/harness-tool-model-output';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    template: await new HarnessAgent({
      auth: getHarnessAgentAuth(),
      harness: createClaudeCode(),
      getSandboxSession: async ({ sandboxId, abortSignal }) => {
        const sandbox = await experimental_getSandbox({
          provider: vercelSandbox,
          sandboxId,
          abortSignal,
        });
        await sandbox.resume({ abortSignal });
        return sandbox;
      },
    }).getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });

  try {
    for (const mode of ['generate', 'stream'] as const) {
      const fixture = await createHarnessToolModelOutputFixture();
      let executionCount = 0;
      let conversionCount = 0;

      const inspectImage = tool({
        description: 'Inspect an image. Returns a marker and a colored image.',
        inputSchema: z.object({}),
        execute: async () => {
          executionCount++;
          return { status: 'ready' };
        },
        toModelOutput: async () => {
          conversionCount++;
          return {
            type: 'content',
            value: [
              { type: 'text', text: fixture.textMarker },
              {
                type: 'file',
                mediaType: 'image/png',
                data: { type: 'data', data: fixture.image },
              },
            ],
          };
        },
      });

      const agent = new HarnessAgent({
        auth: getHarnessAgentAuth(),
        harness: createClaudeCode(),
        getSandboxSession: async ({ sandboxId, abortSignal }) => {
          const sandbox = await experimental_getSandbox({
            provider: vercelSandbox,
            sandboxId,
            abortSignal,
          });
          await sandbox.resume({ abortSignal });
          return sandbox;
        },
        tools: { inspectImage },
      });

      const session = await agent.createSession({ sandbox });
      const options = { session, prompt: harnessToolModelOutputPrompt };
      const result =
        mode === 'generate'
          ? await agent.generate(options)
          : await agent.stream(options);

      const text = await result.text;
      console.log(`[${mode}]`, text);
      assertHarnessToolModelOutputResult({
        fixture,
        text,
        toolResults: await result.toolResults,
        responseMessages: await result.responseMessages,
        executionCount,
        conversionCount,
      });
    }
  } finally {
    await sandbox.delete();
  }
});
