import {
  getHarnessApiBase,
  type HarnessId,
  type ScenarioId,
} from '@/lib/harness-config';
import type { StoredAgentSession } from '@/lib/stored-agent-session';

export async function createAgentSession({
  harness,
  scenario,
  chatId,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
  chatId: string;
}): Promise<StoredAgentSession> {
  const response = await fetch(
    `${getHarnessApiBase({ harness, scenario })}/session`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId }),
    },
  );
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create session (${response.status})`);
  }
  const session = (await response.json()) as StoredAgentSession;
  return { ...session, scenario };
}
