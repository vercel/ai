import type { AnyDurableHarnessAgent } from '@/agent';
import { getHarnessArenaErrorMessage } from '@/lib/harness-ui-stream';
import type { StoredAgentSession } from '@/lib/stored-agent-session';

export async function handleSessionRequest({
  agent,
  request,
}: {
  agent: AnyDurableHarnessAgent;
  request: Request;
}): Promise<Response> {
  const body = (await request.json()) as { chatId?: string };
  if (!body.chatId) {
    return new Response('Missing chat id', { status: 400 });
  }

  try {
    const session = await agent.createSession({
      sessionId: body.chatId,
      sandboxId: `arena-${crypto.randomUUID()}`,
    });

    return Response.json({
      sessionId: session.sessionId,
      sandboxId: session.sandboxId,
      runId: session.runId,
    } satisfies StoredAgentSession);
  } catch (error) {
    return new Response(getHarnessArenaErrorMessage(error), { status: 500 });
  }
}
