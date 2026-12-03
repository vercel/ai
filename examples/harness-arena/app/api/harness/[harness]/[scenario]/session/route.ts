import { resolveDurableAgent } from '@/agent';
import { handleSessionRequest } from '@/lib/handlers/session';

export const maxDuration = 300;

export async function POST(
  request: Request,
  context: { params: Promise<{ harness: string; scenario: string }> },
) {
  const { harness, scenario } = await context.params;
  const agent = resolveDurableAgent({ harness, scenario });
  if (agent == null) {
    return new Response('Unknown harness or scenario', { status: 404 });
  }
  return handleSessionRequest({ agent, request });
}
