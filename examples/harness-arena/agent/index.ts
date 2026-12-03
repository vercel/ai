import { agent as aiSdkAiSdkAgent } from '@/agent/ai-sdk/ai-sdk';
import { agent as aiSdkBasicAgent } from '@/agent/ai-sdk/basic';
import { agent as aiSdkStockPriceSkillAgent } from '@/agent/ai-sdk/stock-price-skill';
import { agent as aiSdkWeatherToolApprovalAgent } from '@/agent/ai-sdk/weather-tool-approval';
import { agent as fxAiSdkAgent } from '@/agent/fx/ai-sdk';
import { agent as fxBasicAgent } from '@/agent/fx/basic';
import { agent as fxStockPriceSkillAgent } from '@/agent/fx/stock-price-skill';
import { agent as fxWeatherToolApprovalAgent } from '@/agent/fx/weather-tool-approval';
import { agent as opencodeAiSdkAgent } from '@/agent/opencode/ai-sdk';
import { agent as opencodeBasicAgent } from '@/agent/opencode/basic';
import { agent as opencodeStockPriceSkillAgent } from '@/agent/opencode/stock-price-skill';
import { agent as opencodeWeatherToolApprovalAgent } from '@/agent/opencode/weather-tool-approval';
import { agent as piAiSdkAgent } from '@/agent/pi/ai-sdk';
import { agent as piBasicAgent } from '@/agent/pi/basic';
import { agent as piStockPriceSkillAgent } from '@/agent/pi/stock-price-skill';
import { agent as piWeatherToolApprovalAgent } from '@/agent/pi/weather-tool-approval';
import {
  isHarnessId,
  isScenarioId,
  type HarnessId,
  type ScenarioId,
} from '@/lib/harness-config';

export type AnyDurableHarnessAgent =
  | typeof fxBasicAgent
  | typeof fxWeatherToolApprovalAgent
  | typeof fxStockPriceSkillAgent
  | typeof fxAiSdkAgent
  | typeof piBasicAgent
  | typeof piWeatherToolApprovalAgent
  | typeof piStockPriceSkillAgent
  | typeof piAiSdkAgent
  | typeof aiSdkBasicAgent
  | typeof aiSdkWeatherToolApprovalAgent
  | typeof aiSdkStockPriceSkillAgent
  | typeof aiSdkAiSdkAgent
  | typeof opencodeBasicAgent
  | typeof opencodeWeatherToolApprovalAgent
  | typeof opencodeStockPriceSkillAgent
  | typeof opencodeAiSdkAgent;

const AGENTS: Record<HarnessId, Record<ScenarioId, AnyDurableHarnessAgent>> = {
  fx: {
    basic: fxBasicAgent,
    'weather-tool-approval': fxWeatherToolApprovalAgent,
    'stock-price-skill': fxStockPriceSkillAgent,
    'ai-sdk': fxAiSdkAgent,
  },
  pi: {
    basic: piBasicAgent,
    'weather-tool-approval': piWeatherToolApprovalAgent,
    'stock-price-skill': piStockPriceSkillAgent,
    'ai-sdk': piAiSdkAgent,
  },
  'ai-sdk': {
    basic: aiSdkBasicAgent,
    'weather-tool-approval': aiSdkWeatherToolApprovalAgent,
    'stock-price-skill': aiSdkStockPriceSkillAgent,
    'ai-sdk': aiSdkAiSdkAgent,
  },
  opencode: {
    basic: opencodeBasicAgent,
    'weather-tool-approval': opencodeWeatherToolApprovalAgent,
    'stock-price-skill': opencodeStockPriceSkillAgent,
    'ai-sdk': opencodeAiSdkAgent,
  },
};

export function resolveDurableAgent({
  harness,
  scenario,
}: {
  harness: string;
  scenario: string;
}): AnyDurableHarnessAgent | undefined {
  if (!isHarnessId(harness) || !isScenarioId(scenario)) {
    return undefined;
  }
  return AGENTS[harness][scenario];
}
