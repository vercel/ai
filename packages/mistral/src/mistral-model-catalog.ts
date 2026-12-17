import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { MistralLanguageModelChatOptions } from './mistral-chat-language-model-options';
import type { MistralEmbeddingModelOptions } from './mistral-embedding-model-options';
import type { MistralSpeechModelOptions } from './mistral-speech-model-options';
import type { MistralTranscriptionModelOptions } from './mistral-transcription-model-options';

export const mistralProviderOptions = {
  language: {
    safePrompt: { description: 'Inject a safety prompt. Chat API only.' },
    documentImageLimit: {
      description: 'Maximum document images. Chat API only.',
    },
    documentPageLimit: {
      description: 'Maximum document pages. Chat API only.',
    },
    structuredOutputs: {
      description: 'Whether to send a JSON response schema.',
    },
    strictJsonSchema: {
      description: 'Whether to use strict JSON schema validation.',
    },
    parallelToolCalls: {
      description: 'Allow parallel function calls. Chat API only.',
    },
    promptCacheKey: { description: 'Cache affinity key. Chat API only.' },
    reasoningEffort: {
      description: 'Reasoning effort for configurable reasoning models.',
    },
  } satisfies Record<
    keyof MistralLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
  embedding: {
    metadata: { description: 'Metadata attached to the embedding request.' },
    outputDimension: { description: 'Output embedding dimensions.' },
    outputDtype: { description: 'Output embedding data type.' },
  } satisfies Record<
    keyof MistralEmbeddingModelOptions,
    ProviderOptionDefinition
  >,
  transcription: {
    language: { description: 'Language of the audio.' },
    returnLanguage: { description: 'Return the detected language.' },
    temperature: { description: 'Sampling temperature.' },
    timestampGranularities: {
      description: 'Timestamp granularities to return.',
    },
    diarize: { description: 'Identify speakers in the transcription.' },
    contextBias: {
      description: 'Vocabulary and context to guide transcription.',
    },
    targetStreamingDelayMs: {
      description: 'Target transcription delay in milliseconds. Realtime only.',
    },
    speakerReferences: {
      description: 'Named audio clips for known speakers. Realtime only.',
    },
    turnDetection: {
      description: 'Turn detection settings. Realtime only.',
    },
  } satisfies Record<
    keyof MistralTranscriptionModelOptions,
    ProviderOptionDefinition
  >,
  speech: {
    refAudio: {
      description: 'Reference audio for voice cloning, overriding voice.',
    },
    expressiveness: { description: 'Speech expressiveness, from 1 to 5.' },
    phonemeHints: { description: 'Pronunciation hints as IPA phonemes.' },
  } satisfies Record<keyof MistralSpeechModelOptions, ProviderOptionDefinition>,
} as const satisfies ProviderOptionDefinitions;

type ReasoningEffort = NonNullable<
  MistralLanguageModelChatOptions['reasoningEffort']
>;
type ReasoningCapabilities = {
  support: boolean;
  efforts: readonly ReasoningEffort[];
};

type LanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  reasoning: ReasoningCapabilities;
  endpoints: {
    conversation: {
      reasoning: ReasoningCapabilities;
      tools: { usage: false; streaming: false };
    };
  };
};

export type MistralLanguageModelEntry = {
  discontinued?: boolean;
  capabilities: { language: LanguageCapabilities };
  providerOptions: {
    language: Record<keyof MistralLanguageModelChatOptions, ModelCapability>;
  };
};

type TranscriptionCapabilities = NonNullable<
  ModelCapabilities['transcription']
> & {
  languageWithTimestamps: boolean;
  timestamps: ModelCapability;
  diarization: ModelCapability;
  contextBias: ModelCapability;
  timestampGranularities?: readonly ('segment' | 'word')[];
};

type SpeechCapabilities = NonNullable<ModelCapabilities['speech']> & {
  savedVoices: ModelCapability;
  referenceAudio: ModelCapability;
  nonStreaming: boolean;
  outputFormats: readonly string[];
};

type MistralModelEntry = ModelEntry & {
  discontinued?: boolean;
  availability: {
    status: 'active' | 'deprecated';
    reason: string;
  };
  providerOptions?: {
    [Section in keyof typeof mistralProviderOptions]?: Record<
      keyof (typeof mistralProviderOptions)[Section],
      ModelCapability
    >;
  };
  capabilities: ModelCapabilities & {
    language?: LanguageCapabilities;
    transcription?: TranscriptionCapabilities;
    speech?: SpeechCapabilities;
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
export type MistralLanguageModelRow = {
  /**
   * `false`: nothing is documented for the model ID. It stays out of the
   * exported catalog, and its object generation, tools, and provider options
   * are reported as `'unknown'`.
   */
  documented: boolean;
  discontinued?: boolean;
  image: ModelCapability;
  /**
   * The reasoning efforts the Chat API accepts for the model. Empty: the
   * model's reasoning cannot be configured on the Chat API.
   */
  reasoningEfforts: readonly ReasoningEffort[];
  /**
   * The reasoning efforts the Conversations API accepts for the model. Empty:
   * the model's reasoning cannot be configured on the Conversations API.
   */
  conversationReasoningEfforts: readonly ReasoningEffort[];
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 *
 * Reasoning efforts: https://api.mistral.ai/v1/models (2026-10-06). GLM-5.3
 * models accept only low, high, and max, cannot disable reasoning, and use
 * max when no effort is sent
 * (https://docs.mistral.ai/studio/conversations/reasoning, 2026-10-26).
 * Mistral Large 4 Chat models accept low, medium, and high and cannot disable
 * reasoning (see #24350).
 */
const languageModelDefinitions = {
  'labs-leanstral-1-5': {
    documented: true,
    // 2026-12-03 audit: invalid-model and model-not-in-use errors.
    discontinued: true,
    image: true,
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'magistral-medium-latest': {
    documented: true,
    image: true,
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'magistral-small-latest': {
    documented: true,
    image: {
      condition:
        'Image requests were accepted, but visual recognition was not verified by the audit.',
    },
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'ministral-14b-latest': {
    documented: true,
    image: true,
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'ministral-8b-latest': {
    documented: true,
    image: true,
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-5-flash': {
    documented: true,
    image: true,
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'mistral-5-nano': {
    documented: true,
    image: true,
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'mistral-5-0-flash': {
    documented: true,
    image: true,
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'mistral-5-0-nano': {
    documented: true,
    image: true,
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'mistral-large-latest': {
    documented: true,
    image: true,
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-medium-latest': {
    documented: true,
    image: true,
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-small-latest': {
    documented: true,
    image: {
      condition:
        'Image requests were accepted, but visual recognition was not verified by the audit.',
    },
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'voxtral-small-latest': {
    documented: true,
    image: false,
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'zai-glm-5-2': {
    documented: true,
    // 2026-12-03 audit: invalid-model and model-not-in-use errors.
    discontinued: true,
    image: false,
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'codestral-2508': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'codestral-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'glm-5-2': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'labs-leanstral-1-5-1': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'ministral-14b-2512': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'ministral-3b-2512': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'ministral-3b-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'ministral-8b-2512': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-code-fim-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-code-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-large-2512': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'mistral-large-4': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'medium', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-large-4-0': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'medium', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-medium': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-medium-2604': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-medium-3': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-medium-3-5': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-medium-3.5': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-small-2603': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-vibe-cli-fast': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-vibe-cli-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'mistral-vibe-cli-with-tools': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['none', 'high'],
    conversationReasoningEfforts: ['none', 'high'],
  },
  'voxtral-small-2507': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: [],
    conversationReasoningEfforts: [],
  },
  'zai-glm-5': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'zai-glm-5-3': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'zai-glm-5-3-flash': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
  'zai-glm-latest': {
    documented: false,
    image: 'unknown',
    reasoningEfforts: ['low', 'high', 'max'],
    conversationReasoningEfforts: [],
  },
} as const satisfies Record<string, MistralLanguageModelRow>;

export type MistralLanguageModelDefinitions = typeof languageModelDefinitions;

function reasoningCapabilities(
  efforts: readonly ReasoningEffort[],
): ReasoningCapabilities {
  return { support: efforts.length > 0, efforts };
}

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: MistralLanguageModelRow,
): MistralLanguageModelEntry {
  const support = row.documented ? true : 'unknown';
  const reasoning = reasoningCapabilities(row.reasoningEfforts);
  const conversationReasoning = reasoningCapabilities(
    row.conversationReasoningEfforts,
  );
  const chatOnly = { condition: 'Only supported on the Chat API.' };
  const sampling: ModelCapability = row.documented
    ? {
        condition:
          'The API accepts this setting; its effect on sampling was not independently verified.',
      }
    : 'unknown';
  return {
    ...(row.discontinued ? { discontinued: true } : {}),
    capabilities: {
      language: {
        inputs: { image: row.image, audio: false },
        objectGeneration: support,
        tools: { usage: support, streaming: support },
        reasoning,
        sampling: { temperature: sampling, topP: sampling, logprobs: false },
        endpoints: {
          conversation: {
            reasoning: conversationReasoning,
            // The audited SDK function-tool requests fail with HTTP 422.
            tools: { usage: false, streaming: false },
          },
        },
      },
    },
    providerOptions: {
      language: declareProviderOptions(
        mistralProviderOptions.language,
        support,
        {
          safePrompt: chatOnly,
          documentImageLimit: chatOnly,
          documentPageLimit: chatOnly,
          parallelToolCalls: chatOnly,
          promptCacheKey: chatOnly,
          reasoningEffort:
            reasoning.support && !conversationReasoning.support
              ? chatOnly
              : reasoning.support,
        },
      ),
    },
  };
}

const languageModelRows = Object.entries<MistralLanguageModelRow>(
  languageModelDefinitions,
);

/** Entries for every listed model ID, documented or not. */
const listedLanguageModelEntries = Object.fromEntries(
  languageModelRows.map(([modelId, row]) => [
    modelId,
    createLanguageModelEntry(row),
  ]),
);

/**
 * Row for every model ID that is not listed in the matrix. Unlisted IDs keep
 * the current Chat API reasoning configuration.
 */
const unlistedLanguageModelRow: MistralLanguageModelRow = {
  documented: false,
  image: 'unknown',
  reasoningEfforts: ['none', 'high'],
  conversationReasoningEfforts: [],
};

/**
 * One row of the transcription model matrix. Nothing is derived from the
 * model ID.
 */
export type MistralTranscriptionModelRow = {
  /**
   * `false`: nothing is documented for the model ID. It stays out of the
   * exported catalog, and its capabilities are reported as `'unknown'`.
   */
  documented: boolean;
  /**
   * Accepts a pinned `language` together with `timestampGranularities`.
   * `false`: the request is rejected when both are set.
   */
  languageWithTimestamps: boolean;
  /** Timestamp granularities verified by the audit, when declared. */
  timestampGranularities?: readonly ('segment' | 'word')[];
  /** Restrictions on context bias entries, when declared. */
  contextBias?: ModelCapability;
};

/**
 * Transcription model matrix: model IDs by capability. To add a model, add a
 * row and fill in every column.
 */
const transcriptionModelDefinitions = {
  'voxtral-mini-transcribe-3-0': {
    documented: true,
    languageWithTimestamps: true,
    timestampGranularities: ['segment'],
  },
  'voxtral-small-transcribe-3-0': {
    documented: true,
    languageWithTimestamps: true,
    timestampGranularities: ['segment'],
  },
  'voxtral-mini-latest': {
    documented: true,
    languageWithTimestamps: false,
    timestampGranularities: ['segment', 'word'],
    contextBias: {
      condition: 'Context bias entries must not contain commas or whitespace.',
    },
  },
  'voxtral-mini-2602': {
    documented: false,
    languageWithTimestamps: false,
  },
  'voxtral-mini-transcribe-3': {
    documented: false,
    languageWithTimestamps: true,
  },
  'voxtral-mini-transcribe-latest': {
    documented: false,
    languageWithTimestamps: true,
  },
  'voxtral-mini-transcribe-realtime-3': {
    documented: false,
    languageWithTimestamps: true,
  },
  'voxtral-mini-transcribe-realtime-3-0': {
    documented: false,
    languageWithTimestamps: true,
  },
  'voxtral-small-transcribe-3': {
    documented: false,
    languageWithTimestamps: true,
  },
  'voxtral-small-transcribe-latest': {
    documented: false,
    languageWithTimestamps: true,
  },
} satisfies Record<string, MistralTranscriptionModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createTranscriptionModelEntry(row: MistralTranscriptionModelRow) {
  const { languageWithTimestamps } = row;
  const support = row.documented ? true : 'unknown';
  const capabilities: TranscriptionCapabilities = {
    transcription: support,
    streaming: false,
    duration: support,
    segments: support,
    language: support,
    languageWithTimestamps,
    timestamps: support,
    diarization: support,
    contextBias: row.contextBias ?? support,
    timestampGranularities: row.timestampGranularities,
  };
  return {
    capabilities: { transcription: capabilities },
    providerOptions: {
      transcription: declareProviderOptions(
        mistralProviderOptions.transcription,
        support,
        {
          targetStreamingDelayMs: false,
          speakerReferences: false,
          turnDetection: false,
          contextBias: row.contextBias ?? support,
          returnLanguage: {
            condition: 'Only supported when language is not pinned.',
          },
          timestampGranularities: languageWithTimestamps
            ? row.timestampGranularities != null
              ? {
                  condition: `Supported granularities: ${row.timestampGranularities.join(', ')}.`,
                }
              : support
            : {
                condition: 'Only supported when language is not pinned.',
              },
        },
      ),
    },
  };
}

// Only these legacy IDs reject a pinned language combined with timestamps.
// Used only for model IDs that are not listed in the matrix: future and custom
// IDs keep the existing permissive request behavior.
const unlistedModelsWithoutLanguageWithTimestamps = [
  'voxtral-mini-2507',
  'voxtral-mini-2602',
  'voxtral-mini-latest',
];

/**
 * Resolves a transcription model ID that is not listed in the matrix to a row.
 * This is the only place that looks at the model ID.
 */
function getUnlistedTranscriptionModelRow(
  modelId: string,
): MistralTranscriptionModelRow {
  return {
    documented: false,
    languageWithTimestamps:
      !unlistedModelsWithoutLanguageWithTimestamps.includes(modelId),
  };
}

const listedTranscriptionModelEntries = Object.fromEntries(
  Object.entries<MistralTranscriptionModelRow>(
    transcriptionModelDefinitions,
  ).map(([modelId, row]) => [modelId, createTranscriptionModelEntry(row)]),
);

function createSpeechModelEntry(declared: boolean, legacy = false) {
  const support = declared ? true : 'unknown';
  const referenceAudio: ModelCapability =
    declared && !legacy
      ? { condition: 'Reference audio must be at most 30 seconds long.' }
      : support;
  const capabilities: SpeechCapabilities = {
    instructions: false,
    savedVoices: support,
    referenceAudio,
    nonStreaming: true,
    outputFormats: ['pcm', 'wav', 'mp3', 'flac', 'opus'],
  };
  return {
    capabilities: { speech: capabilities },
    providerOptions: {
      speech: declareProviderOptions(mistralProviderOptions.speech, support, {
        refAudio: referenceAudio,
        expressiveness: legacy ? false : support,
        phonemeHints: legacy ? false : support,
      }),
    },
  };
}

function createEmbeddingModelEntry(
  defaultDimensions: number,
  customDimensions: boolean,
) {
  return {
    capabilities: { embedding: { defaultDimensions, customDimensions } },
    providerOptions: {
      embedding: declareProviderOptions(
        mistralProviderOptions.embedding,
        true,
        {
          outputDimension: customDimensions,
          outputDtype: customDimensions,
        },
      ),
    },
  };
}

const mistralEmbeddingModelEntries = {
  'mistral-embed': createEmbeddingModelEntry(1024, false),
  // https://docs.mistral.ai/studio/knowledge-rag/embeddings/code_embeddings
  'codestral-embed': createEmbeddingModelEntry(1536, true),
  // Known IDs without declared capabilities retain the custom-model fallback.
  'codestral-embed-2505': undefined,
  'mistral-embed-2312': undefined,
};

const mistralSpeechModelEntries = {
  'voxtral-mini-tts-3-0': createSpeechModelEntry(true),
  'voxtral-mini-tts-2603': createSpeechModelEntry(true, true),
  // Known IDs without declared capabilities retain the custom-model fallback.
  'voxtral-mini-tts-3': undefined,
  'voxtral-mini-tts-latest': undefined,
};

export const mistralModelCatalog: Readonly<Record<string, MistralModelEntry>> =
  Object.fromEntries(
    Object.entries<Omit<MistralModelEntry, 'availability'> | undefined>({
      ...Object.fromEntries(
        languageModelRows
          .filter(([, row]) => row.documented)
          .map(([modelId]) => [modelId, listedLanguageModelEntries[modelId]]),
      ),
      ...Object.fromEntries(
        Object.entries<MistralTranscriptionModelRow>(
          transcriptionModelDefinitions,
        )
          .filter(([, row]) => row.documented)
          .map(([modelId]) => [
            modelId,
            listedTranscriptionModelEntries[modelId],
          ]),
      ),
      ...mistralSpeechModelEntries,

      ...mistralEmbeddingModelEntries,
    }).flatMap(([modelId, entry]) =>
      entry != null
        ? [
            [
              modelId,
              {
                ...entry,
                availability: entry.discontinued
                  ? {
                      status: 'deprecated',
                      reason:
                        'The audit returned Invalid model on Chat and model currently not in use on Conversations. Historical capabilities are retained for compatibility.',
                    }
                  : {
                      status: 'active',
                      reason:
                        'The model accepted requests in the 2026-12-03 audit.',
                    },
              },
            ] as const,
          ]
        : [],
    ),
  );

function findModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(mistralModelCatalog, modelId)
    ? mistralModelCatalog[modelId]
    : undefined;
}

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the row for unlisted IDs.
 */
export function getMistralLanguageModelEntry(
  modelId: string,
): MistralLanguageModelEntry {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}

export function getMistralTranscriptionModelEntry(modelId: string) {
  const capabilities = findModelEntry(modelId)?.capabilities.transcription;
  if (capabilities != null) {
    return { capabilities: { transcription: capabilities } };
  }
  return Object.prototype.hasOwnProperty.call(
    listedTranscriptionModelEntries,
    modelId,
  )
    ? listedTranscriptionModelEntries[modelId]
    : createTranscriptionModelEntry(getUnlistedTranscriptionModelRow(modelId));
}

export function getMistralSpeechModelEntry(modelId: string) {
  const capabilities = findModelEntry(modelId)?.capabilities.speech;
  return capabilities != null
    ? { capabilities: { speech: capabilities } }
    : createSpeechModelEntry(false);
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
export type MistralModelIds = {
  language: keyof typeof languageModelDefinitions;
  embedding: keyof typeof mistralEmbeddingModelEntries;
  speech: keyof typeof mistralSpeechModelEntries;
  transcription: keyof typeof transcriptionModelDefinitions;
};
