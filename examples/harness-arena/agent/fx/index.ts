import type { AnyDurableHarnessAgent } from '@/agent/types';
import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

const LOADERS: Record<
  ScenarioId,
  () => Promise<{ agent: AnyDurableHarnessAgent }>
> = {
  basic: () => import('@/agent/fx/basic'),
  'weather-tool-approval': () => import('@/agent/fx/weather-tool-approval'),
  'stock-price-skill': () => import('@/agent/fx/stock-price-skill'),
  'ai-sdk-coding': () => import('@/agent/fx/ai-sdk-coding'),
  'recipe-structured-output': () =>
    import('@/agent/fx/recipe-structured-output'),
  'mcp-context7': () => import('@/agent/fx/mcp-context7'),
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
