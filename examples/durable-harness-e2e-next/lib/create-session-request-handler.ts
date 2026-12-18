import type { StoredAgentSession } from '@/lib/stored-agent-session';
import type { HarnessAgent } from '@ai-sdk/harness/agent';
import type { HarnessV2 } from '@ai-sdk/harness';
import type { ToolSet } from 'ai';

/**
 * Creates the agent session of a chat with a stable sandbox ID (resolved
 * lazily through `getSandboxSession` on first sandbox access), and returns
 * what the browser stores to continue it. The chat ID becomes the session ID.
 */
export function createSessionRequestHandler<
  THarness extends HarnessV2,
  TUserTools extends ToolSet,
>({ agent }: { agent: HarnessAgent<THarness, TUserTools, any, any, never> }) {
  return async function POST(request: Request) {
    const body: { chatId?: string } = await request.json();
    if (!body.chatId) {
      return new Response('Missing chat id', { status: 400 });
    }

    const session = await agent.createSession({
      sessionId: body.chatId,
      sandboxId: `e2e-${crypto.randomUUID()}`,
    });

    return Response.json({
      sessionId: session.sessionId,
      sandboxId: session.sandboxId,
      runId: session.runId,
    } satisfies StoredAgentSession);
  };
}
