import type { AnyDurableHarnessAgent } from '@/agent/types';
import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

const LOADERS: Record<
  ScenarioId,
  () => Promise<{ agent: AnyDurableHarnessAgent }>
> = {
  basic: () => import('@/agent/codex/basic'),
  'weather-tool-approval': () => import('@/agent/codex/weather-tool-approval'),
  'stock-price-skill': () => import('@/agent/codex/stock-price-skill'),
  'ai-sdk-coding': () => import('@/agent/codex/ai-sdk-coding'),
  'recipe-structured-output': () =>
    import('@/agent/codex/recipe-structured-output'),
  'mcp-context7': () => import('@/agent/codex/mcp-context7'),
};

export async function resolveAgent({
  scenario,
}: {
  scenario: string;
}): Promise<AnyDurableHarnessAgent | undefined> {
  if (!isScenarioId(scenario)) {
    return undefined;
  }
  const mod = await LOADERS[scenario]();
  return mod.agent;
}
