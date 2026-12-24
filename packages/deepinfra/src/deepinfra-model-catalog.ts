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
import type { DeepInfraImageModelOptions } from './deepinfra-image-model-options';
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
export const deepInfraProviderOptions = {
  embedding: compatibleembeddingProviderOptions,
  language: compatiblelanguageProviderOptions,
  image: {
    negative_prompt: { description: 'negative_prompt' },
    num_inference_steps: { description: 'num_inference_steps' },
    guidance_scale: { description: 'guidance_scale' },
    guidance: { description: 'guidance' },
    response_format: { description: 'response_format' },
    quality: { description: 'quality' },
    style: { description: 'style' },
    user: { description: 'user' },
  } satisfies Record<
    keyof DeepInfraImageModelOptions,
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
 * One row of the language model matrix. Every capability that differs between
 * models is one flat cell, and every listed model fills in every cell. Nothing
 * is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 */
export type DeepInfraLanguageModelRow = {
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
  '01-ai/Yi-34B-Chat': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Austism/chronos-hermes-13b-v2': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'bigcode/starcoder2-15b-instruct-v0.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'bigcode/starcoder2-15b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'codellama/CodeLlama-34b-Instruct-hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'codellama/CodeLlama-70b-Instruct-hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'cognitivecomputations/dolphin-2.6-mixtral-8x7b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'cognitivecomputations/dolphin-2.9.1-llama-3-70b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'databricks/dbrx-instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepinfra/airoboros-70b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'deepseek-ai/DeepSeek-V3': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'deepseek-ai/DeepSeek-R1': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'deepseek-ai/DeepSeek-R1-Distill-Llama-70B': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'deepseek-ai/DeepSeek-R1-Turbo': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'google/codegemma-7b-it': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'google/gemma-1.1-7b-it': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'google/gemma-2-27b-it': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'google/gemma-2-9b-it': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'Gryphe/MythoMax-L2-13b-turbo': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Gryphe/MythoMax-L2-13b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'HuggingFaceH4/zephyr-orpo-141b-A35b-v0.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'KoboldAI/LLaMA2-13B-Tiefighter': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'lizpreciatior/lzlv_70b_fp16_hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mattshumer/Reflection-Llama-3.1-70B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-2-13b-chat-hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-2-70b-chat-hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-2-7b-chat-hf': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-3.2-11B-Vision-Instruct': {
    image: true,
    objectGeneration: true,
    functionTools: false,
  },
  'meta-llama/Llama-3.2-1B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-3.2-3B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Llama-3.2-90B-Vision-Instruct': {
    image: true,
    objectGeneration: true,
    functionTools: false,
  },
  'meta-llama/Llama-3.3-70B-Instruct-Turbo': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Llama-3.3-70B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8': {
    image: true,
    objectGeneration: false,
    functionTools: false,
  },
  'meta-llama/Llama-4-Scout-17B-16E-Instruct': {
    image: true,
    objectGeneration: false,
    functionTools: false,
  },
  'meta-llama/Meta-Llama-3-70B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Meta-Llama-3-8B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'meta-llama/Meta-Llama-3.1-405B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Meta-Llama-3.1-70B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo': {
    image: false,
    objectGeneration: true,
    functionTools: [],
  },
  'meta-llama/Meta-Llama-3.1-8B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'microsoft/Phi-3-medium-4k-instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'microsoft/WizardLM-2-7B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'microsoft/WizardLM-2-8x22B': {
    image: false,
    objectGeneration: false,
    functionTools: false,
  },
  'mistralai/Mistral-7B-Instruct-v0.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mistral-7B-Instruct-v0.2': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mistral-7B-Instruct-v0.3': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mistral-Nemo-Instruct-2407': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mixtral-8x22B-Instruct-v0.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mixtral-8x22B-v0.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'mistralai/Mixtral-8x7B-Instruct-v0.1': {
    image: false,
    objectGeneration: true,
    functionTools: [],
  },
  'NousResearch/Hermes-3-Llama-3.1-405B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'nvidia/Llama-3.1-Nemotron-70B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: [],
  },
  'nvidia/Nemotron-4-340B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'openbmb/MiniCPM-Llama3-V-2_5': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'openchat/openchat_3.5': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'openchat/openchat-3.6-8b': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Phind/Phind-CodeLlama-34B-v2': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2-72B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2-7B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: false,
  },
  'Qwen/Qwen2.5-72B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: ['streaming'],
  },
  'Qwen/Qwen2.5-7B-Instruct': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/Qwen2.5-Coder-32B-Instruct': {
    image: false,
    objectGeneration: true,
    functionTools: false,
  },
  'Qwen/Qwen2.5-Coder-7B': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Qwen/QwQ-32B-Preview': {
    image: false,
    objectGeneration: true,
    functionTools: false,
  },
  'Sao10K/L3-70B-Euryale-v2.1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Sao10K/L3-8B-Lunaris-v1': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
  'Sao10K/L3.1-70B-Euryale-v2.2': {
    image: 'unknown',
    objectGeneration: 'unknown',
    functionTools: 'unknown',
  },
} satisfies Record<string, DeepInfraLanguageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createLanguageModelEntry(row: DeepInfraLanguageModelRow) {
  const entry = {
    capabilities: {
      language: {
        inputs: { image: row.image, audio: 'unknown' },
        objectGeneration: row.objectGeneration,
        tools: toolCapabilities(row.functionTools),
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
        Object.keys(deepInfraProviderOptions.language).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } as const;
  return entry satisfies ModelEntry;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries<DeepInfraLanguageModelRow>(languageModelDefinitions).map(
    ([modelId, row]) => [modelId, createLanguageModelEntry(row)],
  ),
);

/** Row for every language model ID that is not listed in the matrix. */
const unlistedLanguageModelRow: DeepInfraLanguageModelRow = {
  image: 'unknown',
  objectGeneration: 'unknown',
  functionTools: 'unknown',
};

export function getDeepInfraLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : createLanguageModelEntry(unlistedLanguageModelRow);
}

// Image models

/** One row of the image model matrix. Nothing is derived from the model ID. */
export type DeepInfraImageModelRow = {
  /** Listed in the image model ID type. It does not change a request. */
  inModelIdType: boolean;
  fileInput: boolean | 'unknown';
  maskInput: boolean | 'unknown';
  /**
   * How the output size is given, for the generated documentation.
   * `'unknown'`: not documented.
   */
  dimensionSpecification: 'Size' | 'Aspect Ratio' | 'unknown';
  /** Notes for the generated documentation. `false`: none. */
  notes: string | false;
};

/**
 * Image model matrix: model IDs by capability. To add a model, add a row and
 * fill in every column.
 */
const imageModelDefinitions = {
  'stabilityai/sd3.5': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Aspect Ratio',
    notes: 'Premium quality base model, 8B parameters',
  },
  'black-forest-labs/FLUX-1.1-pro': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Latest state-of-art model with superior prompt following',
  },
  'black-forest-labs/FLUX-1-schnell': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Fast generation in 1-4 steps',
  },
  'black-forest-labs/FLUX-1-dev': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Optimized for anatomical accuracy',
  },
  'black-forest-labs/FLUX-pro': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Flagship Flux model',
  },
  'black-forest-labs/FLUX.1-Kontext-dev': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Image editing and transformation model',
  },
  'black-forest-labs/FLUX.1-Kontext-pro': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Size',
    notes: 'Professional image editing and transformation',
  },
  'stabilityai/sd3.5-medium': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Aspect Ratio',
    notes: 'Balanced 2.5B parameter model',
  },
  'stabilityai/sdxl-turbo': {
    inModelIdType: true,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'Aspect Ratio',
    notes: 'Optimized for fast generation',
  },
  'Qwen/Qwen-Image-Edit': {
    inModelIdType: false,
    fileInput: true,
    maskInput: true,
    dimensionSpecification: 'unknown',
    notes: false,
  },
} as const satisfies Record<string, DeepInfraImageModelRow>;

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createImageModelEntry(row: DeepInfraImageModelRow) {
  return {
    capabilities: {
      image: {
        sizes: {
          description:
            'Explicit size or aspect ratio; accepted dimensions depend on the model.',
        },
        fileInput: row.fileInput,
        maskInput: row.maskInput,
        maxImagesPerCall: 1,
        ...(row.dimensionSpecification !== 'unknown'
          ? { dimensionSpecification: row.dimensionSpecification }
          : {}),
        ...(row.notes !== false ? { notes: row.notes } : {}),
      },
    },
    providerOptions: {
      image: Object.fromEntries(
        Object.keys(deepInfraProviderOptions.image).map(key => [
          key,
          'unknown' as const,
        ]),
      ),
    },
  } satisfies ModelEntry;
}

/** Row for every image model ID that is not listed in the matrix. */
const unlistedImageModelRow: DeepInfraImageModelRow = {
  inModelIdType: false,
  fileInput: 'unknown',
  maskInput: 'unknown',
  dimensionSpecification: 'unknown',
  notes: false,
};

export function getDeepInfraImageModelEntry(modelId: string) {
  return createImageModelEntry(
    Object.prototype.hasOwnProperty.call(imageModelDefinitions, modelId)
      ? imageModelDefinitions[modelId as keyof typeof imageModelDefinitions]
      : unlistedImageModelRow,
  );
}

// Embedding models

/**
 * One row of the embedding model matrix. Nothing is derived from the model
 * ID.
 */
export type DeepInfraEmbeddingModelRow = {
  defaultDimensions: number;
  /** Maximum input tokens. */
  maxTokens: number;
};

/**
 * Embedding model matrix: model IDs by capability. To add a model, add a row
 * and fill in every column.
 */
const embeddingModelDefinitions = {
  'BAAI/bge-base-en-v1.5': {
    defaultDimensions: 768,
    maxTokens: 512,
  },
  'BAAI/bge-large-en-v1.5': {
    defaultDimensions: 1024,
    maxTokens: 512,
  },
  'BAAI/bge-m3': {
    defaultDimensions: 1024,
    maxTokens: 8192,
  },
  'intfloat/e5-base-v2': {
    defaultDimensions: 768,
    maxTokens: 512,
  },
  'intfloat/e5-large-v2': {
    defaultDimensions: 1024,
    maxTokens: 512,
  },
  'intfloat/multilingual-e5-large': {
    defaultDimensions: 1024,
    maxTokens: 512,
  },
  'sentence-transformers/all-MiniLM-L12-v2': {
    defaultDimensions: 384,
    maxTokens: 256,
  },
  'sentence-transformers/all-MiniLM-L6-v2': {
    defaultDimensions: 384,
    maxTokens: 256,
  },
  'sentence-transformers/all-mpnet-base-v2': {
    defaultDimensions: 768,
    maxTokens: 384,
  },
  'sentence-transformers/clip-ViT-B-32': {
    defaultDimensions: 512,
    maxTokens: 77,
  },
  'sentence-transformers/clip-ViT-B-32-multilingual-v1': {
    defaultDimensions: 512,
    maxTokens: 77,
  },
  'sentence-transformers/multi-qa-mpnet-base-dot-v1': {
    defaultDimensions: 768,
    maxTokens: 512,
  },
  'sentence-transformers/paraphrase-MiniLM-L6-v2': {
    defaultDimensions: 384,
    maxTokens: 128,
  },
  'shibing624/text2vec-base-chinese': {
    defaultDimensions: 768,
    maxTokens: 512,
  },
  'thenlper/gte-base': {
    defaultDimensions: 768,
    maxTokens: 512,
  },
  'thenlper/gte-large': {
    defaultDimensions: 1024,
    maxTokens: 512,
  },
} satisfies Record<string, DeepInfraEmbeddingModelRow>;

const embeddingProviderOptions = Object.fromEntries(
  Object.keys(deepInfraProviderOptions.embedding).map(key => [
    key,
    'unknown' as const,
  ]),
);

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createEmbeddingModelEntry(row: DeepInfraEmbeddingModelRow) {
  return {
    capabilities: {
      embedding: {
        defaultDimensions: row.defaultDimensions,
        ...{ maxTokens: row.maxTokens },
        customDimensions: 'unknown' as const,
      },
    },
    providerOptions: { embedding: embeddingProviderOptions },
  } satisfies ModelEntry;
}

export function getDeepInfraEmbeddingModelEntry(modelId: string): ModelEntry {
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

export const deepInfraModelCatalog = Object.fromEntries([
  ...Object.entries(listedLanguageModelEntries),
  ...Object.keys(imageModelDefinitions).map(
    id => [id, getDeepInfraImageModelEntry(id)] as const,
  ),
  ...Object.keys(embeddingModelDefinitions).map(
    id => [id, getDeepInfraEmbeddingModelEntry(id)] as const,
  ),
]);

/** Known model IDs, derived from the declarations used to build the catalog. */
export type DeepInfraModelIds = {
  language: keyof typeof languageModelDefinitions;
  embedding: keyof typeof embeddingModelDefinitions;
  image: {
    [ModelId in keyof typeof imageModelDefinitions]: (typeof imageModelDefinitions)[ModelId]['inModelIdType'] extends true
      ? ModelId
      : never;
  }[keyof typeof imageModelDefinitions];
};
