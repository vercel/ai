import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { CohereLanguageModelChatOptions } from './cohere-chat-language-model-options';
import type { CohereEmbeddingModelOptions } from './cohere-embedding-model-options';
import type { CohereRerankingModelOptions } from './reranking/cohere-reranking-model-options';

export const cohereProviderOptions = {
  language: {
    thinking: {
      description: 'Enable or disable reasoning and set its token budget.',
    },
  } satisfies Record<
    keyof CohereLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
  embedding: {
    embeddingType: { description: 'Embedding format returned by the API.' },
    inputType: { description: 'Intended use of the input embeddings.' },
    truncate: {
      description: 'How to truncate inputs exceeding the token limit.',
    },
    outputDimension: { description: 'Output embedding dimensions.' },
  } satisfies Record<
    keyof CohereEmbeddingModelOptions,
    ProviderOptionDefinition
  >,
  reranking: {
    maxTokensPerDoc: { description: 'Token limit for each document.' },
    priority: { description: 'Request processing priority.' },
    relevantSpans: {
      description: 'Return the most relevant spans of each document.',
    },
  } satisfies Record<
    keyof CohereRerankingModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

type LanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  reasoning: NonNullable<ModelCapabilities['language']>['reasoning'] & {
    maxBudget: number;
  };
};

type LanguageRequestConfig = {
  thinkingType: 'enabled';
  reasoningMaxOutputTokens: number;
};

type EmbeddingType = NonNullable<CohereEmbeddingModelOptions['embeddingType']>;

type EmbeddingCapabilities = NonNullable<ModelCapabilities['embedding']> & {
  dimensions: readonly number[];
  embeddingTypes: readonly EmbeddingType[];
  maxEmbeddingsPerCall: number;
  supportsParallelCalls: boolean;
};

type EmbeddingRequestConfig = {
  embeddingType: EmbeddingType;
  inputType: NonNullable<CohereEmbeddingModelOptions['inputType']>;
};

export type CohereLanguageModelEntry = {
  capabilities: { language: LanguageCapabilities };
  providerOptions: {
    language: Record<keyof CohereLanguageModelChatOptions, ModelCapability>;
  };
  requestConfig: { language: LanguageRequestConfig };
};

type CohereEmbeddingModelEntry = {
  // Unknown model IDs do not invent a default dimension.
  capabilities: { embedding?: EmbeddingCapabilities };
  providerOptions: {
    embedding: Record<keyof CohereEmbeddingModelOptions, ModelCapability>;
  };
  requestConfig: { embedding: EmbeddingRequestConfig };
};

type RerankingCapabilities = NonNullable<ModelCapabilities['reranking']> & {
  /** Returns the spans of each document that are most relevant to the query. */
  relevantSpans: ModelCapability;
};

type CohereRerankingModelEntry = {
  capabilities: { reranking: RerankingCapabilities };
  providerOptions: {
    reranking: Record<keyof CohereRerankingModelOptions, ModelCapability>;
  };
};

type CohereModelEntry = ModelEntry<{
  language?: LanguageRequestConfig;
  embedding?: EmbeddingRequestConfig;
}> & {
  capabilities: ModelCapabilities & {
    language?: LanguageCapabilities;
    embedding?: EmbeddingCapabilities;
    reranking?: RerankingCapabilities;
  };
  providerOptions?: {
    [Section in keyof typeof cohereProviderOptions]?: Record<
      keyof (typeof cohereProviderOptions)[Section],
      ModelCapability
    >;
  };
};

/**
 * One row of the language model matrix. Every capability that differs between
 * models is one flat cell, and every listed model fills in every cell. Nothing
 * is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 */
export type CohereLanguageModelRow = {
  image: ModelCapability;
  objectGeneration: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: 'unknown' | false | readonly 'streaming'[];
  /** Reasons, and accepts the `thinking` provider option. */
  reasoning: ModelCapability;
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'command-a-03-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-a-reasoning-08-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: true,
  },
  'command-a-vision-07-2025': {
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r7b-12-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r-plus-04-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r-plus': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r-08-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r-03-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  'command-r': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: 'unknown',
  },
  command: {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: 'unknown',
  },
  'command-nightly': {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: 'unknown',
  },
  'command-light': {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: 'unknown',
  },
  'command-light-nightly': {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: 'unknown',
  },
} satisfies Record<string, CohereLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: CohereLanguageModelRow,
): CohereLanguageModelEntry {
  return {
    capabilities: {
      language: {
        inputs: { image: row.image, audio: false },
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
        reasoning: { support: row.reasoning, maxBudget: 32768 },
        sampling: { temperature: 'unknown', topP: 'unknown', logprobs: false },
      },
    },
    providerOptions: {
      language: { thinking: row.reasoning },
    },
    requestConfig: {
      language: { thinkingType: 'enabled', reasoningMaxOutputTokens: 32768 },
    },
  };
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<CohereLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: CohereLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
  reasoning: 'unknown',
};

// These SDK limits apply to custom model IDs as well as catalog models.
export const cohereEmbeddingModelLimits = {
  maxEmbeddingsPerCall: 96,
  supportsParallelCalls: true,
} as const;

const embeddingRequestConfig: EmbeddingRequestConfig = {
  embeddingType: 'float',
  inputType: 'search_query',
};

/**
 * One row of the embedding model matrix. Nothing is derived from the model
 * ID.
 */
export type CohereEmbeddingModelRow = {
  defaultDimensions: number;
  /** Output dimensions the model accepts. More than one: custom dimensions. */
  dimensions: readonly number[];
  /** Embedding formats the model returns. */
  embeddingTypes: readonly EmbeddingType[];
};

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createEmbeddingModelEntry(row: CohereEmbeddingModelRow) {
  const { defaultDimensions, dimensions, embeddingTypes } = row;
  const customDimensions = dimensions.length > 1;
  return {
    capabilities: {
      embedding: {
        defaultDimensions,
        customDimensions,
        dimensions,
        embeddingTypes,
        ...cohereEmbeddingModelLimits,
      },
    },
    providerOptions: {
      embedding: declareProviderOptions(cohereProviderOptions.embedding, true, {
        outputDimension: customDimensions,
        embeddingType:
          embeddingTypes.length === 1
            ? { condition: "Only embeddingType: 'float' is supported." }
            : true,
      }),
    },
    requestConfig: { embedding: embeddingRequestConfig },
  };
}

/**
 * One row of the reranking model matrix. Nothing is derived from the model
 * ID.
 */
export type CohereRerankingModelRow = {
  /** Returns relevant spans, and accepts the `relevantSpans` provider option. */
  relevantSpans: ModelCapability;
};

/**
 * Maps a matrix row to its entry. Nothing here inspects the model ID.
 *
 * `declared` is `true` for a listed model ID and `false` for every other ID.
 */
function createRerankingModelEntry(
  row: CohereRerankingModelRow,
  declared: boolean,
): CohereRerankingModelEntry {
  const support = declared ? true : 'unknown';
  return {
    capabilities: {
      reranking: {
        documents: {
          text: support,
          object: declared
            ? {
                condition:
                  'Objects are converted to JSON strings with a compatibility warning.',
              }
            : 'unknown',
        },
        topN: support,
        relevantSpans: row.relevantSpans,
      },
    },
    providerOptions: {
      reranking: declareProviderOptions(
        cohereProviderOptions.reranking,
        support,
        { relevantSpans: row.relevantSpans },
      ),
    },
  };
}

/**
 * Embedding model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const embeddingModelDefinitions = {
  'embed-v5.0-pro': {
    defaultDimensions: 2048,
    dimensions: [256, 512, 768, 1024, 1536, 2048],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-v5.0-fast': {
    defaultDimensions: 2048,
    dimensions: [256, 512, 768, 1024, 1536, 2048],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-v4.0': {
    defaultDimensions: 1536,
    dimensions: [256, 512, 1024, 1536],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-english-v3.0': {
    defaultDimensions: 1024,
    dimensions: [1024],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-multilingual-v3.0': {
    defaultDimensions: 1024,
    dimensions: [1024],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-english-light-v3.0': {
    defaultDimensions: 384,
    dimensions: [384],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-multilingual-light-v3.0': {
    defaultDimensions: 384,
    dimensions: [384],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
  },
  'embed-english-v2.0': {
    defaultDimensions: 4096,
    dimensions: [4096],
    embeddingTypes: ['float'],
  },
  'embed-english-light-v2.0': {
    defaultDimensions: 1024,
    dimensions: [1024],
    embeddingTypes: ['float'],
  },
  'embed-multilingual-v2.0': {
    defaultDimensions: 768,
    dimensions: [768],
    embeddingTypes: ['float'],
  },
} satisfies Record<string, CohereEmbeddingModelRow>;

const cohereEmbeddingModelEntries = Object.fromEntries(
  Object.entries<CohereEmbeddingModelRow>(embeddingModelDefinitions).map(
    ([modelId, row]) => [modelId, createEmbeddingModelEntry(row)],
  ),
);

/**
 * Reranking model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const rerankingModelDefinitions = {
  'rerank-v5.0-pro': { relevantSpans: true },
  'rerank-v5.0-fast': { relevantSpans: true },
  'rerank-v4.0-pro': { relevantSpans: false },
  'rerank-v4.0-fast': { relevantSpans: false },
  'rerank-v3.5': { relevantSpans: false },
  'rerank-english-v3.0': { relevantSpans: false },
  'rerank-multilingual-v3.0': { relevantSpans: false },
} satisfies Record<string, CohereRerankingModelRow>;

const cohereRerankingModelEntries = Object.fromEntries(
  Object.entries<CohereRerankingModelRow>(rerankingModelDefinitions).map(
    ([modelId, row]) => [modelId, createRerankingModelEntry(row, true)],
  ),
);

/** Row for every model ID that is not listed in the matrix. */
const unlistedRerankingModelRow: CohereRerankingModelRow = {
  relevantSpans: 'unknown',
};

export const cohereModelCatalog: Readonly<Record<string, CohereModelEntry>> = {
  ...listedLanguageModelEntries,
  ...cohereEmbeddingModelEntries,
  ...cohereRerankingModelEntries,
};

function findModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(cohereModelCatalog, modelId)
    ? cohereModelCatalog[modelId]
    : undefined;
}

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the row for unlisted IDs.
 */
export function getCohereLanguageModelEntry(
  modelId: string,
): CohereLanguageModelEntry {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}

export function getCohereEmbeddingModelEntry(
  modelId: string,
): CohereEmbeddingModelEntry {
  const entry = findModelEntry(modelId);
  return entry?.capabilities.embedding != null &&
    entry.providerOptions?.embedding != null &&
    entry.requestConfig?.embedding != null
    ? {
        capabilities: { embedding: entry.capabilities.embedding },
        providerOptions: { embedding: entry.providerOptions.embedding },
        requestConfig: { embedding: entry.requestConfig.embedding },
      }
    : {
        capabilities: {},
        providerOptions: {
          embedding: declareProviderOptions(
            cohereProviderOptions.embedding,
            'unknown',
            {},
          ),
        },
        requestConfig: { embedding: embeddingRequestConfig },
      };
}

export function getCohereRerankingModelEntry(
  modelId: string,
): CohereRerankingModelEntry {
  const entry = findModelEntry(modelId);
  return entry?.capabilities.reranking != null &&
    entry.providerOptions?.reranking != null
    ? {
        capabilities: { reranking: entry.capabilities.reranking },
        providerOptions: { reranking: entry.providerOptions.reranking },
      }
    : createRerankingModelEntry(unlistedRerankingModelRow, false);
}

function declareProviderOptions<Option extends string>(
  definitions: Readonly<Record<Option, ProviderOptionDefinition>>,
  support: ModelCapability,
  exceptions: Partial<Record<Option, ModelCapability>>,
): Record<Option, ModelCapability> {
  return Object.fromEntries(
    (Object.keys(definitions) as Option[]).map(option => [
      option,
      exceptions[option] ?? support,
    ]),
  ) as Record<Option, ModelCapability>;
}

/** Known model IDs, derived from the declarations used to build the catalog. */
export type CohereModelIds = {
  language: keyof typeof languageModelDefinitions;
  embedding: keyof typeof embeddingModelDefinitions;
  reranking: keyof typeof rerankingModelDefinitions;
};
