import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { CerebrasLanguageModelChatOptions } from './cerebras-chat-language-model-options';

export const cerebrasProviderOptions = {
  language: {
    user: { description: 'End-user identifier for abuse monitoring.' },
    strictJsonSchema: { description: 'Use strict JSON schema validation.' },
    parallelToolCalls: { description: 'Allow parallel function calls.' },
    logprobs: { description: 'Return token log probabilities.' },
    topLogprobs: {
      description: 'Number of token log probabilities to return.',
    },
    logitBias: { description: 'Bias token selection by token ID.' },
    serviceTier: { description: 'Request processing tier.' },
    queueThreshold: { description: 'Maximum acceptable flex queue time.' },
    reasoningEffort: {
      description: 'Reasoning effort for configurable models.',
    },
    reasoningFormat: { description: 'Format of the returned reasoning.' },
    prediction: { description: 'Predicted output content.' },
    promptCacheKey: { description: 'Cache affinity key for shared prompts.' },
  } satisfies Record<
    keyof CerebrasLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

type LanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  structuredOutput: { jsonSchema: boolean };
};

type CerebrasLanguageModelEntry = ModelEntry & {
  capabilities: { language: LanguageCapabilities };
  providerOptions: {
    language: Record<keyof CerebrasLanguageModelChatOptions, ModelCapability>;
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
export type CerebrasLanguageModelRow = {
  /**
   * `false`: nothing is documented for the model ID. Its provider options
   * without their own cell are then reported as `'unknown'`.
   */
  documented: boolean;
  image: ModelCapability;
  objectGeneration: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: 'unknown' | false | readonly 'streaming'[];
  /**
   * Reasons. `true`: the `reasoningEffort` and `reasoningFormat` options are
   * accepted, with values that depend on the model.
   */
  reasoning: ModelCapability;
  /** Returns token log probabilities (`logprobs`, `topLogprobs`). */
  logprobs: ModelCapability;
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'gpt-oss-120b': {
    documented: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: true,
    logprobs: true,
  },
  'gemma-4-31b': {
    documented: true,
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoning: true,
    logprobs: true,
  },
} as const satisfies Record<string, CerebrasLanguageModelRow>;

export type CerebrasLanguageModelDefinitions = typeof languageModelDefinitions;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: CerebrasLanguageModelRow,
): CerebrasLanguageModelEntry {
  const language: LanguageCapabilities = {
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
    reasoning: { support: row.reasoning },
    sampling: {
      temperature: 'unknown',
      topP: 'unknown',
      logprobs: row.logprobs,
    },
    // Keep forwarding JSON schemas for custom IDs as the existing provider does.
    structuredOutput: { jsonSchema: true },
  };
  return {
    capabilities: { language },
    providerOptions: {
      language: declareProviderOptions(
        cerebrasProviderOptions.language,
        row.documented ? true : 'unknown',
        {
          strictJsonSchema: {
            condition: 'Requires a JSON schema response format.',
          },
          logprobs: row.logprobs,
          topLogprobs: row.logprobs,
          serviceTier: {
            condition: 'Requires a preview-enabled dedicated endpoint.',
          },
          queueThreshold: {
            condition:
              'Requires flex/auto on a preview-enabled dedicated endpoint.',
          },
          reasoningEffort:
            row.reasoning === true
              ? { condition: 'Supported values depend on the reasoning model.' }
              : row.reasoning,
          reasoningFormat:
            row.reasoning === true
              ? {
                  condition: 'Available formats depend on the reasoning model.',
                }
              : row.reasoning,
        },
      ),
    },
  };
}

export const cerebrasModelCatalog: Readonly<
  Record<string, CerebrasLanguageModelEntry>
> = Object.fromEntries(
  Object.entries<CerebrasLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: CerebrasLanguageModelRow = {
  documented: false,
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
  reasoning: 'unknown',
  logprobs: 'unknown',
};

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the row for unlisted IDs.
 */
export function getCerebrasLanguageModelEntry(
  modelId: string,
): CerebrasLanguageModelEntry {
  return Object.prototype.hasOwnProperty.call(cerebrasModelCatalog, modelId)
    ? cerebrasModelCatalog[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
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
export type CerebrasModelIds = {
  language: keyof typeof languageModelDefinitions;
};
