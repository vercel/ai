import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import 'dotenv/config';

async function main() {
  const result = await generateText({
    model: anthropic('claude-opus-5-6'),
    providerOptions: { anthropic: { effort: 'medium' } },
    prompt: 'Explain how to migrate a busy database without downtime.',
  });

  console.log(result.reasoningText);
  console.log(result.text);
}

main().catch(console.error);
