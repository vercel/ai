import type { AnyDurableHarnessAgent } from '@/agent';
import { getHarnessArenaErrorMessage } from '@/lib/harness-ui-stream';
import { isStoredAgentSession } from '@/lib/stored-agent-session';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from 'ai';

export async function handleChatRequest({
  agent,
  request,
}: {
  agent: AnyDurableHarnessAgent;
  request: Request;
}): Promise<Response> {
  const body = (await request.json()) as {
    id?: string;
    messages: UIMessage[];
    session?: unknown;
  };

  if (!body.id) {
    return new Response('Missing chat id', { status: 400 });
  }
  if (!isStoredAgentSession(body.session)) {
    return new Response('Missing session', { status: 400 });
  }

  const storedSession = body.session;
  const messages = await convertToModelMessages(body.messages);

  let result: Awaited<ReturnType<typeof agent.stream>>;
  try {
    const session = await agent.createSession(storedSession);
    /*
     * `stream()` appends the prompt (or tool approval responses) to the
     * session's log and starts or signals the drive before the HTTP response
     * is returned, so a caller queueing a follow-up prompt knows the
     * submission is committed as soon as the response headers arrive.
     */
    result = await agent.stream({ session, messages });
  } catch (error) {
    return new Response(getHarnessArenaErrorMessage(error), { status: 500 });
  }

  return createUIMessageStreamResponse({
    stream: createUIMessageStream<UIMessage>({
      execute: ({ writer }) => {
        /*
         * The result's own `toUIMessageStream()` is used instead of the
         * standalone helper, since only it turns a retraction into a
         * `reset-step` chunk.
         */
        writer.merge(
          result.toUIMessageStream({
            onError: getHarnessArenaErrorMessage,
            originalMessages: body.messages,
          }),
        );
      },
      onError: getHarnessArenaErrorMessage,
    }),
  });
}
