import { resolveAgent } from '@/agent/claude-code';
import { handleChatStreamRequest } from '@/lib/handlers/chat-stream';

export const maxDuration = 800;

export async function GET(
  request: Request,
  context: {
    params: Promise<{ scenario: string; id: string }>;
  },
) {
  const { scenario } = await context.params;
  const agent = await resolveAgent({ scenario });
  if (agent == null) {
    return new Response('Unknown harness or scenario', { status: 404 });
  }
  return handleChatStreamRequest({ agent, request });
}
