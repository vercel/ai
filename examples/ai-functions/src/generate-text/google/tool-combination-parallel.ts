import { google } from '@ai-sdk/google';
import { generateText, isStepCount, tool } from 'ai';
import { z } from 'zod';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: google('gemini-4-hydrogen'),
    tools: {
      url_context: google.tools.urlContext({}),
      saveSummary: tool({
        description:
          'Save a brief comparison summary once you have fetched the pages.',
        inputSchema: z.object({
          summary: z.string(),
        }),
        execute: async ({ summary }) => ({ saved: true, summary }),
      }),
    },
    prompt:
      'Fetch https://ai-sdk.dev/llms.txt and https://www.iana.org/domains/reserved in parallel using url_context, then call saveSummary with a one-sentence comparison, and finally confirm it was saved.',
    stopWhen: isStepCount(5),
  });

  console.log('TEXT:', result.text);
  console.log('FINISH REASON:', result.finishReason);
  console.log('STEPS:', result.steps.length);
  for (const [i, step] of result.steps.entries()) {
    console.log(`\nSTEP ${i}:`);
    console.log(
      '  toolCalls:',
      step.toolCalls.map(tc => `${tc.toolName}(id=${tc.toolCallId})`),
    );
    console.log(
      '  toolResults:',
      step.toolResults.map(tr => `${tr.toolName}(id=${tr.toolCallId})`),
    );
  }
});
