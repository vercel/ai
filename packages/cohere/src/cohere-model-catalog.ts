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
import type { CohereTranscriptionModelOptions } from './transcription/cohere-transcription-model-options';

export const cohereProviderOptions = {
  language: {
    thinking: {
      description: 'Enable or disable reasoning and set its token budget.',
    },
    safetyMode: {
      description: 'Safety instruction that is inserted into the prompt.',
    },
    citationOptions: {
      description: 'How citations are generated for documents.',
    },
    strictTools: {
      description: 'Force tool calls to follow the tool definitions strictly.',
    },
    logprobs: {
      description: 'Return the log probabilities of the generated tokens.',
    },
    priority: { description: 'Request processing priority.' },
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
    content: {
      description: 'Per-value image content for image and mixed inputs.',
    },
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
  transcription: {
    language: {
      description:
        "Input audio language in ISO-639-1 format, or 'auto' to detect it.",
    },
    temperature: { description: 'Sampling temperature, between zero and one.' },
    transcriptMode: {
      description: 'Verbatim transcript, or a clean one without disfluencies.',
    },
  } satisfies Record<
    keyof CohereTranscriptionModelOptions,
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
  /** Embeds images that are passed with the `content` provider option. */
  imageInput: ModelCapability;
  maxEmbeddingsPerCall: number;
  supportsParallelCalls: boolean;
};

type EmbeddingRequestConfig = {
  embeddingType: EmbeddingType;
  inputType: NonNullable<CohereEmbeddingModelOptions['inputType']>;
};

type TranscriptionCapabilities = NonNullable<
  ModelCapabilities['transcription']
> & {
  /** Detects the spoken language when `language` is `'auto'`. */
  languageDetection: ModelCapability;
  wordTimestamps: ModelCapability;
  /** Removes disfluencies when `transcriptMode` is `'clean'`. */
  cleanTranscripts: ModelCapability;
};

type TranscriptionRequestConfig = {
  /**
   * Sent when the `language` provider option is omitted. The API requires a
   * language for every request, so a model without a default needs the option.
   */
  language?: 'auto';
  /**
   * Sent with every request. Without it, the format is only requested when a
   * call asks for word timestamps.
   */
  responseFormat?: 'verbose_json';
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

export type CohereTranscriptionModelEntry = {
  capabilities: { transcription: TranscriptionCapabilities };
  providerOptions: {
    transcription: Record<
      keyof CohereTranscriptionModelOptions,
      ModelCapability
    >;
  };
  requestConfig: { transcription: TranscriptionRequestConfig };
};

type CohereModelEntry = ModelEntry<{
  language?: LanguageRequestConfig;
  embedding?: EmbeddingRequestConfig;
  transcription?: TranscriptionRequestConfig;
}> & {
  capabilities: ModelCapabilities & {
    language?: LanguageCapabilities;
    embedding?: EmbeddingCapabilities;
    reranking?: RerankingCapabilities;
    transcription?: TranscriptionCapabilities;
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
  /**
   * Accepts the `safetyMode` provider option. A condition names the modes
   * that the model rejects.
   */
  safetyModes: ModelCapability;
  /** Accepts documents with the `citationOptions` provider option. */
  citations: ModelCapability;
  /** Accepts the `strictTools` provider option. */
  strictTools: ModelCapability;
  /** Returns log probabilities, and accepts the `logprobs` provider option. */
  logprobs: ModelCapability;
};

const withoutSafetyModeOff: ModelCapability = {
  condition: "'OFF' is not supported.",
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'command-a-plus-05-2026': {
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: true,
    safetyModes: true,
    citations: true,
    strictTools: true,
    logprobs: true,
  },
  'command-a-03-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: true,
    logprobs: false,
  },
  'command-a-reasoning-08-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: true,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: true,
    logprobs: false,
  },
  'command-a-vision-07-2025': {
    image: true,
    objectGeneration: true,
    functionTools: false,
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
  'command-a-translate-08-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: false,
  },
  'command-r7b-12-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: true,
    logprobs: true,
  },
  'command-r7b-arabic-02-2025': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: true,
    logprobs: true,
  },
  'command-r-plus-08-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: true,
    citations: true,
    strictTools: true,
    logprobs: true,
  },
  'command-r-08-2024': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: true,
    citations: true,
    strictTools: true,
    logprobs: true,
  },
  'command-nightly': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: true,
    logprobs: false,
  },
  'north-mini-code-1.0': {
    image: false,
    objectGeneration: false,
    functionTools: ['streaming'],
    reasoning: true,
    safetyModes: true,
    citations: false,
    strictTools: true,
    logprobs: true,
  },
  'north-small-translate-1.0': {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: false,
    safetyModes: true,
    citations: false,
    strictTools: false,
    logprobs: true,
  },
  'c4ai-aya-expanse-32b': {
    image: false,
    objectGeneration: false,
    functionTools: false,
    reasoning: false,
    safetyModes: false,
    citations: false,
    strictTools: false,
    logprobs: false,
  },
  'c4ai-aya-vision-32b': {
    image: true,
    objectGeneration: false,
    functionTools: false,
    reasoning: false,
    safetyModes: false,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
  'tiny-aya-global': {
    image: false,
    objectGeneration: false,
    functionTools: 'unknown',
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
  'tiny-aya-earth': {
    image: false,
    objectGeneration: false,
    functionTools: 'unknown',
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
  'tiny-aya-fire': {
    image: false,
    objectGeneration: false,
    functionTools: 'unknown',
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
  'tiny-aya-water': {
    image: false,
    objectGeneration: false,
    functionTools: 'unknown',
    reasoning: false,
    safetyModes: withoutSafetyModeOff,
    citations: true,
    strictTools: false,
    logprobs: true,
  },
} as const satisfies Record<string, CohereLanguageModelRow>;

export type CohereLanguageModelDefinitions = typeof languageModelDefinitions;

/**
 * Maps a matrix row to its entry. Nothing here inspects the model ID.
 *
 * `support` is what the entry reports for the provider options that the row
 * does not decide: `true` for a listed model ID, `'unknown'` for every other
 * ID.
 */
function createLanguageModelEntry(
  row: CohereLanguageModelRow,
  support: ModelCapability,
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
        sampling: {
          temperature: 'unknown',
          topP: 'unknown',
          logprobs: row.logprobs,
        },
      },
    },
    providerOptions: {
      language: {
        thinking: row.reasoning,
        safetyMode: row.safetyModes,
        citationOptions: row.citations,
        strictTools: row.strictTools,
        logprobs: row.logprobs,
        priority: support,
      },
    },
    requestConfig: {
      language: { thinkingType: 'enabled', reasoningMaxOutputTokens: 32768 },
    },
  };
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<CohereLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row, true)],
  ),
);

/** Row for every model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: CohereLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
  reasoning: 'unknown',
  safetyModes: 'unknown',
  citations: 'unknown',
  strictTools: 'unknown',
  logprobs: 'unknown',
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
  /**
   * Embeds images, and accepts the `content` provider option. A condition
   * names the restrictions.
   */
  images: ModelCapability;
};

const singleImageWithoutText: ModelCapability = {
  condition: "One image per call, without text, and with inputType: 'image'.",
};

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createEmbeddingModelEntry(row: CohereEmbeddingModelRow) {
  const { defaultDimensions, dimensions, embeddingTypes, images } = row;
  const customDimensions = dimensions.length > 1;
  return {
    capabilities: {
      embedding: {
        defaultDimensions,
        customDimensions,
        dimensions,
        embeddingTypes,
        imageInput: images,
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
        content: images,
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
    images: true,
  },
  'embed-v5.0-fast': {
    defaultDimensions: 2048,
    dimensions: [256, 512, 768, 1024, 1536, 2048],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: true,
  },
  'embed-v4.0': {
    defaultDimensions: 1536,
    dimensions: [256, 512, 1024, 1536],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: true,
  },
  'embed-english-v3.0': {
    defaultDimensions: 1024,
    dimensions: [1024],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: singleImageWithoutText,
  },
  'embed-multilingual-v3.0': {
    defaultDimensions: 1024,
    dimensions: [1024],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: singleImageWithoutText,
  },
  'embed-english-light-v3.0': {
    defaultDimensions: 384,
    dimensions: [384],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: singleImageWithoutText,
  },
  'embed-multilingual-light-v3.0': {
    defaultDimensions: 384,
    dimensions: [384],
    embeddingTypes: ['float', 'int8', 'uint8', 'binary', 'ubinary'],
    images: singleImageWithoutText,
  },
} as const satisfies Record<string, CohereEmbeddingModelRow>;

export type CohereEmbeddingModelDefinitions = typeof embeddingModelDefinitions;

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
} as const satisfies Record<string, CohereRerankingModelRow>;

export type CohereRerankingModelDefinitions = typeof rerankingModelDefinitions;

const cohereRerankingModelEntries = Object.fromEntries(
  Object.entries<CohereRerankingModelRow>(rerankingModelDefinitions).map(
    ([modelId, row]) => [modelId, createRerankingModelEntry(row, true)],
  ),
);

/** Row for every model ID that is not listed in the matrix. */
const unlistedRerankingModelRow: CohereRerankingModelRow = {
  relevantSpans: 'unknown',
};

/**
 * One row of the transcription model matrix. Nothing is derived from the
 * model ID.
 */
export type CohereTranscriptionModelRow = {
  /** Detects the spoken language when `language` is `'auto'`. */
  languageDetection: ModelCapability;
  /**
   * Accepts the `verbose_json` response format, which reports the audio
   * duration and word-level timestamps.
   */
  verboseJson: ModelCapability;
  /** Accepts `transcriptMode: 'clean'`. */
  cleanTranscripts: ModelCapability;
};

/**
 * Transcription model matrix: model IDs by capability. To add a model, add a
 * row and fill in every column.
 */
const transcriptionModelDefinitions = {
  'cohere-transcribe-2.0': {
    languageDetection: true,
    verboseJson: true,
    cleanTranscripts: true,
  },
  'cohere-transcribe-2.0-nano': {
    languageDetection: true,
    verboseJson: true,
    cleanTranscripts: true,
  },
  'cohere-transcribe-03-2026': {
    languageDetection: false,
    verboseJson: false,
    cleanTranscripts: false,
  },
  'cohere-transcribe-arabic-07-2026': {
    languageDetection: false,
    verboseJson: false,
    cleanTranscripts: false,
  },
} as const satisfies Record<string, CohereTranscriptionModelRow>;

export type CohereTranscriptionModelDefinitions =
  typeof transcriptionModelDefinitions;

/**
 * Maps a matrix row to its entry. Nothing here inspects the model ID.
 *
 * `support` is what the entry reports for everything the row does not
 * decide: `true` for a listed model ID, `'unknown'` for every other ID.
 */
function createTranscriptionModelEntry(
  row: CohereTranscriptionModelRow,
  support: ModelCapability,
): CohereTranscriptionModelEntry {
  const { languageDetection, verboseJson, cleanTranscripts } = row;
  return {
    capabilities: {
      transcription: {
        transcription: support,
        streaming: false,
        duration: verboseJson,
        segments: false,
        language:
          verboseJson === true
            ? {
                condition:
                  "Returned when a language code is requested. A language detected with 'auto' is not reported.",
              }
            : verboseJson,
        languageDetection,
        wordTimestamps: verboseJson,
        cleanTranscripts,
      },
    },
    providerOptions: {
      transcription: declareProviderOptions(
        cohereProviderOptions.transcription,
        support,
        {
          ...(languageDetection === false && {
            language: {
              condition:
                'Required: the model does not detect the language automatically.',
            },
          }),
          transcriptMode:
            cleanTranscripts === false
              ? { condition: "Only 'verbatim' is supported." }
              : cleanTranscripts,
        },
      ),
    },
    requestConfig: {
      transcription: {
        // A language is always required. Only a model that is known not to
        // detect it has no default.
        ...(languageDetection !== false && { language: 'auto' }),
        ...(verboseJson === true && { responseFormat: 'verbose_json' }),
      },
    },
  };
}

const cohereTranscriptionModelEntries = Object.fromEntries(
  Object.entries<CohereTranscriptionModelRow>(
    transcriptionModelDefinitions,
  ).map(([modelId, row]) => [
    modelId,
    createTranscriptionModelEntry(row, true),
  ]),
);

/**
 * Row for every model ID that is not listed in the matrix. New and custom
 * model IDs detect the language by default and only use `verbose_json` when a
 * call asks for word timestamps.
 */
const unlistedTranscriptionModelRow: CohereTranscriptionModelRow = {
  languageDetection: 'unknown',
  verboseJson: 'unknown',
  cleanTranscripts: 'unknown',
};

export const cohereModelCatalog: Readonly<Record<string, CohereModelEntry>> = {
  ...listedLanguageModelEntries,
  ...cohereEmbeddingModelEntries,
  ...cohereRerankingModelEntries,
  ...cohereTranscriptionModelEntries,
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
    : createLanguageModelEntry(unlistedLanguageModelRow, 'unknown');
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

/**
 * Returns the entry of a listed transcription model ID from its row. Every
 * other model ID uses the row for unlisted IDs.
 */
export function getCohereTranscriptionModelEntry(
  modelId: string,
): CohereTranscriptionModelEntry {
  return Object.prototype.hasOwnProperty.call(
    cohereTranscriptionModelEntries,
    modelId,
  )
    ? cohereTranscriptionModelEntries[modelId]
    : createTranscriptionModelEntry(unlistedTranscriptionModelRow, 'unknown');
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
  transcription: keyof typeof transcriptionModelDefinitions;
};
