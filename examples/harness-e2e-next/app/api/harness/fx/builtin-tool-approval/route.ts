import { builtinToolApprovalFxHarnessAgent } from '@/agent/harness/fx/builtin-tool-approval-agent';
import { getHarnessE2EErrorMessage } from '@/util/harness-ui-stream';
import {
  detachAndPersist,
  resumeOrCreateV2Session,
} from '@/util/harness-resume-store';
import {
  convertToModelMessages,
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

  const { session } = await resumeOrCreateV2Session({
    agent: builtinToolApprovalFxHarnessAgent,
    chatId,
  });

  const result = await builtinToolApprovalFxHarnessAgent.stream({
    session,
    messages,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: getHarnessE2EErrorMessage,
      originalMessages: body.messages,
      onEnd: () =>
        detachAndPersist({
          agent: builtinToolApprovalFxHarnessAgent,
          chatId,
          session,
        }),
    }),
  });
}
