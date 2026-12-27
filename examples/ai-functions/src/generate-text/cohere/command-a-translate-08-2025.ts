import { cohere } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const { text, usage } = await generateText({
    model: cohere('command-a-translate-08-2025'),
    prompt:
      'Translate this text to German: The weather in Berlin is surprisingly sunny today.',
  });

  console.log(text);
  console.log();
  console.log('Usage:', usage);
});
