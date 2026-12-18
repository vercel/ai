import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { GoogleLanguageModelOptions } from './google-language-model-options';

const gemini1ModelPattern = /(^|[/.])gemini-1(?:[.-]|$)/i;
const gemini2ModelPattern = /(^|[/.])gemini-2(?:[.-]|$)/i;
const gemini25ModelPattern = /(^|[/.])gemini-2\.5(?:[.-]|$)/i;
const geminiModelPattern = /(^|[/.])gemini-/i;

type GoogleLanguageProviderOption = keyof GoogleLanguageModelOptions;

/** Options accepted under providerOptions.google (or googleVertex on Vertex). */
export const googleProviderOptions = {
  language: {
    responseModalities: { description: 'Response modalities to generate.' },
    thinkingConfig: {
      description: 'Thinking budget, level, and thought output.',
    },
    cachedContent: { description: 'Cached content to use as request context.' },
    cacheControl: {
      description: 'Request-level context caching control.',
    },
    structuredOutputs: {
      description: 'Whether to send the JSON response schema.',
    },
    safetySettings: { description: 'Safety settings for the request.' },
    threshold: {
      description: 'Default threshold for configurable safety categories.',
    },
    audioTimestamp: {
      description: 'Enable timestamp understanding for audio.',
    },
    labels: { description: 'Billing labels. Vertex AI only.' },
    mediaResolution: {
      description: 'Resolution used to process media inputs.',
    },
    imageConfig: { description: 'Image generation configuration.' },
    retrievalConfig: { description: 'Retrieval configuration for tools.' },
    streamFunctionCallArguments: {
      description: 'Stream function arguments. Vertex AI only.',
    },
    serviceTier: { description: 'Service tier. Gemini API only.' },
    continuationToken: {
      description: 'Resume a response using its continuation token.',
    },
    sharedRequestType: { description: 'Shared PayGo tier. Vertex AI only.' },
    requestType: { description: 'Request routing type. Vertex AI only.' },
  } satisfies Record<GoogleLanguageProviderOption, ProviderOptionDefinition>,
} as const satisfies ProviderOptionDefinitions;

type GoogleLanguageCapabilities = NonNullable<ModelCapabilities['language']> & {
  /** The generateContent endpoint does not accept system_input steps. */
  systemInput: false;
  inputs: NonNullable<ModelCapabilities['language']>['inputs'] & {
    /** Accepts public HTTPS URLs for file inputs. */
    externalFileUrls: boolean;
  };
  tools: NonNullable<ModelCapabilities['language']>['tools'] & {
    /** Accepts provider-defined tools. */
    providerTools: boolean;
    codeExecution: ModelCapability;
    googleSearch: ModelCapability;
    urlContext: ModelCapability;
    fileSearch: boolean;
    /** Accepts function tools and provider-defined tools in one request. */
    mixed: boolean;
    /** Accepts images and files in function responses. */
    functionResponseParts: boolean;
    /** Requires a thought signature on replayed function calls. */
    thoughtSignatures: boolean;
  };
  reasoning: NonNullable<ModelCapabilities['language']>['reasoning'] & {
    /** Undefined when the audit did not establish a minimum. */
    minBudget: number | undefined;
    maxBudget: number;
  };
  sampling: NonNullable<ModelCapabilities['language']>['sampling'] & {
    topK: ModelCapability;
    penalties: ModelCapability;
  };
  structuredOutput: {
    withFunctionTools: boolean;
  };
};

type GoogleLanguageRequestConfig = {
  systemInstruction: 'system' | 'user';
  thinkingFormat: 'level' | 'budget';
  reasoningMaxOutputTokens: number;
  jsonResponseTool: boolean;
};

export type GoogleLanguageModelEntry = ModelEntry<{
  language: GoogleLanguageRequestConfig;
}> & {
  discontinued?: boolean;
  capabilities: { language: GoogleLanguageCapabilities };
  providerOptions: {
    language: Record<GoogleLanguageProviderOption, ModelCapability>;
  };
  requestConfig: { language: GoogleLanguageRequestConfig };
};

/** What a model accepts together with function tools. */
type GoogleFunctionToolFeature =
  /** Streams function tool calls. */
  | 'streaming'
  /** Function tools and provider-defined tools in the same request. */
  | 'with-provider-tools'
  /** Images and files in function responses. */
  | 'multimodal-responses'
  /** Replayed function calls must carry a thought signature. */
  | 'thought-signatures'
  /** A JSON response schema in the same request. */
  | 'with-response-schema'
  /**
   * The JSON response schema is sent as a function tool when it cannot be
   * combined with the request's function tools.
   */
  | 'json-response-tool';

/**
 * One row of the language model matrix. Every capability that differs between
 * models is one flat cell, and every listed language model fills in every
 * cell. Nothing is derived from the model ID.
 *
 * Facts that depend on each other share one cell, so a row cannot contradict
 * itself: a cell is a single value, one of a fixed set of values, or the list
 * of what the model supports.
 */
export type GoogleLanguageModelRow = {
  /**
   * `false` keeps a known model ID out of the exported catalog and the
   * generated documentation. Its function tool support and provider options
   * are then reported as `'unknown'`.
   */
  documented: boolean;
  discontinued?: boolean;
  image: ModelCapability;
  audio: ModelCapability;
  /** Accepts public HTTPS URLs for file inputs. */
  externalFileUrls: boolean;
  objectGeneration: ModelCapability;
  googleSearch: ModelCapability;
  urlContext: ModelCapability;
  /**
   * `false`: no function tools. Otherwise the model supports function tools,
   * and the list holds what it accepts together with them.
   */
  functionTools: false | readonly GoogleFunctionToolFeature[];
  /**
   * Provider-defined tools, such as Google Search, URL context, and code
   * execution. `false`: none.
   */
  providerTools: false | 'without-file-search' | 'with-file-search';
  codeExecution: ModelCapability;
  /** Whether thought content was observed, rather than just accepted. */
  reasoning: ModelCapability;
  /**
   * Thinking levels the model accepts. `undefined`: no exhaustive list is
   * declared. Request encoding is selected independently by thinkingFormat.
   */
  thinkingLevels: readonly string[] | undefined;
  thinkingFormat: GoogleLanguageRequestConfig['thinkingFormat'];
  /** Undefined when the audit did not establish a minimum. */
  minThinkingBudget: number | undefined;
  maxThinkingBudget: number;
  /** Temperature, top-p, and top-k request support. */
  sampling: ModelCapability;
  /** Presence and frequency penalties. */
  penalties: ModelCapability;
  /** Where the system prompt is sent. */
  systemInstruction: GoogleLanguageRequestConfig['systemInstruction'];
  providerOptions: Partial<
    Record<GoogleLanguageProviderOption, ModelCapability>
  >;
};

// Conditional support, used as a cell value in the matrix below.
const vertexOnly = {
  condition: 'Only supported on the Vertex AI API.',
} as const;

// The 2026-12-02 audit exercised the Gemini API. Keep existing Vertex support
// conditional where the Gemini API rejected a setting, without claiming that
// these runs verified Vertex. Blocked and inconclusive probes are not failures.
const imageSizeOnly = {
  condition:
    'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified.',
} as const;

const textAndImageOutput = {
  condition:
    'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.',
} as const;

/**
 * Model IDs by suggested model type. Language model IDs also declare their
 * language model row; to add one, add a row and fill in every column.
 */
const modelDefinitions = {
  // Google's model page lists Google Search grounding and thinking levels
  // (minimal, medium, high), and no function calling, structured outputs, code
  // execution, URL context or file search. Both APIs reject thinking level low.
  'gemini-nano-banana-3': {
    types: ['language', 'interactions', 'image'],
    language: {
      documented: true,
      image: true,
      audio: false,
      externalFileUrls: true,
      objectGeneration: false,
      googleSearch: true,
      urlContext: false,
      functionTools: false,
      providerTools: 'without-file-search',
      codeExecution: false,
      reasoning: true,
      thinkingLevels: ['minimal', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: undefined,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: 'unknown',
      systemInstruction: 'system',
      providerOptions: {
        responseModalities: {
          condition:
            'Supports IMAGE or TEXT and IMAGE together. TEXT-only output was not confirmed; AUDIO output is not supported.',
        },
      },
    },
  },
  'gemini-nano-banana-2.1': {
    types: ['language', 'interactions', 'image'],
    language: {
      documented: true,
      image: true,
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: false,
      functionTools: ['streaming'],
      providerTools: 'with-file-search',
      codeExecution: false,
      reasoning: true,
      thinkingLevels: ['minimal', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        responseModalities: {
          condition:
            'Supports IMAGE or TEXT and IMAGE together. TEXT-only output was not confirmed; AUDIO output is not supported.',
        },
      },
    },
  },
  'gemini-4-argon': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: 'unknown',
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-4-carbon': {
    types: ['language', 'interactions'],
    interactions: { systemInput: true },
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-4-hydrogen': {
    types: ['language', 'interactions'],
    interactions: { systemInput: true },
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-helium': {
    types: ['language', 'interactions'],
    interactions: { systemInput: true },
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-4-neon': {
    types: ['language', 'interactions'],
    interactions: { systemInput: true },
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-3.8-flash': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-3.7-flash': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-3.6-flash': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-3.5-flash': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-3.5-flash-lite': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      // Budget 0 was rejected; the smallest valid budget was not established.
      minThinkingBudget: undefined,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
      },
    },
  },
  'gemini-3.1-pro-preview': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      // Budget 0 was rejected; the smallest valid budget was not established.
      minThinkingBudget: undefined,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
      },
    },
  },
  'gemini-3.1-flash-image-preview': {
    types: ['language', 'interactions', 'image'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: false,
      functionTools: [
        'streaming',
        'multimodal-responses',
        'thought-signatures',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: false,
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        responseModalities: textAndImageOutput,
      },
    },
  },
  'gemini-3.1-flash-lite-preview': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  // Google recommends gemini-3.1-pro-preview. Retain the historical row for compatibility.
  'gemini-3-pro-preview': {
    types: ['language', 'interactions'],
    language: {
      documented: false,
      // 2026-12-02 Gemini API audit: "no longer available".
      discontinued: true,
      image: true,
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-3-pro-image-preview': {
    types: ['language', 'interactions', 'image'],
    language: {
      documented: true,
      image: true,
      audio: false,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: false,
      functionTools: [
        'streaming',
        'multimodal-responses',
        'thought-signatures',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: false,
      reasoning: true,
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 32768,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        responseModalities: textAndImageOutput,
        mediaResolution: false,
      },
    },
  },
  'gemini-3-flash-preview': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-2.5-pro': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: true,
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'budget',
      minThinkingBudget: 128,
      maxThinkingBudget: 32768,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-2.5-flash': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        imageConfig: imageSizeOnly,
      },
    },
  },
  'gemini-2.5-flash-lite': {
    types: ['language', 'interactions'],
    language: {
      documented: true,
      image: true,
      audio: true,
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: true,
      reasoning: 'unknown',
      thinkingLevels: [],
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: true,
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {
        audioTimestamp: vertexOnly,
        responseModalities: { condition: 'Only TEXT output is supported.' },
        thinkingConfig: {
          condition:
            'Supports thinkingBudget and includeThoughts, but not thinkingLevel.',
        },
        imageConfig: false,
      },
    },
  },
  // Unavailable in the 2026-12-02 Gemini API audit: 404 NOT_FOUND for generateContent.
  // Retirement was not confirmed. Retain the historical row for compatibility.
  'gemini-2.5-flash-lite-preview-06-17': {
    types: ['language'],
    language: {
      documented: false,
      image: true,
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  // Google recommends gemini-3.8-flash. Retain the historical row for compatibility.
  'gemini-2.0-flash': {
    types: ['language'],
    language: {
      documented: false,
      // 2026-12-02 Gemini API audit: "no longer available".
      discontinued: true,
      image: true,
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: true,
      googleSearch: true,
      urlContext: true,
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'without-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  aqa: {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'deep-research-max-preview-04-2026': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'deep-research-preview-04-2026': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'deep-research-pro-preview-12-2025': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.0-flash-001': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'without-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.0-flash-lite': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'without-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.0-flash-lite-001': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'without-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-computer-use-preview-10-2025': {
    types: ['language', 'interactions'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-image': {
    types: ['language', 'interactions', 'image'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-native-audio-latest': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-native-audio-preview-09-2025': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-native-audio-preview-12-2025': {
    types: ['language', 'interactions'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-preview-tts': {
    types: ['language', 'interactions', 'speech'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-pro-preview-tts': {
    types: ['language', 'interactions', 'speech'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 128,
      maxThinkingBudget: 32768,
      sampling: 'unknown',
      penalties: vertexOnly,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-3.1-flash-tts-preview': {
    types: ['language', 'interactions', 'speech'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-3.1-pro-preview-customtools': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-flash-latest': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-flash-lite-latest': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-pro-latest': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: [
        'streaming',
        'with-provider-tools',
        'multimodal-responses',
        'thought-signatures',
        'with-response-schema',
        'json-response-tool',
      ],
      providerTools: 'with-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: ['minimal', 'low', 'medium', 'high'],
      thinkingFormat: 'level',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-robotics-er-1.5-preview': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: true,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming', 'json-response-tool'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemma-3-12b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'gemma-3-1b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'gemma-3-27b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'gemma-3-4b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'gemma-3n-e2b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'gemma-3n-e4b-it': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: false,
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'user',
      providerOptions: {},
    },
  },
  'nano-banana-pro-preview': {
    types: ['language'],
    language: {
      documented: false,
      image: 'unknown',
      audio: 'unknown',
      externalFileUrls: false,
      objectGeneration: 'unknown',
      googleSearch: 'unknown',
      urlContext: 'unknown',
      functionTools: ['streaming'],
      providerTools: 'without-file-search',
      codeExecution: 'unknown',
      reasoning: 'unknown',
      thinkingLevels: undefined,
      thinkingFormat: 'budget',
      minThinkingBudget: 0,
      maxThinkingBudget: 24576,
      sampling: 'unknown',
      penalties: true,
      systemInstruction: 'system',
      providerOptions: {},
    },
  },
  'gemini-2.5-flash-lite-preview-09-2025': {
    types: ['interactions'],
  },
  'gemini-2.5-flash-preview-09-2025': {
    types: ['interactions'],
  },
  'lyria-3-clip-preview': {
    types: ['interactions'],
  },
  'lyria-3-pro-preview': {
    types: ['interactions'],
  },
  'gemini-3.8-flash-tts': {
    types: ['speech'],
  },
  'gemini-3.8-flash-lite-tts': {
    types: ['speech'],
  },
  'gemini-embedding-001': {
    types: ['embedding'],
  },
  'gemini-embedding-2': {
    types: ['embedding'],
  },
  'gemini-embedding-2-preview': {
    types: ['embedding'],
  },
  'veo-3.1-fast-generate-preview': {
    types: ['video'],
  },
  'veo-3.1-generate-preview': {
    types: ['video'],
  },
  'veo-3.1-generate': {
    types: ['video'],
  },
  'veo-3.1-lite-generate-preview': {
    types: ['video'],
  },
  'veo-3.0-generate-001': {
    types: ['video'],
  },
  'veo-3.0-fast-generate-001': {
    types: ['video'],
  },
  'veo-2.0-generate-001': {
    types: ['video'],
  },
  'gemini-3.5-transcribe': {
    types: ['transcription'],
  },
  'gemini-3.5-transcribe-live': {
    types: ['transcription'],
  },
  'gemini-3.5-live-translate-preview': {
    types: ['speechTranslation'],
  },
  'gemini-decision-1': {
    types: ['decision'],
  },
  'gemini-decision-2': {
    types: ['decision'],
  },
} as const satisfies Record<string, GoogleModelDefinition>;

export type GoogleModelDefinitions = typeof modelDefinitions;

type GoogleModelDefinition = {
  types: readonly string[];
  /** Declared by every listed model ID whose `types` include `'language'`. */
  language?: GoogleLanguageModelRow;
  /** Interactions-only features; system_input requires explicit support. */
  interactions?: { systemInput: boolean };
};

/** Only the models documented to accept system_input enable this preview. */
export function getGoogleInteractionsModelCapabilities(modelId: string): {
  systemInput: boolean;
} {
  const definition: GoogleModelDefinition | undefined =
    Object.prototype.hasOwnProperty.call(modelDefinitions, modelId)
      ? modelDefinitions[modelId as keyof typeof modelDefinitions]
      : undefined;
  return { systemInput: definition?.interactions?.systemInput ?? false };
}

const googleLanguageModelRows = Object.entries<GoogleModelDefinition>(
  modelDefinitions,
).flatMap(([modelId, { language }]) =>
  language == null ? [] : [[modelId, language] as const],
);

/** Entries for every listed language model ID, documented or not. */
const googleListedLanguageModelEntries: Readonly<
  Record<string, GoogleLanguageModelEntry>
> = Object.fromEntries(
  googleLanguageModelRows.map(([modelId, row]) => [
    modelId,
    createGoogleLanguageModelEntry(row),
  ]),
);

export const googleModelCatalog: Readonly<
  Record<string, GoogleLanguageModelEntry>
> = Object.fromEntries(
  googleLanguageModelRows
    .filter(([, row]) => row.documented)
    .map(([modelId]) => [modelId, googleListedLanguageModelEntries[modelId]]),
);

/**
 * Returns the entry of a listed language model ID from its row. Every other
 * model ID uses the fallback for unlisted IDs.
 */
export function getGoogleLanguageModelEntry(
  modelId: string,
): GoogleLanguageModelEntry {
  // Resource paths such as `models/<id>` and `publishers/google/models/<id>`
  // name the same model as the bare ID.
  const listedId = modelId.replace(/^(?:.*\/)?models\//, '');
  return Object.prototype.hasOwnProperty.call(
    googleListedLanguageModelEntries,
    listedId,
  )
    ? googleListedLanguageModelEntries[listedId]
    : createGoogleLanguageModelEntry(resolveUnlistedLanguageModelRow(modelId));
}

/** Maps a matrix row to its entry. Nothing here inspects the model ID. */
function createGoogleLanguageModelEntry(
  row: GoogleLanguageModelRow,
): GoogleLanguageModelEntry {
  const functionTools = row.functionTools === false ? [] : row.functionTools;
  const language: GoogleLanguageCapabilities = {
    systemInput: false,
    inputs: {
      image: row.image,
      audio: row.audio,
      externalFileUrls: row.externalFileUrls,
    },
    objectGeneration: row.objectGeneration,
    tools: {
      usage: row.documented ? row.functionTools !== false : 'unknown',
      streaming: row.documented
        ? functionTools.includes('streaming')
        : 'unknown',
      providerTools: row.providerTools !== false,
      codeExecution: row.codeExecution,
      googleSearch: row.googleSearch,
      urlContext: row.urlContext,
      fileSearch: row.providerTools === 'with-file-search',
      mixed: functionTools.includes('with-provider-tools'),
      functionResponseParts: functionTools.includes('multimodal-responses'),
      thoughtSignatures: functionTools.includes('thought-signatures'),
    },
    reasoning: {
      support: row.reasoning,
      efforts: row.thinkingLevels,
      minBudget: row.minThinkingBudget,
      maxBudget: row.maxThinkingBudget,
    },
    sampling: {
      temperature: row.sampling,
      topP: row.sampling,
      topK: row.sampling,
      logprobs: false,
      penalties: row.penalties,
    },
    structuredOutput: {
      withFunctionTools: functionTools.includes('with-response-schema'),
    },
  };

  return {
    ...(row.discontinued ? { discontinued: true } : {}),
    capabilities: { language },
    providerOptions: {
      language: declareProviderOptions(row.documented ? true : 'unknown', {
        labels: vertexOnly,
        sharedRequestType: vertexOnly,
        requestType: vertexOnly,
        serviceTier: { condition: 'Only supported on the Gemini API.' },
        streamFunctionCallArguments: {
          condition:
            'Only supported for streaming requests on the Vertex AI API with Gemini 3 or newer.',
        },
        ...row.providerOptions,
      }),
    },
    requestConfig: {
      language: {
        systemInstruction: row.systemInstruction,
        thinkingFormat: row.thinkingFormat,
        reasoningMaxOutputTokens: 65536,
        jsonResponseTool: functionTools.includes('json-response-tool'),
      },
    },
  };
}

/**
 * Fallback for model IDs that are not listed in the matrix above (including
 * prefixed IDs, Vertex AI paths, case variants, and listed IDs without a
 * language row). It is the only place that derives capabilities from the
 * model ID, using Gemini family and version rules so new models keep working
 * before they are listed.
 */
function resolveUnlistedLanguageModelRow(
  modelId: string,
): GoogleLanguageModelRow {
  const runtime = resolveRuntimeDefinition(modelId);
  const id = modelId.toLowerCase();
  // Preserve the original case-sensitive exception in the thinking resolver.
  const thinkingFormat =
    runtime.usesGemini3Features && !modelId.includes('gemini-3-pro-image')
      ? 'level'
      : 'budget';
  // Hydrogen and Neon add `xhigh` and have no `minimal` thinking level.
  const supportsXhighThinking =
    /(^|[/.])gemini-4-(?:hydrogen|neon)(?:-|$)/i.test(modelId);
  const minLevel = supportsXhighThinking
    ? 'low'
    : getMinimumThinkingLevelForGemini3Model(modelId);

  return {
    documented: false,
    image: 'unknown',
    audio: 'unknown',
    externalFileUrls:
      /(^|\/)gemini-/.test(modelId) && !/(^|\/)gemini-2\.0/.test(modelId),
    objectGeneration: 'unknown',
    googleSearch: 'unknown',
    urlContext: 'unknown',
    functionTools: [
      'streaming',
      ...(runtime.usesGemini3Features
        ? ([
            'with-provider-tools',
            'multimodal-responses',
            'thought-signatures',
            'with-response-schema',
          ] as const)
        : []),
      ...(/(^|\/)gemini-/i.test(modelId)
        ? (['json-response-tool'] as const)
        : []),
    ],
    providerTools: !runtime.supportsGemini2Tools
      ? false
      : runtime.supportsFileSearch
        ? 'with-file-search'
        : 'without-file-search',
    codeExecution: 'unknown',
    reasoning: 'unknown',
    thinkingLevels:
      thinkingFormat === 'level'
        ? [
            ...(minLevel === 'minimal' ? ['minimal'] : []),
            'low',
            'medium',
            'high',
            ...(supportsXhighThinking ? ['xhigh'] : []),
          ]
        : undefined,
    thinkingFormat,
    minThinkingBudget: id.includes('2.5-pro') ? 128 : 0,
    maxThinkingBudget:
      id.includes('2.5-pro') || id.includes('gemini-3-pro-image')
        ? 32768
        : 24576,
    sampling: 'unknown',
    penalties: gemini25ModelPattern.test(modelId) ? vertexOnly : true,
    systemInstruction: id.startsWith('gemma-') ? 'user' : 'system',
    providerOptions: {},
  };
}

function declareProviderOptions(
  support: ModelCapability,
  exceptions: Partial<Record<GoogleLanguageProviderOption, ModelCapability>>,
): Record<GoogleLanguageProviderOption, ModelCapability> {
  return Object.fromEntries(
    (
      Object.keys(
        googleProviderOptions.language,
      ) as GoogleLanguageProviderOption[]
    ).map(option => [option, exceptions[option] ?? support]),
  ) as Record<GoogleLanguageProviderOption, ModelCapability>;
}

function isKnownPreGemini2Model(modelId: string): boolean {
  return (
    gemini1ModelPattern.test(modelId) ||
    /(^|[/.])gemini-pro(?:-vision)?$/i.test(modelId) ||
    /(^|[/.])gemini-robotics-er-1\.5(?:[.-]|$)/i.test(modelId)
  );
}

/**
 * Classifies Gemini capabilities by excluding known older generations.
 *
 * Google model IDs are open-ended, so unrecognized Gemini IDs and aliases
 * intentionally inherit the newest supported behavior. Add exceptions here
 * only when a model is known to require a legacy request shape.
 */
function resolveRuntimeDefinition(modelId: string) {
  const isGeminiModel = geminiModelPattern.test(modelId);
  const isGemini2Model = gemini2ModelPattern.test(modelId);
  const isKnownPreGemini2 = isKnownPreGemini2Model(modelId);
  const isKnownOlderModel = isKnownPreGemini2 || isGemini2Model;
  const usesGemini3Features = isGeminiModel && !isKnownOlderModel;

  return {
    supportsGemini2Tools:
      (isGeminiModel && !isKnownPreGemini2) ||
      modelId.toLowerCase().includes('nano-banana'),
    supportsFileSearch:
      gemini25ModelPattern.test(modelId) || usesGemini3Features,
    usesGemini3Features,
  };
}

function getMinimumThinkingLevelForGemini3Model(
  modelId: string,
): 'minimal' | 'low' {
  const modelName = /(?:^|[/.])(gemini-[^/]*)$/i
    .exec(modelId)?.[1]
    .toLowerCase();

  if (modelName === 'gemini-flash-latest') {
    return 'low';
  }

  const proVersionMatch = /^gemini-(\d+)(?:\.\d+)?-pro(?:$|-)/.exec(
    modelName ?? '',
  );

  if (Number(proVersionMatch?.[1]) >= 3) {
    return 'low';
  }

  const versionMatch = /^gemini-(\d+)\.(\d+)-flash(?:$|-(?!lite(?:-|$)))/.exec(
    modelName ?? '',
  );

  if (versionMatch == null) {
    return 'minimal';
  }

  const majorVersion = Number(versionMatch[1]);
  const minorVersion = Number(versionMatch[2]);

  return majorVersion > 3 || (majorVersion === 3 && minorVersion >= 7)
    ? 'low'
    : 'minimal';
}

type GoogleModelType =
  (typeof modelDefinitions)[keyof typeof modelDefinitions]['types'][number];

type GoogleModelIdFor<Type extends GoogleModelType> = {
  [ModelId in keyof typeof modelDefinitions]: Type extends (typeof modelDefinitions)[ModelId]['types'][number]
    ? ModelId
    : never;
}[keyof typeof modelDefinitions];

/** Known model IDs, derived from the declarations used to build the catalog. */
export type GoogleModelIds = {
  [Type in GoogleModelType]: GoogleModelIdFor<Type>;
};

export { modelDefinitions as googleModelDefinitions };
