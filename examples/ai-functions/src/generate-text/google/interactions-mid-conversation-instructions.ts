import { google } from '@ai-sdk/google';
import { generateText, stepCountIs, tool, type LanguageModelUsage } from 'ai';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { run } from '../../lib/run';

run(async () => {
  const model = google.interactions('gemini-4-hydrogen');
  const instructions = 'Help customers with their orders. Answer briefly.';
  // Gemini 4 needs at least 4,096 input tokens for implicit caching. Put the
  // long context in the first user turn so changing system_instruction on main
  // invalidates it. A fresh session ID prevents reuse across separate runs.
  const handbook = Array.from(
    { length: 350 },
    (_, i) =>
      `Policy ${i + 1}: Standard orders have a 30-day return window. Verify the order ID before refunds. Escalate billing disputes to the finance team.`,
  ).join('\n');
  // Register every tool with the SDK. Only the original refund tool is sent in
  // the top-level tools list; escalation is introduced by system_input later.
  const tools = {
    refund: tool({
      description: 'Refund an order.',
      inputSchema: z.object({ orderId: z.string() }),
      execute: async ({ orderId }) => ({ orderId, status: 'refunded' }),
    }),
    escalate: tool({
      description: 'Escalate an order for billing review.',
      inputSchema: z.object({ orderId: z.string() }),
      execute: async ({ orderId }) => ({ orderId, status: 'escalated' }),
      providerOptions: {
        google: {
          omitFromRequestTools: true,
        },
      },
    }),
  };

  const first = await generateText({
    model,
    instructions,
    tools,
    prompt: `Session: ${randomUUID()}\n\n${handbook}\n\nHello, I have a question about order 12345.`,
  });
  console.log('First turn:', first.text);
  printUsage('Turn 1', first.steps);

  const interactionId = first.finalStep.providerMetadata?.google?.interactionId;
  if (typeof interactionId !== 'string') {
    throw new Error('The first turn did not return an interaction ID.');
  }

  const second = await generateText({
    model,
    instructions,
    tools,
    stopWhen: stepCountIs(2),
    allowSystemInMessages: true,
    messages: [
      {
        role: 'system',
        content:
          'Refunds are paused while this account is under billing review. Escalate refund requests instead.',
        providerOptions: {
          google: {
            systemInput: true,
            removedTools: ['refund'],
            addedTools: ['escalate'],
          },
        },
      },
      { role: 'user', content: 'Please refund order 12345.' },
    ],
    providerOptions: { google: { previousInteractionId: interactionId } },
  });

  console.log('Second turn:', second.text);
  console.log('Tool results:', second.toolResults);
  printUsage('Turn 2', second.steps);
  console.log(
    'Compare Turn 2, step 1 across branches. A later tool continuation can hit the cache even on main.',
  );
});

function printUsage(turn: string, steps: Array<{ usage: LanguageModelUsage }>) {
  console.table(
    steps.map(({ usage }, index) => {
      const cached = usage.inputTokenDetails.cacheReadTokens;
      const input = usage.inputTokens;
      return {
        turn,
        step: index + 1,
        inputTokens: input,
        cacheReadTokens: cached ?? 'not reported',
        uncachedInputTokens: usage.inputTokenDetails.noCacheTokens,
        cacheHitRate:
          cached != null && input != null && input > 0
            ? `${((cached / input) * 100).toFixed(1)}%`
            : 'not reported',
        providerCachedTokens: usage.raw?.total_cached_tokens ?? 'not reported',
      };
    }),
  );
}
