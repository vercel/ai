import { openai } from '@ai-sdk/openai';
import { isStepCount, streamText, tool } from 'ai';
import { z } from 'zod';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: openai.responses('gpt-4.1-mini'),
    providerOptions: { openai: { store: false } },
    include: { requestMessages: true, requestBody: true },
    prompt: `Use Code Interpreter to run:
      import random; print(random.randint(10000000, 99999999))
      Then call checkpoint without revealing the number.
      After checkpoint, return only the number from the Python logs,
      or UNKNOWN if the logs are missing.`,
    tools: {
      code_interpreter: openai.tools.codeInterpreter(),
      // Trigger a second request without passing the number to the model.
      checkpoint: tool({
        inputSchema: z.object({}),
        execute: async () => 'ok',
      }),
    },
    prepareStep: ({ stepNumber }) => ({
      toolChoice:
        stepNumber === 0
          ? { type: 'tool', toolName: 'code_interpreter' }
          : 'none',
    }),
    stopWhen: isStepCount(2),
    onStepFinish({ stepNumber, request, response }) {
      console.log(`\nStep ${stepNumber + 1}`);
      print('SDK request messages:', request.messages);
      print('OpenAI input:', (request.body as { input: unknown[] }).input);
      print('SDK response messages:', response.messages);
    },
  });

  // Without replay, the follow-up can return UNKNOWN or guess a different number.
  for await (const part of result.stream) {
    if (part.type === 'tool-result' && part.toolName === 'code_interpreter') {
      console.log('Python output:', part.output);
    }
  }
  console.log('Follow-up:', await result.text);
});
