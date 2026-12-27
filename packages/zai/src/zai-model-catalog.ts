import type {
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { ZaiLanguageModelChatOptions } from './zai-chat-language-model-options';
/** Known options accepted under providerOptions; open-ended extension keys remain undeclared. */
export const zaiProviderOptions = {
  language: {
    doSample: {
      description:
        'Enables or disables sampling. When disabled, temperature and topP do not take effect.',
    },
    thinking: {
      description:
        'Controls model thinking and whether reasoning from earlier turns is kept.',
    },
    reasoningEffort: {
      description: 'Controls reasoning effort for GLM-5.2 and later models.',
    },
    toolStream: {
      description:
        'Enables incremental function-call argument streaming on supported models.',
    },
    requestId: {
      description:
        'A caller-provided request identifier between 6 and 64 characters.',
    },
    userId: {
      description:
        'A non-sensitive end-user identifier between 6 and 128 characters.',
    },
  } satisfies Record<
    keyof ZaiLanguageModelChatOptions,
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
export type ZaiLanguageModelRow = {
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
  'glm-5.3': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5.2': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5-turbo': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.7': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.7-flash': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.7-flashx': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.6': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5-air': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5-x': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5-airx': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5-flash': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4-32b-0414-128k': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5.3-flash': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-5v-turbo': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.6v': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.6v-flash': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.6v-flashx': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'glm-4.5v': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'autoglm-phone-multilingual': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
} satisfies Record<string, ZaiLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: ZaiLanguageModelRow) {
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
        Object.keys(zaiProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<ZaiLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: ZaiLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
};

export function getZaiLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}
export const zaiModelCatalog = listedLanguageModelEntries;

/** Known model IDs, derived from the declarations used to build the catalog. */
export type ZaiModelIds = {
  language: keyof typeof languageModelDefinitions;
};
