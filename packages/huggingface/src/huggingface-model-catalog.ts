import type {
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { HuggingFaceLanguageModelResponsesOptions } from './responses/huggingface-responses-language-model-options';
/** Known options accepted under providerOptions; open-ended extension keys remain undeclared. */
export const huggingFaceProviderOptions = {
  language: {
    metadata: { description: 'metadata' },
    instructions: { description: 'instructions' },
    strictJsonSchema: { description: 'strictJsonSchema' },
    reasoningEffort: { description: 'reasoningEffort' },
  } satisfies Record<
    keyof HuggingFaceLanguageModelResponsesOptions,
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
export type HuggingFaceLanguageModelRow = {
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
 */
const languageModelDefinitions = {
  'meta-llama/Llama-3.1-8B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Llama-3.1-70B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Llama-3.1-405B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-3.3-70B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Meta-Llama-3-8B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Meta-Llama-3-70B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-3.2-3B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-4-Maverick-17B-128E-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-Guard-4-12B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-V3.1': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'deepseek-ai/DeepSeek-V3-0324': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'deepseek-ai/DeepSeek-R1': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'deepseek-ai/DeepSeek-R1-0528': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-1.5B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-14B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Llama-8B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-R1-Distill-Llama-70B': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'deepseek-ai/DeepSeek-Prover-V2-671B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-32B': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'Qwen/Qwen3-14B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-8B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-4B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-Coder-480B-A35B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'Qwen/Qwen3-Coder-480B-A35B-Instruct-FP8': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-30B-A3B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2.5-VL-7B-Instruct': {
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'Qwen/Qwen2.5-7B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2.5-Coder-7B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2.5-Coder-32B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'google/gemma-2-9b-it': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'google/gemma-3-27b-it': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'moonshotai/Kimi-K2-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
} satisfies Record<string, HuggingFaceLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: HuggingFaceLanguageModelRow) {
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
        Object.keys(huggingFaceProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<HuggingFaceLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: HuggingFaceLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
};

export function getHuggingFaceLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}
export const huggingFaceModelCatalog = listedLanguageModelEntries;

/** Known model IDs, derived from the declarations used to build the catalog. */
export type HuggingFaceModelIds = {
  language: keyof typeof languageModelDefinitions;
};
