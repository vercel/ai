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
import type { TogetherAIImageModelOptions } from './togetherai-image-model-options';
import type { TogetherAIRerankingModelOptions } from './reranking/togetherai-reranking-model-options';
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
export const togetherAIProviderOptions = {
  embedding: compatibleembeddingProviderOptions,
  language: compatiblelanguageProviderOptions,
  image: {
    steps: {
      description:
        'Number of generation steps. Higher values can improve quality.',
    },
    guidance: { description: 'Guidance scale for image generation.' },
    negative_prompt: { description: 'Negative prompt to guide what to avoid.' },
    disable_safety_checker: {
      description:
        'Disable the safety checker for image generation. When true, the API will not reject images flagged as potentially NSFW. Not available for Flux Schnell Free and Flux Pro models.',
    },
  } satisfies Record<
    keyof TogetherAIImageModelOptions,
    ProviderOptionDefinition
  >,
  reranking: {
    rankFields: {
      description:
        'List of keys in the JSON Object document to rank by. Defaults to use all supplied keys for ranking.',
    },
  } satisfies Record<
    keyof TogetherAIRerankingModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

type FunctionTools = 'unknown' | false | readonly 'streaming'[];

function toolCapabilities(functionTools: FunctionTools) {
  return {
    usage: functionTools === 'unknown' ? 'unknown' : functionTools !== false,
    streaming:
      functionTools === 'unknown'
        ? 'unknown'
        : functionTools !== false && functionTools.includes('streaming'),
  } as const;
}

// Language models

/**
 * One row of the language model matrix. Core capability cells are required;
 * optional audit fields remain undeclared when access prevented verification.
 * Nothing is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 */
export type TogetherAILanguageModelRow = {
  /**
   * The Together AI APIs whose model ID types list this model ID. Empty: the
   * model ID is not in the model ID types. It does not change a request.
   */
  endpoints: readonly ('chat' | 'completion')[];
  /**
   * `false`: the model ID is known only for its request behavior and stays
   * out of the exported catalog and the generated documentation.
   */
  inCatalog: boolean;
  image: ModelCapability;
  objectGeneration: ModelCapability;
  /**
   * `false`: the model does not call function tools. Otherwise it does, and
   * the list holds what it supports on top of that: `streaming` means it
   * also calls tools in a streamed response. `'unknown'`: not documented.
   */
  functionTools: FunctionTools;
  /**
   * Verified to honor `response_format: { type: 'json_schema' }`. `false`:
   * the request uses `json_object` and the schema is dropped, so probe a
   * model with a schema-only enum value before setting this to `true`.
   */
  jsonSchema: boolean;
  /** Audit overrides; omitted fields retain undeclared historical metadata. */
  audio?: ModelCapability;
  reasoning?: ModelCapability;
  sampling?: NonNullable<ModelCapabilities['language']>['sampling'];
  providerOptions?: Partial<
    Record<keyof typeof togetherAIProviderOptions.language, ModelCapability>
  >;
};

const acceptedSetting = {
  condition:
    'The API accepts this setting; its effect was not independently verified by the audit.',
} as const;

/**
 * Language model matrix: model IDs by capability. To add a model, add a row
 * with its core capabilities and any verified audit fields.
 */
const languageModelDefinitions = {
  'moonshotai/Kimi-K2.5': {
    endpoints: ['chat'],
    inCatalog: true,
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'Qwen/Qwen3.5-397B-A17B': {
    endpoints: ['chat'],
    inCatalog: true,
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'MiniMaxAI/MiniMax-M2.5': {
    endpoints: ['chat'],
    inCatalog: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'zai-org/GLM-5': {
    endpoints: ['chat'],
    inCatalog: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'deepseek-ai/DeepSeek-V3.1': {
    endpoints: ['chat'],
    inCatalog: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'openai/gpt-oss-120b': {
    endpoints: ['chat'],
    inCatalog: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: true,
    audio: false,
    reasoning: true,
    sampling: {
      temperature: acceptedSetting,
      topP: acceptedSetting,
      logprobs: {
        condition:
          'Set boolean logprobs through providerOptions.togetherai.logprobs; integer values are rejected.',
      },
    },
    providerOptions: {
      user: acceptedSetting,
      reasoningEffort: acceptedSetting,
      textVerbosity: acceptedSetting,
      strictJsonSchema: true,
      echo: false,
      logitBias: false,
      suffix: false,
    },
  },
  'openai/gpt-oss-20b': {
    endpoints: ['chat'],
    inCatalog: true,
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8': {
    endpoints: ['chat'],
    inCatalog: true,
    image: true,
    objectGeneration: true,
    functionTools: ['streaming'],
    jsonSchema: false,
  },
  'meta-llama/Llama-3.3-70B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3.1-405B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3-8B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3-70B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Llama-3.2-3B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3-8B-Instruct-Lite': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Meta-Llama-3-70B-Instruct-Lite': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Llama-3-8b-chat-hf': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Llama-3-70b-chat-hf': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'nvidia/Llama-3.1-Nemotron-70B-Instruct-HF': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Qwen/Qwen2.5-Coder-32B-Instruct': {
    endpoints: ['chat', 'completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Qwen/QwQ-32B-Preview': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'microsoft/WizardLM-2-8x22B': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'google/gemma-2-27b-it': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'google/gemma-2-9b-it': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'databricks/dbrx-instruct': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'deepseek-ai/deepseek-llm-67b-chat': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'deepseek-ai/DeepSeek-V3': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'deepseek-ai/DeepSeek-V4-Flash-0731': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'google/gemma-2b-it': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Gryphe/MythoMax-L2-13b': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Llama-2-13b-chat-hf': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mistral-7B-Instruct-v0.1': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mistral-7B-Instruct-v0.2': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mistral-7B-Instruct-v0.3': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mixtral-8x7B-Instruct-v0.1': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mixtral-8x22B-Instruct-v0.1': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'NousResearch/Nous-Hermes-2-Mixtral-8x7B-DPO': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Qwen/Qwen2.5-7B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Qwen/Qwen2.5-72B-Instruct-Turbo': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Qwen/Qwen2-72B-Instruct': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'upstage/SOLAR-10.7B-Instruct-v1.0': {
    endpoints: ['chat'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'meta-llama/Llama-2-70b-hf': {
    endpoints: ['completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mistral-7B-v0.1': {
    endpoints: ['completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'mistralai/Mixtral-8x7B-v0.1': {
    endpoints: ['completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'Meta-Llama/Llama-Guard-7b': {
    endpoints: ['completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'codellama/CodeLlama-34b-Instruct-hf': {
    endpoints: ['completion'],
    inCatalog: true,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: false,
  },
  'deepseek-ai/DeepSeek-V4.1-Flash': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'deepseek-ai/DeepSeek-V4.1-Flash-1017': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'zai-org/GLM-5.2': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'zai-org/GLM-5.3-Flash': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'moonshotai/Kimi-K3': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
  'MiniMaxAI/MiniMax-M3.1-Flash': {
    endpoints: [],
    inCatalog: false,
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
    jsonSchema: true,
  },
} as const satisfies Record<string, TogetherAILanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: TogetherAILanguageModelRow) {
  const entry = {
    capabilities: {
      language: {
        inputs: { image: row.image, audio: row.audio ?? 'unknown' },
        objectGeneration: row.objectGeneration,
        tools: toolCapabilities(row.functionTools),
        reasoning: { support: row.reasoning ?? 'unknown' },
        sampling: row.sampling ?? {
          temperature: 'unknown',
          topP: 'unknown',
          logprobs: 'unknown',
        },
        structuredOutput: { jsonSchema: row.jsonSchema },
      },
    },
    providerOptions: {
      language: Object.fromEntries(
        (
          Object.keys(
            togetherAIProviderOptions.language,
          ) as (keyof typeof togetherAIProviderOptions.language)[]
        ).map(key => [key, row.providerOptions?.[key] ?? 'unknown']),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

const languageModelRows = Object.entries<TogetherAILanguageModelRow>(
  languageModelDefinitions,
);

const listedLanguageModelEntries = Object.fromEntries(
  languageModelRows.map(([modelId, row]) => [
    modelId,
    createLanguageModelEntry(row),
  ]),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: TogetherAILanguageModelRow = {
  endpoints: [],
  inCatalog: false,
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
  jsonSchema: false,
};

export function getTogetherAILanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}

// Image models

/**
 * One row of the image model matrix. Nothing is derived from the model ID. A
 * description of the editing mode only exists on a model that edits images.
 */
export type TogetherAIImageModelRow = {
  /** Listed in the image model ID type. It does not change a request. */
  inModelIdType: boolean;
  /**
   * A diffusion model, which accepts the image provider options. `false`:
   * the provider options are not sent.
   */
  diffusion: boolean;
  maskInput: ModelCapability;
} & (
  | {
      /** `false`: the model does not take an input image. */
      fileInput: false | 'unknown';
    }
  | {
      /** The model takes an input image to edit. */
      fileInput: true;
      /** Editing mode in the generated documentation. `false`: none. */
      editingDescription: string | false;
    }
);

/**
 * Image model matrix: model IDs by capability. To add a model, add a row and
 * fill in every column.
 */
const imageModelDefinitions = {
  'stabilityai/stable-diffusion-xl-base-1.0': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-dev': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-dev-lora': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-schnell': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-canny': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: false,
  },
  'black-forest-labs/FLUX.1-depth': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: false,
  },
  'black-forest-labs/FLUX.1-redux': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: false,
  },
  'black-forest-labs/FLUX.1.1-pro': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-pro': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-schnell-Free': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'black-forest-labs/FLUX.1-kontext-pro': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: 'Production quality, balanced speed',
  },
  'black-forest-labs/FLUX.1-kontext-max': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: 'Maximum image fidelity',
  },
  'black-forest-labs/FLUX.1-kontext-dev': {
    inModelIdType: true,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: 'Development and experimentation',
  },
  'black-forest-labs/FLUX.2-pro': {
    inModelIdType: false,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription: 'High fidelity single-image editing',
  },
  'black-forest-labs/FLUX.2-flex': {
    inModelIdType: false,
    diffusion: true,
    maskInput: false,
    fileInput: true,
    editingDescription:
      'Single-image editing with adjustable steps and guidance',
  },
  'black-forest-labs/FLUX.2-dev': {
    inModelIdType: false,
    diffusion: true,
    maskInput: false,
    fileInput: false,
  },
  'google/gemini-3-pro-image': {
    inModelIdType: false,
    diffusion: false,
    maskInput: false,
    fileInput: false,
  },
} as const satisfies Record<string, TogetherAIImageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createImageModelEntry(row: TogetherAIImageModelRow) {
  const entry = {
    capabilities: {
      image: {
        sizes: {
          description:
            'Explicit width and height; accepted dimensions depend on the model.',
        },
        fileInput: row.fileInput,
        maskInput: row.maskInput,
        maxImagesPerCall: 1,
        diffusion: row.diffusion,
        ...(row.fileInput === true && row.editingDescription !== false
          ? { editingDescription: row.editingDescription }
          : {}),
      },
    },
    providerOptions: {
      image: Object.fromEntries(
        Object.keys(togetherAIProviderOptions.image).map(key => [
          key,
          row.diffusion,
        ]),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

/** Row for every image model ID that is not listed in the matrix. */
const unlistedImageModelRow: TogetherAIImageModelRow = {
  inModelIdType: false,
  diffusion: true,
  maskInput: 'unknown',
  fileInput: 'unknown',
};

export function getTogetherAIImageModelEntry(modelId: string) {
  return createImageModelEntry(
    Object.prototype.hasOwnProperty.call(imageModelDefinitions, modelId)
      ? imageModelDefinitions[modelId as keyof typeof imageModelDefinitions]
      : unlistedImageModelRow,
  );
}

// Embedding models

/**
 * One row of the embedding model matrix. Nothing is derived from the model
 * ID. Only a documented model has dimensions and a token limit.
 */
export type TogetherAIEmbeddingModelRow =
  | {
      /** `false`: no embedding capabilities are declared for the model. */
      documented: false;
    }
  | {
      documented: true;
      defaultDimensions: number;
      /** Maximum input tokens. */
      maxTokens: number;
    };

/**
 * Embedding model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const embeddingModelDefinitions = {
  'togethercomputer/m2-bert-80M-2k-retrieval': { documented: false },
  'togethercomputer/m2-bert-80M-32k-retrieval': { documented: false },
  'togethercomputer/m2-bert-80M-8k-retrieval': { documented: false },
  'WhereIsAI/UAE-Large-V1': { documented: false },
  'BAAI/bge-large-en-v1.5': {
    documented: true,
    defaultDimensions: 1024,
    maxTokens: 512,
  },
  'Alibaba-NLP/gte-modernbert-base': {
    documented: true,
    defaultDimensions: 768,
    maxTokens: 8192,
  },
  'intfloat/multilingual-e5-large-instruct': {
    documented: true,
    defaultDimensions: 1024,
    maxTokens: 514,
  },
  'BAAI/bge-base-en-v1.5': { documented: false },
  'sentence-transformers/msmarco-bert-base-dot-v5': { documented: false },
  'bert-base-uncased': { documented: false },
} as const satisfies Record<string, TogetherAIEmbeddingModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createEmbeddingModelEntry(row: TogetherAIEmbeddingModelRow) {
  return {
    capabilities: {
      ...(row.documented
        ? {
            embedding: {
              defaultDimensions: row.defaultDimensions,
              customDimensions: 'unknown' as const,
              ...{ maxTokens: row.maxTokens },
            },
          }
        : {}),
    },
    providerOptions: {
      embedding: Object.fromEntries(
        Object.keys(togetherAIProviderOptions.embedding).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } satisfies ModelEntry;
}

/** Row for every embedding model ID that is not listed in the matrix. */
const unlistedEmbeddingModelRow: TogetherAIEmbeddingModelRow = {
  documented: false,
};

export function getTogetherAIEmbeddingModelEntry(modelId: string) {
  return createEmbeddingModelEntry(
    Object.prototype.hasOwnProperty.call(embeddingModelDefinitions, modelId)
      ? embeddingModelDefinitions[
          modelId as keyof typeof embeddingModelDefinitions
        ]
      : unlistedEmbeddingModelRow,
  );
}

// Reranking models

const rerankingModelIds = [
  'Salesforce/Llama-Rank-v1',
  'mixedbread-ai/Mxbai-Rerank-Large-V2',
] as const;
export function getTogetherAIRerankingModelEntry(_modelId: string) {
  return {
    capabilities: {
      reranking: { documents: { text: true, object: true }, topN: true },
    },
    providerOptions: {
      reranking: Object.fromEntries(
        Object.keys(togetherAIProviderOptions.reranking).map(key => [
          key,
          true,
        ]),
      ),
    },
  } satisfies ModelEntry;
}
/** Availability observed by provider-audit-run-togetherai-20261203235310002397. */
const auditedAvailability = {
  active: {
    status: 'active',
    reason: 'The model accepted requests in the December 3, 2026 audit.',
  },
  deprecated: {
    status: 'deprecated',
    reason:
      'The audit returned HTTP 404 model_not_available. Historical capabilities are retained for compatibility.',
  },
  dedicatedRequired: {
    status: 'dedicated',
    reason: 'Not available serverless; create and start a dedicated endpoint.',
  },
  dedicatedStopped: {
    status: 'dedicated',
    reason: 'The dedicated endpoint was not running during the audit.',
  },
  privacyBlocked: {
    status: 'access-restricted',
    reason:
      'The audit was blocked by the organization third-party data sharing setting.',
  },
  serviceUnavailable: {
    status: 'unavailable',
    reason:
      'The audit returned HTTP 503 Service unavailable; retirement was not established.',
  },
  endpointUnconfigured: {
    status: 'unavailable',
    reason:
      'The endpoint had no deployments configured for routing during the audit.',
  },
} as const;

type TogetherAIModelAvailability =
  (typeof auditedAvailability)[keyof typeof auditedAvailability];

export const togetheraiModelAvailability: Readonly<
  Record<string, TogetherAIModelAvailability>
> = {
  'moonshotai/Kimi-K2.5': auditedAvailability.dedicatedRequired,
  'Qwen/Qwen3.5-397B-A17B': auditedAvailability.dedicatedRequired,
  'MiniMaxAI/MiniMax-M2.5': auditedAvailability.dedicatedRequired,
  'zai-org/GLM-5': auditedAvailability.dedicatedRequired,
  'deepseek-ai/DeepSeek-V3.1': auditedAvailability.dedicatedRequired,
  'openai/gpt-oss-120b': auditedAvailability.active,
  'openai/gpt-oss-20b': auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-3.3-70B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3.1-405B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3-8B-Instruct-Turbo': auditedAvailability.deprecated,
  'meta-llama/Meta-Llama-3-70B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-3.2-3B-Instruct-Turbo':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3-8B-Instruct-Lite':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Meta-Llama-3-70B-Instruct-Lite':
    auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-3-8b-chat-hf': auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-3-70b-chat-hf': auditedAvailability.dedicatedRequired,
  'nvidia/Llama-3.1-Nemotron-70B-Instruct-HF':
    auditedAvailability.dedicatedRequired,
  'Qwen/Qwen2.5-Coder-32B-Instruct': auditedAvailability.dedicatedRequired,
  'Qwen/QwQ-32B-Preview': auditedAvailability.dedicatedRequired,
  'microsoft/WizardLM-2-8x22B': auditedAvailability.dedicatedRequired,
  'google/gemma-2-27b-it': auditedAvailability.dedicatedRequired,
  'google/gemma-2-9b-it': auditedAvailability.dedicatedStopped,
  'databricks/dbrx-instruct': auditedAvailability.deprecated,
  'deepseek-ai/deepseek-llm-67b-chat': auditedAvailability.dedicatedRequired,
  'deepseek-ai/DeepSeek-V3': auditedAvailability.serviceUnavailable,
  'deepseek-ai/DeepSeek-V4-Flash-0731':
    auditedAvailability.endpointUnconfigured,
  'google/gemma-2b-it': auditedAvailability.dedicatedRequired,
  'Gryphe/MythoMax-L2-13b': auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-2-13b-chat-hf': auditedAvailability.dedicatedRequired,
  'mistralai/Mistral-7B-Instruct-v0.1': auditedAvailability.dedicatedRequired,
  'mistralai/Mistral-7B-Instruct-v0.2': auditedAvailability.dedicatedRequired,
  'mistralai/Mistral-7B-Instruct-v0.3': auditedAvailability.dedicatedRequired,
  'mistralai/Mixtral-8x7B-Instruct-v0.1': auditedAvailability.dedicatedRequired,
  'mistralai/Mixtral-8x22B-Instruct-v0.1': auditedAvailability.dedicatedStopped,
  'NousResearch/Nous-Hermes-2-Mixtral-8x7B-DPO':
    auditedAvailability.dedicatedRequired,
  'Qwen/Qwen2.5-7B-Instruct-Turbo': auditedAvailability.dedicatedRequired,
  'Qwen/Qwen2.5-72B-Instruct-Turbo': auditedAvailability.dedicatedRequired,
  'Qwen/Qwen2-72B-Instruct': auditedAvailability.dedicatedRequired,
  'upstage/SOLAR-10.7B-Instruct-v1.0': auditedAvailability.dedicatedRequired,
  'meta-llama/Llama-2-70b-hf': auditedAvailability.dedicatedRequired,
  'mistralai/Mistral-7B-v0.1': auditedAvailability.dedicatedRequired,
  'mistralai/Mixtral-8x7B-v0.1': auditedAvailability.dedicatedRequired,
  'Meta-Llama/Llama-Guard-7b': auditedAvailability.dedicatedRequired,
  'codellama/CodeLlama-34b-Instruct-hf': auditedAvailability.dedicatedRequired,
  'stabilityai/stable-diffusion-xl-base-1.0':
    auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.1-dev': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-dev-lora': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-schnell': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-canny': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-depth': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-redux': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1.1-pro': auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.1-pro': auditedAvailability.deprecated,
  'black-forest-labs/FLUX.1-schnell-Free':
    auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.1-kontext-pro': auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.1-kontext-max': auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.1-kontext-dev': auditedAvailability.dedicatedRequired,
  'togethercomputer/m2-bert-80M-2k-retrieval':
    auditedAvailability.dedicatedRequired,
  'togethercomputer/m2-bert-80M-32k-retrieval':
    auditedAvailability.dedicatedRequired,
  'togethercomputer/m2-bert-80M-8k-retrieval':
    auditedAvailability.dedicatedRequired,
  'WhereIsAI/UAE-Large-V1': auditedAvailability.dedicatedRequired,
  'BAAI/bge-large-en-v1.5': auditedAvailability.dedicatedRequired,
  'Alibaba-NLP/gte-modernbert-base': auditedAvailability.dedicatedRequired,
  'intfloat/multilingual-e5-large-instruct':
    auditedAvailability.dedicatedRequired,
  'BAAI/bge-base-en-v1.5': auditedAvailability.dedicatedRequired,
  'sentence-transformers/msmarco-bert-base-dot-v5':
    auditedAvailability.dedicatedRequired,
  'bert-base-uncased': auditedAvailability.dedicatedRequired,
  'Salesforce/Llama-Rank-v1': auditedAvailability.dedicatedRequired,
  'mixedbread-ai/Mxbai-Rerank-Large-V2': auditedAvailability.dedicatedRequired,
  'black-forest-labs/FLUX.2-pro': auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.2-flex': auditedAvailability.privacyBlocked,
  'black-forest-labs/FLUX.2-dev': auditedAvailability.privacyBlocked,
  'google/gemini-3-pro-image': auditedAvailability.privacyBlocked,
};

/** Availability table generated alongside the capability documentation. */
export const togetheraiAvailabilityCatalog = Object.fromEntries(
  Object.entries(togetheraiModelAvailability).map(([id, availability]) => [
    id,
    { capabilities: { availability } },
  ]),
);

export const togetheraiModelCatalog = Object.fromEntries(
  [
    ...languageModelRows
      .filter(([, row]) => row.inCatalog)
      .map(
        ([modelId]) => [modelId, listedLanguageModelEntries[modelId]] as const,
      ),
    ...Object.keys(imageModelDefinitions).map(
      id => [id, getTogetherAIImageModelEntry(id)] as const,
    ),
    ...Object.keys(embeddingModelDefinitions).map(
      id => [id, getTogetherAIEmbeddingModelEntry(id)] as const,
    ),
    ...rerankingModelIds.map(
      id => [id, getTogetherAIRerankingModelEntry(id)] as const,
    ),
  ].map(
    ([modelId, entry]) =>
      [
        modelId,
        {
          ...entry,
          availability: togetheraiModelAvailability[modelId],
        },
      ] as const,
  ),
);

type TogetherAIEndpointModelId<Endpoint extends 'chat' | 'completion'> = {
  [ModelId in keyof typeof languageModelDefinitions]: Endpoint extends (typeof languageModelDefinitions)[ModelId]['endpoints'][number]
    ? ModelId
    : never;
}[keyof typeof languageModelDefinitions];

/** Known model IDs, derived from the declarations used to build the catalog. */
export type TogetherAIModelIds = {
  chat: TogetherAIEndpointModelId<'chat'>;
  completion: TogetherAIEndpointModelId<'completion'>;
  embedding: keyof typeof embeddingModelDefinitions;
  image: {
    [ModelId in keyof typeof imageModelDefinitions]: (typeof imageModelDefinitions)[ModelId]['inModelIdType'] extends true
      ? ModelId
      : never;
  }[keyof typeof imageModelDefinitions];
  reranking: (typeof rerankingModelIds)[number];
};

export { languageModelDefinitions as togetherAILanguageModelDefinitions };
