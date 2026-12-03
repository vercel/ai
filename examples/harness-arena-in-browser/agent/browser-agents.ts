'use client';

import type { HarnessId, ScenarioId } from '@/lib/harness-config';
import { ensureClientGatewayAuth } from '@/lib/oidc-env';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getUnkernelSandboxSession } from '@/lib/unkernel-sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getBrowserWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { fx } from '@ai-sdk/harness-fx-v2';
import { pi } from '@ai-sdk/harness-pi-v2';

function createAgentFor({
  harness,
  scenario,
  world,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
  world: Awaited<ReturnType<typeof getBrowserWorld>>;
}) {
  const id = `${harness}-${scenario}`;
  const harnessImpl =
    harness === 'fx'
      ? fx
      : harness === 'pi'
        ? pi
        : createAiSdk({ tools: createAiSdkBuiltinTools() });

  switch (scenario) {
    case 'basic':
      return new HarnessAgent({
        id,
        harness: harnessImpl,
        world,
        getSandboxSession: getUnkernelSandboxSession,
      });
    case 'weather-tool-approval':
      return new HarnessAgent({
        id,
        harness: harnessImpl,
        world,
        getSandboxSession: getUnkernelSandboxSession,
        tools: { weather: weatherTool },
        toolApproval: { weather: 'user-approval' },
      });
    case 'stock-price-skill':
      return new HarnessAgent({
        id,
        harness: harnessImpl,
        world,
        getSandboxSession: getUnkernelSandboxSession,
        skills: [stockPriceLookupSkill],
      });
    case 'recipe-structured-output':
      return new HarnessAgent({
        id,
        harness: harnessImpl,
        world,
        getSandboxSession: getUnkernelSandboxSession,
        output: recipeStructuredOutput,
      });
  }
}

export type BrowserDurableHarnessAgent = ReturnType<typeof createAgentFor>;

const agentCache = new Map<string, Promise<BrowserDurableHarnessAgent>>();

export function getBrowserDurableAgent({
  harness,
  scenario,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
}): Promise<BrowserDurableHarnessAgent> {
  const key = `${harness}:${scenario}`;
  let promise = agentCache.get(key);
  if (promise == null) {
    promise = (async () => {
      const [, world] = await Promise.all([
        ensureClientGatewayAuth(),
        getBrowserWorld(),
      ]);
      return createAgentFor({ harness, scenario, world });
    })().catch(error => {
      agentCache.delete(key);
      throw error;
    });
    agentCache.set(key, promise);
  }
  return promise;
}
