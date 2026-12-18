import { openaiToolSearchClientAgent } from '@/agent/openai/tool-search-client-agent';
import { createAgentUIStreamResponse } from 'ai';
import { isLocalDevelopmentRequest } from '../../code-execution-files/is-local-development-request';

export async function POST(req: Request) {
  // This example stores OpenAI items without tracking conversation ownership.
  if (!isLocalDevelopmentRequest(req)) {
    return new Response(
      'Client tool search is only available in local development.',
      {
        status: 403,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }

  const body = await req.json();

  return createAgentUIStreamResponse({
    agent: openaiToolSearchClientAgent,
    uiMessages: body.messages,
  });
}
