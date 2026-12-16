import type { AnyDurableHarnessAgent } from '@/agent/types';
import {
  isHarnessId,
  isScenarioId,
  type HarnessId,
} from '@/lib/harness-config';

export type { AnyDurableHarnessAgent } from '@/agent/types';

const HARNESS_RESOLVERS: Record<
  HarnessId,
  () => Promise<{
    resolveAgent: (options: {
      scenario: string;
    }) => Promise<AnyDurableHarnessAgent | undefined>;
  }>
> = {
  fx: () => import('@/agent/fx'),
  pi: () => import('@/agent/pi'),
  'ai-sdk': () => import('@/agent/ai-sdk'),
  opencode: () => import('@/agent/opencode'),
  'claude-code': () => import('@/agent/claude-code'),
  codex: () => import('@/agent/codex'),
};

export async function resolveDurableAgent({
  harness,
  scenario,
}: {
  harness: string;
  scenario: string;
}): Promise<AnyDurableHarnessAgent | undefined> {
  if (!isHarnessId(harness) || !isScenarioId(scenario)) {
    return undefined;
  }
  const { resolveAgent } = await HARNESS_RESOLVERS[harness]();
  return resolveAgent({ scenario });
}
