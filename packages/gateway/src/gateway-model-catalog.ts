import {
  buildGatewayModelEntry,
  type GatewayModelCatalogEntry,
  type GatewayModelProviderOptions,
  type GatewayModelRowSpec,
  type GatewayModelType,
  type GatewayNamespaceProviderOptions,
  type GatewayPublicModelCapabilities,
} from './gateway-model-catalog-options';

export {
  gatewayProviderOptions,
  type GatewayModelCatalogEntry,
  type GatewayModelProviderOptions,
  type GatewayModelRowSpec,
  type GatewayModelSpec,
  type GatewayModelType,
  type GatewayNamespaceProviderOptions,
  type GatewayPublicModelCapabilities,
} from './gateway-model-catalog-options';

/**
 * Per-model Gateway routing and option specifications, grouped by model type.
 * Model IDs are declared once here and extracted into `GatewayModelIds`.
 */
// BEGIN GENERATED GATEWAY MODEL DEFINITIONS
export const gatewayModelDefinitions = {
  language: {
    'alibaba/qwen-3-14b': { providers: ['deepinfra'], reasoning: true },
    'alibaba/qwen-3-30b': { providers: ['deepinfra'], reasoning: true },
    'alibaba/qwen-3-32b': {
      providers: ['bedrock', 'deepinfra'],
      reasoning: true,
    },
    'alibaba/qwen3-coder-30b-a3b': { providers: ['bedrock'], reasoning: false },
    'alibaba/qwen3-coder-next': { providers: ['bedrock'], reasoning: false },
    'alibaba/qwen3-next-80b-a3b-instruct': {
      providers: ['deepinfra'],
      reasoning: false,
    },
    'alibaba/qwen3-vl-instruct': { providers: ['deepinfra'], reasoning: false },
    'alibaba/qwen3.5-flash': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.5-plus': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.6-27b': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.6-35b-a3b': {
      providers: ['alibaba', 'parasail'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.6-plus': {
      providers: ['alibaba', 'togetherai'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.7-flash': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.7-max': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
      overrides: { alibaba: { preserveThinking: true } },
    },
    'alibaba/qwen3.7-plus': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-2.4t-a95b': {
      providers: ['fireworks', 'novita'],
      reasoning: true,
    },
    'alibaba/qwen3.8-27b': {
      providers: [
        'alibaba',
        'cerebras',
        'deepinfra',
        'novita',
        'parasail',
        'runinfra',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-flash': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-max': {
      providers: ['alibaba', 'fireworks'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-max-0902': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-max-prime': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen3.8-omni-flash': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen4-35b-a3b': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'alibaba/qwen4-max': {
      providers: ['alibaba'],
      reasoning: true,
      autoCache: 'alibaba',
      overrides: { alibaba: { preserveThinking: true } },
    },
    'amazon/ergo-1.0': {
      providers: [
        'bedrock',
        'boundless',
        'inference-net',
        'morph',
        'pareto',
        'relace',
        'wafer',
      ],
      reasoning: true,
    },
    'amazon/nova-2-lite': { providers: ['bedrock'], reasoning: true },
    'amazon/nova-lite': { providers: ['bedrock'], reasoning: false },
    'amazon/nova-micro': { providers: ['bedrock'], reasoning: false },
    'amazon/nova-pro': { providers: ['bedrock'], reasoning: false },
    'anthropic/claude-fable-5': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-fable-5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-fable-5.1': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
          speed: false,
        },
      },
    },
    'anthropic/claude-fable-5.1-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
          speed: false,
        },
      },
    },
    'anthropic/claude-fable-5.2': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-fable-5.2-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-fable-5.2-fast': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-haiku-4.5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          effort: false,
          taskBudget: false,
          speed: false,
          inferenceGeo: false,
          compaction: false,
          contextManagement: {
            condition:
              'Use clear_tool_uses_20250919; compaction edits are unsupported.',
          },
          anthropicBeta: {
            condition:
              'Unsupported betas (including thinking-token-count-2026-05-13 on Haiku 4.5) are stripped when routed to Vertex or Bedrock.',
          },
        },
      },
    },
    'anthropic/claude-haiku-4.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          effort: false,
          taskBudget: false,
          speed: false,
          inferenceGeo: false,
          compaction: false,
          contextManagement: {
            condition:
              'Use clear_tool_uses_20250919; compaction edits are unsupported.',
          },
        },
      },
    },
    'anthropic/claude-haiku-5.5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-haiku-5.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-opus-4.5': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          taskBudget: false,
          speed: false,
          inferenceGeo: false,
          compaction: false,
          contextManagement: {
            condition:
              'Use clear_tool_uses_20250919; compaction edits are unsupported.',
          },
        },
      },
    },
    'anthropic/claude-opus-4.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          taskBudget: false,
          speed: false,
          inferenceGeo: false,
          compaction: false,
          contextManagement: {
            condition:
              'Use clear_tool_uses_20250919; compaction edits are unsupported.',
          },
        },
      },
    },
    'anthropic/claude-opus-4.6': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: { midConversationSystemMessages: false, taskBudget: false },
      },
    },
    'anthropic/claude-opus-4.6-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: { midConversationSystemMessages: false, taskBudget: false },
      },
    },
    'anthropic/claude-opus-4.7': {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: { midConversationSystemMessages: false, speed: false },
      },
    },
    'anthropic/claude-opus-4.7-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: { midConversationSystemMessages: false, speed: false },
      },
    },
    'anthropic/claude-opus-4.8': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-4.8-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-4.8-fast': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-5-fast': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown' } },
    },
    'anthropic/claude-opus-5.5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-opus-5.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-opus-5.5-fast': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-opus-5.6': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
        },
      },
    },
    'anthropic/claude-sonnet-4.5': {
      providers: ['bedrock'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          effort: false,
          taskBudget: false,
          speed: false,
          inferenceGeo: false,
          compaction: false,
          contextManagement: {
            condition:
              'Use clear_tool_uses_20250919; compaction edits are unsupported.',
          },
        },
      },
    },
    'anthropic/claude-sonnet-4.6': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          taskBudget: false,
          speed: false,
        },
      },
    },
    'anthropic/claude-sonnet-4.6-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          midConversationSystemMessages: false,
          taskBudget: false,
          speed: false,
        },
      },
    },
    'anthropic/claude-sonnet-5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-sonnet-5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
    },
    'anthropic/claude-sonnet-5.5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
          speed: false,
        },
      },
    },
    'anthropic/claude-sonnet-5.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
      overrides: {
        anthropic: {
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
          speed: false,
        },
      },
    },
    'anthropic/claude-sonnet-5.6': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: {
        anthropic: {
          fallbacks: false,
          structuredOutputMode: {
            condition:
              'Use auto or outputFormat; jsonTool is converted to outputFormat.',
          },
          taskBudget: 'unknown',
          speed: false,
        },
      },
    },
    'bytedance/seed-2.1-turbo': { providers: ['bytedance'], reasoning: true },
    'callstack/apex': { providers: ['callstack'], reasoning: true },
    'cohere/command-a': { providers: ['cohere'], reasoning: false },
    'deepseek/deepseek-r1': { providers: ['bedrock'], reasoning: true },
    'deepseek/deepseek-v3.1': { providers: ['deepinfra'], reasoning: true },
    'deepseek/deepseek-v3.2': {
      providers: ['bedrock', 'deepinfra'],
      reasoning: false,
    },
    'deepseek/deepseek-v3.2-thinking': {
      providers: ['bedrock', 'deepinfra'],
      reasoning: true,
    },
    'deepseek/deepseek-v4-flash': {
      providers: [
        'alibaba',
        'azure',
        'baseten',
        'deepinfra',
        'novita',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
      azureDeepSeek: true,
    },
    'deepseek/deepseek-v4-flash-0731': {
      providers: [
        'alibaba',
        'baseten',
        'deepinfra',
        'digitalocean',
        'morph',
        'novita',
        'parasail',
        'relace',
        'runware',
        'streamlake',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'deepseek/deepseek-v4-flash-vision-exp': {
      providers: ['deepinfra'],
      reasoning: true,
    },
    'deepseek/deepseek-v4-pro': {
      providers: [
        'alibaba',
        'azure',
        'baseten',
        'deepinfra',
        'deepseek',
        'novita',
      ],
      reasoning: true,
      autoCache: 'alibaba',
      azureDeepSeek: true,
    },
    'deepseek/deepseek-v4-pro-0813': {
      providers: [
        'alibaba',
        'baseten',
        'deepinfra',
        'deepseek',
        'digitalocean',
        'novita',
        'parasail',
        'streamlake',
        'tencent',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'deepseek/deepseek-v4.1-flash': {
      providers: [
        'alibaba',
        'baseten',
        'deepinfra',
        'deepseek',
        'digitalocean',
        'fireworks',
        'inference-net',
        'modal',
        'morph',
        'novita',
        'parasail',
        'pareto',
        'particle',
        'relace',
        'runinfra',
        'runware',
        'tencent',
        'togetherai',
        'vertex',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
      vertexMaas: true,
    },
    'deepseek/deepseek-v4.1-flash-1017': {
      providers: [
        'alibaba',
        'baseten',
        'boundless',
        'deepinfra',
        'deepseek',
        'digitalocean',
        'fireworks',
        'inference-net',
        'mistral',
        'morph',
        'nebius',
        'novita',
        'parasail',
        'pareto',
        'particle',
        'relace',
        'runinfra',
        'runware',
        'sail-research',
        'streamlake',
        'subconscious',
        'telnyx',
        'togetherai',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'deepseek/deepseek-v4.1-flash-1017-fast': {
      providers: ['baseten'],
      reasoning: true,
    },
    'deepseek/deepseek-v4.1-flash-1017-ultrafast': {
      providers: ['fireworks'],
      reasoning: true,
    },
    'deepseek/deepseek-v4.1-flash-1214': {
      providers: ['deepseek', 'relace'],
      reasoning: true,
    },
    'deepseek/deepseek-v4.1-flash-1214-fast': {
      providers: ['baseten', 'modal'],
      reasoning: true,
    },
    'deepseek/deepseek-v4.1-flash-1214-ultrafast': {
      providers: ['fireworks'],
      reasoning: true,
    },
    'deepseek/deepseek-v4.1-flash-fast': {
      providers: ['baseten'],
      reasoning: true,
    },
    'elorian/glimpse': { providers: ['elorian'], reasoning: true },
    'fireworks/ember-1': { providers: ['fireworks'], reasoning: true },
    'google/gemini-2.5-flash': {
      providers: ['vertex'],
      reasoning: true,
      tiers: { vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-2.5-flash-image': {
      providers: ['google', 'vertex'],
      reasoning: false,
      tiers: { google: 'flex+priority', vertex: 'flex' },
    },
    'google/gemini-2.5-flash-lite': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          responseModalities: { condition: 'Only TEXT output is supported.' },
          thinkingConfig: {
            condition:
              'Supports thinkingBudget and includeThoughts, but not thinkingLevel.',
          },
          imageConfig: false,
        },
      },
    },
    'google/gemini-2.5-flash-lite-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          responseModalities: { condition: 'Only TEXT output is supported.' },
          thinkingConfig: {
            condition:
              'Supports thinkingBudget and includeThoughts, but not thinkingLevel.',
          },
          imageConfig: false,
        },
      },
    },
    'google/gemini-2.5-pro': {
      providers: ['vertex'],
      reasoning: true,
      tiers: { vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3-flash': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3-flash-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3-pro-image': {
      providers: ['google', 'vertex'],
      reasoning: false,
      tiers: { google: 'flex+priority', vertex: 'flex' },
      overrides: {
        google: {
          responseModalities: {
            condition:
              'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.',
          },
          mediaResolution: false,
        },
      },
    },
    'google/gemini-3.1-flash-image': {
      providers: ['google', 'vertex'],
      reasoning: true,
      overrides: {
        google: {
          responseModalities: {
            condition:
              'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.',
          },
        },
      },
    },
    'google/gemini-3.1-flash-lite': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.1-flash-lite-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.1-flash-lite-image': {
      providers: ['google', 'vertex'],
      reasoning: true,
    },
    'google/gemini-3.1-pro-preview': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          thinkingConfig: {
            condition:
              'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
          },
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.1-pro-preview-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          thinkingConfig: {
            condition:
              'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
          },
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.5-flash': {
      providers: ['vertex'],
      reasoning: true,
      tiers: { vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.5-flash-lite': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          thinkingConfig: {
            condition:
              'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
          },
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.5-flash-lite-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          thinkingConfig: {
            condition:
              'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
          },
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.6-flash': {
      providers: ['google'],
      reasoning: true,
      tiers: { google: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.6-flash-batch': {
      providers: ['google'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.7-flash': {
      providers: ['vertex'],
      reasoning: true,
      tiers: { vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-3.8-flash': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'flex+priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-4-argon': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-4-carbon': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-4-hydrogen': {
      providers: ['google', 'vertex'],
      reasoning: true,
      tiers: { google: 'flex+priority', vertex: 'priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-4-neon': {
      providers: ['google', 'vertex'],
      reasoning: true,
      fast: true,
      tiers: { google: 'flex+priority', vertex: 'priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-4-neon-fast': {
      providers: ['google', 'vertex'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { google: 'flex+priority', vertex: 'priority' },
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-helium': {
      providers: ['google', 'vertex'],
      reasoning: true,
      overrides: {
        google: {
          imageConfig: {
            condition:
              'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
          },
        },
      },
    },
    'google/gemini-nano-banana-2.1': {
      providers: ['google', 'vertex'],
      reasoning: true,
      overrides: {
        google: {
          responseModalities: {
            condition:
              'Supports IMAGE or TEXT and IMAGE together. TEXT-only output was not confirmed; AUDIO output is not supported.',
          },
        },
      },
    },
    'google/gemini-nano-banana-3': {
      providers: ['google', 'vertex'],
      reasoning: true,
      geminiInteractions: true,
    },
    'google/gemini-omni-1.2-flash': {
      providers: ['google', 'vertex'],
      reasoning: true,
      geminiInteractions: true,
    },
    'google/gemini-omni-flash-preview': {
      providers: ['vertex'],
      reasoning: true,
      geminiInteractions: true,
    },
    'google/gemma-4-26b-a4b-it': {
      providers: ['novita', 'parasail', 'vertex'],
      reasoning: true,
      vertexMaas: true,
    },
    'google/gemma-4-31b-it': {
      providers: ['friendli', 'novita', 'parasail'],
      reasoning: true,
    },
    'humansand/ampersand-v0.1': { providers: ['humansand'], reasoning: true },
    'inception/mercury-3': { providers: ['inception'], reasoning: true },
    'inclusionai/ling-3.0-flash': { providers: ['novita'], reasoning: true },
    'inclusionai/ling-3.0-flash-fin': {
      providers: ['novita'],
      reasoning: true,
    },
    'inclusionai/ling-3.0-flash-sante': {
      providers: ['novita'],
      reasoning: true,
    },
    'inclusionai/ling-3.0-flash-vl': { providers: ['novita'], reasoning: true },
    'inclusionai/ling-3.1-flash': { providers: ['novita'], reasoning: true },
    'inclusionai/ling-3.1-flash-1019': {
      providers: ['novita'],
      reasoning: true,
    },
    'inference-net/schematron-v2-small': {
      providers: ['inference-net'],
      reasoning: false,
    },
    'inference-net/schematron-v2-turbo': {
      providers: ['inference-net'],
      reasoning: false,
    },
    'interfaze/interfaze-beta': { providers: ['interfaze'], reasoning: true },
    'juice/juice-1': { providers: ['juice'], reasoning: true },
    'liquid/lfm2.5-24b-a2b': { providers: ['liquid'], reasoning: true },
    'meituan/longcat-2.5': { providers: ['meituan'], reasoning: true },
    'meta/llama-3.1-70b': { providers: ['bedrock'], reasoning: false },
    'meta/llama-3.1-8b': { providers: ['bedrock', 'novita'], reasoning: false },
    'meta/llama-3.3-70b': { providers: ['bedrock'], reasoning: false },
    'meta/llama-4-maverick': { providers: ['bedrock'], reasoning: false },
    'meta/llama-4-scout': {
      providers: ['bedrock', 'deepinfra'],
      reasoning: false,
    },
    'meta/llama-guard-4-12b': { providers: ['deepinfra'], reasoning: false },
    'meta/muse-ember': { providers: ['meta'], reasoning: true },
    'meta/muse-ember-1.1': { providers: ['meta'], reasoning: true },
    'meta/muse-glimmer-1.5': { providers: ['deepinfra'], reasoning: true },
    'meta/muse-glimmer-30b': { providers: ['togetherai'], reasoning: true },
    'meta/muse-spark-1.1': { providers: ['meta'], reasoning: true },
    'meta/muse-spark-1.2': { providers: ['meta'], reasoning: true },
    'meta/muse-spark-1.3': { providers: ['meta'], reasoning: true },
    'meta/muse-spark-open': {
      providers: ['baseten', 'fireworks', 'modal', 'nebius', 'togetherai'],
      reasoning: true,
    },
    'meta/muse-wonder-1.0': { providers: ['meta'], reasoning: true },
    'minimax/minimax-m2.1': { providers: ['bedrock'], reasoning: true },
    'minimax/minimax-m2.5': { providers: ['bedrock'], reasoning: true },
    'minimax/minimax-m3': {
      providers: ['fireworks', 'minimax', 'nebius'],
      reasoning: true,
      autoCache: 'anthropic',
    },
    'minimax/minimax-m3.1-flash': {
      providers: [
        'digitalocean',
        'fireworks',
        'inference-net',
        'minimax',
        'nebius',
        'novita',
        'parasail',
        'togetherai',
      ],
      reasoning: true,
      autoCache: 'anthropic',
    },
    'minimax/minimax-m4': {
      providers: ['minimax'],
      reasoning: true,
      autoCache: 'anthropic',
    },
    'mistral/codestral': { providers: ['mistral'], reasoning: false },
    'mistral/ministral-14b': { providers: ['mistral'], reasoning: false },
    'mistral/ministral-3b': { providers: ['mistral'], reasoning: false },
    'mistral/ministral-8b': { providers: ['mistral'], reasoning: false },
    'mistral/mistral-5-flash': { providers: ['mistral'], reasoning: true },
    'mistral/mistral-5-nano': { providers: ['mistral'], reasoning: true },
    'mistral/mistral-large-3': { providers: ['mistral'], reasoning: false },
    'mistral/mistral-large-4': { providers: ['mistral'], reasoning: true },
    'mistral/mistral-medium-3.5': { providers: ['mistral'], reasoning: true },
    'mistral/mistral-nemo': { providers: ['deepinfra'], reasoning: false },
    'mistral/mistral-small': { providers: ['mistral'], reasoning: false },
    'mixedbread/toast-1': { providers: ['mixedbread'], reasoning: false },
    'moonshotai/kimi-k2.5': {
      providers: ['bedrock', 'novita'],
      reasoning: true,
    },
    'moonshotai/kimi-k2.6': {
      providers: ['digitalocean', 'moonshotai', 'novita', 'parasail'],
      reasoning: true,
      overrides: { moonshotai: { reasoningEffort: false } },
    },
    'moonshotai/kimi-k3': {
      providers: [
        'alibaba',
        'baseten',
        'bedrock',
        'deepinfra',
        'digitalocean',
        'fireworks',
        'inference-net',
        'modal',
        'moonshotai',
        'morph',
        'nebius',
        'parasail',
        'relace',
        'runware',
        'togetherai',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
      overrides: { moonshotai: { thinking: false } },
    },
    'moonshotai/kimi-k3-fast': {
      providers: ['fireworks', 'morph'],
      reasoning: true,
    },
    'moonshotai/kimi-k3.1-pro': {
      providers: [
        'alibaba',
        'baseten',
        'boundless',
        'deepinfra',
        'digitalocean',
        'fireworks',
        'inference-net',
        'modal',
        'moonshotai',
        'morph',
        'nebius',
        'parasail',
        'pareto',
        'particle',
        'relace',
        'runware',
        'togetherai',
        'wafer',
      ],
      reasoning: true,
      autoCache: 'alibaba',
      overrides: { moonshotai: { thinking: false } },
    },
    'moonshotai/kimi-k3.1-pro-highspeed': {
      providers: ['alibaba', 'bedrock', 'fireworks', 'moonshotai'],
      reasoning: true,
      autoCache: 'alibaba',
      overrides: { moonshotai: { thinking: false } },
    },
    'morph/morph-v3-fast': { providers: ['morph'], reasoning: false },
    'morph/morph-v3-large': { providers: ['morph'], reasoning: false },
    'nvidia/nemotron-3-super-120b-a12b': {
      providers: ['bedrock'],
      reasoning: true,
    },
    'nvidia/nemotron-3-ultra-550b-a55b': {
      providers: ['baseten', 'deepinfra'],
      reasoning: true,
    },
    'nvidia/nemotron-3.5-lightning': {
      providers: ['deepinfra', 'runinfra'],
      reasoning: true,
    },
    'nvidia/nemotron-3.5-lightning-free': {
      providers: ['nvidia'],
      variant: 'free',
      reasoning: true,
    },
    'nvidia/nemotron-3.5-super-vl': {
      providers: ['baseten', 'deepinfra', 'togetherai'],
      reasoning: true,
    },
    'nvidia/nemotron-nano-12b-v2-vl': {
      providers: ['bedrock'],
      reasoning: true,
    },
    'nvidia/nemotron-nano-9b-v2': { providers: ['bedrock'], reasoning: true },
    'openai/gpt-4.1': {
      providers: ['azure', 'openai'],
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: false,
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-mini': {
      providers: ['azure', 'openai'],
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-mini-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: false,
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-mini-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4.1-nano': { providers: ['azure'], reasoning: false },
    'openai/gpt-4o': {
      providers: ['azure', 'openai'],
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4o-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: false,
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4o-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4o-mini': {
      providers: ['azure', 'openai'],
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4o-mini-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: false,
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-4o-mini-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
      },
    },
    'openai/gpt-5': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition: 'message.output_text.logprobs is not supported.',
          },
          logprobs: false,
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5-codex': { providers: ['azure'], reasoning: true },
    'openai/gpt-5-mini': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition: 'message.output_text.logprobs is not supported.',
          },
          logprobs: false,
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5-nano': {
      providers: ['azure', 'openai'],
      reasoning: true,
      tiers: { openai: 'flex' },
      overrides: {
        openai: {
          include: {
            condition: 'message.output_text.logprobs is not supported.',
          },
          logprobs: false,
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.1-codex': { providers: ['azure'], reasoning: true },
    'openai/gpt-5.1-codex-max': { providers: ['azure'], reasoning: true },
    'openai/gpt-5.1-codex-mini': { providers: ['azure'], reasoning: true },
    'openai/gpt-5.1-thinking': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.1-thinking-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.2': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.2-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.2-codex': { providers: ['azure'], reasoning: true },
    'openai/gpt-5.2-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.2-pro': {
      providers: ['openai'],
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition: 'message.output_text.logprobs is not supported.',
          },
          logprobs: false,
          reasoningMode: { condition: 'Only pro mode.' },
          reasoningContext: { condition: 'Only auto and current_turn.' },
        },
      },
    },
    'openai/gpt-5.3-codex': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
    },
    'openai/gpt-5.3-codex-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
    },
    'openai/gpt-5.4': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-mini': {
      providers: ['azure', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-mini-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-mini-fast': {
      providers: ['azure', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-nano': {
      providers: ['azure', 'openai'],
      reasoning: true,
      tiers: { openai: 'flex' },
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-nano-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.4-pro': {
      providers: ['azure', 'openai'],
      reasoning: true,
      tiers: { openai: 'flex' },
      overrides: {
        openai: {
          include: {
            condition: 'message.output_text.logprobs is not supported.',
          },
          logprobs: false,
          reasoningMode: { condition: 'Only pro mode.' },
        },
      },
    },
    'openai/gpt-5.5': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.5-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.5-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningMode: { condition: 'Only standard mode.' },
        },
      },
    },
    'openai/gpt-5.5-pro': {
      providers: ['openai'],
      reasoning: true,
      tiers: { openai: 'flex' },
    },
    'openai/gpt-5.5-pro-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
    },
    'openai/gpt-5.6-luna': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-luna-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-luna-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-sol': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-sol-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-sol-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-terra': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-terra-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-5.6-terra-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          include: {
            condition:
              'message.output_text.logprobs requires reasoning effort none.',
          },
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: { condition: 'Only 24h retention.' },
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-astra': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-astra-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-astra-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-luna': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-luna-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-luna-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-sol': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-sol-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6-sol-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.1-sol': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.1-sol-batch': {
      providers: ['openai'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'openai',
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.1-sol-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      autoCache: 'openai',
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.1-terra': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.1-terra-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: { condition: 'Only when reasoning effort is none.' },
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.2-astra': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.2-astra-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.2-sol': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.2-sol-fast': {
      providers: ['azure', 'bedrock', 'openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
      bedrockMantle: true,
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.3-astra': {
      providers: ['openai'],
      reasoning: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-6.3-astra-fast': {
      providers: ['openai'],
      variant: 'fast',
      reasoning: true,
      fast: true,
      tiers: { openai: 'priority' },
      overrides: {
        openai: {
          logprobs: false,
          promptCacheOptions: true,
          promptCacheRetention: false,
          reasoningEffortUpdate: true,
        },
      },
    },
    'openai/gpt-oss-120b': {
      providers: [
        'baseten',
        'bedrock',
        'cerebras',
        'groq',
        'nebius',
        'parasail',
        'togetherai',
      ],
      reasoning: true,
    },
    'openai/gpt-oss-20b': {
      providers: ['bedrock', 'deepinfra', 'groq', 'parasail'],
      reasoning: true,
    },
    'openai/gpt-oss-safeguard-120b': {
      providers: ['bedrock'],
      reasoning: true,
    },
    'openai/gpt-oss-safeguard-20b': {
      providers: ['bedrock', 'groq'],
      reasoning: true,
    },
    'openai/o3-mini': { providers: ['azure'], reasoning: true },
    'paperinstruments/ultramarine-1-flash': {
      providers: ['fireworks'],
      reasoning: true,
    },
    'particle/particle-1': { providers: ['particle'], reasoning: true },
    'perplexity/sonar': { providers: ['perplexity'], reasoning: true },
    'quiverai/arrow-2': { providers: ['quiverai'], reasoning: true },
    'quiverai/arrow-2-telos': { providers: ['quiverai'], reasoning: true },
    'quiverai/arrow-2.5': { providers: ['quiverai'], reasoning: true },
    'quiverai/arrow-2.5-telos': { providers: ['quiverai'], reasoning: true },
    'recursive/flint-v1.1': { providers: ['recursive'], reasoning: true },
    'reflection/beam': {
      providers: ['baseten', 'nebius', 'reflection', 'togetherai'],
      reasoning: true,
    },
    'reflection/beam-contributor': {
      providers: ['reflection'],
      reasoning: true,
    },
    'sakana/fugu-max': { providers: ['sakana'], reasoning: true },
    'sakana/fugu-ultra': { providers: ['sakana'], reasoning: true },
    'sakana/fugu-ultra-v2': { providers: ['sakana'], reasoning: true },
    'sakana/namazu': { providers: ['sakana'], reasoning: true },
    'scaledown/scaledown-extract-1': {
      providers: ['scaledown'],
      reasoning: false,
    },
    'scaledown/scaledown-summarize-1': {
      providers: ['scaledown'],
      reasoning: false,
    },
    'scaledown/toolcall': { providers: ['scaledown'], reasoning: false },
    'spacexai/grok-4.20-multi-agent': {
      providers: ['xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
    },
    'spacexai/grok-4.20-multi-agent-batch': {
      providers: ['xai'],
      variant: 'batch',
      reasoning: true,
    },
    'spacexai/grok-4.20-multi-agent-beta': {
      providers: ['xai'],
      reasoning: true,
    },
    'spacexai/grok-4.20-non-reasoning': {
      providers: ['vertex', 'xai'],
      reasoning: false,
      tiers: { xai: 'priority' },
      vertexXai: true,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.20-non-reasoning-batch': {
      providers: ['xai'],
      variant: 'batch',
      reasoning: false,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.20-non-reasoning-beta': {
      providers: ['xai'],
      reasoning: false,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.20-reasoning': {
      providers: ['vertex', 'xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
      vertexXai: true,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.20-reasoning-batch': {
      providers: ['xai'],
      variant: 'batch',
      reasoning: true,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.20-reasoning-beta': {
      providers: ['xai'],
      reasoning: true,
      overrides: { xai: { reasoningEffort: false } },
    },
    'spacexai/grok-4.3': {
      providers: ['vertex', 'xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
      vertexXai: true,
    },
    'spacexai/grok-4.3-batch': {
      providers: ['xai'],
      variant: 'batch',
      reasoning: true,
    },
    'spacexai/grok-4.5': {
      providers: ['xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
    },
    'spacexai/grok-4.6': {
      providers: ['bedrock', 'xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
    },
    'spacexai/grok-4.7': {
      providers: ['bedrock', 'vertex', 'xai'],
      reasoning: true,
      tiers: { xai: 'priority' },
      vertexXai: true,
    },
    'stealth/glyph-cluster': { providers: ['stealth'], reasoning: true },
    'stepfun/step-3.7-flash': { providers: ['stepfun'], reasoning: true },
    'stepfun/step-5': { providers: ['stepfun'], reasoning: true },
    'stepfun/step-5-preview': {
      providers: ['stepfun', 'tencent'],
      reasoning: true,
    },
    'subquadratic/subq-savant-1.4': {
      providers: ['subquadratic'],
      reasoning: true,
    },
    'subquadratic/subq-savant-1.5': {
      providers: ['subquadratic'],
      reasoning: true,
    },
    'tencent/hy-mt2-lite': { providers: ['tencent'], reasoning: false },
    'tencent/hy-mt2-plus': { providers: ['tencent'], reasoning: false },
    'tencent/hy-mt2-pro': { providers: ['tencent'], reasoning: false },
    'tencent/hy3': { providers: ['novita', 'tencent'], reasoning: true },
    'tencent/hy4': { providers: ['tencent'], reasoning: true },
    'tencent/hy4-flash': {
      providers: ['fireworks', 'tencent'],
      reasoning: true,
    },
    'tencent/hy4-preview': { providers: ['tencent'], reasoning: true },
    'tencent/hy4.1-flash': { providers: ['tencent'], reasoning: true },
    'thinkingmachines/inkling-2-mini': {
      providers: ['boundless', 'deepinfra', 'fireworks'],
      reasoning: true,
    },
    'thinkingmachines/inkling-2-small': {
      providers: ['deepinfra', 'fireworks', 'modal', 'nebius', 'togetherai'],
      reasoning: true,
    },
    'thinkingmachines/inkling-small': {
      providers: ['deepinfra', 'thinkingmachines'],
      reasoning: true,
    },
    'upstage/solar-mini-4.5': { providers: ['upstage'], reasoning: true },
    'upstage/solar-pro-4': { providers: ['upstage'], reasoning: true },
    'vercel/auto': { providers: [], router: true },
    'xiaomi/mimo-v2.6-flash': {
      providers: ['boundless', 'deepinfra', 'novita', 'tencent', 'xiaomi'],
      reasoning: true,
    },
    'xiaomi/mimo-v2.6-pro': {
      providers: ['deepinfra', 'novita', 'tencent', 'xiaomi'],
      reasoning: true,
    },
    'xiaomi/mimo-v2.6-pro-ultraspeed': {
      providers: ['xiaomi'],
      reasoning: true,
    },
    'zai/glm-4.5': { providers: ['zai'], reasoning: true },
    'zai/glm-4.5-air': { providers: ['zai'], reasoning: true },
    'zai/glm-4.5v': { providers: ['novita', 'zai'], reasoning: true },
    'zai/glm-4.6': {
      providers: ['deepinfra', 'novita', 'zai'],
      reasoning: true,
    },
    'zai/glm-4.7': {
      providers: ['bedrock', 'deepinfra', 'novita', 'zai'],
      reasoning: true,
    },
    'zai/glm-4.7-flash': { providers: ['bedrock', 'zai'], reasoning: true },
    'zai/glm-4.7-flashx': { providers: ['zai'], reasoning: true },
    'zai/glm-5': { providers: ['bedrock', 'novita', 'zai'], reasoning: true },
    'zai/glm-5-turbo': { providers: ['zai'], reasoning: true },
    'zai/glm-5.1': { providers: ['novita', 'zai'], reasoning: true },
    'zai/glm-5.2': {
      providers: [
        'alibaba',
        'baseten',
        'deepinfra',
        'digitalocean',
        'friendli',
        'nebius',
        'novita',
        'parasail',
        'runware',
        'streamlake',
        'tencent',
        'togetherai',
        'wafer',
        'zai',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'zai/glm-5.2-fast': {
      providers: ['alibaba', 'baseten'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'zai/glm-5.3': {
      providers: [
        'alibaba',
        'baseten',
        'bedrock',
        'crusoe',
        'deepinfra',
        'digitalocean',
        'fireworks',
        'friendli',
        'inference-net',
        'mistral',
        'modal',
        'morph',
        'novita',
        'parasail',
        'piris',
        'relace',
        'runinfra',
        'runware',
        'sail-research',
        'scx-ai',
        'streamlake',
        'subconscious',
        'telnyx',
        'tencent',
        'togetherai',
        'wafer',
        'zai',
      ],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'zai/glm-5.3-fast': {
      providers: ['alibaba', 'baseten'],
      reasoning: true,
      autoCache: 'alibaba',
    },
    'zai/glm-5.3-flash': {
      providers: [
        'baseten',
        'boundless',
        'deepinfra',
        'digitalocean',
        'fireworks',
        'friendli',
        'inference-net',
        'mistral',
        'modal',
        'morph',
        'nebius',
        'novita',
        'parasail',
        'pareto',
        'particle',
        'piris',
        'relace',
        'runinfra',
        'runware',
        'sail-research',
        'streamlake',
        'telnyx',
        'tencent',
        'togetherai',
        'wafer',
        'zai',
      ],
      reasoning: true,
    },
    'zai/glm-5.3-flashx': { providers: ['zai'], reasoning: true },
    'zai/glm-5.3-flashx-legal': { providers: ['zai'], reasoning: true },
    'zai/glm-5.4': {
      providers: [
        'baseten',
        'bedrock',
        'friendli',
        'mistral',
        'modal',
        'scx-ai',
        'zai',
      ],
      reasoning: true,
    },
    'zai/glm-5v-turbo': { providers: ['zai'], reasoning: true },
  },
  embedding: {
    'alibaba/qwen3-embedding-0.6b': { providers: ['deepinfra'] },
    'alibaba/qwen3-embedding-4b': { providers: ['deepinfra'] },
    'alibaba/qwen3-embedding-8b': { providers: ['deepinfra', 'nebius'] },
    'amazon/titan-embed-text-v2': { providers: ['bedrock'] },
    'cohere/embed-v4.0': { providers: ['bedrock', 'cohere'] },
    'cohere/embed-v5.0-fast': { providers: ['cohere'] },
    'cohere/embed-v5.0-pro': { providers: ['cohere'] },
    'google/gemini-embedding-001': {
      providers: ['google', 'vertex'],
      overrides: {
        google: { content: false },
        vertex: { content: false },
        googleVertex: { content: false },
      },
    },
    'google/gemini-embedding-2': { providers: ['google', 'vertex'] },
    'google/text-embedding-005': { providers: ['vertex'] },
    'google/text-multilingual-embedding-002': { providers: ['vertex'] },
    'mistral/codestral-embed': { providers: ['mistral'] },
    'mistral/mistral-embed': {
      providers: ['mistral'],
      overrides: { mistral: { outputDimension: false, outputDtype: false } },
    },
    'openai/text-embedding-3-large': { providers: ['azure', 'openai'] },
    'openai/text-embedding-3-small': { providers: ['azure', 'openai'] },
    'openai/text-embedding-ada-002': {
      providers: ['azure', 'openai'],
      overrides: { openai: { dimensions: false } },
    },
    'perplexity/pplx-embed-v1-0.6b': { providers: ['perplexity'] },
    'perplexity/pplx-embed-v1-4b': { providers: ['perplexity'] },
    'voyage/voyage-3-large': { providers: ['voyage'] },
    'voyage/voyage-3.5': { providers: ['voyage'] },
    'voyage/voyage-3.5-lite': { providers: ['voyage'] },
    'voyage/voyage-4': { providers: ['voyage'] },
    'voyage/voyage-4-large': { providers: ['voyage'] },
    'voyage/voyage-4-lite': { providers: ['voyage'] },
    'voyage/voyage-code-2': { providers: ['voyage'] },
    'voyage/voyage-code-3': { providers: ['voyage'] },
    'voyage/voyage-finance-2': { providers: ['voyage'] },
    'voyage/voyage-law-2': { providers: ['voyage'] },
  },
  decision: {
    'baseten/bison-1': { providers: ['baseten'] },
    'baseten/elephant-1': { providers: ['baseten'] },
    'baseten/groundhog-1': { providers: ['baseten'] },
    'baseten/joey-1': { providers: ['baseten'] },
    'baseten/mammoth-1': { providers: ['baseten'] },
    'convaiinnovations/laya': { providers: ['boundless'] },
    'google/gemini-decision-1': { providers: ['google'] },
    'google/gemini-decision-2': { providers: ['google', 'vertex'] },
    'heygen/heygen-decision-1': { providers: ['heygen'] },
    'heygen/heygen-decision-1-turbo': { providers: ['heygen'] },
    'langchain/raven-1': { providers: ['langchain'] },
    'liquid/d1.2': { providers: ['liquid'] },
    'liquid/d1.2-ultra': { providers: ['liquid'] },
    'liquid/d1.3-ultra': { providers: ['liquid'] },
    'microsoft/decision-1.1': { providers: ['azure'], azureTypesafe: true },
    'microsoft/microsoft-decision-1': {
      providers: ['azure'],
      azureTypesafe: true,
    },
    'modaic/mo': { providers: ['modaic'] },
    'nace-ai/drex-max-v2': { providers: ['nace-ai'] },
    'openai/gpt-6-luna-decisions': { providers: ['openai'] },
    'parallel/parallel-decisions-fast': { providers: ['parallel'] },
    'perplexity/pplx-decider-flash-v1.2': { providers: ['perplexity'] },
    'perplexity/pplx-decider-flash-v1.3': { providers: ['perplexity'] },
    'perplexity/pplx-decider-v1.2': { providers: ['perplexity'] },
    'perplexity/pplx-decider-v1.3': { providers: ['perplexity'] },
    'scaledown/scaledown-classify-1': { providers: ['scaledown'] },
    'subquadratic/subq-snap-1.3': { providers: ['subquadratic'] },
    'typesafe-ai/jev': { providers: ['typesafe-ai'] },
    'typesafe-ai/jev-1.13.0': { providers: ['digitalocean', 'typesafe-ai'] },
    'typesafe-ai/jev-1.14.0': { providers: ['typesafe-ai'] },
    'typesafe-ai/jev-1.16.0': { providers: ['typesafe-ai'] },
  },
  extraction: {
    'scaledown/extract-1': { providers: ['scaledown'] },
  },
  image: {
    'bfl/flux-2-flex': { providers: ['bfl'] },
    'bfl/flux-2-klein-4b': { providers: ['bfl'] },
    'bfl/flux-2-klein-9b': { providers: ['bfl'] },
    'bfl/flux-2-max': { providers: ['bfl'] },
    'bfl/flux-2-pro': { providers: ['bfl'] },
    'bfl/flux-3-image': { providers: ['bfl'] },
    'bfl/flux-3-image-klein': { providers: ['bfl'] },
    'bfl/flux-3.1-image': { providers: ['bfl'] },
    'bfl/flux-kontext-max': { providers: ['bfl'] },
    'bfl/flux-kontext-pro': { providers: ['bfl', 'prodia'] },
    'bfl/flux-pro-1.0-fill': { providers: ['bfl'] },
    'bfl/flux-pro-1.1': { providers: ['bfl'] },
    'bfl/flux-pro-1.1-ultra': { providers: ['bfl'] },
    'bytedance/seedream-4.0': { providers: ['bytedance'] },
    'bytedance/seedream-4.5': { providers: ['bytedance'] },
    'bytedance/seedream-5.0-lite': { providers: ['bytedance'] },
    'bytedance/seedream-5.0-pro': { providers: ['bytedance'] },
    'bytedance/seedream-5.5': { providers: ['bytedance'] },
    'klingai/kling-image-4.0': { providers: ['klingai'] },
    'meta/muse-image-1.0': { providers: ['meta'] },
    'meta/muse-image-2.0': { providers: ['meta'] },
    'microsoft/mai-image-2.6': {
      providers: ['azure'],
      azureMai: true,
      overrides: { azure: { background: false } },
    },
    'microsoft/mai-image-2.6-flash': {
      providers: ['azure'],
      azureMai: true,
      overrides: { azure: { background: false } },
    },
    'microsoft/mai-image-2.7': {
      providers: ['azure'],
      azureMai: true,
      overrides: {
        azure: {
          background: {
            condition:
              'Also copied from providerOptions.openai.background when azure.background is unset.',
          },
        },
        openai: {
          background: {
            condition:
              'Copied to azure.background on MAI Image 2.7 when azure.background is unset.',
          },
        },
      },
    },
    'microsoft/mai-image-2.7-flash': {
      providers: ['azure'],
      azureMai: true,
      overrides: {
        azure: {
          background: {
            condition:
              'Also copied from providerOptions.openai.background when azure.background is unset.',
          },
        },
        openai: {
          background: {
            condition:
              'Copied to azure.background on MAI Image 2.7 when azure.background is unset.',
          },
        },
      },
    },
    'minimax/minimax-h3-image': { providers: ['minimax'] },
    'minimax/minimax-h3-image-highspeed': { providers: ['minimax'] },
    'openai/gpt-image-2': { providers: ['openai'] },
    'openai/gpt-image-2.5-flare': { providers: ['openai'] },
    'openai/gpt-image-2.5-sunburst': { providers: ['openai'] },
    'openai/gpt-image-2.6-flare': { providers: ['openai'] },
    'openai/gpt-image-2.6-sunburst': { providers: ['openai'] },
    'recraft/recraft-v2': { providers: ['recraft'] },
    'recraft/recraft-v3': { providers: ['recraft'] },
    'recraft/recraft-v4': { providers: ['recraft'] },
    'recraft/recraft-v4-pro': { providers: ['recraft'] },
    'recraft/recraft-v4.1': { providers: ['recraft'] },
    'recraft/recraft-v4.1-flash': { providers: ['recraft'] },
    'recraft/recraft-v4.1-flash-v2': { providers: ['recraft'] },
    'recraft/recraft-v4.1-pro': { providers: ['recraft'] },
    'recraft/recraft-v4.1-utility': { providers: ['recraft'] },
    'recraft/recraft-v4.1-utility-pro': { providers: ['recraft'] },
    'spacexai/grok-imagine-image': {
      providers: ['xai'],
      overrides: {
        xai: {
          quality: {
            condition: 'Accepts low, medium, and high; auto is rejected.',
          },
        },
      },
    },
    'spacexai/grok-imagine-image-2.0': {
      providers: ['xai'],
      overrides: {
        xai: {
          quality: {
            condition: 'Accepts low, medium, and auto; high is rejected.',
          },
        },
      },
    },
    'topaz/wonder-3.5': { providers: ['topaz'] },
  },
  video: {
    'alibaba/happywan': {
      providers: ['alibaba'],
      overrides: { alibaba: { shotType: false } },
    },
    'alibaba/happywan-prime': {
      providers: ['alibaba'],
      overrides: { alibaba: { shotType: false } },
    },
    'alibaba/wan-v2.5-t2v-preview': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.6-i2v': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.6-i2v-flash': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.6-r2v': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.6-r2v-flash': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.6-t2v': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          media: false,
          ratio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.7-r2v': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          shotType: false,
          audio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v2.7-t2v': {
      providers: ['alibaba'],
      overrides: {
        alibaba: {
          shotType: false,
          audio: false,
          referenceTaskType: false,
          returnLastFrame: false,
          outputFormat: false,
        },
      },
    },
    'alibaba/wan-v3.0-video': {
      providers: ['alibaba'],
      overrides: { alibaba: { shotType: false } },
    },
    'alibaba/wan-v3.0-video-prime': {
      providers: ['alibaba'],
      overrides: { alibaba: { shotType: false } },
    },
    'bfl/flux-3-video': { providers: ['bfl'] },
    'bfl/flux-3.1-video': { providers: ['bfl'] },
    'bytedance/seedance-2.0': { providers: ['bytedance', 'tencent'] },
    'bytedance/seedance-2.0-fast': { providers: ['bytedance'] },
    'bytedance/seedance-2.0-mini': { providers: ['bytedance'] },
    'bytedance/seedance-2.5': { providers: ['bytedance', 'tencent'] },
    'bytedance/seedance-2.5-flash': { providers: ['bytedance'] },
    'bytedance/seedance-2.6': { providers: ['bytedance'] },
    'bytedance/seedance-2.6-flash': { providers: ['bytedance'] },
    'bytedance/seedance-v1.0-pro': { providers: ['bytedance'] },
    'bytedance/seedance-v1.0-pro-fast': { providers: ['bytedance'] },
    'google/veo-3.1-fast-generate-001': { providers: ['vertex'] },
    'google/veo-3.1-generate-001': { providers: ['vertex'] },
    'google/veo-3.1-lite-generate-001': { providers: ['vertex'] },
    'heygen/heygen-video-1': { providers: ['heygen'] },
    'klingai/kling-4.0': { providers: ['klingai'] },
    'klingai/kling-4.0-flash': { providers: ['klingai'] },
    'klingai/kling-4.5-preview': { providers: ['klingai'] },
    'klingai/kling-v2.5-turbo-i2v': { providers: ['klingai'] },
    'klingai/kling-v2.5-turbo-t2v': { providers: ['klingai'] },
    'klingai/kling-v2.6-i2v': { providers: ['klingai'] },
    'klingai/kling-v2.6-motion-control': { providers: ['klingai'] },
    'klingai/kling-v2.6-t2v': { providers: ['klingai'] },
    'klingai/kling-v3.0-i2v': { providers: ['klingai'] },
    'klingai/kling-v3.0-motion-control': { providers: ['klingai'] },
    'klingai/kling-v3.0-t2v': { providers: ['klingai'] },
    'meta/muse-video-2.0': { providers: ['meta'] },
    'minimax/minimax-h3': { providers: ['minimax'] },
    'minimax/minimax-h3-max': {
      providers: ['minimax'],
      overrides: { minimax: { referenceAudioUrls: false } },
    },
    'spacexai/grok-imagine-video': { providers: ['xai'] },
    'spacexai/grok-imagine-video-1.5': { providers: ['xai'] },
    'spacexai/grok-imagine-video-1.5-lite': { providers: ['xai'] },
    'topaz/proteus': {
      providers: ['topaz'],
      overrides: {
        topaz: {
          sharpness: false,
          videoBitDepth: false,
          videoCodec: false,
          videoProfile: false,
          watermark: false,
        },
      },
    },
    'topaz/starlight-precise-2.6': {
      providers: ['topaz'],
      overrides: {
        topaz: {
          videoType: false,
          auto: false,
          fieldOrder: false,
          focusFixLevel: false,
          compression: false,
          details: false,
          prenoise: false,
          noise: false,
          halo: false,
          preblur: false,
          blur: false,
          grain: false,
          grainSigma: false,
          grainSize: false,
          grainType: false,
          recoverOriginalDetailValue: false,
        },
      },
    },
  },
  realtime: {
    'elevenlabs/eleven-realtime-v1-max': { providers: ['elevenlabs'] },
    'elevenlabs/eleven-realtime-v1-mini': { providers: ['elevenlabs'] },
    'google/gemini-3.8-live': { providers: ['google'] },
    'google/gemini-3.8-live-extended-thinking': {
      providers: ['google'],
      reasoning: true,
    },
    'google/gemini-live-1': { providers: ['google'] },
    'google/gemini-live-duplex-1': { providers: ['google'] },
    'meta/muse-realtime-voice-1.0': { providers: ['meta'] },
    'openai/gpt-live-1': { providers: ['openai'], openaiLive: true },
    'openai/gpt-live-1.1': { providers: ['openai'], openaiLive: true },
    'openai/gpt-live-1.2': { providers: ['openai'], openaiLive: true },
    'openai/gpt-realtime-1.5': { providers: ['openai'] },
    'openai/gpt-realtime-2': { providers: ['openai'] },
    'openai/gpt-realtime-2.1': { providers: ['openai'] },
    'openai/gpt-realtime-mini': { providers: ['openai'] },
    'spacexai/grok-voice-3.0': { providers: ['xai'] },
  },
  reranking: {
    'cohere/rerank-v3.5': {
      providers: ['bedrock'],
      overrides: { cohere: { relevantSpans: false } },
    },
    'cohere/rerank-v4-fast': {
      providers: ['cohere'],
      overrides: { cohere: { relevantSpans: false } },
    },
    'cohere/rerank-v4-pro': {
      providers: ['cohere'],
      overrides: { cohere: { relevantSpans: false } },
    },
    'cohere/rerank-v5-fast': { providers: ['cohere'] },
    'cohere/rerank-v5-pro': { providers: ['cohere'] },
    'voyage/rerank-2.5': { providers: ['voyage'] },
    'voyage/rerank-2.5-lite': { providers: ['voyage'] },
    'voyage/rerank-3': { providers: ['voyage'] },
    'voyage/rerank-3-lite': { providers: ['voyage'] },
  },
  speech: {
    'assemblyai/tts-1': { providers: ['assemblyai'] },
    'assemblyai/tts-1.1': { providers: ['assemblyai'] },
    'deepgram/aura-2': { providers: ['deepgram'] },
    'deepgram/flux-tts': { providers: ['deepgram'] },
    'elevenlabs/eleven-flash-v2': { providers: ['elevenlabs'] },
    'elevenlabs/eleven-flash-v2.5': { providers: ['elevenlabs'] },
    'elevenlabs/eleven-multilingual-v2': { providers: ['elevenlabs'] },
    'elevenlabs/eleven-v3': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          dialogue: {
            condition:
              'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
          },
        },
      },
    },
    'elevenlabs/eleven-v3-conversational': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          dialogue: {
            condition:
              'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
          },
        },
      },
    },
    'elevenlabs/eleven-v4': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          dialogue: {
            condition:
              'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
          },
        },
      },
    },
    'elevenlabs/eleven-v4-turbo': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          dialogue: {
            condition:
              'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
          },
        },
      },
    },
    'elevenlabs/music-v2': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          languageCode: false,
          voiceSettings: false,
          pronunciationDictionaryLocators: false,
          previousText: false,
          nextText: false,
          previousRequestIds: false,
          nextRequestIds: false,
          applyTextNormalization: false,
          applyLanguageTextNormalization: false,
          streaming: false,
          inputs: false,
          musicLengthMs: true,
          forceInstrumental: true,
          compositionPlan: {
            condition:
              'Music only; cannot be combined with musicLengthMs or forceInstrumental.',
          },
        },
      },
    },
    'elevenlabs/music-v2.5': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          languageCode: false,
          voiceSettings: false,
          pronunciationDictionaryLocators: false,
          previousText: false,
          nextText: false,
          previousRequestIds: false,
          nextRequestIds: false,
          applyTextNormalization: false,
          applyLanguageTextNormalization: false,
          streaming: false,
          inputs: false,
          musicLengthMs: true,
          forceInstrumental: true,
          compositionPlan: {
            condition:
              'Music only; cannot be combined with musicLengthMs or forceInstrumental.',
          },
        },
      },
    },
    'elevenlabs/sound-effects-v2': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          withTimestamps: false,
          languageCode: false,
          voiceSettings: false,
          pronunciationDictionaryLocators: false,
          seed: false,
          previousText: false,
          nextText: false,
          previousRequestIds: false,
          nextRequestIds: false,
          applyTextNormalization: false,
          applyLanguageTextNormalization: false,
          streaming: false,
          inputs: false,
          durationSeconds: true,
          promptInfluence: true,
          loop: true,
        },
      },
    },
    'fish-audio/drama-3': { providers: ['fish-audio'] },
    'fish-audio/s1': {
      providers: ['fish-audio'],
      overrides: { fishAudio: { normalizeLoudness: false } },
    },
    'fish-audio/s2-pro': { providers: ['fish-audio'] },
    'fish-audio/s2.1-pro': { providers: ['fish-audio'] },
    'fish-audio/s3-pro': { providers: ['fish-audio'] },
    'fish-audio/s3-pro-free': {
      providers: ['fish-audio'],
      variant: 'free',
      overrides: { fishAudio: { normalizeLoudness: 'unknown' } },
    },
    'google/gemini-3.8-flash-lite-tts': { providers: ['google', 'vertex'] },
    'google/gemini-3.8-flash-tts': { providers: ['google', 'vertex'] },
    'inworld/inworld-tts-2': { providers: ['inworld'] },
    'inworld/inworld-tts-2-flash': {
      providers: ['inworld'],
      overrides: {
        inworld: {
          deliveryMode: false,
          temperature: true,
          synthesisContext: {
            condition:
              'Flash supports only previousRequests. Use inworld-tts-2 for reasoning and reasoningContext.',
          },
          enableCustomPronunciation: false,
          pronunciationDictionarySettings: false,
        },
      },
    },
    'microsoft/mai-voice-2': { providers: ['azure'], azureMai: true },
    'microsoft/mai-voice-2-flash': { providers: ['azure'], azureMai: true },
    'microsoft/mai-voice-2.1': { providers: ['azure'], azureMai: true },
    'microsoft/mai-voice-2.1-flash': { providers: ['azure'], azureMai: true },
    'mistral/voxtral-mini-tts-3': { providers: ['mistral'] },
    'mistral/voxtral-mini-tts-3.1': { providers: ['mistral'] },
    'openai/tts-1': {
      providers: ['openai'],
      overrides: { openai: { instructions: false } },
    },
    'openai/tts-1-hd': {
      providers: ['openai'],
      overrides: { openai: { instructions: false } },
    },
    'spacexai/grok-tts': { providers: ['xai'] },
  },
  transcription: {
    'assemblyai/stt-3.7': { providers: ['assemblyai'] },
    'assemblyai/stt-3.7-realtime': { providers: ['assemblyai'] },
    'assemblyai/stt-3.7-realtime-agent': { providers: ['assemblyai'] },
    'assemblyai/universal-2': {
      providers: ['assemblyai'],
      overrides: {
        assemblyai: { boostParam: true, wordBoost: true, prompt: false },
      },
    },
    'assemblyai/universal-3.6-pro-realtime': { providers: ['assemblyai'] },
    'deepgram/flux-general-en': { providers: ['deepgram'] },
    'deepgram/flux-general-multi': { providers: ['deepgram'] },
    'deepgram/nova-3': { providers: ['deepgram'] },
    'deepgram/nova-3-medical': { providers: ['deepgram'] },
    'elevenlabs/scribe-v2': { providers: ['elevenlabs'] },
    'elevenlabs/scribe-v2-realtime': {
      providers: ['elevenlabs'],
      overrides: {
        elevenlabs: {
          tagAudioEvents: false,
          numSpeakers: false,
          timestampsGranularity: false,
          diarize: false,
          fileFormat: false,
          sourceUrl: false,
          streaming: {
            condition:
              'streaming.keyterms is rejected on Gateway system credentials; streaming.enableLogging is forced to false under zeroDataRetention.',
          },
        },
      },
    },
    'fish-audio/transcribe-1': { providers: ['fish-audio'] },
    'fish-audio/transcribe-2-pro': { providers: ['fish-audio'] },
    'google/gemini-3.5-transcribe': { providers: ['google'] },
    'google/gemini-3.5-transcribe-live': { providers: ['google'] },
    'google/gemini-transcribe-1': { providers: ['google'] },
    'google/gemini-transcribe-live-1': { providers: ['google'] },
    'inworld/inworld-stt-1': { providers: ['inworld'] },
    'inworld/inworld-stt-1.5': { providers: ['inworld'] },
    'microsoft/mai-transcribe-2': { providers: ['azure'], azureMai: true },
    'microsoft/mai-transcribe-2-streaming': {
      providers: ['azure'],
      azureMai: true,
      overrides: {
        azure: {
          language: true,
          timestamps: false,
          transcribeStyle: false,
          locales: false,
          diarization: false,
          phraseList: false,
        },
      },
    },
    'microsoft/mai-transcribe-2.5': { providers: ['azure'], azureMai: true },
    'mistral/voxtral-mini-transcribe-3': { providers: ['mistral'] },
    'mistral/voxtral-mini-transcribe-3.1': { providers: ['mistral'] },
    'mistral/voxtral-mini-transcribe-realtime-3.1': { providers: ['mistral'] },
    'mistral/voxtral-small-transcribe-3': { providers: ['mistral'] },
    'mistral/voxtral-small-transcribe-3.1': { providers: ['mistral'] },
    'openai/gpt-4o-mini-transcribe': { providers: ['openai'] },
    'openai/gpt-4o-transcribe': { providers: ['openai'] },
    'openai/gpt-live-transcribe': {
      providers: ['openai'],
      overrides: { openai: { timestampGranularities: false } },
    },
    'openai/gpt-realtime-whisper': {
      providers: ['openai'],
      overrides: { openai: { timestampGranularities: false } },
    },
    'openai/gpt-transcribe': { providers: ['openai'] },
    'openai/whisper-1': {
      providers: ['openai'],
      overrides: {
        openai: {
          streaming: false,
          chunkingStrategy: false,
          languages: false,
          keywords: false,
        },
      },
    },
    'spacexai/grok-stt': { providers: ['xai'] },
  },
} as const satisfies Record<
  GatewayModelType,
  Readonly<Record<string, GatewayModelRowSpec>>
>;
// END GENERATED GATEWAY MODEL DEFINITIONS

/** Known model IDs, derived from the catalog declarations. */
export type GatewayModelIds = {
  [Type in keyof typeof gatewayModelDefinitions]: keyof (typeof gatewayModelDefinitions)[Type];
};

/** Union of every known AI Gateway model ID across all modalities. */
export type GatewayCatalogModelId = GatewayModelIds[GatewayModelType];

/**
 * Complete AI Gateway model catalog mapping every known model ID to its
 * modality, serving providers, and valid `providerOptions` across `gateway`
 * and every serving or reconciled upstream provider namespace.
 */
export const gatewayModelCatalog: Readonly<
  Record<GatewayCatalogModelId, GatewayModelCatalogEntry>
> = Object.fromEntries(
  (
    Object.entries(gatewayModelDefinitions) as Array<
      [GatewayModelType, Readonly<Record<string, GatewayModelRowSpec>>]
    >
  ).flatMap(([type, models]) =>
    Object.entries(models).map(([modelId, spec]) => [
      modelId,
      buildGatewayModelEntry(modelId, type, spec),
    ]),
  ),
) as Readonly<Record<GatewayCatalogModelId, GatewayModelCatalogEntry>>;

/**
 * Returns the Gateway catalog entry for a known model ID, or `undefined` for
 * unlisted model IDs.
 */
export function getGatewayModelEntry(
  modelId: string,
): GatewayModelCatalogEntry | undefined {
  return Object.prototype.hasOwnProperty.call(gatewayModelCatalog, modelId)
    ? gatewayModelCatalog[modelId as GatewayCatalogModelId]
    : undefined;
}

function projectPublicCapabilities(
  row: GatewayModelRowSpec,
): GatewayPublicModelCapabilities {
  return {
    providers: [...row.providers],
    ...(row.variant !== undefined ? { variant: row.variant } : {}),
    ...(row.reasoning !== undefined ? { reasoning: row.reasoning } : {}),
    ...(row.fast !== undefined ? { fast: row.fast } : {}),
    ...(row.tiers !== undefined ? { tiers: { ...row.tiers } } : {}),
  };
}

function cloneProviderOptions(
  providerOptions: GatewayModelProviderOptions,
): GatewayModelProviderOptions {
  const cloned: Record<string, GatewayNamespaceProviderOptions> = {};
  for (const [namespace, options] of Object.entries(providerOptions)) {
    const clonedNamespace: Record<
      string,
      GatewayNamespaceProviderOptions[string]
    > = {};
    for (const [key, capability] of Object.entries(options)) {
      clonedNamespace[key] =
        typeof capability === 'object' && capability !== null
          ? { ...capability }
          : capability;
    }
    cloned[namespace] = clonedNamespace;
  }
  return cloned;
}

/**
 * Returns the declared capabilities and resolved options for a Gateway model.
 * Router models such as `vercel/auto` choose the model per request, so they
 * list no providers and no per-model options; `gateway` options still apply.
 */
export function gatewayModelCapabilities(
  modelId: GatewayCatalogModelId | (string & {}),
) {
  const entry = getGatewayModelEntry(modelId);
  if (entry == null) return;

  const { type: operation } = entry;
  const models: Readonly<Record<string, GatewayModelRowSpec>> =
    gatewayModelDefinitions[operation];
  const capabilities = projectPublicCapabilities(models[modelId]);
  const providerOptions = cloneProviderOptions(entry.providerOptions);

  const endpoints: Partial<
    Record<
      GatewayModelType,
      {
        operation: GatewayModelType;
        capabilities: GatewayPublicModelCapabilities;
        providerOptions: GatewayModelCatalogEntry['providerOptions'];
      }
    >
  > = { [operation]: { operation, capabilities, providerOptions } };

  return { provider: 'gateway' as const, modelId, endpoints };
}
