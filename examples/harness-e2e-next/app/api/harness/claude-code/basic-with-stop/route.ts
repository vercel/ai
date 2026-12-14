import { claudeCodeHarnessAgent } from '@/agent/harness/claude-code/basic-agent';
import { getHarnessE2EErrorMessage } from '@/util/harness-ui-stream';
import {
  resumeOrCreateV2Session,
  stopAndPersist,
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
          agent: claudeCodeHarnessAgent,
          chatId,
        });

        const result = await claudeCodeHarnessAgent.stream({
          session,
          messages,
        });

        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            onError: getHarnessE2EErrorMessage,
            originalMessages: body.messages,
            /*
             * Stop the harness and sandbox after the turn. The next request
             * resumes the sandbox before starting the harness again.
             */
            onFinish: () =>
              stopAndPersist({
                agent: claudeCodeHarnessAgent,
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
