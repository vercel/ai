import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import {
  assertHarnessToolModelOutputResult,
  createHarnessToolModelOutputFixture,
  harnessToolModelOutputPrompt,
} from '../../lib/harness-tool-model-output';
import { run } from '../../lib/run';

run(async () => {
  const sandboxSession = await createVercelNetworkSandboxSession({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
    template: await new HarnessAgent({
      auth: getHarnessAgentAuth(),
      harness: createAiSdk({
        tools: createAiSdkBuiltinTools({ toolSearch: true }),
      }),
      getSandboxSession: ({ sandboxId }) =>
        resumeVercelNetworkSandboxSession({ sandboxId }),
    }).getSandboxTemplate(),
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
        harness: createAiSdk({
          tools: createAiSdkBuiltinTools({ toolSearch: true }),
        }),
        getSandboxSession: ({ sandboxId }) =>
          resumeVercelNetworkSandboxSession({ sandboxId }),
        tools: { inspectImage },
      });

      const session = await agent.createSession({ sandboxSession });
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
    await sandboxSession.destroy();
  }
});
