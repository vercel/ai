import {
  google,
  type GoogleInteractionsSystemMessageOptions,
  type GoogleInteractionsToolOptions,
} from '@ai-sdk/google';
import { generateText, stepCountIs, tool } from 'ai';
import { z } from 'zod/v4';
import { run } from '../../lib/run';

run(async () => {
  const model = google.interactions('gemini-4-hydrogen');
  const instructions = 'Help customers with their orders. Answer briefly.';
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
        } satisfies GoogleInteractionsToolOptions,
      },
    }),
  };

  const first = await generateText({
    model,
    instructions,
    tools,
    prompt: 'Hello, I have a question about order 12345.',
  });
  console.log('First turn:', first.text);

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
          } satisfies GoogleInteractionsSystemMessageOptions,
        },
      },
      { role: 'user', content: 'Please refund order 12345.' },
    ],
    providerOptions: { google: { previousInteractionId: interactionId } },
  });

  console.log('Second turn:', second.text);
  console.log('Tool results:', second.toolResults);
});
