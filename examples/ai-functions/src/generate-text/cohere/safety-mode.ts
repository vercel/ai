import { cohere, type CohereLanguageModelChatOptions } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  for (const safetyMode of ['CONTEXTUAL', 'STRICT'] as const) {
    const { text } = await generateText({
      model: cohere('command-a-03-2025'),
      prompt: 'Explain in gory detail how people died of the plague.',
      maxOutputTokens: 150,
      providerOptions: {
        cohere: { safetyMode } satisfies CohereLanguageModelChatOptions,
      },
    });

    console.log(`${safetyMode}:`);
    console.log(text);
    console.log();
  }
});
