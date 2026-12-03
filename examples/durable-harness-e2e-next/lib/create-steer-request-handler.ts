import { isStoredAgentSession } from '@/lib/stored-agent-session';
import { getHarnessE2EErrorMessage } from '@/util/harness-ui-stream';
import type { HarnessAgent } from '@ai-sdk/harness/agent';
import type { HarnessV2 } from '@ai-sdk/harness';
import {
  convertToModelMessages,
  type InferUITools,
  type ToolSet,
  type UIMessage,
} from 'ai';

/**
 * Appends a `steer` submission to the session's log without starting a drive,
 * returning its `submissionId` so the client can withdraw it before delivery.
 * Responds with 409 if the session has no running turn.
 */
export function createSteerRequestHandler<
  THarness extends HarnessV2,
  TUserTools extends ToolSet,
>({ agent }: { agent: HarnessAgent<THarness, TUserTools, any, any, never> }) {
  type MESSAGE = UIMessage<unknown, never, InferUITools<typeof agent.tools>>;

  return async function POST(request: Request) {
    const body: {
      messages?: MESSAGE[];
      session?: unknown;
    } = await request.json();

    if (!isStoredAgentSession(body.session)) {
      return new Response('Missing session', { status: 400 });
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return new Response('Missing messages', { status: 400 });
    }

    const messages = await convertToModelMessages(body.messages);
    try {
      const session = await agent.createSession(body.session);
      const { submissionId } = await agent.steer({
        session,
        prompt: messages,
      });
      return Response.json({ submissionId });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('has no running turn')
      ) {
        return new Response('No running turn to steer', { status: 409 });
      }
      return new Response(getHarnessE2EErrorMessage(error), { status: 500 });
    }
  };
}
