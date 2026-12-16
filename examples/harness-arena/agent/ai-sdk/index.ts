import type { AnyDurableHarnessAgent } from '@/agent/types';
import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

const LOADERS: Record<
  ScenarioId,
  () => Promise<{ agent: AnyDurableHarnessAgent }>
> = {
  basic: () => import('@/agent/ai-sdk/basic'),
  'weather-tool-approval': () => import('@/agent/ai-sdk/weather-tool-approval'),
  'stock-price-skill': () => import('@/agent/ai-sdk/stock-price-skill'),
  'ai-sdk-coding': () => import('@/agent/ai-sdk/ai-sdk-coding'),
  'recipe-structured-output': () =>
    import('@/agent/ai-sdk/recipe-structured-output'),
  'mcp-context7': () => import('@/agent/ai-sdk/mcp-context7'),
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
