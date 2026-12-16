import type { agent as aiSdkAiSdkCodingAgent } from '@/agent/ai-sdk/ai-sdk-coding';
import type { agent as aiSdkBasicAgent } from '@/agent/ai-sdk/basic';
import type { agent as aiSdkMcpContext7Agent } from '@/agent/ai-sdk/mcp-context7';
import type { agent as aiSdkRecipeStructuredOutputAgent } from '@/agent/ai-sdk/recipe-structured-output';
import type { agent as aiSdkStockPriceSkillAgent } from '@/agent/ai-sdk/stock-price-skill';
import type { agent as aiSdkWeatherToolApprovalAgent } from '@/agent/ai-sdk/weather-tool-approval';
import type { agent as claudeCodeAiSdkCodingAgent } from '@/agent/claude-code/ai-sdk-coding';
import type { agent as claudeCodeBasicAgent } from '@/agent/claude-code/basic';
import type { agent as claudeCodeMcpContext7Agent } from '@/agent/claude-code/mcp-context7';
import type { agent as claudeCodeRecipeStructuredOutputAgent } from '@/agent/claude-code/recipe-structured-output';
import type { agent as claudeCodeStockPriceSkillAgent } from '@/agent/claude-code/stock-price-skill';
import type { agent as claudeCodeWeatherToolApprovalAgent } from '@/agent/claude-code/weather-tool-approval';
import type { agent as codexAiSdkCodingAgent } from '@/agent/codex/ai-sdk-coding';
import type { agent as codexBasicAgent } from '@/agent/codex/basic';
import type { agent as codexMcpContext7Agent } from '@/agent/codex/mcp-context7';
import type { agent as codexRecipeStructuredOutputAgent } from '@/agent/codex/recipe-structured-output';
import type { agent as codexStockPriceSkillAgent } from '@/agent/codex/stock-price-skill';
import type { agent as codexWeatherToolApprovalAgent } from '@/agent/codex/weather-tool-approval';
import type { agent as fxAiSdkCodingAgent } from '@/agent/fx/ai-sdk-coding';
import type { agent as fxBasicAgent } from '@/agent/fx/basic';
import type { agent as fxMcpContext7Agent } from '@/agent/fx/mcp-context7';
import type { agent as fxRecipeStructuredOutputAgent } from '@/agent/fx/recipe-structured-output';
import type { agent as fxStockPriceSkillAgent } from '@/agent/fx/stock-price-skill';
import type { agent as fxWeatherToolApprovalAgent } from '@/agent/fx/weather-tool-approval';
import type { agent as opencodeAiSdkCodingAgent } from '@/agent/opencode/ai-sdk-coding';
import type { agent as opencodeBasicAgent } from '@/agent/opencode/basic';
import type { agent as opencodeMcpContext7Agent } from '@/agent/opencode/mcp-context7';
import type { agent as opencodeRecipeStructuredOutputAgent } from '@/agent/opencode/recipe-structured-output';
import type { agent as opencodeStockPriceSkillAgent } from '@/agent/opencode/stock-price-skill';
import type { agent as opencodeWeatherToolApprovalAgent } from '@/agent/opencode/weather-tool-approval';
import type { agent as piAiSdkCodingAgent } from '@/agent/pi/ai-sdk-coding';
import type { agent as piBasicAgent } from '@/agent/pi/basic';
import type { agent as piMcpContext7Agent } from '@/agent/pi/mcp-context7';
import type { agent as piRecipeStructuredOutputAgent } from '@/agent/pi/recipe-structured-output';
import type { agent as piStockPriceSkillAgent } from '@/agent/pi/stock-price-skill';
import type { agent as piWeatherToolApprovalAgent } from '@/agent/pi/weather-tool-approval';

export type AnyDurableHarnessAgent =
  | typeof fxBasicAgent
  | typeof fxWeatherToolApprovalAgent
  | typeof fxStockPriceSkillAgent
  | typeof fxAiSdkCodingAgent
  | typeof fxRecipeStructuredOutputAgent
  | typeof fxMcpContext7Agent
  | typeof piBasicAgent
  | typeof piWeatherToolApprovalAgent
  | typeof piStockPriceSkillAgent
  | typeof piAiSdkCodingAgent
  | typeof piRecipeStructuredOutputAgent
  | typeof piMcpContext7Agent
  | typeof aiSdkBasicAgent
  | typeof aiSdkWeatherToolApprovalAgent
  | typeof aiSdkStockPriceSkillAgent
  | typeof aiSdkAiSdkCodingAgent
  | typeof aiSdkRecipeStructuredOutputAgent
  | typeof aiSdkMcpContext7Agent
  | typeof opencodeBasicAgent
  | typeof opencodeWeatherToolApprovalAgent
  | typeof opencodeStockPriceSkillAgent
  | typeof opencodeAiSdkCodingAgent
  | typeof opencodeRecipeStructuredOutputAgent
  | typeof opencodeMcpContext7Agent
  | typeof claudeCodeBasicAgent
  | typeof claudeCodeWeatherToolApprovalAgent
  | typeof claudeCodeStockPriceSkillAgent
  | typeof claudeCodeAiSdkCodingAgent
  | typeof claudeCodeRecipeStructuredOutputAgent
  | typeof claudeCodeMcpContext7Agent
  | typeof codexBasicAgent
  | typeof codexWeatherToolApprovalAgent
  | typeof codexStockPriceSkillAgent
  | typeof codexAiSdkCodingAgent
  | typeof codexRecipeStructuredOutputAgent
  | typeof codexMcpContext7Agent;
