import {
  UnsupportedFunctionalityError,
  type JSONObject,
  type LanguageModelV3CallOptions,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import { asSchema } from '@ai-sdk/provider-utils';
import {
  anthropicTools,
  getModelCapabilities,
  prepareTools as prepareAnthropicTools,
  prepareStrictToolSchema,
} from '@ai-sdk/anthropic/internal';
import {
  isAnthropicModel as detectAnthropicModel,
  supportsStrictTools,
} from './bedrock-anthropic-model-support';
import type {
  BedrockTool,
  BedrockToolConfiguration,
} from './bedrock-api-types';
import type { AmazonBedrockChatModelSettings } from './bedrock-chat-options';

export async function prepareTools({
  tools,
  toolChoice,
  modelId,
  modelFamily,
  reasoningBudgetTokens,
  disableParallelToolUse,
}: {
  tools: LanguageModelV3CallOptions['tools'];
  toolChoice?: LanguageModelV3CallOptions['toolChoice'];
  modelId: string;
  modelFamily?: AmazonBedrockChatModelSettings['modelFamily'];
  reasoningBudgetTokens?: number;
  disableParallelToolUse?: boolean;
}): Promise<{
  toolConfig: BedrockToolConfiguration;
  additionalTools: Record<string, unknown> | undefined;
  betas: Set<string>;
  toolWarnings: SharedV3Warning[];
}> {
  const toolWarnings: SharedV3Warning[] = [];
  const betas = new Set<string>();

  if (tools == null || tools.length === 0) {
    return {
      toolConfig: {},
      additionalTools: undefined,
      betas,
      toolWarnings,
    };
  }

  // Filter out unsupported web_search tool and add a warning
  let supportedTools = tools.filter(tool => {
    if (
      tool.type === 'provider' &&
      tool.id === 'anthropic.web_search_20250305'
    ) {
      toolWarnings.push({
        type: 'unsupported',
        feature: 'web_search_20250305 tool',
        details:
          'The web_search_20250305 tool is not supported on Amazon Bedrock.',
      });
      return false; // Exclude this tool
    }
    return true; // Include all other tools
  });

  if (supportedTools.length === 0) {
    return {
      toolConfig: {},
      additionalTools: undefined,
      betas,
      toolWarnings,
    };
  }

  const isAnthropicModel = detectAnthropicModel({
    modelId,
    modelFamily,
    reasoningBudgetTokens,
  });
  const capabilities = isAnthropicModel
    ? getModelCapabilities(modelId)
    : undefined;
  if (
    capabilities?.rejectsForcedToolUse &&
    (toolChoice?.type === 'required' || toolChoice?.type === 'tool')
  ) {
    toolWarnings.push({
      type: 'unsupported',
      feature: 'toolChoice',
      details: `toolChoice '${toolChoice.type}' is not supported by ${modelId}. Using 'auto' instead.`,
    });
    if (toolChoice.type === 'tool') {
      const { toolName } = toolChoice;
      supportedTools = supportedTools.filter(tool => tool.name === toolName);
    }
    toolChoice = { type: 'auto' };
  }
  const ProviderTools = supportedTools.filter(t => t.type === 'provider');
  const functionTools = supportedTools.filter(t => t.type === 'function');
  const disableParallelToolUseForRequest =
    disableParallelToolUse ??
    (isAnthropicModel && toolChoice?.type === 'tool' ? true : undefined);

  let additionalTools: Record<string, unknown> | undefined = undefined;
  const bedrockTools: BedrockTool[] = [];

  const usingAnthropicTools = isAnthropicModel && ProviderTools.length > 0;

  // Handle Anthropic provider-defined tools for Anthropic models on Bedrock
  if (usingAnthropicTools) {
    const {
      toolChoice: preparedAnthropicToolChoice,
      toolWarnings: anthropicToolWarnings,
      betas: anthropicBetas,
    } = await prepareAnthropicTools({
      tools: ProviderTools,
      toolChoice,
      disableParallelToolUse: disableParallelToolUseForRequest,
      supportsStructuredOutput: false,
      supportsStrictTools: false,
    });

    toolWarnings.push(...anthropicToolWarnings);
    anthropicBetas.forEach(beta => betas.add(beta));

    // For Anthropic tools on Bedrock, only the 'tool_choice' goes into additional fields.
    // The tool definitions themselves are sent in the standard 'toolConfig'.
    if (preparedAnthropicToolChoice) {
      additionalTools = {
        tool_choice: preparedAnthropicToolChoice,
      };
    }

    // Create a standard Bedrock tool representation for validation purposes
    for (const tool of ProviderTools) {
      const toolFactory = Object.values(anthropicTools).find(factory => {
        const instance = (factory as (args: any) => any)({});
        return instance.id === tool.id;
      });

      if (toolFactory != null) {
        const fullToolDefinition = (toolFactory as (args: any) => any)({});
        bedrockTools.push({
          toolSpec: {
            name: tool.name,
            inputSchema: {
              json: (await asSchema(fullToolDefinition.inputSchema)
                .jsonSchema) as JSONObject,
            },
          },
        });
      } else {
        toolWarnings.push({ type: 'unsupported', feature: 'tool ${tool.id}' });
      }
    }
  } else {
    // Report unsupported provider-defined tools for non-anthropic models
    for (const tool of ProviderTools) {
      toolWarnings.push({ type: 'unsupported', feature: `tool ${tool.id}` });
    }
  }

  const filteredFunctionTools =
    toolChoice?.type === 'tool' && !isAnthropicModel
      ? functionTools.filter(t => t.name === toolChoice.toolName)
      : functionTools;

  const supportsStrictOnTools = supportsStrictTools(modelId);

  for (const tool of filteredFunctionTools) {
    if (toolChoice?.type === 'none' && !usingAnthropicTools) continue;

    if (!supportsStrictOnTools && tool.strict != null) {
      toolWarnings.push({
        type: 'unsupported',
        feature: 'strict',
        details: `Tool '${tool.name}' has strict: ${tool.strict}, but strict mode is not supported by this model on Amazon Bedrock. The strict property will be ignored.`,
      });
    }

    bedrockTools.push({
      toolSpec: {
        name: tool.name,
        ...(tool.description?.trim() !== ''
          ? { description: tool.description }
          : {}),
        ...(tool.strict != null && supportsStrictOnTools
          ? { strict: tool.strict }
          : {}),
        inputSchema: {
          json: (isAnthropicModel && supportsStrictOnTools && tool.strict
            ? prepareStrictToolSchema({
                inputSchema: tool.inputSchema,
                toolName: tool.name,
                warnings: toolWarnings,
                rejectsCustomKeywords: capabilities?.strictSchemaEnforcement,
              })
            : tool.inputSchema) as JSONObject,
        },
      },
    });
  }

  if (
    isAnthropicModel &&
    !usingAnthropicTools &&
    disableParallelToolUseForRequest &&
    bedrockTools.length > 0 &&
    toolChoice?.type !== 'none'
  ) {
    additionalTools = {
      tool_choice:
        toolChoice?.type === 'required'
          ? { type: 'any', disable_parallel_tool_use: true }
          : toolChoice?.type === 'tool'
            ? {
                type: 'tool',
                name: toolChoice.toolName,
                disable_parallel_tool_use: true,
              }
            : { type: 'auto', disable_parallel_tool_use: true },
    };
  }

  // Handle toolChoice for standard Bedrock tools, but NOT for Anthropic provider-defined tools
  let bedrockToolChoice: BedrockToolConfiguration['toolChoice'] = undefined;
  if (
    !usingAnthropicTools &&
    additionalTools?.tool_choice == null &&
    bedrockTools.length > 0 &&
    toolChoice
  ) {
    const type = toolChoice.type;
    switch (type) {
      case 'auto':
        bedrockToolChoice = { auto: {} };
        break;
      case 'required':
        bedrockToolChoice = { any: {} };
        break;
      case 'none':
        bedrockTools.length = 0;
        bedrockToolChoice = undefined;
        break;
      case 'tool':
        bedrockToolChoice = { tool: { name: toolChoice.toolName } };
        break;
      default: {
        const _exhaustiveCheck: never = type;
        throw new UnsupportedFunctionalityError({
          functionality: `tool choice type: ${_exhaustiveCheck}`,
        });
      }
    }
  }

  const toolConfig: BedrockToolConfiguration =
    bedrockTools.length > 0
      ? { tools: bedrockTools, toolChoice: bedrockToolChoice }
      : {};

  return {
    toolConfig,
    additionalTools,
    betas,
    toolWarnings,
  };
}
