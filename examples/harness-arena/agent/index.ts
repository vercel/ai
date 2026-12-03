import { agent as aiSdkAiSdkAgent } from '@/agent/ai-sdk/ai-sdk';
import { agent as aiSdkBasicAgent } from '@/agent/ai-sdk/basic';
import { agent as aiSdkRecipeStructuredOutputAgent } from '@/agent/ai-sdk/recipe-structured-output';
import { agent as aiSdkStockPriceSkillAgent } from '@/agent/ai-sdk/stock-price-skill';
import { agent as aiSdkWeatherToolApprovalAgent } from '@/agent/ai-sdk/weather-tool-approval';
import { agent as fxAiSdkAgent } from '@/agent/fx/ai-sdk';
import { agent as fxBasicAgent } from '@/agent/fx/basic';
import { agent as fxRecipeStructuredOutputAgent } from '@/agent/fx/recipe-structured-output';
import { agent as fxStockPriceSkillAgent } from '@/agent/fx/stock-price-skill';
import { agent as fxWeatherToolApprovalAgent } from '@/agent/fx/weather-tool-approval';
import { agent as opencodeAiSdkAgent } from '@/agent/opencode/ai-sdk';
import { agent as opencodeBasicAgent } from '@/agent/opencode/basic';
import { agent as opencodeRecipeStructuredOutputAgent } from '@/agent/opencode/recipe-structured-output';
import { agent as opencodeStockPriceSkillAgent } from '@/agent/opencode/stock-price-skill';
import { agent as opencodeWeatherToolApprovalAgent } from '@/agent/opencode/weather-tool-approval';
import { agent as piAiSdkAgent } from '@/agent/pi/ai-sdk';
import { agent as piBasicAgent } from '@/agent/pi/basic';
import { agent as piRecipeStructuredOutputAgent } from '@/agent/pi/recipe-structured-output';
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
  | typeof fxRecipeStructuredOutputAgent
  | typeof piBasicAgent
  | typeof piWeatherToolApprovalAgent
  | typeof piStockPriceSkillAgent
  | typeof piAiSdkAgent
  | typeof piRecipeStructuredOutputAgent
  | typeof aiSdkBasicAgent
  | typeof aiSdkWeatherToolApprovalAgent
  | typeof aiSdkStockPriceSkillAgent
  | typeof aiSdkAiSdkAgent
  | typeof aiSdkRecipeStructuredOutputAgent
  | typeof opencodeBasicAgent
  | typeof opencodeWeatherToolApprovalAgent
  | typeof opencodeStockPriceSkillAgent
  | typeof opencodeAiSdkAgent
  | typeof opencodeRecipeStructuredOutputAgent;

const AGENTS: Record<HarnessId, Record<ScenarioId, AnyDurableHarnessAgent>> = {
  fx: {
    basic: fxBasicAgent,
    'weather-tool-approval': fxWeatherToolApprovalAgent,
    'stock-price-skill': fxStockPriceSkillAgent,
    'ai-sdk': fxAiSdkAgent,
    'recipe-structured-output': fxRecipeStructuredOutputAgent,
  },
  pi: {
    basic: piBasicAgent,
    'weather-tool-approval': piWeatherToolApprovalAgent,
    'stock-price-skill': piStockPriceSkillAgent,
    'ai-sdk': piAiSdkAgent,
    'recipe-structured-output': piRecipeStructuredOutputAgent,
  },
  'ai-sdk': {
    basic: aiSdkBasicAgent,
    'weather-tool-approval': aiSdkWeatherToolApprovalAgent,
    'stock-price-skill': aiSdkStockPriceSkillAgent,
    'ai-sdk': aiSdkAiSdkAgent,
    'recipe-structured-output': aiSdkRecipeStructuredOutputAgent,
  },
  opencode: {
    basic: opencodeBasicAgent,
    'weather-tool-approval': opencodeWeatherToolApprovalAgent,
    'stock-price-skill': opencodeStockPriceSkillAgent,
    'ai-sdk': opencodeAiSdkAgent,
    'recipe-structured-output': opencodeRecipeStructuredOutputAgent,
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
