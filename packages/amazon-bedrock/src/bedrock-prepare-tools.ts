import {
  type JSONObject,
  type LanguageModelV2CallOptions,
  type LanguageModelV2CallWarning,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { asSchema } from '@ai-sdk/provider-utils';
import {
  anthropicTools,
  getModelCapabilities,
  prepareTools as prepareAnthropicTools,
  prepareStrictToolSchema,
} from '@ai-sdk/anthropic/internal';
import { isAnthropicModel as detectAnthropicModel } from './bedrock-anthropic-model-support';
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
  tools: LanguageModelV2CallOptions['tools'];
  toolChoice?: LanguageModelV2CallOptions['toolChoice'];
  modelId: string;
  modelFamily?: AmazonBedrockChatModelSettings['modelFamily'];
  reasoningBudgetTokens?: number;
  disableParallelToolUse?: boolean;
}): Promise<{
  toolConfig: BedrockToolConfiguration;
  additionalTools: Record<string, unknown> | undefined;
  betas: Set<string>;
  toolWarnings: LanguageModelV2CallWarning[];
}> {
  const toolWarnings: LanguageModelV2CallWarning[] = [];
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
      tool.type === 'provider-defined' &&
      tool.id === 'anthropic.web_search_20250305'
    ) {
      toolWarnings.push({
        type: 'unsupported-tool',
        tool,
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
  const { rejectsForcedToolUse, strictSchemaEnforcement } =
    getModelCapabilities(modelId);
  if (
    isAnthropicModel &&
    rejectsForcedToolUse &&
    (toolChoice?.type === 'required' || toolChoice?.type === 'tool')
  ) {
    toolWarnings.push({
      type: 'unsupported-setting',
      setting: 'toolChoice',
      details: `Forced tool use is not supported by ${modelId}. Using 'auto' instead.`,
    });
    if (toolChoice.type === 'tool') {
      const { toolName } = toolChoice;
      supportedTools = supportedTools.filter(tool => tool.name === toolName);
    }
    toolChoice = { type: 'auto' };
  }

  const providerDefinedTools = supportedTools.filter(
    t => t.type === 'provider-defined',
  );
  const functionTools = supportedTools.filter(t => t.type === 'function');
  const disableParallelToolUseForRequest =
    disableParallelToolUse ??
    (isAnthropicModel && toolChoice?.type === 'tool' && !rejectsForcedToolUse
      ? true
      : undefined);

  let additionalTools: Record<string, unknown> | undefined = undefined;
  const bedrockTools: BedrockTool[] = [];

  const usingAnthropicTools =
    isAnthropicModel && providerDefinedTools.length > 0;

  // Handle Anthropic provider-defined tools for Anthropic models on Bedrock
  if (usingAnthropicTools) {
    if (functionTools.length > 0) {
      toolWarnings.push({
        type: 'unsupported-setting',
        setting: 'tools',
        details:
          'Mixed Anthropic provider-defined tools and standard function tools are not supported in a single call to Bedrock. Only Anthropic tools will be used.',
      });
    }

    const {
      toolChoice: preparedAnthropicToolChoice,
      toolWarnings: anthropicToolWarnings,
      betas: anthropicBetas,
    } = await prepareAnthropicTools({
      tools: providerDefinedTools,
      toolChoice,
      disableParallelToolUse: disableParallelToolUseForRequest,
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
    for (const tool of providerDefinedTools) {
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
              json: asSchema(fullToolDefinition.inputSchema)
                .jsonSchema as JSONObject,
            },
          },
        });
      } else {
        toolWarnings.push({ type: 'unsupported-tool', tool });
      }
    }
  } else {
    // Report unsupported provider-defined tools for non-anthropic models
    for (const tool of providerDefinedTools) {
      toolWarnings.push({ type: 'unsupported-tool', tool });
    }
  }

  // Handle standard function tools for all models
  for (const tool of functionTools) {
    const strictSchema =
      isAnthropicModel &&
      strictSchemaEnforcement &&
      (tool.providerOptions?.bedrock?.strict ??
        tool.providerOptions?.anthropic?.strict ??
        ('strict' in tool && tool.strict)) === true
        ? prepareStrictToolSchema(tool, toolWarnings)
        : undefined;
    bedrockTools.push({
      toolSpec: {
        name: tool.name,
        ...(tool.description?.trim() !== ''
          ? { description: tool.description }
          : {}),
        ...(strictSchema != null && { strict: true }),
        inputSchema: {
          json: (strictSchema ?? tool.inputSchema) as JSONObject,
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
