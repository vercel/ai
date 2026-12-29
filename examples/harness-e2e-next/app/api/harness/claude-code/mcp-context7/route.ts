import { mcpContext7ClaudeCodeHarnessAgent } from '@/agent/harness/claude-code/mcp-context7-agent';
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
    agent: mcpContext7ClaudeCodeHarnessAgent,
    chatId,
  });

  const result = await mcpContext7ClaudeCodeHarnessAgent.stream({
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
          agent: mcpContext7ClaudeCodeHarnessAgent,
          chatId,
          session,
        }),
    }),
  });
}
