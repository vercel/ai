import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

export type StoredAgentSession = {
  sessionId: string;
  sandboxId: string;
  runId: string;
  scenario?: ScenarioId;
};

function storageKeyFor({ chatId }: { chatId: string }): string {
  return `harness-arena:session:${chatId}`;
}

export function isStoredAgentSession(
  value: unknown,
): value is StoredAgentSession {
  if (typeof value !== 'object' || value == null) return false;
  const { sessionId, sandboxId, runId, scenario } = value as Record<
    string,
    unknown
  >;
  return (
    typeof sessionId === 'string' &&
    typeof sandboxId === 'string' &&
    typeof runId === 'string' &&
    (scenario === undefined || isScenarioId(scenario))
  );
}

export function readStoredAgentSession({
  chatId,
}: {
  chatId: string;
}): StoredAgentSession | undefined {
  if (typeof window === 'undefined') return undefined;
  const text = window.sessionStorage.getItem(storageKeyFor({ chatId }));
  if (text == null) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isStoredAgentSession(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredAgentSession({
  chatId,
  session,
}: {
  chatId: string;
  session: StoredAgentSession;
}): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(
    storageKeyFor({ chatId }),
    JSON.stringify(session),
  );
}

export function clearStoredAgentSession({ chatId }: { chatId: string }): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(storageKeyFor({ chatId }));
}
