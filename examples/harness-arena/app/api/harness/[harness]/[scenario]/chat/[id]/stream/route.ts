import { resolveDurableAgent } from '@/agent';
import { handleChatStreamRequest } from '@/lib/handlers/chat-stream';

export const maxDuration = 800;

export async function GET(
  request: Request,
  context: {
    params: Promise<{ harness: string; scenario: string; id: string }>;
  },
) {
  const { harness, scenario } = await context.params;
  const agent = resolveDurableAgent({ harness, scenario });
  if (agent == null) {
    return new Response('Unknown harness or scenario', { status: 404 });
  }
  return handleChatStreamRequest({ agent, request });
}
