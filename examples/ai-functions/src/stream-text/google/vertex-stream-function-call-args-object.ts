import { createGoogleVertex } from '@ai-sdk/google-vertex';
import { streamText, tool } from 'ai';
import { z } from 'zod';
import { run } from '../../lib/run';

const googleVertex = createGoogleVertex({ location: 'global' });

run(async () => {
  const result = streamText({
    model: googleVertex('gemini-3.1-pro-preview'),
    prompt:
      'Create a task titled "Draw a fox" for the "board" destination, with empty options and one item named "sketch".',
    tools: {
      createTask: tool({
        description: 'Create a task with destination, options, and items',
        inputSchema: z.object({
          title: z.string().describe('Task title'),
          destination: z.object({
            to: z.enum(['board', 'chat']).describe('Where to post the task'),
          }),
          options: z
            .object({
              priority: z.enum(['low', 'high']).optional(),
            })
            .describe('Task options; pass an empty object for defaults'),
          items: z
            .array(
              z.object({
                name: z.string().describe('Item name'),
              }),
            )
            .describe('Checklist items'),
        }),
        execute: async input => ({ created: true, input }),
      }),
    },
    toolChoice: 'required',
    providerOptions: {
      vertex: {
        streamFunctionCallArguments: true,
      },
    },
  });

  for await (const part of result.stream) {
    switch (part.type) {
      case 'tool-input-start':
        console.log(`\n[tool-input-start] ${part.toolName} (${part.id})`);
        break;
      case 'tool-input-delta':
        process.stdout.write(part.delta);
        break;
      case 'tool-input-end':
        console.log(`\n[tool-input-end] (${part.id})`);
        break;
      case 'tool-call':
        console.log(`\n[tool-call] ${part.toolName}:`, part.input);
        break;
      case 'tool-result':
        console.log(`\n[tool-result] ${part.toolName}:`, part.output);
        break;
      case 'tool-error':
        console.error(`\n[tool-error] ${part.toolName}:`, part.error);
        break;
      case 'text-delta':
        process.stdout.write(part.text);
        break;
      case 'finish':
        console.log('\nFinish reason:', part.finishReason);
        console.log('Usage:', part.totalUsage);
        break;
      case 'error':
        console.error('Error:', part.error);
        break;
    }
  }
});
