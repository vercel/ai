import type { AnyDurableHarnessAgent } from '@/agent';
import { getHarnessArenaErrorMessage } from '@/lib/harness-ui-stream';
import { isStoredAgentSession } from '@/lib/stored-agent-session';
import { convertToModelMessages, type UIMessage } from 'ai';

export async function handlePromptRequest({
  agent,
  request,
}: {
  agent: AnyDurableHarnessAgent;
  request: Request;
}): Promise<Response> {
  const body = (await request.json()) as {
    messages?: UIMessage[];
    session?: unknown;
  };

  if (!isStoredAgentSession(body.session)) {
    return new Response('Missing session', { status: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return new Response('Missing messages', { status: 400 });
  }

  const messages = await convertToModelMessages(body.messages);
  try {
    const session = await agent.createSession(body.session);
    const { submissionId } = await agent.prompt({
      session,
      prompt: messages,
    });
    return Response.json({ submissionId });
  } catch (error) {
    return new Response(getHarnessArenaErrorMessage(error), { status: 500 });
  }
}
