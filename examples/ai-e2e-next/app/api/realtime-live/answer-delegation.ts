import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';

export async function answerDelegation(
  transcript: string,
  abortSignal: AbortSignal,
) {
  const result = await generateText({
    model: process.env.AI_GATEWAY_API_KEY
      ? 'openai/gpt-5.4-mini'
      : openai('gpt-5.4-mini'),
    system: `Answer the latest user question in this voice transcript in one short sentence.
The current time in New York is ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}.
If you lack the information to answer, say so. You cannot take actions.`,
    prompt: transcript,
    abortSignal,
    maxRetries: 0,
    timeout: 15000,
  });
  return result.text;
}
