import type { AnyDurableHarnessAgent } from '@/agent/types';
import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

const LOADERS: Record<
  ScenarioId,
  () => Promise<{ agent: AnyDurableHarnessAgent }>
> = {
  basic: () => import('@/agent/opencode/basic'),
  'weather-tool-approval': () =>
    import('@/agent/opencode/weather-tool-approval'),
  'stock-price-skill': () => import('@/agent/opencode/stock-price-skill'),
  'ai-sdk-coding': () => import('@/agent/opencode/ai-sdk-coding'),
  'recipe-structured-output': () =>
    import('@/agent/opencode/recipe-structured-output'),
  'mcp-context7': () => import('@/agent/opencode/mcp-context7'),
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
