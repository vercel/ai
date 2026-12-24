import type {
  ModelCapabilities,
  ModelCapability,
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { OpenAIImageModelGenerationOptions } from './image/openai-image-model-options';
import type { OpenAILanguageModelResponsesOptions } from './responses/openai-responses-language-model-options';

type OpenAILanguageProviderOption = keyof OpenAILanguageModelResponsesOptions;

/**
 * Options accepted under `providerOptions.openai`. Language options are the
 * Responses API options. The `satisfies` check keeps this list in sync with
 * the option schema.
 */
export const openaiProviderOptions = {
  language: {
    conversation: { description: 'OpenAI Conversation ID to continue.' },
    include: { description: 'Extra fields to include in the response.' },
    includeWebSearchSources: {
      description: 'Include web search action sources.',
    },
    instructions: { description: 'Instructions for the model.' },
    logprobs: { description: 'Return token log probabilities.' },
    maxToolCalls: { description: 'Maximum number of built-in tool calls.' },
    metadata: { description: 'Metadata to store with the generation.' },
    parallelToolCalls: { description: 'Whether to use parallel tool calls.' },
    previousResponseId: { description: 'Previous response ID to continue.' },
    promptCacheKey: { description: 'Cache key for prompt caching.' },
    promptCacheOptions: {
      description: 'Prompt cache mode, TTL, prewarm, and diagnostics.',
    },
    promptCacheRetention: { description: 'Prompt cache retention policy.' },
    reasoningEffort: { description: 'Reasoning effort.' },
    persistentReasoning: {
      description: 'Enable a 24-hour persistent reasoning deadline.',
    },
    reasoningEffortUpdate: {
      description: 'Reasoning effort update from this response onward.',
    },
    reasoningMode: { description: 'Standard or pro reasoning mode.' },
    reasoningContext: { description: 'Which reasoning items can be used.' },
    reasoningSummary: { description: 'Reasoning summary output.' },
    safetyIdentifier: { description: 'Identifier for safety monitoring.' },
    serviceTier: { description: 'Service tier for the request.' },
    store: { description: 'Whether to store the generation.' },
    passThroughUnsupportedFiles: {
      description: 'Send non-image file types as generic input files.',
    },
    strictJsonSchema: { description: 'Use strict JSON schema validation.' },
    textVerbosity: { description: 'Verbosity of text responses.' },
    textFormat: { description: 'Stable request-level text format.' },
    truncation: { description: 'Output truncation behavior.' },
    user: { description: 'End-user identifier for abuse monitoring.' },
    systemMessageMode: { description: 'System message role override.' },
    forceReasoning: { description: 'Treat the model as a reasoning model.' },
    contextManagement: { description: 'Server-side context compaction.' },
    compactionTrigger: { description: 'Request explicit compaction.' },
    allowedTools: { description: 'Restrict callable tools to a subset.' },
  } satisfies Record<OpenAILanguageProviderOption, ProviderOptionDefinition>,
} as const satisfies ProviderOptionDefinitions;

export type OpenAILanguageModelEntry = {
  discontinued?: boolean;
  capabilities: {
    language: NonNullable<ModelCapabilities['language']> & {
      inputs: NonNullable<ModelCapabilities['language']>['inputs'] & {
        video: ModelCapability;
      };
      serviceTiers: {
        flex: boolean;
        priority: boolean;
      };
      configurationUpdates: boolean;
      tools: NonNullable<ModelCapabilities['language']>['tools'] & {
        async: boolean;
        videoRead: boolean;
      };
      reasoning: NonNullable<ModelCapabilities['language']>['reasoning'] & {
        sampling: 'unsupported' | 'reasoning-effort-none';
      };
      promptCache: {
        retention: boolean;
        options: ModelCapability;
        /** `false` means the model rejects `prompt_cache_breakpoint`. */
        breakpoints: ModelCapability;
      };
      endpoints: {
        chat: {
          temperatureWithoutReasoning: boolean;
          functionToolsWithReasoning: boolean;
        };
        responses: {
          logprobsRequireNonReasoning: boolean;
          videoUnderstanding: boolean;
          audioUnderstanding: boolean;
        };
      };
    };
  };
  providerOptions: {
    language: Record<OpenAILanguageProviderOption, ModelCapability>;
  };
  requestConfig: {
    language: {
      systemMessageMode: 'remove' | 'system' | 'developer';
    };
  };
};

/**
 * One row of the language model matrix. Every capability that differs between
 * models is its own column, and every listed model fills in every column.
 * Nothing is derived from the model ID or from another column.
 */
export type OpenAILanguageModelRow = {
  /** APIs that suggest this model ID. */
  endpoints: readonly ('chat' | 'responses' | 'completion' | 'decision')[];
  /**
   * `false` keeps a known model ID out of the exported catalog and the
   * generated documentation. Its inputs, object generation, tools, and provider
   * options are then reported as `'unknown'`.
   */
  documented: boolean;
  discontinued?: boolean;
  /**
   * Reasoning efforts the model accepts. `undefined` means the model does not
   * reason. Every reasoning model declares its list.
   */
  reasoningEfforts: readonly string[] | undefined;
  /** Accepts temperature, topP, and logprobs when reasoning effort is none. */
  samplingAtReasoningEffortNone: boolean;
  temperature: ModelCapability;
  topP: ModelCapability;
  logprobs: ModelCapability;
  asyncTools: boolean;
  flexProcessing: boolean;
  priorityProcessing: boolean;
  configurationUpdates: boolean;
  promptCacheRetention: boolean;
  promptCacheOptions: boolean;
  /** Accepts prompt cache breakpoints on messages and content parts. */
  promptCacheBreakpoints: ModelCapability;
  /** Chat Completions accepts temperature when the model is not reasoning. */
  chatTemperature: boolean;
  /** Chat Completions accepts function tools together with reasoning. */
  chatFunctionToolsWithReasoning: boolean;
  /** Responses only accepts logprobs when the model is not reasoning. */
  responsesLogprobsRequireNonReasoning: boolean;
  /** Responses API supports video understanding via the `video_read` tool. */
  videoUnderstanding?: boolean;
  /** Responses API supports direct audio understanding via `input_audio`. */
  audioUnderstanding?: boolean;
  systemMessageMode: OpenAILanguageModelEntry['requestConfig']['language']['systemMessageMode'];
  // Documented models support object generation and tools unless stated here.
  objectGeneration?: boolean;
  tools?: { usage: boolean; streaming: boolean };
  /** Model-specific restrictions on accepted provider option values. */
  providerOptions?: Partial<
    Record<OpenAILanguageProviderOption, ModelCapability>
  >;
};

// Conditional support, used as cell values in the matrix below.
const atReasoningEffortNone = {
  condition: 'Only when reasoning effort is none.',
} as const;
const exceptSearchPreviewChat = {
  condition: 'Not supported by Chat Completions search preview models.',
} as const;
const logprobsAtReasoningEffortNoneInChat = {
  condition:
    'Chat Completions requires reasoning effort none; Responses support is model-dependent.',
} as const;
const logprobsNotWhileReasoningInChat = {
  condition:
    'Not supported by Chat Completions while reasoning; Responses support is model-dependent.',
} as const;
const standardReasoningMode = { condition: 'Only standard mode.' } as const;
const proReasoningMode = { condition: 'Only pro mode.' } as const;
const currentTurnReasoningContext = {
  condition: 'Only auto and current_turn.',
} as const;
const extendedPromptCacheRetention = {
  condition: 'Only 24h retention.',
} as const;
const mediumTextVerbosity = { condition: 'Only medium verbosity.' } as const;
const withoutUltrafast = {
  condition: 'ultrafast is not supported.',
} as const;
const responsesApiOnly = {
  condition: 'Responses API only.',
} as const;

/**
 * Language model matrix: model IDs by capability. To add a model, add a row and
 * fill in every column.
 */
export const openaiModelDefinitions = {
  'gpt-6.3-astra': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: true,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    videoUnderstanding: true,
    audioUnderstanding: true,
    systemMessageMode: 'developer',
    providerOptions: {
      serviceTier: withoutUltrafast,
      persistentReasoning: { condition: 'Stored Responses API requests only.' },
    },
  },
  'gpt-6.2-astra': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: true,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
  },
  'gpt-6.2-sol': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: true,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
  },
  'gpt-6-astra': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: true,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
  },
  'gpt-6.1-sol': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: true,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
  },
  'gpt-6.1-terra': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: true,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-6-luna': {
    endpoints: ['chat', 'responses', 'decision'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: true,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-6-sol': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: true,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: false,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.6': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: true,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      promptCacheRetention: extendedPromptCacheRetention,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.6-luna': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: true,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      promptCacheRetention: extendedPromptCacheRetention,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.6-sol': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: true,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      promptCacheRetention: extendedPromptCacheRetention,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.6-terra': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: true,
    promptCacheRetention: true,
    promptCacheOptions: true,
    promptCacheBreakpoints: true,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      promptCacheRetention: extendedPromptCacheRetention,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.5': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      promptCacheRetention: extendedPromptCacheRetention,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.4-pro': {
    endpoints: ['responses'],
    documented: true,
    reasoningEfforts: ['medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      reasoningMode: proReasoningMode,
      serviceTier: { condition: 'flex and ultrafast are not supported.' },
    },
  },
  'gpt-5.4': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.4-mini': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.4-nano': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: false,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.3-chat-latest': {
    endpoints: ['chat', 'responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['medium'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.2-pro': {
    endpoints: ['responses'],
    documented: true,
    reasoningEfforts: ['medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      reasoningMode: proReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.2-chat-latest': {
    endpoints: ['chat', 'responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['medium'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.2': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5.1-codex-mini': {
    endpoints: ['responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.1-codex': {
    endpoints: ['responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.1-chat-latest': {
    endpoints: ['chat', 'responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['medium'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.1': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: atReasoningEffortNone,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: {
        condition:
          'message.output_text.logprobs requires reasoning effort none.',
      },
      reasoningMode: standardReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5-pro': {
    endpoints: ['responses'],
    documented: true,
    reasoningEfforts: ['high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      serviceTier: { condition: 'flex is not supported.' },
    },
  },
  'gpt-5': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      reasoningMode: standardReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5-mini': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      reasoningMode: standardReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5-nano': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: false,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: true,
    systemMessageMode: 'developer',
    providerOptions: {
      include: { condition: 'message.output_text.logprobs is not supported.' },
      reasoningMode: standardReasoningMode,
      reasoningContext: currentTurnReasoningContext,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-5-codex': {
    endpoints: ['responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5-chat-latest': {
    endpoints: ['chat', 'responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    objectGeneration: false,
    tools: { usage: false, streaming: false },
  },
  'gpt-4.1': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    providerOptions: {
      textVerbosity: mediumTextVerbosity,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-4.1-mini': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    providerOptions: {
      textVerbosity: mediumTextVerbosity,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-4.1-nano': {
    endpoints: ['chat', 'responses'],
    documented: true,
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    providerOptions: {
      textVerbosity: mediumTextVerbosity,
    },
  },
  'gpt-4o': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    providerOptions: {
      textVerbosity: mediumTextVerbosity,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-4o-mini': {
    endpoints: ['chat', 'responses'],
    documented: true,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
    providerOptions: {
      textVerbosity: mediumTextVerbosity,
      serviceTier: withoutUltrafast,
    },
  },
  'gpt-3.5-turbo': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-3.5-turbo-0125': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-3.5-turbo-1106': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-3.5-turbo-16k': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4.1-2025-04-14': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4.1-mini-2025-04-14': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4.1-nano-2025-04-14': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-2024-05-13': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-2024-08-06': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-2024-11-20': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-audio-preview': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-audio-preview-2024-12-17': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-audio-preview-2025-06-03': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-mini-2024-07-18': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-mini-audio-preview': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-mini-audio-preview-2024-12-17': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-mini-search-preview': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: exceptSearchPreviewChat,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: false,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-mini-search-preview-2025-03-11': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: exceptSearchPreviewChat,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: false,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-search-preview': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: exceptSearchPreviewChat,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: false,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-4o-search-preview-2025-03-11': {
    endpoints: ['chat'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: exceptSearchPreviewChat,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: false,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-5-2025-08-07': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5-mini-2025-08-07': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5-nano-2025-08-07': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['minimal', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.1-2025-11-13': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.2-2025-12-11': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.2-pro-2025-12-11': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.4-2026-03-05': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.4-mini-2026-03-17': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.4-nano-2026-03-17': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.4-pro-2026-03-05': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.5-2026-04-23': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  o1: {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o1-2024-12-17': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  o3: {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o3-2025-04-16': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o3-mini': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o3-mini-2025-01-31': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o4-mini': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'o4-mini-2025-04-16': {
    endpoints: ['chat', 'responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5-pro-2025-10-06': {
    endpoints: ['responses'],
    documented: false,
    reasoningEfforts: ['high'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.1-codex-max': {
    endpoints: ['responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.2-codex': {
    endpoints: ['responses'],
    documented: false,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: false,
    temperature: false,
    topP: false,
    logprobs: logprobsNotWhileReasoningInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-5.3-codex': {
    endpoints: ['responses'],
    documented: false,
    reasoningEfforts: ['none', 'low', 'medium', 'high', 'xhigh'],
    samplingAtReasoningEffortNone: true,
    temperature: atReasoningEffortNone,
    topP: atReasoningEffortNone,
    logprobs: logprobsAtReasoningEffortNoneInChat,
    asyncTools: false,
    flexProcessing: true,
    priorityProcessing: true,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'developer',
  },
  'gpt-3.5-turbo-instruct': {
    endpoints: ['completion'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
  'gpt-3.5-turbo-instruct-0914': {
    endpoints: ['completion'],
    documented: false,
    reasoningEfforts: undefined,
    samplingAtReasoningEffortNone: false,
    temperature: true,
    topP: true,
    logprobs: true,
    asyncTools: false,
    flexProcessing: false,
    priorityProcessing: false,
    configurationUpdates: false,
    promptCacheRetention: true,
    promptCacheOptions: false,
    promptCacheBreakpoints: false,
    chatTemperature: true,
    chatFunctionToolsWithReasoning: true,
    responsesLogprobsRequireNonReasoning: false,
    systemMessageMode: 'system',
  },
} as const satisfies Record<string, OpenAILanguageModelRow>;

const openaiLanguageModelRows = Object.entries<OpenAILanguageModelRow>(
  openaiModelDefinitions,
);

/** Entries for every listed model ID, documented or not. */
const openaiListedLanguageModelEntries: Readonly<
  Record<string, OpenAILanguageModelEntry>
> = Object.fromEntries(
  openaiLanguageModelRows.map(([modelId, row]) => [
    modelId,
    createOpenAILanguageModelEntry(row),
  ]),
);

const openaiLanguageModelEntries: Readonly<
  Record<string, OpenAILanguageModelEntry>
> = Object.fromEntries(
  openaiLanguageModelRows
    .filter(([, row]) => row.documented)
    .map(([modelId]) => [modelId, openaiListedLanguageModelEntries[modelId]]),
);

function createOpenAILanguageModelEntry(
  row: OpenAILanguageModelRow,
): OpenAILanguageModelEntry {
  const documentedSupport: ModelCapability = row.documented ? true : 'unknown';
  const videoUnderstanding = row.videoUnderstanding === true;
  const audioUnderstanding = row.audioUnderstanding === true;

  return withProviderOptions(
    {
      ...(row.discontinued ? { discontinued: true } : {}),
      capabilities: {
        language: {
          inputs: {
            image: documentedSupport,
            audio: audioUnderstanding
              ? responsesApiOnly
              : row.documented
                ? false
                : 'unknown',
            video: videoUnderstanding
              ? responsesApiOnly
              : row.documented
                ? false
                : 'unknown',
          },
          objectGeneration: row.objectGeneration ?? documentedSupport,
          tools: {
            usage: row.tools?.usage ?? documentedSupport,
            streaming: row.tools?.streaming ?? documentedSupport,
            async: row.asyncTools,
            videoRead: videoUnderstanding,
          },
          reasoning: {
            support: row.reasoningEfforts != null,
            efforts: row.reasoningEfforts,
            sampling: row.samplingAtReasoningEffortNone
              ? 'reasoning-effort-none'
              : 'unsupported',
          },
          sampling: {
            temperature: row.temperature,
            topP: row.topP,
            logprobs: row.logprobs,
          },
          serviceTiers: {
            flex: row.flexProcessing,
            priority: row.priorityProcessing,
          },
          configurationUpdates: row.configurationUpdates,
          promptCache: {
            retention: row.promptCacheRetention,
            options: row.promptCacheOptions,
            breakpoints: row.promptCacheBreakpoints,
          },
          endpoints: {
            chat: {
              temperatureWithoutReasoning: row.chatTemperature,
              functionToolsWithReasoning: row.chatFunctionToolsWithReasoning,
            },
            responses: {
              logprobsRequireNonReasoning:
                row.responsesLogprobsRequireNonReasoning,
              videoUnderstanding,
              audioUnderstanding,
            },
          },
        },
      },
      requestConfig: {
        language: { systemMessageMode: row.systemMessageMode },
      },
    },
    documentedSupport,
    row.providerOptions,
  );
}

/**
 * Generic rows for model IDs that are not in the matrix. A row cannot vary by
 * model ID, so each one holds the most broadly compatible values.
 *
 * `unknownModel` is used for fine-tunes, custom deployments, and any other ID.
 * Nothing is assumed about the model: requests use the standard format and
 * model-specific request features are omitted with a warning.
 */
const unknownModel: OpenAILanguageModelRow = {
  endpoints: [],
  documented: false,
  reasoningEfforts: undefined,
  samplingAtReasoningEffortNone: false,
  temperature: 'unknown',
  topP: 'unknown',
  logprobs: 'unknown',
  asyncTools: false,
  flexProcessing: false,
  priorityProcessing: false,
  configurationUpdates: false,
  promptCacheRetention: true,
  promptCacheOptions: false,
  // Custom deployments and models of other providers can support breakpoints,
  // so they are sent as before.
  promptCacheBreakpoints: 'unknown',
  chatTemperature: true,
  chatFunctionToolsWithReasoning: true,
  responsesLogprobsRequireNonReasoning: false,
  systemMessageMode: 'system',
};

/**
 * `unknownReasoningModel` is used for new OpenAI reasoning models that are not
 * listed yet. It has the capabilities of the newest listed reasoning models.
 */
const unknownReasoningModel: OpenAILanguageModelRow = {
  endpoints: [],
  documented: false,
  reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  samplingAtReasoningEffortNone: false,
  temperature: false,
  topP: false,
  logprobs: false,
  asyncTools: true,
  flexProcessing: true,
  priorityProcessing: true,
  configurationUpdates: true,
  promptCacheRetention: false,
  promptCacheOptions: true,
  promptCacheBreakpoints: true,
  chatTemperature: true,
  chatFunctionToolsWithReasoning: true,
  responsesLogprobsRequireNonReasoning: true,
  systemMessageMode: 'developer',
};

const unknownReasoningModelEntry = createOpenAILanguageModelEntry(
  unknownReasoningModel,
);
const unknownModelEntry = createOpenAILanguageModelEntry(unknownModel);

/**
 * The only capability decision made from a model ID: whether an unlisted ID is
 * an OpenAI reasoning model (o-series, or GPT-5 and later except the GPT-5 chat
 * models). Reasoning models need a different request format, so new OpenAI
 * models keep working before they are added to the matrix.
 */
function isUnlistedReasoningModelId(modelId: string): boolean {
  if (/^o\d+(?:-|$)/.test(modelId)) return true;

  const gpt = /^gpt-(\d+)(\.\d+)?(?:-(.+))?$/.exec(modelId);
  return (
    gpt != null &&
    Number(gpt[1]) >= 5 &&
    !(gpt[2] == null && (gpt[3]?.startsWith('chat') ?? false))
  );
}

/**
 * Declares per-option support. Options default to `support`; exceptions reuse
 * the entry's capabilities.
 */
function withProviderOptions(
  entry: Omit<OpenAILanguageModelEntry, 'providerOptions'>,
  support: ModelCapability,
  exceptions: Partial<
    Record<OpenAILanguageProviderOption, ModelCapability>
  > = {},
): OpenAILanguageModelEntry {
  const { language } = entry.capabilities;
  return {
    ...entry,
    providerOptions: {
      language: declareProviderOptions(
        openaiProviderOptions.language,
        support,
        {
          logprobs: language.sampling.logprobs,
          maxToolCalls: language.tools.usage,
          parallelToolCalls: language.tools.usage,
          allowedTools: language.tools.usage,
          reasoningEffort: language.reasoning.support,
          persistentReasoning: false,
          reasoningSummary: language.reasoning.support,
          reasoningMode: language.reasoning.support,
          reasoningContext: language.reasoning.support,
          reasoningEffortUpdate: language.configurationUpdates,
          promptCacheOptions: language.promptCache.options,
          promptCacheRetention: language.promptCache.retention,
          ...exceptions,
        },
      ),
    },
  };
}

/** Applies one default support value to every option, except the listed ones. */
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

type OperationModelEntry<Section extends keyof ModelCapabilities> = {
  readonly capabilities: {
    readonly [Key in Section]-?: NonNullable<ModelCapabilities[Key]>;
  };
};

type OpenAIImageCapabilities = NonNullable<ModelCapabilities['image']> & {
  /** Formats available for generation. Edits exclude GIF. */
  readonly outputFormats?: readonly NonNullable<
    OpenAIImageModelGenerationOptions['outputFormat']
  >[];
  readonly complexity?: boolean;
};

export type OpenAIImageModelEntry = {
  readonly capabilities: { readonly image: OpenAIImageCapabilities };
  readonly discontinued?: boolean;
  readonly requestConfig: {
    readonly image: {
      readonly responseFormat: 'provider-default' | 'b64_json';
    };
  };
};

type OpenAITranscriptionCapabilities = NonNullable<
  ModelCapabilities['transcription']
> & {
  readonly streamingKeywords: ModelCapability;
  readonly streamingPrompt: ModelCapability;
};

export type OpenAITranscriptionModelEntry = {
  readonly capabilities: {
    readonly transcription: OpenAITranscriptionCapabilities;
  };
  readonly requestConfig: {
    readonly transcription: {
      readonly responseFormat?: 'verbose_json' | 'diarized_json';
      readonly chunkingStrategy?: 'auto';
      readonly languageField: 'language' | 'languages';
    };
  };
};

const openaiEmbeddingModelEntries = {
  'text-embedding-3-large': {
    capabilities: {
      embedding: { defaultDimensions: 3072, customDimensions: true },
    },
  },
  'text-embedding-3-small': {
    capabilities: {
      embedding: { defaultDimensions: 1536, customDimensions: true },
    },
  },
  'text-embedding-ada-002': {
    capabilities: {
      embedding: { defaultDimensions: 1536, customDimensions: false },
    },
  },
} as const satisfies Readonly<Record<string, OperationModelEntry<'embedding'>>>;

export type OpenAIEmbeddingModelDefinitions =
  typeof openaiEmbeddingModelEntries;

const dallEOutputFormats = ['png'] as const;
const gptImageOutputFormats = ['png', 'jpeg', 'webp'] as const;
const gptImage26OutputFormats = [
  ...gptImageOutputFormats,
  'gif',
  'svg',
] as const;
const gptImageSizes = ['1024x1024', '1536x1024', '1024x1536'];
const customImageSizes = {
  description: 'Standard presets and custom dimensions',
};

const openaiImageModelEntries = {
  'gpt-image-2.6-flare': {
    capabilities: {
      image: {
        outputFormats: gptImage26OutputFormats,
        complexity: true,
        sizes: customImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-2.6-sunburst': {
    capabilities: {
      image: {
        outputFormats: gptImage26OutputFormats,
        complexity: true,
        sizes: customImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-2.5-flare': {
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: customImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-2.5-sunburst': {
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: customImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-2': {
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: customImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-1.5': {
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: gptImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-1-mini': {
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: gptImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'gpt-image-1': {
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: gptImageSizes,
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
  'dall-e-3': {
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    capabilities: {
      image: {
        outputFormats: dallEOutputFormats,
        complexity: false,
        sizes: ['1024x1024', '1792x1024', '1024x1792'],
        fileInput: false,
        maskInput: false,
        maxImagesPerCall: 1,
      },
    },
    requestConfig: { image: { responseFormat: 'b64_json' } },
  },
  'dall-e-2': {
    // API audit: model-not-found. Historical capabilities are retained.
    discontinued: true,
    capabilities: {
      image: {
        outputFormats: dallEOutputFormats,
        complexity: false,
        sizes: ['256x256', '512x512', '1024x1024'],
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'b64_json' } },
  },
} as const satisfies Readonly<Record<string, OpenAIImageModelEntry>>;

const imageModelAliases = {
  'gpt-image-2.5-flare-2026-09-08':
    openaiImageModelEntries['gpt-image-2.5-flare'],
  'gpt-image-2.5-sunburst-2026-09-08':
    openaiImageModelEntries['gpt-image-2.5-sunburst'],
  'chatgpt-image-latest': {
    capabilities: {
      image: {
        outputFormats: gptImageOutputFormats,
        complexity: false,
        sizes: { description: 'Unknown' },
        fileInput: true,
        maskInput: true,
        maxImagesPerCall: 10,
      },
    },
    requestConfig: { image: { responseFormat: 'provider-default' } },
  },
} as const satisfies Readonly<Record<string, OpenAIImageModelEntry>>;

export type OpenAIImageModelDefinitions = typeof openaiImageModelEntries &
  typeof imageModelAliases;

function resolveOpenAIImageModelEntry(modelId: string): OpenAIImageModelEntry {
  if (Object.prototype.hasOwnProperty.call(openaiImageModelEntries, modelId)) {
    return openaiImageModelEntries[
      modelId as keyof typeof openaiImageModelEntries
    ];
  }
  if (Object.prototype.hasOwnProperty.call(imageModelAliases, modelId)) {
    return imageModelAliases[modelId as keyof typeof imageModelAliases];
  }
  return {
    capabilities: {
      image: {
        sizes: { description: 'Unknown' },
        fileInput: 'unknown',
        maskInput: 'unknown',
        maxImagesPerCall: modelId.startsWith('gpt-image-') ? 10 : 1,
      },
    },
    requestConfig: {
      image: {
        responseFormat:
          modelId.startsWith('chatgpt-image-') ||
          modelId.startsWith('gpt-image-')
            ? 'provider-default'
            : 'b64_json',
      },
    },
  };
}

export const openaiImageModelMaxImagesPerCall: Record<string, number> =
  Object.fromEntries(
    Object.entries({ ...openaiImageModelEntries, ...imageModelAliases }).map(
      ([modelId, entry]) => [
        modelId,
        entry.capabilities.image.maxImagesPerCall ?? 1,
      ],
    ),
  );

const defaultTranscriptionRequestConfig: OpenAITranscriptionModelEntry['requestConfig']['transcription'] =
  {
    languageField: 'language',
  };

const openaiTranscriptionModelEntries = {
  'whisper-1': {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: true,
        streamingDelay: false,
        streamingKeywords: false,
        streamingPrompt: true,
        duration: true,
        segments: true,
        language: true,
      },
    },
    requestConfig: {
      transcription: {
        ...defaultTranscriptionRequestConfig,
        responseFormat: 'verbose_json',
      },
    },
  },
  'gpt-4o-mini-transcribe': {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: true,
        streamingDelay: false,
        streamingKeywords: false,
        streamingPrompt: true,
        duration: false,
        segments: false,
        language: false,
      },
    },
    requestConfig: { transcription: defaultTranscriptionRequestConfig },
  },
  'gpt-4o-transcribe': {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: true,
        streamingDelay: false,
        streamingKeywords: false,
        streamingPrompt: true,
        duration: false,
        segments: false,
        language: false,
      },
    },
    requestConfig: { transcription: defaultTranscriptionRequestConfig },
  },
  'gpt-4o-transcribe-diarize': {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: false,
        streamingDelay: false,
        streamingKeywords: false,
        streamingPrompt: false,
        duration: true,
        segments: true,
        language: false,
      },
    },
    requestConfig: {
      transcription: {
        ...defaultTranscriptionRequestConfig,
        responseFormat: 'diarized_json',
        chunkingStrategy: 'auto',
      },
    },
  },
  'gpt-transcribe': {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: true,
        streamingDelay: false,
        streamingKeywords: true,
        streamingPrompt: true,
        duration: true,
        segments: false,
        language: true,
      },
    },
    requestConfig: { transcription: { languageField: 'languages' } },
  },
  'gpt-live-transcribe': {
    capabilities: {
      transcription: {
        transcription: false,
        streaming: true,
        streamingDelay: true,
        streamingKeywords: true,
        streamingPrompt: true,
        duration: false,
        segments: false,
        language: false,
      },
    },
    requestConfig: { transcription: { languageField: 'languages' } },
  },
  'gpt-realtime-whisper': {
    capabilities: {
      transcription: {
        transcription: false,
        streaming: true,
        streamingDelay: true,
        streamingKeywords: false,
        streamingPrompt: false,
        duration: false,
        segments: false,
        language: false,
      },
    },
    requestConfig: { transcription: defaultTranscriptionRequestConfig },
  },
  // Known IDs without declared capabilities retain the custom-model fallback.
  'gpt-4o-mini-transcribe-2025-03-20': undefined,
  'gpt-4o-mini-transcribe-2025-12-15': undefined,
} satisfies Readonly<Record<string, OpenAITranscriptionModelEntry | undefined>>;

const transcriptionSnapshotModelIds = [
  'gpt-transcribe',
  'gpt-live-transcribe',
  'gpt-realtime-whisper',
] as const;

function resolveOpenAITranscriptionModelEntry(
  modelId: string,
): OpenAITranscriptionModelEntry {
  if (
    Object.prototype.hasOwnProperty.call(
      openaiTranscriptionModelEntries,
      modelId,
    )
  ) {
    const entry =
      openaiTranscriptionModelEntries[
        modelId as keyof typeof openaiTranscriptionModelEntries
      ];
    if (entry != null) return entry;
  }
  for (const baseModelId of transcriptionSnapshotModelIds) {
    if (modelId.startsWith(`${baseModelId}-`)) {
      return openaiTranscriptionModelEntries[baseModelId];
    }
  }
  return {
    capabilities: {
      transcription: {
        transcription: 'unknown',
        streaming: 'unknown',
        streamingDelay: 'unknown',
        streamingKeywords: 'unknown',
        streamingPrompt: 'unknown',
        duration: 'unknown',
        segments: 'unknown',
        language: 'unknown',
      },
    },
    requestConfig: { transcription: defaultTranscriptionRequestConfig },
  };
}

const openaiSpeechTranslationModelEntries = {
  'gpt-realtime-translate': {
    capabilities: {
      speechTranslation: {
        translatedAudio: true,
        translatedText: true,
        sourceTranscript: true,
      },
    },
  },
} satisfies Readonly<Record<string, OperationModelEntry<'speechTranslation'>>>;

const openaiSpeechModelEntries = {
  'tts-1': { capabilities: { speech: { instructions: false } } },
  'tts-1-hd': { capabilities: { speech: { instructions: false } } },
  'gpt-4o-mini-tts': { capabilities: { speech: { instructions: true } } },
  // Known IDs without declared capabilities retain the custom-model fallback.
  'gpt-4o-mini-tts-2025-03-20': undefined,
  'gpt-4o-mini-tts-2025-12-15': undefined,
  'tts-1-1106': undefined,
  'tts-1-hd-1106': undefined,
} satisfies Readonly<Record<string, OperationModelEntry<'speech'> | undefined>>;

const openaiDecisionModelEntries = Object.fromEntries(
  openaiLanguageModelRows
    .filter(([, row]) => row.documented && row.endpoints.includes('decision'))
    .map(([modelId]) => [
      modelId,
      {
        capabilities: {
          decision: {
            questionTypes: {
              boolean: true,
              choice: true,
              score: true,
              box: false,
            },
            inputs: { image: true },
            reasoning: false,
            maxOutputTokens: false,
          },
        },
      } satisfies OperationModelEntry<'decision'>,
    ]),
);

type RealtimeRequestConfig = {
  api: 'live' | 'realtime';
  startup: 'session-start' | 'session-update';
  finalization: 'session-close' | 'transport-close';
};

type OpenAIRealtimeModelEntry = {
  capabilities: { realtime: NonNullable<ModelCapabilities['realtime']> };
  requestConfig: { realtime: RealtimeRequestConfig };
};

type OpenAIRequestConfig = {
  language?: OpenAILanguageModelEntry['requestConfig']['language'];
  image?: OpenAIImageModelEntry['requestConfig']['image'];
  transcription?: OpenAITranscriptionModelEntry['requestConfig']['transcription'];
  realtime?: RealtimeRequestConfig;
};

type OpenAIModelEntry = ModelEntry<OpenAIRequestConfig> & {
  discontinued?: boolean;
  capabilities: ModelCapabilities & {
    language?: OpenAILanguageModelEntry['capabilities']['language'];
    image?: OpenAIImageCapabilities;
    transcription?: OpenAITranscriptionCapabilities;
  };
  providerOptions?: {
    language?: OpenAILanguageModelEntry['providerOptions']['language'];
  };
};

const liveModelEntry = {
  capabilities: {
    realtime: {
      conversation: 'continuous',
      transports: ['websocket', 'webrtc'],
      connections: ['server-websocket', 'webrtc'],
    },
  },
  requestConfig: {
    realtime: {
      api: 'live',
      startup: 'session-start',
      finalization: 'session-close',
    },
  },
} as const satisfies OpenAIRealtimeModelEntry;

const realtimeModelEntry = {
  capabilities: {
    realtime: {
      conversation: 'turn-based',
      transports: ['websocket'],
      connections: ['client-secret-websocket', 'server-websocket'],
    },
  },
  requestConfig: {
    realtime: {
      api: 'realtime',
      startup: 'session-update',
      finalization: 'transport-close',
    },
  },
} as const satisfies OpenAIRealtimeModelEntry;

const realtimeModelEntries = {
  'gpt-live-1': liveModelEntry,
  'gpt-live-1.1': liveModelEntry,
  'gpt-live-1.2': liveModelEntry,
  'gpt-realtime': realtimeModelEntry,
} as const;

export type OpenAIKnownLiveModelId = {
  [ModelId in keyof typeof realtimeModelEntries]: (typeof realtimeModelEntries)[ModelId]['requestConfig']['realtime']['api'] extends 'live'
    ? ModelId
    : never;
}[keyof typeof realtimeModelEntries];

/** Keep the existing realtime interface's shape while deriving it from the catalog. */
export const openaiLiveRealtimeCapabilities = {
  ...liveModelEntry.capabilities.realtime,
  startup: liveModelEntry.requestConfig.realtime.startup,
  finalization: liveModelEntry.requestConfig.realtime.finalization,
} as const;

/**
 * The catalog consumed by request builders and documentation. Source declarations
 * are grouped by operation; entries for the same model combine their sections.
 * An absent section is undeclared, not an instruction to reject a request.
 */
export const openaiModelCatalog: Readonly<Record<string, OpenAIModelEntry>> =
  combineModelEntries([
    openaiLanguageModelEntries,
    openaiEmbeddingModelEntries,
    openaiImageModelEntries,
    openaiTranscriptionModelEntries,
    openaiSpeechTranslationModelEntries,
    openaiSpeechModelEntries,
    openaiDecisionModelEntries,
    realtimeModelEntries,
  ]);

function combineModelEntries(
  catalogs: ReadonlyArray<
    Readonly<Record<string, OpenAIModelEntry | undefined>>
  >,
): Record<string, OpenAIModelEntry> {
  const entries = new Map<string, OpenAIModelEntry>();
  for (const catalog of catalogs) {
    for (const [modelId, entry] of Object.entries(catalog)) {
      if (entry == null) continue;
      const previous = entries.get(modelId);
      entries.set(modelId, {
        ...(previous?.discontinued || entry.discontinued
          ? { discontinued: true }
          : {}),
        capabilities: { ...previous?.capabilities, ...entry.capabilities },
        ...(previous?.providerOptions != null || entry.providerOptions != null
          ? {
              providerOptions: {
                ...previous?.providerOptions,
                ...entry.providerOptions,
              },
            }
          : {}),
        ...(previous?.requestConfig != null || entry.requestConfig != null
          ? {
              requestConfig: {
                ...previous?.requestConfig,
                ...entry.requestConfig,
              },
            }
          : {}),
      });
    }
  }
  return Object.fromEntries(entries);
}

function findModelEntry(modelId: string): OpenAIModelEntry | undefined {
  if (Object.prototype.hasOwnProperty.call(openaiModelCatalog, modelId)) {
    return openaiModelCatalog[modelId];
  }
  return Object.prototype.hasOwnProperty.call(imageModelAliases, modelId)
    ? imageModelAliases[modelId as keyof typeof imageModelAliases]
    : undefined;
}

/**
 * Returns endpoint-specific catalog metadata, or `undefined` for unlisted IDs.
 * Provider options are included where the catalog declares their descriptions
 * and model support (currently the Responses API).
 */
export function openaiModelCapabilities(
  modelId: OpenAIModelIds[keyof OpenAIModelIds] | (string & {}),
) {
  const entry = findModelEntry(modelId);
  if (entry == null) return;

  const { language, realtime, ...operations } = entry.capabilities;
  const operationEndpoints = Object.fromEntries(
    Object.entries(operations).map(([operation, capabilities]) => [
      operation,
      { operation, capabilities },
    ]),
  ) as {
    [Operation in keyof typeof operations]?: {
      operation: Operation;
      capabilities: NonNullable<(typeof operations)[Operation]>;
    };
  };
  const declaredEndpoints: readonly string[] =
    Object.prototype.hasOwnProperty.call(openaiModelDefinitions, modelId)
      ? openaiModelDefinitions[modelId as keyof typeof openaiModelDefinitions]
          .endpoints
      : [];

  function languageEndpoint(endpoint: 'responses' | 'chat') {
    if (language == null || !declaredEndpoints.includes(endpoint)) {
      return;
    }

    const { usage, streaming } = language.tools;
    return {
      operation: 'language' as const,
      capabilities: {
        inputs: {
          ...language.inputs,
          audio:
            endpoint === 'responses'
              ? language.endpoints.responses.audioUnderstanding
              : false,
          video:
            endpoint === 'responses'
              ? language.endpoints.responses.videoUnderstanding
              : false,
        },
        objectGeneration: language.objectGeneration,
        tools: {
          usage,
          streaming,
          withReasoning:
            usage === true &&
            language.reasoning.support === true &&
            (endpoint === 'responses' ||
              language.endpoints.chat.functionToolsWithReasoning),
          ...(endpoint === 'responses'
            ? {
                async: language.tools.async,
                videoRead: language.tools.videoRead,
              }
            : {}),
        },
        reasoning: {
          support: language.reasoning.support,
          efforts:
            endpoint === 'chat'
              ? language.reasoning.efforts?.filter(effort => effort !== 'max')
              : language.reasoning.efforts,
        },
        sampling: {
          ...language.sampling,
          ...(endpoint === 'chat' && language.reasoning.support === true
            ? {
                logprobs:
                  language.reasoning.sampling === 'reasoning-effort-none'
                    ? atReasoningEffortNone
                    : false,
              }
            : {}),
        },
        serviceTiers: language.serviceTiers,
        promptCache: language.promptCache,
        ...(endpoint === 'responses'
          ? { configurationUpdates: language.configurationUpdates }
          : {}),
      },
    };
  }

  const responses = languageEndpoint('responses');
  const chat = languageEndpoint('chat');
  return {
    provider: 'openai' as const,
    modelId,
    endpoints: {
      ...(responses == null
        ? {}
        : {
            responses: {
              ...responses,
              providerOptions: Object.fromEntries(
                Object.entries(openaiProviderOptions.language).map(
                  ([name, definition]) => [
                    name,
                    {
                      ...definition,
                      support:
                        entry.providerOptions?.language?.[
                          name as OpenAILanguageProviderOption
                        ] ?? 'unknown',
                    },
                  ],
                ),
              ) as Record<
                OpenAILanguageProviderOption,
                ProviderOptionDefinition & { support: ModelCapability }
              >,
            },
          }),
      ...(chat == null ? {} : { chat }),
      ...operationEndpoints,
      ...(realtime == null
        ? {}
        : entry.requestConfig?.realtime?.api === 'live'
          ? { live: { operation: 'realtime' as const, capabilities: realtime } }
          : {
              realtime: {
                operation: 'realtime' as const,
                capabilities: realtime,
              },
            }),
    },
  };
}

export function getOpenAILanguageModelEntry(
  requestedModelId: string,
): OpenAILanguageModelEntry {
  // Bedrock prefixes OpenAI model IDs with the provider and optionally a region.
  const modelId = requestedModelId.replace(
    /^(?:(?:global|us|eu|apac|us-gov|jp|au|ca)\.)?openai\./,
    '',
  );

  if (
    Object.prototype.hasOwnProperty.call(
      openaiListedLanguageModelEntries,
      modelId,
    )
  ) {
    return openaiListedLanguageModelEntries[modelId];
  }

  // A dated snapshot of a listed model uses that model's row, except for
  // capabilities gated to an exact model ID.
  const baseModelId = modelId.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  if (
    baseModelId !== modelId &&
    Object.prototype.hasOwnProperty.call(
      openaiListedLanguageModelEntries,
      baseModelId,
    )
  ) {
    const entry = openaiListedLanguageModelEntries[baseModelId];
    if (
      !entry.capabilities.language.endpoints.responses.videoUnderstanding &&
      !entry.capabilities.language.endpoints.responses.audioUnderstanding &&
      entry.providerOptions.language.persistentReasoning === false
    ) {
      return entry;
    }

    return {
      ...entry,
      providerOptions: {
        language: {
          ...entry.providerOptions.language,
          persistentReasoning: false,
        },
      },
      capabilities: {
        ...entry.capabilities,
        language: {
          ...entry.capabilities.language,
          inputs: {
            ...entry.capabilities.language.inputs,
            audio: false,
            video: false,
          },
          tools: {
            ...entry.capabilities.language.tools,
            videoRead: false,
          },
          endpoints: {
            ...entry.capabilities.language.endpoints,
            responses: {
              ...entry.capabilities.language.endpoints.responses,
              videoUnderstanding: false,
              audioUnderstanding: false,
            },
          },
        },
      },
    };
  }

  return isUnlistedReasoningModelId(modelId)
    ? unknownReasoningModelEntry
    : unknownModelEntry;
}

export function getOpenAIImageModelEntry(
  modelId: string,
): OpenAIImageModelEntry {
  const entry = findModelEntry(modelId);
  return entry?.capabilities.image != null && entry.requestConfig?.image != null
    ? {
        capabilities: { image: entry.capabilities.image },
        requestConfig: { image: entry.requestConfig.image },
      }
    : resolveOpenAIImageModelEntry(modelId);
}

export function getOpenAITranscriptionModelEntry(
  modelId: string,
): OpenAITranscriptionModelEntry {
  const entry = findModelEntry(modelId);
  return entry?.capabilities.transcription != null &&
    entry.requestConfig?.transcription != null
    ? {
        capabilities: { transcription: entry.capabilities.transcription },
        requestConfig: { transcription: entry.requestConfig.transcription },
      }
    : resolveOpenAITranscriptionModelEntry(modelId);
}

export function getOpenAIRealtimeModelEntry(
  modelId: string,
  api?: 'live' | 'realtime',
): OpenAIRealtimeModelEntry {
  const entry = findModelEntry(modelId);
  if (
    entry?.capabilities.realtime != null &&
    entry.requestConfig?.realtime != null &&
    (api == null || entry.requestConfig.realtime.api === api)
  ) {
    return {
      capabilities: { realtime: entry.capabilities.realtime },
      requestConfig: { realtime: entry.requestConfig.realtime },
    };
  }
  return api === 'live' ? liveModelEntry : realtimeModelEntry;
}

export type OpenAILanguageModelCapabilities = {
  isReasoningModel: boolean;
  systemMessageMode: 'remove' | 'system' | 'developer';
  supportsFlexProcessing: boolean;
  supportsPriorityProcessing: boolean;
  supportsConfigurationUpdate: boolean;
  supportsAsyncToolCalling: boolean;
  supportedReasoningEfforts: readonly string[] | undefined;
  supportsChatFunctionToolsWithReasoning: boolean;
  supportsNonReasoningParameters: boolean;
};

/** Compatibility projection for callers that still consume the legacy shape. */
export function getOpenAILanguageModelCapabilities(
  modelId: string,
): OpenAILanguageModelCapabilities {
  const {
    capabilities: { language: capabilities },
    requestConfig: { language: requestConfig },
  } = getOpenAILanguageModelEntry(modelId);

  return {
    isReasoningModel: capabilities.reasoning.support === true,
    systemMessageMode: requestConfig.systemMessageMode,
    supportsFlexProcessing: capabilities.serviceTiers.flex,
    supportsPriorityProcessing: capabilities.serviceTiers.priority,
    supportsConfigurationUpdate: capabilities.configurationUpdates,
    supportsAsyncToolCalling: capabilities.tools.async,
    supportedReasoningEfforts: capabilities.reasoning.efforts,
    supportsChatFunctionToolsWithReasoning:
      capabilities.endpoints.chat.functionToolsWithReasoning,
    supportsNonReasoningParameters:
      capabilities.reasoning.sampling === 'reasoning-effort-none',
  };
}

type OpenAIEndpointModelId<
  Endpoint extends 'chat' | 'responses' | 'completion' | 'decision',
> = {
  [ModelId in keyof typeof openaiModelDefinitions]: Endpoint extends (typeof openaiModelDefinitions)[ModelId]['endpoints'][number]
    ? ModelId
    : never;
}[keyof typeof openaiModelDefinitions];

/** Known model IDs, derived from the declarations used to build the catalog. */
export type OpenAIModelIds = {
  chat: OpenAIEndpointModelId<'chat'>;
  responses: OpenAIEndpointModelId<'responses'>;
  completion: OpenAIEndpointModelId<'completion'>;
  decision: OpenAIEndpointModelId<'decision'>;
  embedding: keyof typeof openaiEmbeddingModelEntries;
  image: keyof OpenAIImageModelDefinitions;
  transcription: keyof typeof openaiTranscriptionModelEntries;
  speechTranslation: keyof typeof openaiSpeechTranslationModelEntries;
  speech: keyof typeof openaiSpeechModelEntries;
  realtime: keyof typeof realtimeModelEntries;
};
