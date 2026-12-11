import type {
  OpenAICompatibleLanguageModelChatOptions,
  OpenAICompatibleLanguageModelCompletionOptions,
  OpenAICompatibleEmbeddingModelOptions,
} from '@ai-sdk/openai-compatible';
import type {
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { BasetenEmbeddingModelOptions } from './baseten-embedding-options';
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

const compatibleembeddingProviderOptions = {
  dimensions: {
    description:
      'The number of dimensions the resulting output embeddings should have.\nOnly supported in text-embedding-3 and later models.',
  },
  user: {
    description:
      'A unique identifier representing your end-user, which can help providers to\nmonitor and detect abuse.',
  },
} satisfies Record<
  keyof OpenAICompatibleEmbeddingModelOptions,
  ProviderOptionDefinition
>;

/** Known options accepted under providerOptions; open-ended extension keys remain undeclared. */
export const basetenProviderOptions = {
  language: compatiblelanguageProviderOptions,
  embedding: {
    ...compatibleembeddingProviderOptions,
  } satisfies Record<
    keyof BasetenEmbeddingModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

export const basetenRequestDefaults = {
  language: { supportsStructuredOutputs: true },
  embedding: { maxEmbeddingsPerCall: 128, supportsParallelCalls: true },
} as const;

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
export type BasetenLanguageModelRow = {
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
  'deepseek-ai/DeepSeek-R1-0528': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-V3-0324': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-V3.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'moonshotai/Kimi-K2-Instruct-0905': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'moonshotai/Kimi-K2-Thinking': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-235B-A22B-Instruct-2507': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen3-Coder-480B-A35B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'openai/gpt-oss-120b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'zai-org/GLM-4.6': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'zai-org/GLM-4.7': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
} satisfies Record<string, BasetenLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: BasetenLanguageModelRow) {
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
        structuredOutput: { jsonSchema: true },
      },
    },
    providerOptions: {
      language: Object.fromEntries(
        Object.keys(basetenProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
    requestConfig: { language: basetenRequestDefaults.language },
  } as const;
  return entry satisfies ModelEntry<{
    language: typeof basetenRequestDefaults.language;
  }>;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<BasetenLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: BasetenLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
};

export function getBasetenLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}
/** Embedding deployments are selected by URL, so a model ID declares no fixed dimensions. */
export function getBasetenEmbeddingModelEntry(_modelId: string) {
  return {
    capabilities: {},
    providerOptions: {
      embedding: Object.fromEntries(
        Object.keys(basetenProviderOptions.embedding).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
    requestConfig: { embedding: basetenRequestDefaults.embedding },
  } satisfies ModelEntry<{
    embedding: typeof basetenRequestDefaults.embedding;
  }>;
}
// These adapter limits apply to custom IDs as well as catalog models.
export const basetenDecisionModelLimits = {
  supportedQuestionTypes: ['choice', 'score', 'boolean'],
  minChoiceOptions: 1,
  maxChoiceOptions: 255,
  minScoreLevels: 1,
  maxScoreLevels: 10,
  // Each boolean question counts as two options.
  maxOptions: 512,
  maxImages: 16,
} as const;

const decisionModelIds = [
  'decision-models/baseten-bison-latest',
  'decision-models/baseten-groundhog-latest',
  'decision-models/baseten-mammoth-27b-latest',
  'decision-models/baseten-elephant-9b-latest',
  'decision-models/baseten-joey-2b-latest',
] as const;

export function getBasetenDecisionModelEntry(_modelId: string) {
  return {
    capabilities: {
      decision: {
        questionTypes: { boolean: true, choice: true, score: true, box: false },
        inputs: { image: true },
        reasoning: false,
        maxOutputTokens: false,
        ...basetenDecisionModelLimits,
      },
    },
  } satisfies ModelEntry;
}

export const basetenModelCatalog = Object.fromEntries([
  ...Object.entries(listedLanguageModelEntries),
  ...decisionModelIds.map(id => [id, getBasetenDecisionModelEntry(id)]),
]);

/** Known model IDs, derived from the declarations used to build the catalog. */
export type BasetenModelIds = {
  language: keyof typeof languageModelDefinitions;
  decision: (typeof decisionModelIds)[number];
};
