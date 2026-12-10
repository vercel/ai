import {
  createSummaryCompactionAgent,
  type SummaryCompactionAgentMessage,
} from '@/agent/anthropic/summary-compaction-agent';
import {
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
} from 'ai';

export async function POST(request: Request) {
  const body = await request.json();

  const stream = createUIMessageStream<SummaryCompactionAgentMessage>({
    execute: async ({ writer }) => {
      writer.merge(
        await createAgentUIStream({
          agent: createSummaryCompactionAgent(writer),
          uiMessages: body.messages,
        }),
      );
    },
  });

  return createUIMessageStreamResponse({ stream });
}
