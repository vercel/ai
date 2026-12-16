import type { AnyDurableHarnessAgent } from '@/agent/types';
import { isScenarioId, type ScenarioId } from '@/lib/harness-config';

const LOADERS: Record<
  ScenarioId,
  () => Promise<{ agent: AnyDurableHarnessAgent }>
> = {
  basic: () => import('@/agent/claude-code/basic'),
  'weather-tool-approval': () =>
    import('@/agent/claude-code/weather-tool-approval'),
  'stock-price-skill': () => import('@/agent/claude-code/stock-price-skill'),
  'ai-sdk-coding': () => import('@/agent/claude-code/ai-sdk-coding'),
  'recipe-structured-output': () =>
    import('@/agent/claude-code/recipe-structured-output'),
  'mcp-context7': () => import('@/agent/claude-code/mcp-context7'),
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
