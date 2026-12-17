import { z } from 'zod/v4';
import { answerDelegation } from '../answer-delegation';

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

  const text = await answerDelegation(body.data.transcript, request.signal);
  return new Response(text, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
