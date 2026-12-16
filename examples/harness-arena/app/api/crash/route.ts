import { resolveDurableAgent } from '@/agent';
import { isCrashEnabled } from '@/lib/crash-config';

type CrashTarget = {
  harness?: unknown;
  scenario?: unknown;
  runId?: unknown;
};

/*
 * Force-crashes the server process via `agent.experimental_crash()` on every
 * active session target, gated behind `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH`.
 * If no target currently has a running drive, falls back to killing the
 * current server process with `SIGKILL`.
 */
export async function POST(request: Request) {
  if (!isCrashEnabled()) {
    return new Response('Not Found', { status: 404 });
  }

  let targets: CrashTarget[] = [];
  try {
    const body = (await request.json()) as { targets?: unknown };
    if (Array.isArray(body.targets)) {
      targets = body.targets as CrashTarget[];
    }
  } catch {
    targets = [];
  }

  let signaledCount = 0;
  for (const target of targets) {
    if (
      typeof target.harness !== 'string' ||
      typeof target.scenario !== 'string' ||
      typeof target.runId !== 'string'
    ) {
      continue;
    }
    const agent = await resolveDurableAgent({
      harness: target.harness,
      scenario: target.scenario,
    });
    if (agent == null) continue;
    try {
      const session = await agent.createSession({ runId: target.runId });
      await agent.experimental_crash({ session });
      signaledCount++;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('there is no current drive to crash')
      ) {
        continue;
      }
      throw error;
    }
  }

  if (signaledCount === 0) {
    process.kill(process.pid, 'SIGKILL');
  }
  return new Response(null, { status: 204 });
}
