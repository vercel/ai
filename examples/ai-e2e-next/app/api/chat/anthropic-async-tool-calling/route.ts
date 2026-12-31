import { anthropicAsyncToolCallingAgent } from '@/agent/anthropic/async-tool-calling-agent';
import { createAgentUIStreamResponse } from 'ai';

export async function POST(request: Request) {
  const { messages } = await request.json();

  return createAgentUIStreamResponse({
    agent: anthropicAsyncToolCallingAgent,
    uiMessages: messages,
    abortSignal: request.signal,
  });
}
