import type {
  OpenAICompatibleLanguageModelChatOptions,
  OpenAICompatibleLanguageModelCompletionOptions,
} from '@ai-sdk/openai-compatible';
import type {
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { GmicloudLanguageModelChatOptions } from './gmicloud-chat-language-model-options';
const compatiblelanguageProviderOptions = {
  user: {
    description:
      'A unique identifier representing your end-user, which can help providers to\nmonitor and detect abuse.',
  },
  reasoningEffort: {
    description:
      'Reasoning effort for reasoning models. Defaults to `medium`.\n\nSet to `null` to send `"reasoning_effort": null`, for providers that treat\nan explicit `null` differently from an omitted field.',
  },
  textVerbosity: {
    description:
      'Controls the verbosity of the generated text. Defaults to `medium`.',
  },
  strictJsonSchema: {
    description:
      'Whether to use strict JSON schema validation.\nWhen true, the model uses constrained decoding to guarantee schema compliance.\nOnly used when the provider supports structured outputs and a schema is provided.',
  },
  echo: { description: 'Echo back the prompt in addition to the completion.' },
  logitBias: {
    description:
      'Modify the likelihood of specified tokens appearing in the completion.\n\nAccepts a JSON object that maps tokens (specified by their token ID in\nthe GPT tokenizer) to an associated bias value from -100 to 100.',
  },
  suffix: {
    description: 'The suffix that comes after a completion of inserted text.',
  },
} satisfies Record<
  | keyof OpenAICompatibleLanguageModelChatOptions
  | keyof OpenAICompatibleLanguageModelCompletionOptions,
  ProviderOptionDefinition
>;

/** Known options accepted under providerOptions; open-ended extension keys remain undeclared. */
export const gmicloudProviderOptions = {
  language: {
    ...compatiblelanguageProviderOptions,
  } satisfies Record<
    keyof GmicloudLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

type FunctionTools = 'unknown' | false | readonly 'streaming'[];

/**
 * One row of the language model matrix. Every capability that differs between
 * models is one flat cell, and every listed model fills in every cell. Nothing
 * is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 */
export type GmicloudLanguageModelRow = {
  image: ModelCapability;
  objectGeneration: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: FunctionTools;
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 *
 * Image input and function tools: `supports_image_input` and
 * `supports_tool_calling` in GMI Cloud's public model catalog
 * (https://ie-api.gmicloud.ai/v1/artifact/get_public_artifacts, 2026-12-23).
 * Cells the catalog does not document stay `'unknown'`.
 */
const languageModelDefinitions = {
  'deepseek-ai/DeepSeek-V4-Flash-0731': {
    image: false,
    objectGeneration: 'unknown',
    functionTools: ['streaming'],
  },
  'Qwen/Qwen3.8-Max': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'moonshotai/kimi-k3': {
    image: true,
    objectGeneration: 'unknown',
    functionTools: ['streaming'],
  },
  'zai-org/GLM-5.2-FP8': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'MiniMaxAI/MiniMax-M3': {
    image: true,
    objectGeneration: 'unknown',
    functionTools: ['streaming'],
  },
} satisfies Record<string, GmicloudLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: GmicloudLanguageModelRow) {
  const entry = {
    capabilities: {
      language: {
        inputs: { image: row.image, audio: 'unknown' },
        objectGeneration: row.objectGeneration,
        tools: {
          usage:
            row.functionTools === 'unknown'
              ? 'unknown'
              : row.functionTools !== false,
          streaming:
            row.functionTools === 'unknown'
              ? 'unknown'
              : row.functionTools !== false &&
                row.functionTools.includes('streaming'),
        },
        reasoning: { support: 'unknown' },
        sampling: {
          temperature: 'unknown',
          topP: 'unknown',
          logprobs: 'unknown',
        },
      },
    },
    providerOptions: {
      language: Object.fromEntries(
        Object.keys(gmicloudProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<GmicloudLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: GmicloudLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
};

export function getGmicloudLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}
export const gmicloudModelCatalog = listedLanguageModelEntries;

/** Known model IDs, derived from the declarations used to build the catalog. */
export type GmicloudModelIds = {
  language: keyof typeof languageModelDefinitions;
};
