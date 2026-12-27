import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { DeepSeekLanguageModelChatOptions } from './chat/deepseek-chat-language-model-options';

export const deepseekProviderOptions = {
  language: {
    logprobs: { description: 'Return token log probabilities.' },
    topLogprobs: {
      description: 'Number of token log probabilities to return.',
    },
    userId: { description: 'End-user identifier for request isolation.' },
    thinking: { description: 'Enable or disable thinking.' },
    reasoningEffort: { description: 'Thinking strength for reasoning models.' },
    strictJsonSchema: {
      description: 'Use strict JSON schema validation on supporting endpoints.',
    },
  } satisfies Record<
    keyof DeepSeekLanguageModelChatOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

export type DeepSeekEndpointOptions = {
  supportsAssistantPrefixCompletion?: boolean;
  supportsStrictToolCalls?: boolean;
  supportsPenaltySampling?: boolean;
  supportsThinking?: boolean;
  supportsStructuredOutputs?: boolean;
};

type LanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  textGeneration: ModelCapability;
  tools: NonNullable<ModelCapabilities['language']>['tools'] & {
    strict: boolean | 'unknown';
  };
  reasoning: NonNullable<ModelCapabilities['language']>['reasoning'] & {
    configurable: boolean;
    enabledByDefault: boolean;
    assistantHistory: boolean;
  };
  sampling: NonNullable<ModelCapabilities['language']>['sampling'] & {
    penalties: boolean;
    topK: false;
    seed: false;
  };
  structuredOutput: { jsonSchema: boolean };
  endpoints: { assistantPrefixCompletion: boolean };
};

export type DeepSeekLanguageModelEntry = ModelEntry & {
  capabilities: { language: LanguageCapabilities };
  providerOptions: {
    language: Record<keyof DeepSeekLanguageModelChatOptions, ModelCapability>;
  };
};

type DeepSeekReasoningEffort = NonNullable<
  DeepSeekLanguageModelChatOptions['reasoningEffort']
>;

/**
 * One row of the language model matrix. Every capability that differs between
 * models is one flat cell, and every listed model fills in every cell. Nothing
 * is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 *
 * Facts about the serving endpoint (`DeepSeekEndpointOptions`) are not model
 * capabilities and are not cells.
 */
export type DeepSeekLanguageModelRow = {
  /**
   * The DeepSeek APIs whose model ID types list this model ID. It only types
   * the model IDs and does not change a request.
   */
  endpoints: readonly ('chat' | 'responses')[];
  /**
   * `false`: nothing is documented for the model ID. Text and object
   * generation, tools, log probabilities, and `userId` are then reported as
   * `'unknown'`.
   */
  documented: boolean;
  image: ModelCapability;
  /**
   * The thinking strengths the model accepts. `'unknown'`: it is not
   * documented whether the model reasons. Its `thinking` and
   * `reasoningEffort` options are then reported as `'unknown'`.
   */
  reasoningEfforts: 'unknown' | readonly DeepSeekReasoningEffort[];
  /** Thinking is on unless the request turns it off. */
  thinkingByDefault: boolean;
  /**
   * `true`: the V4 protocol, where every earlier assistant turn sends its
   * `reasoning_content` back. `false`: reasoning of assistant turns before
   * the last user message is dropped.
   */
  assistantHistory: boolean;
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'deepseek-flash': {
    endpoints: ['chat', 'responses'],
    documented: true,
    image: false,
    reasoningEfforts: ['low', 'high', 'max'],
    thinkingByDefault: true,
    assistantHistory: true,
  },
  'deepseek-v4-flash': {
    endpoints: ['chat'],
    documented: true,
    image: false,
    reasoningEfforts: ['low', 'high', 'max'],
    thinkingByDefault: true,
    assistantHistory: true,
  },
  'deepseek-v4-pro': {
    endpoints: ['chat', 'responses'],
    documented: true,
    image: false,
    reasoningEfforts: ['low', 'high', 'max'],
    thinkingByDefault: true,
    assistantHistory: true,
  },
  'deepseek-v4-flash-vision-exp': {
    endpoints: ['chat'],
    documented: true,
    image: true,
    reasoningEfforts: ['low', 'high', 'max'],
    thinkingByDefault: true,
    assistantHistory: true,
  },
} as const satisfies Record<string, DeepSeekLanguageModelRow>;

export type DeepSeekLanguageModelDefinitions = typeof languageModelDefinitions;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: DeepSeekLanguageModelRow,
): DeepSeekLanguageModelEntry {
  const support = row.documented ? true : 'unknown';
  const reasoningSupport =
    row.reasoningEfforts === 'unknown' ? 'unknown' : true;
  const language: LanguageCapabilities = {
    textGeneration: support,
    inputs: { image: row.image, audio: false },
    objectGeneration: support,
    tools: { usage: support, streaming: support, strict: 'unknown' },
    reasoning: {
      support: reasoningSupport,
      ...(row.reasoningEfforts !== 'unknown'
        ? { efforts: row.reasoningEfforts }
        : {}),
      configurable: true,
      enabledByDefault: row.thinkingByDefault,
      assistantHistory: row.assistantHistory,
    },
    sampling: {
      temperature: { condition: 'Only effective when thinking is disabled.' },
      topP: { condition: 'Only effective when thinking is disabled.' },
      logprobs: support,
      penalties: false,
      topK: false,
      seed: false,
    },
    structuredOutput: { jsonSchema: false },
    endpoints: { assistantPrefixCompletion: false },
  };
  return {
    capabilities: { language },
    providerOptions: {
      language: {
        logprobs: language.sampling.logprobs,
        topLogprobs: language.sampling.logprobs,
        userId: support,
        thinking: language.reasoning.support,
        reasoningEffort: language.reasoning.support,
        strictJsonSchema: {
          condition:
            'Requires a serving endpoint with JSON schema response formatting.',
        },
      },
    },
  };
}

export const deepseekModelCatalog: Readonly<
  Record<string, DeepSeekLanguageModelEntry>
> = Object.fromEntries(
  Object.entries<DeepSeekLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

// Legacy aliases and pre-V4 version IDs, used only for model IDs that are not
// listed in the matrix.
const unlistedModelsWithoutAssistantHistory =
  /(^|[/.])deepseek-(?:chat|reasoner|v[1-3](?:\.\d+)?)(?=[-/:.]|$)/;

/**
 * Resolves a model ID that is not listed in the matrix to a row. This is the
 * only place that looks at the model ID.
 */
function getUnlistedLanguageModelRow(
  modelId: string,
): DeepSeekLanguageModelRow {
  // Legacy aliases and pre-V4 IDs retain their previous protocol. Unknown IDs
  // inherit the current protocol, including assistant reasoning history.
  const assistantHistory = !unlistedModelsWithoutAssistantHistory.test(modelId);
  return {
    endpoints: [],
    documented: false,
    image: 'unknown',
    reasoningEfforts: 'unknown',
    thinkingByDefault: modelId === 'deepseek-reasoner' || assistantHistory,
    assistantHistory,
  };
}

/**
 * Returns the entry of a model ID: from its row when it is listed, otherwise
 * from the fallback for unlisted IDs. The serving endpoint's options are then
 * applied on top.
 */
export function getDeepSeekLanguageModelEntry(
  modelId: string,
  endpoint: DeepSeekEndpointOptions = {},
): DeepSeekLanguageModelEntry {
  const entry = Object.prototype.hasOwnProperty.call(
    deepseekModelCatalog,
    modelId,
  )
    ? deepseekModelCatalog[modelId]
    : createLanguageModelEntry(getUnlistedLanguageModelRow(modelId));
  const { language } = entry.capabilities;
  return {
    ...entry,
    capabilities: {
      language: {
        ...language,
        tools: {
          ...language.tools,
          strict: endpoint.supportsStrictToolCalls ?? 'unknown',
        },
        reasoning: {
          ...language.reasoning,
          configurable: endpoint.supportsThinking !== false,
        },
        sampling: {
          ...language.sampling,
          penalties: endpoint.supportsPenaltySampling === true,
        },
        structuredOutput: {
          jsonSchema: endpoint.supportsStructuredOutputs === true,
        },
        endpoints: {
          assistantPrefixCompletion:
            endpoint.supportsAssistantPrefixCompletion === true,
        },
      },
    },
  };
}

type DeepSeekEndpointModelId<Endpoint extends 'chat' | 'responses'> = {
  [ModelId in keyof typeof languageModelDefinitions]: Endpoint extends (typeof languageModelDefinitions)[ModelId]['endpoints'][number]
    ? ModelId
    : never;
}[keyof typeof languageModelDefinitions];

/** Known model IDs, derived from the declarations used to build the catalog. */
export type DeepSeekModelIds = {
  chat: DeepSeekEndpointModelId<'chat'>;
  responses: DeepSeekEndpointModelId<'responses'>;
};

export { languageModelDefinitions as deepseekModelDefinitions };
