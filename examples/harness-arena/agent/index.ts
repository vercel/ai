import { agent as aiSdkAiSdkAgent } from '@/agent/ai-sdk/ai-sdk';
import { agent as aiSdkBasicAgent } from '@/agent/ai-sdk/basic';
import { agent as aiSdkMcpContext7Agent } from '@/agent/ai-sdk/mcp-context7';
import { agent as aiSdkRecipeStructuredOutputAgent } from '@/agent/ai-sdk/recipe-structured-output';
import { agent as aiSdkStockPriceSkillAgent } from '@/agent/ai-sdk/stock-price-skill';
import { agent as aiSdkWeatherToolApprovalAgent } from '@/agent/ai-sdk/weather-tool-approval';
import { agent as claudeCodeAiSdkAgent } from '@/agent/claude-code/ai-sdk';
import { agent as claudeCodeBasicAgent } from '@/agent/claude-code/basic';
import { agent as claudeCodeMcpContext7Agent } from '@/agent/claude-code/mcp-context7';
import { agent as claudeCodeRecipeStructuredOutputAgent } from '@/agent/claude-code/recipe-structured-output';
import { agent as claudeCodeStockPriceSkillAgent } from '@/agent/claude-code/stock-price-skill';
import { agent as claudeCodeWeatherToolApprovalAgent } from '@/agent/claude-code/weather-tool-approval';
import { agent as codexAiSdkAgent } from '@/agent/codex/ai-sdk';
import { agent as codexBasicAgent } from '@/agent/codex/basic';
import { agent as codexMcpContext7Agent } from '@/agent/codex/mcp-context7';
import { agent as codexRecipeStructuredOutputAgent } from '@/agent/codex/recipe-structured-output';
import { agent as codexStockPriceSkillAgent } from '@/agent/codex/stock-price-skill';
import { agent as codexWeatherToolApprovalAgent } from '@/agent/codex/weather-tool-approval';
import { agent as fxAiSdkAgent } from '@/agent/fx/ai-sdk';
import { agent as fxBasicAgent } from '@/agent/fx/basic';
import { agent as fxMcpContext7Agent } from '@/agent/fx/mcp-context7';
import { agent as fxRecipeStructuredOutputAgent } from '@/agent/fx/recipe-structured-output';
import { agent as fxStockPriceSkillAgent } from '@/agent/fx/stock-price-skill';
import { agent as fxWeatherToolApprovalAgent } from '@/agent/fx/weather-tool-approval';
import { agent as opencodeAiSdkAgent } from '@/agent/opencode/ai-sdk';
import { agent as opencodeBasicAgent } from '@/agent/opencode/basic';
import { agent as opencodeMcpContext7Agent } from '@/agent/opencode/mcp-context7';
import { agent as opencodeRecipeStructuredOutputAgent } from '@/agent/opencode/recipe-structured-output';
import { agent as opencodeStockPriceSkillAgent } from '@/agent/opencode/stock-price-skill';
import { agent as opencodeWeatherToolApprovalAgent } from '@/agent/opencode/weather-tool-approval';
import { agent as piAiSdkAgent } from '@/agent/pi/ai-sdk';
import { agent as piBasicAgent } from '@/agent/pi/basic';
import { agent as piMcpContext7Agent } from '@/agent/pi/mcp-context7';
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
  | typeof fxMcpContext7Agent
  | typeof piBasicAgent
  | typeof piWeatherToolApprovalAgent
  | typeof piStockPriceSkillAgent
  | typeof piAiSdkAgent
  | typeof piRecipeStructuredOutputAgent
  | typeof piMcpContext7Agent
  | typeof aiSdkBasicAgent
  | typeof aiSdkWeatherToolApprovalAgent
  | typeof aiSdkStockPriceSkillAgent
  | typeof aiSdkAiSdkAgent
  | typeof aiSdkRecipeStructuredOutputAgent
  | typeof aiSdkMcpContext7Agent
  | typeof opencodeBasicAgent
  | typeof opencodeWeatherToolApprovalAgent
  | typeof opencodeStockPriceSkillAgent
  | typeof opencodeAiSdkAgent
  | typeof opencodeRecipeStructuredOutputAgent
  | typeof opencodeMcpContext7Agent
  | typeof claudeCodeBasicAgent
  | typeof claudeCodeWeatherToolApprovalAgent
  | typeof claudeCodeStockPriceSkillAgent
  | typeof claudeCodeAiSdkAgent
  | typeof claudeCodeRecipeStructuredOutputAgent
  | typeof claudeCodeMcpContext7Agent
  | typeof codexBasicAgent
  | typeof codexWeatherToolApprovalAgent
  | typeof codexStockPriceSkillAgent
  | typeof codexAiSdkAgent
  | typeof codexRecipeStructuredOutputAgent
  | typeof codexMcpContext7Agent;

const AGENTS: Record<HarnessId, Record<ScenarioId, AnyDurableHarnessAgent>> = {
  fx: {
    basic: fxBasicAgent,
    'weather-tool-approval': fxWeatherToolApprovalAgent,
    'stock-price-skill': fxStockPriceSkillAgent,
    'ai-sdk': fxAiSdkAgent,
    'recipe-structured-output': fxRecipeStructuredOutputAgent,
    'mcp-context7': fxMcpContext7Agent,
  },
  pi: {
    basic: piBasicAgent,
    'weather-tool-approval': piWeatherToolApprovalAgent,
    'stock-price-skill': piStockPriceSkillAgent,
    'ai-sdk': piAiSdkAgent,
    'recipe-structured-output': piRecipeStructuredOutputAgent,
    'mcp-context7': piMcpContext7Agent,
  },
  'ai-sdk': {
    basic: aiSdkBasicAgent,
    'weather-tool-approval': aiSdkWeatherToolApprovalAgent,
    'stock-price-skill': aiSdkStockPriceSkillAgent,
    'ai-sdk': aiSdkAiSdkAgent,
    'recipe-structured-output': aiSdkRecipeStructuredOutputAgent,
    'mcp-context7': aiSdkMcpContext7Agent,
  },
  opencode: {
    basic: opencodeBasicAgent,
    'weather-tool-approval': opencodeWeatherToolApprovalAgent,
    'stock-price-skill': opencodeStockPriceSkillAgent,
    'ai-sdk': opencodeAiSdkAgent,
    'recipe-structured-output': opencodeRecipeStructuredOutputAgent,
    'mcp-context7': opencodeMcpContext7Agent,
  },
  'claude-code': {
    basic: claudeCodeBasicAgent,
    'weather-tool-approval': claudeCodeWeatherToolApprovalAgent,
    'stock-price-skill': claudeCodeStockPriceSkillAgent,
    'ai-sdk': claudeCodeAiSdkAgent,
    'recipe-structured-output': claudeCodeRecipeStructuredOutputAgent,
    'mcp-context7': claudeCodeMcpContext7Agent,
  },
  codex: {
    basic: codexBasicAgent,
    'weather-tool-approval': codexWeatherToolApprovalAgent,
    'stock-price-skill': codexStockPriceSkillAgent,
    'ai-sdk': codexAiSdkAgent,
    'recipe-structured-output': codexRecipeStructuredOutputAgent,
    'mcp-context7': codexMcpContext7Agent,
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
