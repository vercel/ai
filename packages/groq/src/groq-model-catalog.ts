import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { GroqLanguageModelChatOptions } from './groq-chat-language-model-options';
import type { GroqTranscriptionModelOptions } from './groq-transcription-model-options';

export const groqProviderOptions = {
  language: {
    reasoningFormat: {
      description: 'How to expose reasoning in the response.',
    },
    reasoningEffort: { description: 'Reasoning effort for supported models.' },
    parallelToolCalls: { description: 'Allow parallel function calls.' },
    user: {
      description: 'End-user identifier for monitoring and abuse detection.',
    },
    structuredOutputs: { description: 'Use JSON schema response formatting.' },
    strictJsonSchema: { description: 'Use strict JSON schema validation.' },
    serviceTier: { description: 'Service tier for the request.' },
  } satisfies Record<
    keyof GroqLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
  transcription: {
    language: { description: 'Input audio language in ISO-639-1 format.' },
    prompt: { description: 'Text to guide the transcription.' },
    responseFormat: { description: 'Transcription response format.' },
    temperature: { description: 'Sampling temperature, between zero and one.' },
    timestampGranularities: {
      description: 'Segment or word timestamp granularities.',
    },
  } satisfies Record<
    keyof GroqTranscriptionModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

type LanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  tools: NonNullable<ModelCapabilities['language']>['tools'] & {
    browserSearch: ModelCapability;
  };
  reasoning: NonNullable<ModelCapabilities['language']>['reasoning'] & {
    efforts?: readonly NonNullable<
      GroqLanguageModelChatOptions['reasoningEffort']
    >[];
    disable: boolean;
    always: boolean;
  };
  sampling: NonNullable<ModelCapabilities['language']>['sampling'] & {
    topK: false;
  };
  structuredOutput: {
    jsonSchema: ModelCapability;
    withFunctionTools: false;
  };
};

/**
 * How a model's reasoning is controlled. Each value is one request behavior
 * for the portable `reasoning` setting:
 *
 * - `unknown`: it is not documented whether the model reasons. Reasoning
 *   `none` is rejected with a warning; other levels are sent as an effort.
 * - `optional`: the model reasons, and reasoning `none` turns it off. It is
 *   sent as the effort `none`.
 * - `always`: the model always reasons. Reasoning `none` is sent as the
 *   lowest effort.
 */
export type GroqReasoningControl = 'unknown' | 'optional' | 'always';

type LanguageRequestConfig = {
  structuredOutputs: boolean;
  strictJsonSchema: boolean;
  reasoning: GroqReasoningControl;
};

export type GroqLanguageModelEntry = {
  capabilities: { language: LanguageCapabilities };
  providerOptions: {
    language: Record<keyof GroqLanguageModelChatOptions, ModelCapability>;
  };
  requestConfig: { language: LanguageRequestConfig };
};

type GroqTranscriptionModelEntry = {
  capabilities: {
    transcription: NonNullable<ModelCapabilities['transcription']>;
  };
  providerOptions: {
    transcription: Record<keyof GroqTranscriptionModelOptions, ModelCapability>;
  };
};

type GroqModelEntry = ModelEntry<{
  language?: LanguageRequestConfig;
}> & {
  capabilities: ModelCapabilities & { language?: LanguageCapabilities };
  providerOptions?: {
    language?: GroqLanguageModelEntry['providerOptions']['language'];
    transcription?: GroqTranscriptionModelEntry['providerOptions']['transcription'];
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
export type GroqLanguageModelRow = {
  /**
   * `false`: nothing is documented for the model ID. Object generation and
   * the provider options are then reported as `'unknown'`.
   */
  documented: boolean;
  image: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: 'unknown' | false | readonly 'streaming'[];
  /**
   * Accepts the provider-executed browser search tool. `false`: the tool is
   * removed from the request with a warning.
   */
  browserSearch: ModelCapability;
  /** Accepts JSON schema response formatting (`structuredOutputs`). */
  jsonSchema: ModelCapability;
  reasoning: GroqReasoningControl;
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'gemma2-9b-it': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'llama-3.1-8b-instant': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: false,
    reasoning: 'unknown',
  },
  'llama-3.3-70b-versatile': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'meta-llama/llama-guard-4-12b': {
    documented: true,
    image: true,
    functionTools: false,
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'deepseek-r1-distill-llama-70b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'meta-llama/llama-4-maverick-17b-128e-instruct': {
    documented: true,
    image: true,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'meta-llama/llama-4-scout-17b-16e-instruct': {
    documented: true,
    image: true,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'meta-llama/llama-prompt-guard-2-22m': {
    documented: true,
    image: false,
    functionTools: false,
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'meta-llama/llama-prompt-guard-2-86m': {
    documented: true,
    image: false,
    functionTools: false,
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'moonshotai/kimi-k2-instruct-0905': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: true,
    reasoning: 'unknown',
  },
  'qwen/qwen3.6-27b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'optional',
  },
  'llama-guard-3-8b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'llama3-70b-8192': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'llama3-8b-8192': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'mixtral-8x7b-32768': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'qwen-qwq-32b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'qwen-2.5-32b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'deepseek-r1-distill-qwen-32b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: false,
    jsonSchema: 'unknown',
    reasoning: 'unknown',
  },
  'openai/gpt-oss-20b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: true,
    jsonSchema: 'unknown',
    reasoning: 'always',
  },
  'openai/gpt-oss-120b': {
    documented: true,
    image: false,
    functionTools: ['streaming'],
    browserSearch: true,
    jsonSchema: 'unknown',
    reasoning: 'always',
  },
} as const satisfies Record<string, GroqLanguageModelRow>;

export type GroqLanguageModelDefinitions = typeof languageModelDefinitions;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: GroqLanguageModelRow,
): GroqLanguageModelEntry {
  const support = row.documented ? true : 'unknown';
  const reasoningSupport = row.reasoning === 'unknown' ? 'unknown' : true;
  const tools: ModelCapability =
    row.functionTools === 'unknown' ? 'unknown' : row.functionTools !== false;

  return {
    capabilities: {
      language: {
        inputs: { image: row.image, audio: false },
        objectGeneration: support,
        tools: {
          usage: tools,
          streaming:
            row.functionTools === 'unknown'
              ? 'unknown'
              : row.functionTools !== false &&
                row.functionTools.includes('streaming'),
          browserSearch: row.browserSearch,
        },
        reasoning: {
          support: reasoningSupport,
          ...(row.reasoning === 'optional'
            ? { efforts: ['none', 'default'] }
            : row.reasoning === 'always'
              ? { efforts: ['low', 'medium', 'high'] }
              : {}),
          disable: row.reasoning === 'optional',
          always: row.reasoning === 'always',
        },
        sampling: {
          temperature: 'unknown',
          topP: 'unknown',
          logprobs: false,
          topK: false,
        },
        structuredOutput: {
          jsonSchema: row.jsonSchema,
          withFunctionTools: false,
        },
      },
    },
    providerOptions: {
      language: declareProviderOptions(groqProviderOptions.language, support, {
        reasoningFormat: reasoningSupport,
        reasoningEffort: reasoningSupport,
        structuredOutputs: row.jsonSchema,
        strictJsonSchema:
          row.jsonSchema === false
            ? false
            : {
                condition:
                  'Requires a JSON schema response with structuredOutputs enabled.',
              },
        parallelToolCalls:
          tools === false
            ? false
            : {
                condition:
                  'Disabled when JSON schema output is combined with function tools.',
              },
      }),
    },
    requestConfig: {
      language: {
        structuredOutputs: true,
        strictJsonSchema: true,
        reasoning: row.reasoning,
      },
    },
  };
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<GroqLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/**
 * Resolves a model ID that is not listed in the matrix to a row. This is the
 * only place that looks at the model ID.
 */
function getUnlistedLanguageModelRow(modelId: string): GroqLanguageModelRow {
  return {
    documented: false,
    image: 'unknown',
    functionTools: 'unknown',
    browserSearch: 'unknown',
    jsonSchema: 'unknown',
    // Prefix matching keeps future and custom GPT-OSS model IDs reasoning.
    reasoning: modelId.startsWith('openai/gpt-oss') ? 'always' : 'unknown',
  };
}

function createTranscriptionModelEntry(
  declared: boolean,
): GroqTranscriptionModelEntry {
  const support = declared ? true : 'unknown';
  const verbose: ModelCapability = declared
    ? { condition: "Returned when responseFormat is 'verbose_json'." }
    : 'unknown';
  return {
    capabilities: {
      transcription: {
        transcription: support,
        streaming: false,
        duration: verbose,
        segments: verbose,
        language: verbose,
      },
    },
    providerOptions: {
      transcription: declareProviderOptions(
        groqProviderOptions.transcription,
        support,
        {
          timestampGranularities: {
            condition: "Requires responseFormat: 'verbose_json'.",
          },
        },
      ),
    },
  };
}

const groqTranscriptionModelEntries = {
  'whisper-large-v3': createTranscriptionModelEntry(true),
  'whisper-large-v3-turbo': createTranscriptionModelEntry(true),
};

export const groqModelCatalog: Readonly<Record<string, GroqModelEntry>> = {
  ...listedLanguageModelEntries,
  ...groqTranscriptionModelEntries,
};

function findModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(groqModelCatalog, modelId)
    ? groqModelCatalog[modelId]
    : undefined;
}

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the fallback for unlisted IDs.
 */
export function getGroqLanguageModelEntry(
  modelId: string,
): GroqLanguageModelEntry {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(getUnlistedLanguageModelRow(modelId));
}

export function getGroqTranscriptionModelEntry(
  modelId: string,
): GroqTranscriptionModelEntry {
  const entry = findModelEntry(modelId);
  return entry?.capabilities.transcription != null &&
    entry.providerOptions?.transcription != null
    ? {
        capabilities: { transcription: entry.capabilities.transcription },
        providerOptions: { transcription: entry.providerOptions.transcription },
      }
    : createTranscriptionModelEntry(false);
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
export type GroqModelIds = {
  language: keyof typeof languageModelDefinitions;
  transcription: keyof typeof groqTranscriptionModelEntries;
};
