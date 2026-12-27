import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HarnessV1NetworkSandboxSession } from '@ai-sdk/harness';
import type {
  HarnessAgent,
  HarnessAgentNonDurableCheckpoint,
  HarnessAgentResumeSessionState,
  HarnessAgentSession,
} from '@ai-sdk/harness/agent';
import { safeParseJSON } from '@ai-sdk/provider-utils';
import {
  acquireHarnessSandboxSession,
  getHarnessSandboxId,
} from './harness-sandbox-session';

/*
 * Cross-process resume store for every harness chat route.
 *
 * Instead of holding the (non-serializable) live session in an in-memory
 * registry, we persist only the serializable payload returned by `detach()`
 * / `stop()` (HarnessV1) or `agent.exportCheckpoint({ session, evict: true })`
 * (non-durable HarnessV2). On the next request, even in a fresh server
 * process, v1 routes resume the named sandbox and call `createSession({
 * sessionId, resumeFrom, sandboxSession })`, while v2 routes pass
 * `{ sessionId, sandboxId, resumeFrom }` so `HarnessAgent` always acquires
 * the sandbox via `getSandboxSession`.
 *
 * Files live under the git-ignored `.harness-sessions/` directory, keyed by
 * chat id. The chat id doubles as the `sessionId`, so the deterministic sandbox
 * name is derived from it. A fresh process resumes the existing sandbox
 * session instead of attempting to create a second sandbox with that name.
 */
const STORE_DIR = path.join(process.cwd(), '.harness-sessions');

type PersistedSessionState =
  | HarnessAgentResumeSessionState
  | HarnessAgentNonDurableCheckpoint;

function fileFor(chatId: string): string {
  const safe = chatId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(STORE_DIR, `${safe}.json`);
}

async function loadResumeState(
  chatId: string,
): Promise<PersistedSessionState | undefined> {
  let text: string;
  try {
    text = await readFile(fileFor(chatId), 'utf8');
  } catch {
    return undefined;
  }
  const parsed = await safeParseJSON({ text });
  return parsed.success
    ? (parsed.value as unknown as PersistedSessionState)
    : undefined;
}

async function saveResumeState(
  chatId: string,
  state: PersistedSessionState,
): Promise<void> {
  await mkdir(STORE_DIR, { recursive: true, mode: 0o700 });
  await chmod(STORE_DIR, 0o700);
  const filePath = fileFor(chatId);
  await writeFile(filePath, JSON.stringify(state), {
    encoding: 'utf8',
    mode: 0o600,
  });
  await chmod(filePath, 0o600);
}

type AnyHarnessAgent = HarnessAgent<any, any, any, any, any>;
type AnyHarnessSession = Awaited<ReturnType<AnyHarnessAgent['createSession']>>;

/**
 * Resume the chat when we have persisted state, otherwise start a fresh
 * session (HarnessV1). `chatId` doubles as the `sessionId` so the sandbox
 * name is stable across processes.
 */
export async function resumeOrCreateSession<TAgent extends AnyHarnessAgent>({
  agent,
  chatId,
  ports,
}: {
  agent: TAgent;
  chatId: string;
  ports?: number[];
}): Promise<{
  session: Awaited<ReturnType<TAgent['createSession']>>;
  sandboxSession: HarnessV1NetworkSandboxSession;
}> {
  const resumeFrom = await loadResumeState(chatId);
  const sandboxSession = await acquireHarnessSandboxSession({
    agent,
    sessionId: chatId,
    resumeFrom,
    ...(ports == null ? {} : { ports }),
  });
  try {
    const session = (await agent.createSession({
      sessionId: chatId,
      sandboxSession,
      resumeFrom,
    })) as Awaited<ReturnType<TAgent['createSession']>>;
    return { session, sandboxSession };
  } catch (error) {
    if (resumeFrom == null) {
      await Promise.resolve(sandboxSession.destroy()).catch(cleanupError => {
        console.error(`[harness] failed to clean up ${chatId}:`, cleanupError);
      });
    }
    throw error;
  }
}

/**
 * Resume a non-durable HarnessV2 chat from its persisted checkpoint when one
 * exists, or start a fresh session with a deterministic `sandboxId`. Never
 * creates or passes a sandbox session directly so `HarnessAgent` always uses
 * its `getSandboxSession` callback.
 */
export async function resumeOrCreateV2Session<TAgent extends AnyHarnessAgent>({
  agent,
  chatId,
}: {
  agent: TAgent;
  chatId: string;
}): Promise<{
  session: Awaited<ReturnType<TAgent['createSession']>>;
}> {
  const resumeFrom = await loadResumeState(chatId);
  const session = (await agent.createSession({
    sessionId: chatId,
    sandboxId: getHarnessSandboxId(chatId),
    resumeFrom,
  })) as Awaited<ReturnType<TAgent['createSession']>>;
  return { session };
}

function isV1Session(
  session: AnyHarnessSession,
): session is Extract<
  HarnessAgentSession,
  { detach: () => Promise<HarnessAgentResumeSessionState> }
> {
  return 'detach' in session;
}

/**
 * Park a session after the turn and persist the returned state (or non-durable
 * checkpoint). The sandbox keeps running for the next request.
 */
export async function detachAndPersist({
  agent,
  chatId,
  session,
}: {
  agent?: AnyHarnessAgent;
  chatId: string;
  session: AnyHarnessSession;
}): Promise<void> {
  try {
    if (isV1Session(session)) {
      await saveResumeState(chatId, await session.detach());
    } else {
      if (agent == null) {
        throw new Error(
          'detachAndPersist: `agent` is required to export a HarnessV2 checkpoint.',
        );
      }
      await saveResumeState(
        chatId,
        await agent.exportCheckpoint({ session, evict: true }),
      );
    }
  } catch (error) {
    console.error(`[harness] failed to detach+persist for ${chatId}:`, error);
  }
}

/**
 * Stop the harness and sandbox after the turn, then persist the resume state
 * (or non-durable checkpoint). The next request resumes the sandbox before
 * starting the harness again.
 */
export async function stopAndPersist({
  agent,
  chatId,
  session,
  sandboxSession,
}: {
  agent?: AnyHarnessAgent;
  chatId: string;
  session: AnyHarnessSession;
  sandboxSession?: HarnessV1NetworkSandboxSession;
}): Promise<void> {
  let persisted: PersistedSessionState | undefined;
  try {
    if (isV1Session(session)) {
      persisted = await session.stop();
    } else {
      if (agent == null) {
        throw new Error(
          'stopAndPersist: `agent` is required to export a HarnessV2 checkpoint.',
        );
      }
      persisted = await agent.exportCheckpoint({ session, evict: true });
    }
  } catch (error) {
    console.error(`[harness] failed to stop harness for ${chatId}:`, error);
  }
  try {
    const resolvedSandbox =
      sandboxSession ??
      (isV1Session(session) ? undefined : await session.getSandboxSession());
    if (
      resolvedSandbox != null &&
      'stop' in resolvedSandbox &&
      typeof resolvedSandbox.stop === 'function'
    ) {
      await resolvedSandbox.stop();
    }
  } catch (error) {
    console.error(`[harness] failed to stop sandbox for ${chatId}:`, error);
  }
  if (persisted != null) {
    try {
      await saveResumeState(chatId, persisted);
    } catch (error) {
      console.error(
        `[harness] failed to persist resume state for ${chatId}:`,
        error,
      );
    }
  }
}
