import { aiSdkHarnessAgent } from '@/agent/harness/ai-sdk/basic-agent';
import { getHarnessE2EErrorMessage } from '@/util/harness-ui-stream';
import {
  detachAndPersist,
  resumeOrCreateV2Session,
} from '@/util/harness-resume-store';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  toUIMessageStream,
  type UIMessage,
} from 'ai';

export async function POST(request: Request) {
  const body: {
    id?: string;
    messages: UIMessage[];
  } = await request.json();

  if (!body.id) {
    return new Response('Missing chat id', { status: 400 });
  }
  const chatId = body.id;
  const messages = await convertToModelMessages(body.messages);

  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: async ({ writer }) => {
        const { session } = await resumeOrCreateV2Session({
          agent: aiSdkHarnessAgent,
          chatId,
        });

        const result = await aiSdkHarnessAgent.stream({
          session,
          messages,
        });

        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            onError: getHarnessE2EErrorMessage,
            originalMessages: body.messages,
            onFinish: () =>
              detachAndPersist({
                agent: aiSdkHarnessAgent,
                chatId,
                session,
              }),
          }),
        );
      },
      onError: getHarnessE2EErrorMessage,
    }),
  });
}
