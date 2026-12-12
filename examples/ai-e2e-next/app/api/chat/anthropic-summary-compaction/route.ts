import {
  createSummaryCompactionAgent,
  type SummaryCompactionAgentMessage,
} from '@/agent/anthropic/summary-compaction-agent';
import {
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isFileUIPart,
} from 'ai';

export async function POST(request: Request) {
  const { messages }: { messages: SummaryCompactionAgentMessage[] } =
    await request.json();

  if (messages.some(message => message.parts.some(isFileUIPart))) {
    return new Response('File attachments are not supported.', {
      status: 400,
    });
  }

  const stream = createUIMessageStream<SummaryCompactionAgentMessage>({
    execute: async ({ writer }) => {
      writer.merge(
        await createAgentUIStream({
          agent: createSummaryCompactionAgent(writer),
          uiMessages: messages,
        }),
      );
    },
  });

  return createUIMessageStreamResponse({ stream });
}
