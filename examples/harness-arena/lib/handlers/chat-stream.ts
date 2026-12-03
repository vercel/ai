import type { AnyDurableHarnessAgent } from '@/agent';
import { getHarnessArenaErrorMessage } from '@/lib/harness-ui-stream';
import { createUIMessageStreamResponse } from 'ai';

export async function handleChatStreamRequest({
  agent,
  request,
}: {
  agent: AnyDurableHarnessAgent;
  request: Request;
}): Promise<Response> {
  const runId = new URL(request.url).searchParams.get('runId');
  if (!runId) {
    return new Response('Missing runId', { status: 400 });
  }

  const session = await agent.createSession({ runId });
  let result: Awaited<ReturnType<typeof agent.readStream>>;
  try {
    result = await agent.readStream({ session, abortSignal: request.signal });
  } catch (error) {
    if (error instanceof Error && error.message.includes('has no turn')) {
      return new Response(null, { status: 204 });
    }
    throw error;
  }

  return createUIMessageStreamResponse({
    stream: result.toUIMessageStream({ onError: getHarnessArenaErrorMessage }),
  });
}
