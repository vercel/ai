import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';
import { z } from 'zod/v4';

// Local demonstration only. Authenticate callers before enabling in production.
export async function POST(request: Request) {
  if (
    process.env.NODE_ENV === 'production' ||
    !(process.env.AI_GATEWAY_API_KEY || process.env.OPENAI_API_KEY)
  ) {
    return new Response(null, { status: 503 });
  }
  const body = z
    .object({ transcript: z.string().min(1).max(4000) })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });

  const result = await generateText({
    model: process.env.AI_GATEWAY_API_KEY
      ? 'openai/gpt-5.4-mini'
      : openai('gpt-5.4-mini'),
    system: `Answer the latest user question in this voice transcript in one short sentence.
The current time in New York is ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}.
If you lack the information to answer, say so. You cannot take actions.`,
    prompt: body.data.transcript,
    abortSignal: request.signal,
    maxRetries: 0,
    timeout: 15000,
  });
  return new Response(result.text, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
