import { resolveAgent } from '@/agent/claude-code';
import { handleSessionRequest } from '@/lib/handlers/session';

export const maxDuration = 800;

export async function POST(
  request: Request,
  context: { params: Promise<{ scenario: string }> },
) {
  const { scenario } = await context.params;
  const agent = await resolveAgent({ scenario });
  if (agent == null) {
    return new Response('Unknown harness or scenario', { status: 404 });
  }
  return handleSessionRequest({ agent, request });
}
