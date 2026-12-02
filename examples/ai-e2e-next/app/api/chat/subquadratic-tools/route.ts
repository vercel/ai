import { subquadraticToolsAgent } from '@/agent/subquadratic/tools-agent';
import { createAgentUIStreamResponse } from 'ai';

export async function POST(request: Request) {
  const body = await request.json();

  return createAgentUIStreamResponse({
    agent: subquadraticToolsAgent,
    uiMessages: body.messages,
    abortSignal: request.signal,
  });
}
