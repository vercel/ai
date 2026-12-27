import type { HarnessAgent } from '@ai-sdk/harness/agent';
import type { HarnessV2 } from '@ai-sdk/harness';
import type { ToolSet } from 'ai';

/**
 * Withdraws a queued submission from the session's log before delivery.
 * Responds with `{ result: 'withdrawn' | 'already-delivered' }`, or 404 if
 * the submission ID is unknown.
 */
export function createWithdrawRequestHandler<
  THarness extends HarnessV2,
  TUserTools extends ToolSet,
>({ agent }: { agent: HarnessAgent<THarness, TUserTools, any, any, never> }) {
  return async function POST(request: Request) {
    const body: { runId?: unknown; submissionId?: unknown } =
      await request.json();
    if (typeof body.runId !== 'string') {
      return new Response('Missing runId', { status: 400 });
    }
    if (typeof body.submissionId !== 'string') {
      return new Response('Missing submissionId', { status: 400 });
    }

    const session = await agent.createSession({ runId: body.runId });
    try {
      const result = await agent.withdraw({
        session,
        submissionId: body.submissionId,
      });
      return Response.json({ result });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('unknown submission ID')
      ) {
        return new Response('Unknown submission', { status: 404 });
      }
      throw error;
    }
  };
}
