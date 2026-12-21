import type {
  OpenAICompatibleLanguageModelChatOptions,
  OpenAICompatibleLanguageModelCompletionOptions,
  OpenAICompatibleEmbeddingModelOptions,
} from '@ai-sdk/openai-compatible';
import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { FireworksLanguageModelOptions } from './fireworks-chat-options';
import type { FireworksEmbeddingModelOptions } from './fireworks-embedding-options';
import type { FireworksImageModelOptions } from './fireworks-image-model-options';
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
export const fireworksProviderOptions = {
  language: {
    ...compatiblelanguageProviderOptions,
    promptCacheKey: {
      description:
        'A stable key for routing requests with shared prompt prefixes to the same prompt cache.',
    },
    serviceTier: {
      description:
        'Use Fireworks Priority serving path for higher reliability during peak traffic.',
    },
    thinking: { description: 'thinking' },
    reasoningHistory: { description: 'reasoningHistory' },
  } satisfies Record<
    keyof FireworksLanguageModelOptions,
    ProviderOptionDefinition
  >,
  embedding: {
    ...compatibleembeddingProviderOptions,
  } satisfies Record<
    keyof FireworksEmbeddingModelOptions,
    ProviderOptionDefinition
  >,
  image: {
    guidance_scale: {
      description:
        'Classifier-free guidance scale for the image diffusion process.',
    },
    num_inference_steps: {
      description:
        'Number of denoising steps for the image generation process.',
    },
    output_format: { description: 'Desired output image format.' },
    webhook_url: {
      description:
        'URL to receive webhook notifications for async Kontext requests.',
    },
    webhook_secret: {
      description: 'Secret for webhook signature verification.',
    },
    prompt_upsampling: {
      description:
        'Whether Fireworks should automatically modify the prompt for more creative generation.',
    },
    safety_tolerance: {
      description: 'Moderation tolerance level for inputs and outputs.',
    },
    cfg_scale: {
      description: 'Guidance scale for legacy image_generation models.',
    },
    steps: {
      description:
        'Number of generation steps for legacy image_generation models.',
    },
  } satisfies Record<
    keyof FireworksImageModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

/** A reasoning effort that Fireworks accepts in `reasoning_effort`. */
type FireworksReasoningEffort =
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

type FireworksLanguageModelEntry = {
  capabilities: {
    language: NonNullable<ModelCapabilities['language']> & {
      structuredOutput: { jsonSchema: boolean };
    };
  };
  providerOptions: { language: Record<string, ModelCapability> };
  requestConfig: {
    language: {
      reasoningEffortMap: Partial<
        Record<FireworksReasoningEffort, FireworksReasoningEffort>
      >;
    };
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
export type FireworksLanguageModelRow = {
  /**
   * The Fireworks APIs whose model ID types list this model ID. Empty: the
   * model ID is only in the catalog. It does not change a request.
   */
  endpoints: readonly ('chat' | 'completion')[];
  image: ModelCapability;
  objectGeneration: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: 'unknown' | false | readonly 'streaming'[];
  /**
   * The reasoning efforts the SDK sends for the portable `reasoning`
   * setting. A level that is not listed is sent as the closest listed effort
   * below it, or else above it.
   */
  reasoningEfforts: readonly FireworksReasoningEffort[];
};

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const languageModelDefinitions = {
  'accounts/fireworks/models/deepseek-v3': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3p3-70b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3p2-3b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3p1-405b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3p1-8b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/mixtral-8x7b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/mixtral-8x22b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/mixtral-8x7b-instruct-hf': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/qwen2p5-coder-32b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/qwen2p5-72b-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/qwen-qwq-32b-preview': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: false,
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/qwen2-vl-72b-instruct': {
    endpoints: ['chat'],
    image: true,
    objectGeneration: true,
    functionTools: false,
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3p2-11b-vision-instruct': {
    endpoints: ['chat'],
    image: true,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/qwq-32b': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: false,
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/yi-large': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/kimi-k2-instruct': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/kimi-k2-thinking': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/kimi-k2p6': {
    endpoints: ['chat'],
    image: true,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/minimax-m2': {
    endpoints: ['chat'],
    image: false,
    objectGeneration: true,
    functionTools: [],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v3-8b-instruct': {
    endpoints: ['completion'],
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/llama-v2-34b-code': {
    endpoints: ['completion'],
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/firefunction-v1': {
    endpoints: [],
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
  'accounts/fireworks/models/deepseek-r1': {
    endpoints: [],
    image: false,
    objectGeneration: true,
    functionTools: false,
    reasoningEfforts: [
      'none',
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  },
} as const satisfies Record<string, FireworksLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(
  row: FireworksLanguageModelRow,
): FireworksLanguageModelEntry {
  return {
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
        reasoning: { support: 'unknown', efforts: [...row.reasoningEfforts] },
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
        Object.keys(fireworksProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
    requestConfig: {
      language: {
        reasoningEffortMap: Object.fromEntries(
          row.reasoningEfforts.map(effort => [effort, effort]),
        ),
      },
    },
  };
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<FireworksLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

// Family rules, used only for model IDs that are not listed in the matrix.
// Model families that always reason and reject reasoning effort 'none'.
const unlistedModelsWithoutNoneReasoningEffort =
  /^(?:gpt-oss|glm-5p3|muse-spark)/;

// Model families that reject reasoning effort 'minimal'.
const unlistedModelsWithoutMinimalReasoningEffort = /^(?:nemotron|inkling)/;

/**
 * Resolves a model ID that is not listed in the matrix to a row. This is the
 * only place that looks at the model ID. Fireworks accepts every reasoning
 * effort for most models, so every effort is sent, except to model families
 * known to reject one.
 */
function getUnlistedLanguageModelRow(
  modelId: string,
): FireworksLanguageModelRow {
  const modelName = modelId.slice(modelId.lastIndexOf('/') + 1);
  return {
    endpoints: [],
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    reasoningEfforts: [
      ...(unlistedModelsWithoutNoneReasoningEffort.test(modelName)
        ? []
        : ['none' as const]),
      ...(unlistedModelsWithoutMinimalReasoningEffort.test(modelName)
        ? []
        : ['minimal' as const]),
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ],
  };
}

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the fallback for unlisted IDs.
 */
export function getFireworksLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(getUnlistedLanguageModelRow(modelId));
}

/**
 * The endpoint an image model is called on:
 *
 * - `workflows`: `/workflows/{model}/text_to_image`.
 * - `workflows_async`: `/workflows/{model}`, then polled with `get_result`.
 * - `image_generation`: `/image_generation/{model}`.
 */
type FireworksImageUrlFormat =
  | 'workflows'
  | 'workflows_async'
  | 'image_generation';

/** One row of the image model matrix. Nothing is derived from the model ID. */
export type FireworksImageModelRow = {
  urlFormat: FireworksImageUrlFormat;
  /**
   * How the output size is set. `true`: an explicit width and height; an
   * aspect ratio is dropped with a warning. `false`: an aspect ratio; a size
   * is dropped with a warning.
   */
  size: boolean;
  /** Accepts an input image (image editing). */
  fileInput: boolean | 'unknown';
  maskInput: boolean | 'unknown';
};

/**
 * Image model matrix: model IDs by capability. To add a model, add a row and
 * fill in every column.
 */
const imageModelDefinitions = {
  'accounts/fireworks/models/flux-1-dev-fp8': {
    urlFormat: 'workflows',
    size: false,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/flux-1-schnell-fp8': {
    urlFormat: 'workflows',
    size: false,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/flux-kontext-pro': {
    urlFormat: 'workflows_async',
    size: false,
    fileInput: true,
    maskInput: false,
  },
  'accounts/fireworks/models/flux-kontext-max': {
    urlFormat: 'workflows_async',
    size: false,
    fileInput: true,
    maskInput: false,
  },
  'accounts/fireworks/models/playground-v2-5-1024px-aesthetic': {
    urlFormat: 'image_generation',
    size: true,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/japanese-stable-diffusion-xl': {
    urlFormat: 'image_generation',
    size: true,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/playground-v2-1024px-aesthetic': {
    urlFormat: 'image_generation',
    size: true,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/SSD-1B': {
    urlFormat: 'image_generation',
    size: true,
    fileInput: false,
    maskInput: false,
  },
  'accounts/fireworks/models/stable-diffusion-xl-1024-v1-0': {
    urlFormat: 'image_generation',
    size: true,
    fileInput: false,
    maskInput: false,
  },
} satisfies Record<string, FireworksImageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createImageModelEntry(row: FireworksImageModelRow) {
  const entry = {
    capabilities: {
      image: {
        sizes: {
          description: row.size
            ? 'Explicit width and height.'
            : 'Aspect ratio; explicit sizes are not supported.',
        },
        fileInput: row.fileInput,
        maskInput: row.maskInput,
        maxImagesPerCall: 1,
        size: row.size,
      },
    },
    providerOptions: {
      image: Object.fromEntries(
        Object.keys(fireworksProviderOptions.image).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
    requestConfig: { image: { urlFormat: row.urlFormat } },
  };
  return entry satisfies ModelEntry<{
    image: { urlFormat: FireworksImageUrlFormat };
  }>;
}

/** Row for every image model ID that is not listed in the matrix. */
const unlistedImageModelRow: FireworksImageModelRow = {
  urlFormat: 'workflows',
  size: false,
  fileInput: 'unknown',
  maskInput: 'unknown',
};

export function getFireworksImageModelEntry(modelId: string) {
  return createImageModelEntry(
    Object.prototype.hasOwnProperty.call(imageModelDefinitions, modelId)
      ? imageModelDefinitions[modelId as keyof typeof imageModelDefinitions]
      : unlistedImageModelRow,
  );
}

type EmbeddingCapabilities = NonNullable<ModelCapabilities['embedding']> & {
  maxTokens: number;
};

/** One row of the embedding model matrix. */
export type FireworksEmbeddingModelRow = {
  defaultDimensions: number;
  maxTokens: number;
  customDimensions: ModelCapability;
};

/**
 * Embedding model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const embeddingModelDefinitions = {
  'nomic-ai/nomic-embed-text-v1.5': {
    defaultDimensions: 768,
    maxTokens: 8192,
    customDimensions: 'unknown',
  },
} satisfies Record<string, FireworksEmbeddingModelRow>;

const embeddingProviderOptions = Object.fromEntries(
  Object.keys(fireworksProviderOptions.embedding).map(key => [
    key,
    'unknown' as const,
  ]),
);

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createEmbeddingModelEntry(row: FireworksEmbeddingModelRow) {
  const embedding: EmbeddingCapabilities = {
    defaultDimensions: row.defaultDimensions,
    maxTokens: row.maxTokens,
    customDimensions: row.customDimensions,
  };
  return {
    capabilities: { embedding },
    providerOptions: { embedding: embeddingProviderOptions },
  } satisfies ModelEntry;
}

export function getFireworksEmbeddingModelEntry(modelId: string): ModelEntry {
  return Object.prototype.hasOwnProperty.call(
    embeddingModelDefinitions,
    modelId,
  )
    ? createEmbeddingModelEntry(
        embeddingModelDefinitions[
          modelId as keyof typeof embeddingModelDefinitions
        ],
      )
    : // Unlisted model IDs declare no embedding capabilities.
      {
        capabilities: {},
        providerOptions: { embedding: embeddingProviderOptions },
      };
}

export const fireworksModelCatalog = Object.fromEntries([
  ...Object.entries(listedLanguageModelEntries),
  ...Object.keys(imageModelDefinitions).map(
    id => [id, getFireworksImageModelEntry(id)] as const,
  ),
  ...Object.keys(embeddingModelDefinitions).map(
    id => [id, getFireworksEmbeddingModelEntry(id)] as const,
  ),
]);

export const fireworksStabilityModelCatalog = Object.fromEntries(
  [
    'accounts/stability/models/sd3-turbo',
    'accounts/stability/models/sd3-medium',
    'accounts/stability/models/sd3',
  ].map(id => [id, getFireworksImageModelEntry(id)]),
);

type FireworksEndpointModelId<Endpoint extends 'chat' | 'completion'> = {
  [ModelId in keyof typeof languageModelDefinitions]: Endpoint extends (typeof languageModelDefinitions)[ModelId]['endpoints'][number]
    ? ModelId
    : never;
}[keyof typeof languageModelDefinitions];

/** Known model IDs, derived from the declarations used to build the catalog. */
export type FireworksModelIds = {
  chat: FireworksEndpointModelId<'chat'>;
  completion: FireworksEndpointModelId<'completion'>;
  embedding: keyof typeof embeddingModelDefinitions;
  image: keyof typeof imageModelDefinitions;
};

export { languageModelDefinitions as fireworksLanguageModelDefinitions };
