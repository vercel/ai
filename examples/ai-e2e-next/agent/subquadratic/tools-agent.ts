import { weatherTool } from '@/tool/weather-tool';
import { subquadratic } from '@ai-sdk/subquadratic';
import { ToolLoopAgent, type InferAgentUIMessage } from 'ai';

export const subquadraticToolsAgent = new ToolLoopAgent({
  model: subquadratic('subq-savant-1.4'),
  providerOptions: { subquadratic: { reasoningEffort: 'low' } },
  instructions:
    'Use the weather tool for weather questions. Use the conversation history to answer follow-up questions.',
  tools: { weather: weatherTool },
});

export type SubquadraticToolsAgentMessage = InferAgentUIMessage<
  typeof subquadraticToolsAgent
>;
