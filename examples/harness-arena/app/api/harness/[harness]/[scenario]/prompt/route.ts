import { resolveDurableAgent } from '@/agent';
import { handlePromptRequest } from '@/lib/handlers/prompt';

export async function POST(
  request: Request,
  context: { params: Promise<{ harness: string; scenario: string }> },
) {
  const { harness, scenario } = await context.params;
  const agent = resolveDurableAgent({ harness, scenario });
  if (agent == null) {
    return new Response('Unknown harness or scenario', { status: 404 });
  }
  return handlePromptRequest({ agent, request });
}
