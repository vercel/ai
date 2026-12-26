import {
  APICallError,
  InvalidArgumentError,
  InvalidResponseDataError,
  UnsupportedFunctionalityError,
  type JSONObject,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4Content,
  type LanguageModelV4CustomContent,
  type LanguageModelV4FinishReason,
  type LanguageModelV4FunctionTool,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4Prompt,
  type LanguageModelV4Source,
  type LanguageModelV4StreamPart,
  type LanguageModelV4StreamResult,
  type LanguageModelV4ToolCall,
  type SharedV4ProviderMetadata,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonResponseHandler,
  createProviderStreamError,
  createToolNameMapping,
  generateId,
  isCustomReasoning,
  isProviderStreamError,
  mapReasoningToProviderBudget,
  mapReasoningToProviderEffort,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  resolveProviderOptions,
  resolveProviderReference,
  secureJsonParse,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type FetchFunction,
  type InferSchema,
  type ParseResult,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { anthropicFailedResponseHandler } from './anthropic-error';
import { withAnthropicRequestTelemetryRedaction } from './redact-anthropic-request-credentials';
import {
  getAnthropicLanguageModelEntry,
  getAnthropicModelCapabilities,
} from './anthropic-model-catalog';
import type { AnthropicMessageMetadata } from './anthropic-message-metadata';
import { mapAnthropicCitation } from './map-anthropic-citation';
import type { AnthropicTextProviderMetadata } from './anthropic-provider-metadata';
import {
  anthropicChunkSchema,
  anthropicResponseSchema,
  type AnthropicContainer,
  type AnthropicMcpToolListing,
  type AnthropicReasoningMetadata,
  type AnthropicResponseContextManagement,
  type AnthropicStopDetails,
  type AnthropicTool,
  type AnthropicToolCallCaller,
  type Citation,
} from './anthropic-api';
import {
  anthropicLanguageModelOptions,
  type AnthropicModelId,
  type AnthropicLanguageModelOptions,
} from './anthropic-language-model-options';
import { prepareTools } from './anthropic-prepare-tools';
import {
  convertAnthropicUsage,
  type AnthropicUsage,
} from './convert-anthropic-usage';
import {
  convertToAnthropicPrompt,
  getInlineToolsFromPrompt,
  type AnthropicMediaPartConverter,
} from './convert-to-anthropic-prompt';
import { CacheControlValidator } from './get-cache-control';
import { mapAnthropicStopReason } from './map-anthropic-stop-reason';
import { mapAnthropicUsageIteration } from './map-anthropic-usage-iteration';
import { sanitizeJsonSchema } from './sanitize-json-schema';
import { supportsNativeStructuredOutputSchema } from './supports-native-structured-output-schema';
import { computerToolset_20260801Members } from './tool/computer-toolset_20260801';

function validateToolsetMember({
  toolsetName,
  memberName,
  tools,
}: {
  toolsetName: string;
  memberName: string;
  tools: AnthropicTool[] | undefined;
}): void {
  const toolset = tools?.find(
    tool => 'type' in tool && tool.type === 'computer_toolset_20260801',
  );

  if (
    toolsetName !== 'computer' ||
    toolset == null ||
    !computerToolset_20260801Members.some(member => member === memberName) ||
    toolset.configs?.[memberName]?.enabled === false
  ) {
    throw new InvalidResponseDataError({
      data: { toolsetName, memberName },
      message: `Received an unavailable toolset member: ${toolsetName}.${memberName}.`,
    });
  }
}

function createAnthropicStreamError(error: {
  message: string;
  type: string;
  code?: string | number | null;
  statusCode?: number | null;
  isRetryable?: boolean | null;
  data?: unknown;
}) {
  const inferredMetadata = getAnthropicStreamErrorMetadata(error.type);

  return createProviderStreamError({
    message: error.message,
    type: error.type,
    code: error.code ?? undefined,
    statusCode: error.statusCode ?? inferredMetadata.statusCode,
    isRetryable: error.isRetryable ?? inferredMetadata.isRetryable,
    data: 'data' in error ? error.data : error,
  });
}

function getAnthropicStreamErrorMetadata(type: string): {
  statusCode?: number;
  isRetryable?: boolean;
} {
  switch (type) {
    case 'api_error':
      return { statusCode: 500, isRetryable: true };
    case 'overloaded_error':
      return { statusCode: 529, isRetryable: true };
    case 'rate_limit_error':
      return { statusCode: 429, isRetryable: true };
    case 'request_too_large':
      return { statusCode: 413, isRetryable: false };
    case 'authentication_error':
      return { statusCode: 401, isRetryable: false };
    case 'permission_error':
      return { statusCode: 403, isRetryable: false };
    case 'not_found_error':
      return { statusCode: 404, isRetryable: false };
    case 'billing_error':
    case 'invalid_request_error':
      return { statusCode: 400, isRetryable: false };
    default:
      return {};
  }
}

export function createMcpToolListing(
  listing: AnthropicMcpToolListing,
): LanguageModelV4CustomContent {
  return {
    type: 'custom',
    kind: 'anthropic.mcp_tool_listing',
    providerMetadata: { anthropic: listing },
  };
}

export function createCitationSource(
  citation: Citation,
  citationDocuments: Array<{
    title: string;
    filename?: string;
    mediaType: string;
  }>,
  generateId: () => string,
): LanguageModelV4Source | undefined {
  if (citation.type === 'web_search_result_location') {
    return {
      type: 'source',
      sourceType: 'url',
      id: generateId(),
      url: citation.url,
      title: citation.title ?? undefined,
      providerMetadata: {
        anthropic: {
          citedText: citation.cited_text,
          encryptedIndex: citation.encrypted_index,
        },
      },
    };
  }

  if (citation.type !== 'page_location' && citation.type !== 'char_location') {
    return;
  }

  const documentInfo = citationDocuments[citation.document_index];

  if (!documentInfo) {
    return;
  }

  return {
    type: 'source' as const,
    sourceType: 'document' as const,
    id: generateId(),
    mediaType: documentInfo.mediaType,
    title: citation.document_title ?? documentInfo.title,
    filename: documentInfo.filename,
    providerMetadata: {
      anthropic:
        citation.type === 'page_location'
          ? {
              citedText: citation.cited_text,
              startPageNumber: citation.start_page_number,
              endPageNumber: citation.end_page_number,
            }
          : {
              citedText: citation.cited_text,
              startCharIndex: citation.start_char_index,
              endCharIndex: citation.end_char_index,
            },
    } satisfies SharedV4ProviderMetadata,
  };
}

function getAnthropicCallerInfo(caller: AnthropicToolCallCaller | undefined) {
  return caller == null
    ? undefined
    : {
        type: caller.type,
        toolId: 'tool_id' in caller ? caller.tool_id : undefined,
      };
}

function getAnthropicCallerMetadata(
  caller: AnthropicToolCallCaller | undefined,
) {
  const callerInfo = getAnthropicCallerInfo(caller);
  return callerInfo == null
    ? {}
    : { providerMetadata: { anthropic: { caller: callerInfo } } };
}

/**
 * Maps the custom tool names of toolset tools (e.g. the computer toolset) to
 * the toolset name that the Anthropic API uses in `toolset_name`.
 */
function getAnthropicToolsetNames(
  tools: LanguageModelV4CallOptions['tools'],
): Record<string, string> {
  const toolsetNames: Record<string, string> = {};

  for (const tool of tools ?? []) {
    if (
      tool.type === 'provider' &&
      tool.id === 'anthropic.computer_toolset_20260801'
    ) {
      toolsetNames[tool.name] = 'computer';
    }
  }

  return toolsetNames;
}

/**
 * Toolset member calls (e.g. `left_click` from the computer toolset) are
 * exposed as a single tool call on the toolset tool. The member name is
 * injected as the `action` property, matching the input shape of the older
 * computer tool versions.
 */
function toToolsetMemberInput({
  memberName,
  input,
}: {
  memberName: string;
  input: unknown;
}): JSONObject {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InvalidResponseDataError({
      data: input,
      message: 'Invalid toolset member input: expected an object.',
    });
  }

  return {
    ...(input as JSONObject),
    action: memberName,
  };
}

function getProviderOptionsName(provider: string): string {
  const dotIndex = provider.indexOf('.');
  return dotIndex === -1 ? provider : provider.substring(0, dotIndex);
}

/**
 * Keeps the tool definitions unchanged when a client-side tool search loads
 * tools: the deferred tools are always sent with `defer_loading`, and each
 * search result loads its tools through tool references.
 */
function loadToolsByReference({
  tools = [],
  prompt,
  toolSearch: { deferredTools, loadedTools },
}: Required<Pick<LanguageModelV4CallOptions, 'prompt' | 'toolSearch'>> &
  Pick<LanguageModelV4CallOptions, 'tools'>): Pick<
  LanguageModelV4CallOptions,
  'prompt' | 'tools'
> {
  const deferredNames = new Set(deferredTools.map(tool => tool.name));
  const referencedNames = new Set(Object.values(loadedTools).flat());

  return {
    tools: [
      ...tools.filter(tool => !deferredNames.has(tool.name)),
      ...deferredTools.map(tool =>
        // a loaded tool without a search result cannot be referenced:
        !referencedNames.has(tool.name) &&
        tools.some(loaded => loaded.name === tool.name)
          ? tool
          : {
              ...tool,
              providerOptions: {
                ...tool.providerOptions,
                anthropic: {
                  ...tool.providerOptions?.anthropic,
                  deferLoading: true,
                },
              },
            },
      ),
    ],
    prompt: prompt.map(message =>
      message.role !== 'tool'
        ? message
        : {
            ...message,
            content: message.content.map(part =>
              part.type === 'tool-result' &&
              Object.hasOwn(loadedTools, part.toolCallId)
                ? {
                    ...part,
                    output: {
                      type: 'content' as const,
                      value: loadedTools[part.toolCallId]
                        .filter(toolName => deferredNames.has(toolName))
                        .map(toolName => ({
                          type: 'custom' as const,
                          providerOptions: {
                            anthropic: { type: 'tool-reference', toolName },
                          },
                        })),
                    },
                  }
                : part,
            ),
          },
    ),
  };
}

export type AnthropicLanguageModelConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  buildRequestUrl?: (baseURL: string, isStreaming: boolean) => string;
  /** Custom media conversion for compatible providers; undefined uses the default. */
  convertMediaPart?: AnthropicMediaPartConverter;
  transformRequestBody?: (
    args: Record<string, any>,
    betas: Set<string>,
  ) => Record<string, any>;
  transformRequestHeaders?: (
    headers: Record<string, string | undefined>,
    providerOptions: LanguageModelV4CallOptions['providerOptions'],
  ) =>
    | Record<string, string | undefined>
    | PromiseLike<Record<string, string | undefined>>;
  supportedUrls?: () => LanguageModelV4['supportedUrls'];
  generateId?: () => string;
  supportsNativeStructuredOutput?: boolean;
  supportsStrictTools?: boolean;
  /** Opt in only for platforms that support Anthropic message threads. */
  supportsMessageThreads?: boolean;
  /** Maximum temperature for compatible providers. Defaults to 1. */
  maxTemperature?: number;
  /** Preserve temperature and topP with thinking for compatible providers. */
  supportsTemperatureAndTopPWithThinking?: boolean;
  /** Cache option namespace for compatible providers. Defaults to anthropic. */
  cacheControlProviderOptionsName?: string;
};

/**
 * Legacy names of custom providerOptions keys, read when the current key is
 * absent.
 */
const LEGACY_PROVIDER_OPTIONS_NAMES: Record<string, readonly string[]> = {
  // The Google Vertex Anthropic provider was renamed from `vertex` to
  // `googleVertex`, which silently changed its custom providerOptions key.
  googleVertex: ['vertex'],
};

const TEXT_OR_THINKING_BLOCK_TYPES = new Set<string>([
  'redacted_thinking',
  'text',
  'thinking',
]);

function isContinuationStopReason(
  stopReason: string | null | undefined,
): boolean {
  return stopReason === 'pause_turn' || stopReason === 'tool_use';
}

/**
 * Text parts to return when the JSON response tool is in use: the text after
 * the last tool call or result, and only if the tool was never called.
 */
function getJsonResponseToolFallbackText<
  PART extends { type: string; name?: unknown },
>(
  content: ReadonlyArray<PART>,
  stopReason: string | null | undefined,
): Set<PART> {
  const text = new Set<PART>();
  if (isContinuationStopReason(stopReason)) {
    return text;
  }

  for (const part of content) {
    if (part.type === 'tool_use' && part.name === 'json') {
      return new Set();
    }
    if (part.type === 'text') {
      text.add(part);
    } else if (!TEXT_OR_THINKING_BLOCK_TYPES.has(part.type)) {
      text.clear();
    }
  }

  return text;
}

export class AnthropicLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: AnthropicModelId;

  protected readonly config: AnthropicLanguageModelConfig;
  protected readonly generateId: () => string;

  static [WORKFLOW_SERIALIZE](model: AnthropicLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: AnthropicModelId;
    config: AnthropicLanguageModelConfig;
  }) {
    return new AnthropicLanguageModel(options.modelId, options.config);
  }

  constructor(modelId: AnthropicModelId, config: AnthropicLanguageModelConfig) {
    this.modelId = modelId;
    this.config = config;
    this.generateId = config.generateId ?? generateId;
  }

  supportsUrl(url: URL): boolean {
    return url.protocol === 'https:';
  }

  get provider(): string {
    return this.config.provider;
  }

  get supportedUrls() {
    return this.config.supportedUrls?.() ?? {};
  }

  static async prepareRequest({
    modelId,
    config,
    options: {
      userSuppliedBetas,
      prompt,
      maxOutputTokens,
      temperature,
      topP,
      topK,
      frequencyPenalty,
      presencePenalty,
      stopSequences,
      responseFormat,
      seed,
      tools,
      toolChoice,
      toolSearch,
      reasoning,
      providerOptions,
      stream,
    },
  }: {
    modelId: AnthropicModelId;
    config: AnthropicLanguageModelConfig;
    options: LanguageModelV4CallOptions & {
      stream: boolean;
      userSuppliedBetas: Set<string>;
    };
  }) {
    const warnings: SharedV4Warning[] = [];

    if (
      toolSearch != null &&
      getAnthropicLanguageModelEntry(modelId).capabilities.language.tools
        .toolSearch === true &&
      // these requests can leave out tools that a search result refers to:
      toolChoice?.type !== 'tool' &&
      !(toolChoice?.type === 'none' && responseFormat?.type === 'json')
    ) {
      ({ tools, prompt } = loadToolsByReference({ tools, prompt, toolSearch }));
    }

    if (frequencyPenalty != null) {
      warnings.push({ type: 'unsupported', feature: 'frequencyPenalty' });
    }

    if (presencePenalty != null) {
      warnings.push({ type: 'unsupported', feature: 'presencePenalty' });
    }

    if (seed != null) {
      warnings.push({ type: 'unsupported', feature: 'seed' });
    }

    const maxTemperature = config.maxTemperature ?? 1;
    const temperatureProvider =
      config.maxTemperature == null
        ? 'anthropic'
        : getProviderOptionsName(config.provider);

    if (temperature != null && temperature > maxTemperature) {
      warnings.push({
        type: 'unsupported',
        feature: 'temperature',
        details: `${temperature} exceeds ${temperatureProvider} maximum of ${maxTemperature.toFixed(1)}. clamped to ${maxTemperature.toFixed(1)}`,
      });
      temperature = maxTemperature;
    } else if (temperature != null && temperature < 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'temperature',
        details: `${temperature} is below ${temperatureProvider} minimum of 0. clamped to 0`,
      });
      temperature = 0;
    }

    if (responseFormat?.type === 'json') {
      if (responseFormat.schema == null) {
        warnings.push({
          type: 'unsupported',
          feature: 'responseFormat',
          details:
            'JSON response format requires a schema. ' +
            'The response format is ignored.',
        });
      }
    }

    const providerOptionsName = getProviderOptionsName(config.provider);

    // Parse provider options from both canonical 'anthropic' key and custom key
    const canonicalOptions = await parseProviderOptions({
      provider: 'anthropic',
      providerOptions,
      schema: anthropicLanguageModelOptions,
    });

    // The custom key and its legacy aliases are alternatives: the first
    // present one is used.
    const {
      options: customProviderOptions,
      namespaces: [customProviderOptionsName],
    } = await resolveProviderOptions({
      providerOptions,
      namespaces:
        providerOptionsName !== 'anthropic'
          ? [
              providerOptionsName,
              ...(Object.hasOwn(
                LEGACY_PROVIDER_OPTIONS_NAMES,
                providerOptionsName,
              )
                ? LEGACY_PROVIDER_OPTIONS_NAMES[providerOptionsName]
                : []),
            ]
          : [],
      resolution: 'first',
      schema: anthropicLanguageModelOptions,
    });

    // Track if custom key was explicitly used
    const usedCustomProviderKey =
      customProviderOptionsName === providerOptionsName;

    // Merge options
    const anthropicOptions = Object.assign(
      {},
      canonicalOptions ?? {},
      customProviderOptions ?? {},
    );

    if (anthropicOptions.serviceTier != null) {
      const supportedTiers =
        providerOptionsName === 'anthropic'
          ? ['auto', 'standard_only']
          : providerOptionsName === 'minimax'
            ? ['standard', 'priority']
            : undefined;
      if (
        supportedTiers != null &&
        !supportedTiers.includes(anthropicOptions.serviceTier)
      ) {
        warnings.push({
          type: 'unsupported',
          feature: 'serviceTier',
          details: `serviceTier "${anthropicOptions.serviceTier}" is not supported by ${providerOptionsName}. Use ${supportedTiers.map(tier => `"${tier}"`).join(' or ')}.`,
        });
        anthropicOptions.serviceTier = undefined;
      }
    }

    const {
      maxOutputTokens: maxOutputTokensForModel,
      supportsStructuredOutput: modelSupportsStructuredOutput,
      supportsAdaptiveThinking,
      rejectsSamplingParameters,
      supportsXhighEffort,
      rejectsThinkingDisabledAboveHighEffort,
      rejectsThinkingDisabled,
      rejectsBudgetThinking,
      rejectsForcedToolUse,
      supportsBetweenToolsThinking,
      defaultPrefixMismatchBehavior,
      strictSchemaEnforcement,
      isKnownModel,
    } = getAnthropicModelCapabilities(modelId);

    if (!isKnownModel && maxOutputTokens == null) {
      warnings.push({
        type: 'compatibility',
        feature: 'maxOutputTokens',
        details:
          `The model "${modelId}" is unknown. ` +
          `The max output tokens have been limited to ${maxOutputTokensForModel}. ` +
          `Set maxOutputTokens explicitly to override this limit.`,
      });
    }

    if (rejectsSamplingParameters) {
      if (temperature != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'temperature',
          details: `temperature is not supported by ${modelId} and will be ignored`,
        });
        temperature = undefined;
      }
      if (topK != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'topK',
          details: `topK is not supported by ${modelId} and will be ignored`,
        });
        topK = undefined;
      }
      if (topP != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'topP',
          details: `topP is not supported by ${modelId} and will be ignored`,
        });
        topP = undefined;
      }
    }

    const isAnthropicModel = isKnownModel || modelId.includes('claude-');

    const supportsStructuredOutput =
      (config.supportsNativeStructuredOutput ?? true) &&
      modelSupportsStructuredOutput;

    const supportsResponseSchema =
      responseFormat?.type !== 'json' ||
      responseFormat.schema == null ||
      supportsNativeStructuredOutputSchema(responseFormat.schema);

    const supportsStrictTools =
      (config.supportsStrictTools ?? true) && modelSupportsStructuredOutput;

    const structureOutputMode =
      anthropicOptions?.structuredOutputMode ?? 'auto';
    let useStructuredOutput =
      structureOutputMode === 'outputFormat' ||
      (structureOutputMode === 'auto' &&
        supportsStructuredOutput &&
        supportsResponseSchema);

    // The JSON response tool relies on forced tool use, which some models
    // reject (e.g. Opus 5.5, Fable 5.1). Fall back to native structured
    // outputs even when the provider disables them by default (Bedrock,
    // Vertex), unless they would reject the schema or lose data from it.
    if (
      !useStructuredOutput &&
      rejectsForcedToolUse &&
      modelSupportsStructuredOutput &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      supportsNativeStructuredOutputSchema(responseFormat.schema)
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.anthropic.structuredOutputMode',
        details:
          `structuredOutputMode 'jsonTool' is not supported by ${modelId} because it rejects forced tool use. ` +
          `Using 'outputFormat' instead.`,
      });
      useStructuredOutput = true;
    }

    const jsonResponseTool: LanguageModelV4FunctionTool | undefined =
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      !useStructuredOutput
        ? {
            type: 'function',
            name: 'json',
            description: 'Respond with a JSON object.',
            inputSchema: responseFormat.schema,
          }
        : undefined;

    if (
      jsonResponseTool != null &&
      anthropicOptions?.disableParallelToolUse === false
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.anthropic.disableParallelToolUse',
        details:
          '`disableParallelToolUse: false` is ignored when using the JSON response tool. ' +
          'Parallel tool use is disabled to ensure a single coherent JSON tool call.',
      });
    }

    const contextManagement = anthropicOptions?.contextManagement;
    const compaction = anthropicOptions?.compaction;

    if (contextManagement != null && compaction != null) {
      throw new InvalidArgumentError({
        argument: 'providerOptions',
        message:
          'Anthropic provider options `compaction` and `contextManagement` cannot be used together.',
      });
    }

    const thread = anthropicOptions?.thread;
    if (thread != null && config.supportsMessageThreads !== true) {
      throw new UnsupportedFunctionalityError({
        functionality: 'Anthropic message threads',
        message: `${config.provider} does not support Anthropic message threads.`,
      });
    }
    if (
      thread != null &&
      (compaction != null ||
        contextManagement?.edits.some(
          edit =>
            edit.type !== 'clear_thinking_20251015' || edit.keep !== 'all',
        ))
    ) {
      throw new InvalidArgumentError({
        argument: 'providerOptions.anthropic.thread',
        message:
          'Anthropic message threads do not support compaction or context editing, except clear_thinking_20251015 with keep: "all".',
      });
    }

    // Create a shared cache control validator to track breakpoints across tools and messages
    const cacheControlValidator = new CacheControlValidator(
      config.cacheControlProviderOptionsName,
      thread != null && anthropicOptions?.cacheControl != null ? 1 : 0,
    );

    const defaultEagerInputStreaming =
      stream && (anthropicOptions?.toolStreaming ?? true);

    // Tools that tool changes add by value are only known from the prompt.
    const inlineTools = await getInlineToolsFromPrompt(prompt);

    const toolNameMapping = createToolNameMapping({
      // later entries win when provider tool names collide, so the declared
      // tools go last and an inline tool cannot take over their mapping:
      tools: [...inlineTools, ...(tools ?? [])],
      providerToolNames: {
        'anthropic.wait_20261101': 'wait',
        'anthropic.code_execution_20250522': 'code_execution',
        'anthropic.code_execution_20250825': 'code_execution',
        'anthropic.code_execution_20260120': 'code_execution',
        'anthropic.computer_20241022': 'computer',
        'anthropic.computer_20250124': 'computer',
        'anthropic.computer_20251124': 'computer',
        'anthropic.computer_toolset_20260801': 'computer',
        'anthropic.text_editor_20241022': 'str_replace_editor',
        'anthropic.text_editor_20250124': 'str_replace_editor',
        'anthropic.text_editor_20250429': 'str_replace_based_edit_tool',
        'anthropic.text_editor_20250728': 'str_replace_based_edit_tool',
        'anthropic.bash_20241022': 'bash',
        'anthropic.bash_20250124': 'bash',
        'anthropic.memory_20250818': 'memory',
        'anthropic.web_search_20250305': 'web_search',
        'anthropic.web_search_20260209': 'web_search',
        'anthropic.web_search_20260318': 'web_search',
        'anthropic.web_fetch_20250910': 'web_fetch',
        'anthropic.web_fetch_20260209': 'web_fetch',
        'anthropic.web_fetch_20260318': 'web_fetch',
        'anthropic.tool_search_regex_20251119': 'tool_search_tool_regex',
        'anthropic.tool_search_bm25_20251119': 'tool_search_tool_bm25',
        'anthropic.advisor_20260301': 'advisor',
      },
    });

    const toolsetNames = getAnthropicToolsetNames(tools);
    const inlineToolDefinitions: Array<{
      sdkName: string;
      definition: AnthropicTool;
    }> = [];

    const { prompt: messagesPrompt, betas } = await convertToAnthropicPrompt({
      prompt,
      sendReasoning: anthropicOptions?.sendReasoning ?? true,
      warnings,
      cacheControlValidator,
      toolNameMapping,
      toolsetNames,
      convertMediaPart: config.convertMediaPart,
      keepMidConversationSystemMessages:
        anthropicOptions?.midConversationSystemMessages ?? false,
      convertInlineTool: async tool => {
        const {
          tools: definitions,
          toolWarnings,
          betas,
        } = await prepareTools({
          tools: [tool],
          toolChoice: undefined,
          cacheControlValidator,
          supportsStructuredOutput,
          supportsStrictTools,
          strictSchemaEnforcement,
          // no stream-dependent defaults (eager input streaming): the
          // definition is replayed on every request and has to stay identical
          // between streaming and non-streaming calls to keep the cache.
        });

        if (definitions?.[0] != null) {
          inlineToolDefinitions.push({
            sdkName: tool.name,
            definition: definitions[0],
          });
        }

        return {
          definition: definitions?.[0],
          warnings: toolWarnings,
          betas,
        };
      },
    });

    if (thread != null) {
      const unpinnedBetas = [...betas].filter(
        beta =>
          !userSuppliedBetas.has(beta) &&
          !anthropicOptions?.anthropicBeta?.includes(beta),
      );
      if (unpinnedBetas.length > 0) {
        warnings.push({
          type: 'compatibility',
          feature: 'providerOptions.anthropic.thread',
          details:
            `Message content enabled beta headers: ${unpinnedBetas.join(', ')}. ` +
            'Thread requests require the same beta set on every turn. Pin these values with anthropicBeta on every request, or start a new thread when the set changes.',
        });
      }
      if (
        thread.type === 'continue' &&
        (messagesPrompt.system != null || (tools?.length ?? 0) > 0)
      ) {
        warnings.push({
          type: 'compatibility',
          feature: 'providerOptions.anthropic.thread',
          details:
            'Continuation uses the system prompt and tool definitions stored by the create request; supplied definitions are omitted from the wire request. ' +
            'Supply identical tools for local tool handling and fixed request settings. To change system instructions or tools, start a new thread.',
        });
      }
    }

    /*
     * Map top-level `reasoning` to Anthropic thinking/effort when provider
     * options don't already specify them. Provider options always take precedence.
     */
    if (isCustomReasoning(reasoning) && anthropicOptions?.effort == null) {
      const reasoningConfig = resolveAnthropicReasoningConfig({
        reasoning,
        modelId,
        supportsAdaptiveThinking,
        supportsXhighEffort,
        rejectsThinkingDisabled,
        supportsBetweenToolsThinking,
        maxOutputTokensForModel,
        warnings,
      });
      if (reasoningConfig != null) {
        if (anthropicOptions.thinking == null) {
          anthropicOptions.thinking = reasoningConfig.thinking;
        }
        if (
          reasoningConfig.effort != null &&
          anthropicOptions.thinking?.type !== 'disabled'
        ) {
          anthropicOptions.effort = reasoningConfig.effort;
        }
      }
    }

    // Some models always run adaptive thinking and reject `disabled` thinking
    // with a 400. Drop the unsupported setting and keep the request adaptive
    // so it still succeeds.
    if (rejectsThinkingDisabled && anthropicOptions?.thinking != null) {
      const thinking = anthropicOptions.thinking;

      if (thinking.type === 'disabled' && supportsBetweenToolsThinking) {
        warnings.push({
          type: 'unsupported',
          feature: 'providerOptions.anthropic.thinking',
          details:
            `thinking cannot be disabled for ${modelId}. ` +
            `Using 'between_tools' thinking, the lowest thinking setting, instead.`,
        });
        anthropicOptions.thinking = { type: 'between_tools' };
      } else if (
        thinking.type === 'between_tools' &&
        !supportsBetweenToolsThinking
      ) {
        warnings.push({
          type: 'unsupported',
          feature: 'providerOptions.anthropic.thinking',
          details: `'between_tools' thinking is not supported by ${modelId}. Using adaptive thinking instead.`,
        });
        anthropicOptions.thinking = { type: 'adaptive' };
      } else if (thinking.type === 'disabled') {
        warnings.push({
          type: 'unsupported',
          feature: 'providerOptions.anthropic.thinking',
          details:
            `thinking cannot be disabled for ${modelId}; it always uses adaptive thinking. ` +
            `The thinking setting has been removed. Lower 'effort' to reduce thinking.`,
        });
        anthropicOptions.thinking = undefined;
      }
    }

    // Models that only support adaptive thinking reject budget-based thinking
    // with a 400. Use adaptive thinking instead and let `effort` control how
    // much the model thinks.
    if (
      rejectsBudgetThinking &&
      anthropicOptions?.thinking?.type === 'enabled'
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.anthropic.thinking',
        details: rejectsThinkingDisabled
          ? `budget-based thinking is not supported by ${modelId}; it always uses adaptive thinking. ` +
            `Using adaptive thinking instead. Use 'effort' to control how much the model thinks.`
          : `budget-based thinking is not supported by ${modelId}. ` +
            `Using adaptive thinking instead. Use 'effort' to control how much the model thinks.`,
      });
      anthropicOptions.thinking = { type: 'adaptive' };
    }

    // Newer models only allow disabling thinking at effort levels up to and
    // including `high`; at `xhigh` and `max` the API returns a 400. Lower
    // the effort to `high` to preserve the explicit request to run without
    // thinking.
    if (
      rejectsThinkingDisabledAboveHighEffort &&
      anthropicOptions?.thinking?.type === 'disabled' &&
      (anthropicOptions.effort === 'xhigh' || anthropicOptions.effort === 'max')
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.anthropic.effort',
        details:
          `effort '${anthropicOptions.effort}' is not supported by ${modelId} when thinking is disabled. ` +
          `The effort has been lowered to 'high'.`,
      });
      anthropicOptions.effort = 'high';
    }

    // `between_tools` thinking is only accepted at `low`, `medium`, and
    // `high` effort. Lower the effort to `high` to keep the minimal thinking
    // setting instead of sending a request that the API would reject.
    if (
      anthropicOptions?.thinking?.type === 'between_tools' &&
      (anthropicOptions.effort === 'xhigh' || anthropicOptions.effort === 'max')
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.anthropic.effort',
        details:
          `effort '${anthropicOptions.effort}' is not supported with 'between_tools' thinking. ` +
          `The effort has been lowered to 'high'.`,
      });
      anthropicOptions.effort = 'high';
    }

    // Apply prefix recovery even when the caller relies on default thinking.
    const thinking: AnthropicLanguageModelOptions['thinking'] =
      anthropicOptions.thinking ??
      (defaultPrefixMismatchBehavior != null
        ? { type: 'adaptive' }
        : undefined);
    const thinkingType = thinking?.type;
    const isThinking =
      thinkingType === 'enabled' ||
      thinkingType === 'adaptive' ||
      thinkingType === 'between_tools';
    const prefixMismatchBehavior =
      (thinking != null && 'blockBinding' in thinking
        ? thinking.blockBinding?.prefixMismatchBehavior
        : undefined) ?? defaultPrefixMismatchBehavior;
    // `disabled` must still be forwarded to the API: some models (e.g. Sonnet 5)
    // default thinking on, so omitting it would leave thinking enabled and
    // consume the max_tokens budget. Binding-only recovery requests must also
    // send a thinking object without a type.
    const sendThinking =
      isThinking ||
      thinkingType === 'disabled' ||
      prefixMismatchBehavior != null;
    let thinkingBudget =
      thinking?.type === 'enabled' ? thinking.budgetTokens : undefined;
    const thinkingDisplay =
      thinking?.type === 'adaptive' ? thinking.display : undefined;

    const maxTokens = maxOutputTokens ?? maxOutputTokensForModel;

    const baseArgs = {
      // model id:
      model: modelId,

      // standardized settings:
      max_tokens: maxTokens,
      temperature,
      top_k: topK,
      top_p: topP,
      stop_sequences: stopSequences,

      // provider specific settings:
      ...(sendThinking && {
        thinking: {
          ...(thinkingType != null && { type: thinkingType }),
          ...(thinkingBudget != null && { budget_tokens: thinkingBudget }),
          ...(thinkingDisplay != null && { display: thinkingDisplay }),
          ...(prefixMismatchBehavior != null && {
            block_binding: {
              prefix_mismatch_behavior: prefixMismatchBehavior,
            },
          }),
        },
      }),
      ...((anthropicOptions?.effort ||
        anthropicOptions?.taskBudget ||
        (useStructuredOutput &&
          responseFormat?.type === 'json' &&
          responseFormat.schema != null)) && {
        output_config: {
          ...(anthropicOptions?.effort && {
            effort: anthropicOptions.effort,
          }),
          ...(anthropicOptions?.taskBudget && {
            task_budget: {
              type: anthropicOptions.taskBudget.type,
              total: anthropicOptions.taskBudget.total,
              ...(anthropicOptions.taskBudget.remaining != null && {
                remaining: anthropicOptions.taskBudget.remaining,
              }),
            },
          }),
          ...(useStructuredOutput &&
            responseFormat?.type === 'json' &&
            responseFormat.schema != null && {
              format: {
                type: 'json_schema',
                schema: sanitizeJsonSchema(responseFormat.schema),
              },
            }),
        },
      }),
      ...(anthropicOptions?.speed && {
        speed: anthropicOptions.speed,
      }),
      ...(anthropicOptions?.serviceTier && {
        service_tier: anthropicOptions.serviceTier,
      }),
      ...(anthropicOptions?.inferenceGeo && {
        inference_geo: anthropicOptions.inferenceGeo,
      }),
      ...(anthropicOptions?.fallbacks != null &&
        (anthropicOptions.fallbacks === 'default' ||
          anthropicOptions.fallbacks.length > 0) && {
          fallbacks: anthropicOptions.fallbacks,
        }),
      ...(anthropicOptions?.cacheControl && {
        cache_control: anthropicOptions.cacheControl,
      }),
      ...(anthropicOptions?.metadata?.userId != null && {
        metadata: { user_id: anthropicOptions.metadata.userId },
      }),

      // mcp servers:
      ...(anthropicOptions?.mcpServers &&
        anthropicOptions.mcpServers.length > 0 && {
          mcp_servers: anthropicOptions.mcpServers.map(server => ({
            type: server.type,
            name: server.name,
            url: server.url,
            authorization_token: server.authorizationToken,
            tool_configuration: server.toolConfiguration
              ? {
                  allowed_tools: server.toolConfiguration.allowedTools,
                  enabled: server.toolConfiguration.enabled,
                }
              : undefined,
          })),
        }),

      // container: For programmatic tool calling (just an ID string) or agent skills (object with id and skills)
      ...(anthropicOptions?.container && {
        container:
          anthropicOptions.container.skills &&
          anthropicOptions.container.skills.length > 0
            ? // Object format when skills are provided (agent skills feature)
              ({
                id: anthropicOptions.container.id,
                skills: anthropicOptions.container.skills.map(skill => ({
                  type: skill.type,
                  skill_id:
                    skill.type === 'custom'
                      ? resolveProviderReference({
                          reference: skill.providerReference,
                          provider: 'anthropic',
                        })
                      : skill.skillId,
                  version: skill.version,
                })),
              } satisfies AnthropicContainer)
            : // String format for container ID only (programmatic tool calling)
              anthropicOptions.container.id,
      }),

      // prompt:
      system: thread?.type === 'continue' ? undefined : messagesPrompt.system,
      ...(thread != null && {
        thread:
          thread.type === 'create'
            ? { type: 'create' as const }
            : {
                type: 'continue' as const,
                previous_message_id: thread.previousMessageId,
              },
      }),
      messages: messagesPrompt.messages,

      ...(anthropicOptions?.safeguards &&
        anthropicOptions.safeguards.length > 0 && {
          safeguards: anthropicOptions.safeguards.map(safeguard => ({
            type: safeguard.type,
            ...(safeguard.classifierContext !== undefined && {
              classifier_context: safeguard.classifierContext,
            }),
          })),
        }),

      ...(compaction && {
        compaction: {
          type: compaction.type,
          ...(compaction.instructions !== undefined && {
            instructions: compaction.instructions,
          }),
        },
      }),

      ...(contextManagement && {
        context_management: {
          edits: contextManagement.edits
            .map(edit => {
              const strategy = edit.type;
              switch (strategy) {
                case 'clear_tool_uses_20250919':
                  return {
                    type: edit.type,
                    ...(edit.trigger !== undefined && {
                      trigger: edit.trigger,
                    }),
                    ...(edit.keep !== undefined && { keep: edit.keep }),
                    ...(edit.clearAtLeast !== undefined && {
                      clear_at_least: edit.clearAtLeast,
                    }),
                    ...(edit.clearToolInputs !== undefined && {
                      clear_tool_inputs: edit.clearToolInputs,
                    }),
                    ...(edit.excludeTools !== undefined && {
                      exclude_tools: edit.excludeTools,
                    }),
                  };

                case 'clear_thinking_20251015':
                  return {
                    type: edit.type,
                    ...(edit.keep !== undefined && { keep: edit.keep }),
                  };

                case 'compact_20260112':
                  return {
                    type: edit.type,
                    ...(edit.trigger !== undefined && {
                      trigger: edit.trigger,
                    }),
                    ...(edit.pauseAfterCompaction !== undefined && {
                      pause_after_compaction: edit.pauseAfterCompaction,
                    }),
                    ...(edit.instructions !== undefined && {
                      instructions: edit.instructions,
                    }),
                  };

                default:
                  warnings.push({
                    type: 'other',
                    message: `Unknown context management strategy: ${strategy}`,
                  });
              }
            })
            .filter(edit => edit !== undefined),
        },
      }),
    };

    if (isThinking) {
      if (thinkingType === 'enabled' && thinkingBudget == null) {
        warnings.push({
          type: 'compatibility',
          feature: 'extended thinking',
          details:
            'thinking budget is required when thinking is enabled. using default budget of 1024 tokens.',
        });

        baseArgs.thinking = {
          type: 'enabled',
          budget_tokens: 1024,
        };

        thinkingBudget = 1024;
      }

      if (
        baseArgs.temperature != null &&
        !config.supportsTemperatureAndTopPWithThinking
      ) {
        baseArgs.temperature = undefined;
        warnings.push({
          type: 'unsupported',
          feature: 'temperature',
          details: 'temperature is not supported when thinking is enabled',
        });
      }

      if (topK != null) {
        baseArgs.top_k = undefined;
        warnings.push({
          type: 'unsupported',
          feature: 'topK',
          details: 'topK is not supported when thinking is enabled',
        });
      }

      if (topP != null && !config.supportsTemperatureAndTopPWithThinking) {
        baseArgs.top_p = undefined;
        warnings.push({
          type: 'unsupported',
          feature: 'topP',
          details: 'topP is not supported when thinking is enabled',
        });
      }

      // adjust max tokens to account for thinking:
      baseArgs.max_tokens = maxTokens + (thinkingBudget ?? 0);
    } else {
      // Only check temperature/topP mutual exclusivity for known Anthropic models
      // when thinking is not enabled. Non-Anthropic models using the Anthropic-compatible
      // API (e.g. Minimax) may require both parameters to be set.
      if (isAnthropicModel && topP != null && temperature != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'topP',
          details: `topP is not supported when temperature is set. topP is ignored.`,
        });
        baseArgs.top_p = undefined;
      }
    }

    // limit to max output tokens for known models to enable model switching without breaking it:
    if (isKnownModel && baseArgs.max_tokens > maxOutputTokensForModel) {
      // only warn if max output tokens is provided as input:
      if (maxOutputTokens != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'maxOutputTokens',
          details:
            `${baseArgs.max_tokens} (maxOutputTokens + thinkingBudget) is greater than ${modelId} ${maxOutputTokensForModel} max output tokens. ` +
            `The max output tokens have been limited to ${maxOutputTokensForModel}.`,
        });
      }
      baseArgs.max_tokens = maxOutputTokensForModel;
    }

    const explicitBetas = new Set(
      [...userSuppliedBetas, ...(anthropicOptions?.anthropicBeta ?? [])]
        .flatMap(value => value.split(',').map(beta => beta.trim()))
        .filter(Boolean),
    );
    const mcpBetas = [...explicitBetas].filter(beta =>
      beta.startsWith('mcp-client-'),
    );
    if (mcpBetas.length > 1) {
      throw new InvalidArgumentError({
        argument: 'anthropic-beta',
        message:
          'Select only one MCP connector beta across headers and anthropicBeta.',
      });
    }
    if (baseArgs.mcp_servers && mcpBetas.length === 0) {
      betas.add('mcp-client-2025-04-04');
    }

    if (
      anthropicOptions?.safeguards &&
      anthropicOptions.safeguards.length > 0
    ) {
      betas.add('dangerous-tool-use-2026-09-03');
    }

    if (compaction) {
      betas.add('compact-2026-09-04');
    }

    if (contextManagement) {
      betas.add('context-management-2025-06-27');

      // Add compaction beta if compact edit is present
      if (contextManagement.edits.some(e => e.type === 'compact_20260112')) {
        betas.add('compact-2026-01-12');
      }
    }

    if (
      anthropicOptions?.container &&
      anthropicOptions.container.skills &&
      anthropicOptions.container.skills.length > 0
    ) {
      betas.add('code-execution-2025-08-25');
      betas.add('skills-2025-10-02');
      betas.add('files-api-2025-04-14');

      if (
        !tools?.some(
          tool =>
            tool.type === 'provider' &&
            (tool.id === 'anthropic.code_execution_20250825' ||
              tool.id === 'anthropic.code_execution_20260120'),
        )
      ) {
        warnings.push({
          type: 'other',
          message: 'code execution tool is required when using skills',
        });
      }
    }

    if (anthropicOptions?.taskBudget) {
      betas.add('task-budgets-2026-03-13');
    }

    if (anthropicOptions?.speed === 'fast') {
      betas.add('fast-mode-2026-02-01');
    }

    if (thinkingDisplay === 'updates') {
      betas.add('thinking-display-updates-2026-08-18');
    }

    if (thinkingDisplay === 'titles') {
      betas.add('thinking-display-titles-2026-12-01');
      // Titles can pause while thinking continues.
      betas.add('thinking-token-count-2026-05-13');
    }

    if (prefixMismatchBehavior != null) {
      betas.add('thinking-binding-controls-2026-08-01');
    }

    if (anthropicOptions?.fallbacks === 'default') {
      betas.add('server-side-fallback-2026-07-01');
    } else if (
      anthropicOptions?.fallbacks &&
      anthropicOptions.fallbacks.length > 0
    ) {
      betas.add('server-side-fallback-2026-06-01');
    }

    const {
      tools: anthropicTools,
      toolChoice: anthropicToolChoice,
      toolWarnings,
      betas: toolsBetas,
    } = await prepareTools(
      jsonResponseTool != null
        ? {
            tools: [
              ...(tools ?? []).filter(
                tool =>
                  toolChoice?.type !== 'none' &&
                  (toolChoice?.type !== 'tool' ||
                    tool.name === toolChoice.toolName ||
                    (tool.type === 'provider' &&
                      tool.id === 'anthropic.wait_20261101')),
              ),
              jsonResponseTool,
            ],
            toolChoice: { type: 'required' },
            disableParallelToolUse: true,
            cacheControlValidator,
            supportsStructuredOutput: false,
            supportsStrictTools,
            strictSchemaEnforcement,
            defaultEagerInputStreaming,
            rejectsForcedToolUse:
              rejectsForcedToolUse || thinkingType === 'enabled',
          }
        : {
            tools: tools ?? [],
            toolChoice,
            // tool changes can add tools when `tools` is empty, so the tool
            // choice and parallel tool use settings still apply:
            hasInlineTools: inlineTools.length > 0,
            disableParallelToolUse: anthropicOptions?.disableParallelToolUse,
            cacheControlValidator,
            supportsStructuredOutput,
            supportsStrictTools,
            strictSchemaEnforcement,
            defaultEagerInputStreaming,
            rejectsForcedToolUse:
              rejectsForcedToolUse || thinkingType === 'enabled',
          },
    );

    const hasWaitTool = anthropicTools?.some(
      tool => 'type' in tool && tool.type === 'wait_20261101',
    );
    if (
      hasWaitTool &&
      getAnthropicLanguageModelEntry(modelId).capabilities.language.tools
        .async === false
    ) {
      throw new UnsupportedFunctionalityError({
        functionality: 'async tools',
        message: `Model ${modelId} does not support async tools.`,
      });
    }
    if (
      !hasWaitTool &&
      thread?.type !== 'continue' &&
      messagesPrompt.messages.some(
        message =>
          message.role === 'user' &&
          message.content.some(
            part => part.type === 'tool_result' && part.status === 'running',
          ),
      )
    ) {
      throw new InvalidArgumentError({
        argument: 'tools',
        message:
          'Running tool results require anthropic.tools.wait_20261101() in tools.',
      });
    }

    if (
      !hasWaitTool &&
      tools?.some(
        tool =>
          tool.type === 'function' &&
          tool.providerOptions?.anthropic?.async === true &&
          anthropicTools?.some(
            prepared =>
              'input_schema' in prepared && prepared.name === tool.name,
          ),
      )
    ) {
      throw new InvalidArgumentError({
        argument: 'tools',
        message:
          'Async tools require anthropic.tools.wait_20261101() in tools.',
      });
    }

    // Forced-choice and JSON-tool fallbacks restrict the declared tools.
    // MCP connectors and inline definitions, including those replayed from
    // history, must not restore other tools before the provider executes the request.
    if (
      (toolChoice?.type === 'tool' &&
        (anthropicToolChoice?.type === 'auto' || jsonResponseTool != null)) ||
      (toolChoice?.type === 'none' && jsonResponseTool != null)
    ) {
      for (const server of baseArgs.mcp_servers ?? []) {
        server.tool_configuration = {
          allowed_tools: server.tool_configuration?.allowed_tools,
          enabled: false,
        };
      }

      // Initial system tool changes are ignored by the prompt converter.
      // Validate only definitions that remain in the outgoing messages.
      const emittedInlineDefinitions = new Set(
        messagesPrompt.messages.flatMap(message =>
          message.role === 'system'
            ? message.content.flatMap(part =>
                part.type === 'tool_addition' &&
                part.tool.type === 'tool_definition'
                  ? [part.tool.definition]
                  : [],
              )
            : [],
        ),
      );
      const selectedSdkName =
        toolChoice.type === 'tool' ? toolChoice.toolName : undefined;
      const selectedTool = tools?.find(tool => tool.name === selectedSdkName);
      const selectedProviderName =
        jsonResponseTool != null &&
        selectedSdkName != null &&
        selectedTool?.type !== 'function'
          ? toolNameMapping.toProviderToolName(selectedSdkName)
          : selectedSdkName;
      const conflictingTool = inlineToolDefinitions.find(
        ({ sdkName, definition }) =>
          emittedInlineDefinitions.has(definition) &&
          (toolChoice.type === 'none' ||
            // The JSON-tool path filters application tools by SDK name before
            // conversion; the forced-choice fallback filters by provider name.
            (jsonResponseTool != null && sdkName !== selectedSdkName) ||
            !('name' in definition) ||
            definition.name !== selectedProviderName),
      );
      if (conflictingTool != null) {
        const toolName =
          'name' in conflictingTool.definition
            ? conflictingTool.definition.name
            : conflictingTool.definition.type;
        const choice =
          toolChoice.type === 'tool'
            ? `named tool choice '${toolChoice.toolName}'`
            : `tool choice 'none'`;
        throw new InvalidArgumentError({
          argument: 'toolChoice',
          message:
            `Inline tool '${toolName}' conflicts with ${choice}. ` +
            'Inline definitions must respect the tool choice when forced tool use falls back or the JSON response tool is used.',
        });
      }
    }

    // Translate only after forced-choice and JSON fallbacks have restricted MCP.
    // New connectors separate server credentials from tool permissions.
    const mcpToolsets =
      mcpBetas[0] >= 'mcp-client-2025-11-20'
        ? baseArgs.mcp_servers?.map(server => {
            const config = server.tool_configuration;
            server.tool_configuration = undefined;
            const disabled =
              config?.enabled === false || toolChoice?.type === 'none';
            const allowed = config?.allowed_tools;
            // A continuation reuses stored tool definitions and omits tools.
            // Never silently drop restrictions that only a toolset can carry.
            if (thread?.type === 'continue' && (disabled || allowed != null)) {
              throw new InvalidArgumentError({
                argument: 'providerOptions.anthropic.mcpServers',
                message:
                  'Cannot send MCP tool restrictions on a thread continuation. Start a new thread with the full history.',
              });
            }
            return {
              type: 'mcp_toolset' as const,
              mcp_server_name: server.name,
              ...(disabled || allowed != null
                ? { default_config: { enabled: false } }
                : {}),
              ...(!disabled && allowed?.length
                ? {
                    configs: Object.fromEntries(
                      allowed.map(name => [name, { enabled: true }]),
                    ),
                  }
                : {}),
            };
          })
        : undefined;

    // Extract cache control warnings once at the end
    const cacheWarnings = cacheControlValidator.getWarnings();

    return {
      args: withAnthropicRequestTelemetryRedaction({
        ...baseArgs,
        tools:
          thread?.type === 'continue'
            ? undefined
            : mcpToolsets
              ? [...(anthropicTools ?? []), ...mcpToolsets]
              : anthropicTools,
        tool_choice: anthropicToolChoice,
        stream: stream === true ? true : undefined, // do not send when not streaming
      }),
      warnings: [...warnings, ...toolWarnings, ...cacheWarnings],
      betas: new Set([
        ...(thread != null ? ['message-threads-2026-08-12'] : []),
        ...betas,
        ...toolsBetas,
        ...explicitBetas,
      ]),
      markCodeExecutionDynamic:
        hasDynamicFilteringWebToolWithoutCodeExecution(anthropicTools),
      usesJsonResponseTool: jsonResponseTool != null,
      deferToolCalls:
        strictSchemaEnforcement &&
        (responseFormat?.type === 'json' ||
          tools?.some(tool => tool.type === 'function' && tool.strict) ||
          inlineTools.some(tool => tool.type === 'function' && tool.strict)),
      includePings: stream === true && anthropicOptions?.includePings === true,
      toolNameMapping,
      preparedTools: anthropicTools,
      providerOptionsName,
      usedCustomProviderKey,
    };
  }

  private getArgs(
    options: LanguageModelV4CallOptions & {
      stream: boolean;
      userSuppliedBetas: Set<string>;
    },
  ) {
    return AnthropicLanguageModel.prepareRequest({
      modelId: this.modelId,
      config: this.config,
      options,
    });
  }

  private async getHeaders({
    betas,
    configHeaders,
    headers,
    providerOptions,
  }: {
    betas: Set<string>;
    configHeaders: Record<string, string | undefined> | undefined;
    headers: Record<string, string | undefined> | undefined;
    providerOptions: LanguageModelV4CallOptions['providerOptions'];
  }) {
    const combinedHeaders = combineHeaders(
      configHeaders,
      headers,
      betas.size > 0 ? { 'anthropic-beta': Array.from(betas).join(',') } : {},
    );

    // The merged beta list replaces any differently cased input header.
    for (const key of Object.keys(combinedHeaders)) {
      if (key !== 'anthropic-beta' && key.toLowerCase() === 'anthropic-beta') {
        delete combinedHeaders[key];
      }
    }

    return this.config.transformRequestHeaders
      ? this.config.transformRequestHeaders(combinedHeaders, providerOptions)
      : combinedHeaders;
  }

  private getBetasFromHeaders(
    configHeaders: Record<string, string | undefined> | undefined,
    requestHeaders: Record<string, string | undefined> | undefined,
  ) {
    return new Set(
      [configHeaders, requestHeaders]
        .flatMap(headers => Object.entries(headers ?? {}))
        .filter(([name]) => name.toLowerCase() === 'anthropic-beta')
        .flatMap(([, value]) => value?.toLowerCase().split(',') ?? [])
        .map(beta => beta.trim())
        .filter(Boolean),
    );
  }

  private buildRequestUrl(isStreaming: boolean): string {
    return (
      this.config.buildRequestUrl?.(this.config.baseURL, isStreaming) ??
      `${this.config.baseURL}/messages`
    );
  }

  protected transformRequestBody(
    args: Record<string, any>,
    betas: Set<string>,
  ): Record<string, any> {
    return this.config.transformRequestBody != null
      ? withAnthropicRequestTelemetryRedaction(
          this.config.transformRequestBody(args, betas),
        )
      : args;
  }

  private extractCitationDocuments(prompt: LanguageModelV4Prompt): Array<{
    title: string;
    filename?: string;
    mediaType: string;
  }> {
    const isCitationPart = (part: {
      type: string;
      mediaType?: string;
      providerOptions?: { anthropic?: { citations?: { enabled?: boolean } } };
    }) => {
      if (part.type !== 'file') {
        return false;
      }

      if (
        part.mediaType !== 'application/pdf' &&
        part.mediaType !== 'text/plain'
      ) {
        return false;
      }

      const anthropic = part.providerOptions?.anthropic;
      const citationsConfig = anthropic?.citations;
      return citationsConfig?.enabled ?? false;
    };

    return prompt
      .filter(message => message.role === 'user')
      .flatMap(message => message.content)
      .filter(isCitationPart)
      .map(part => {
        // TypeScript knows this is a file part due to our filter
        const filePart = part as Extract<typeof part, { type: 'file' }>;
        return {
          title: filePart.filename ?? 'Untitled Document',
          filename: filePart.filename,
          mediaType: filePart.mediaType,
        };
      });
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const configHeaders = this.config.headers
      ? await resolve(this.config.headers)
      : undefined;

    const {
      args,
      warnings,
      betas,
      usesJsonResponseTool,
      markCodeExecutionDynamic,
      toolNameMapping,
      preparedTools,
      providerOptionsName,
      usedCustomProviderKey,
    } = await this.getArgs({
      ...options,
      stream: false,
      userSuppliedBetas: this.getBetasFromHeaders(
        configHeaders,
        options.headers,
      ),
    });

    // Extract citation documents for response processing
    const citationDocuments = [
      ...this.extractCitationDocuments(options.prompt),
    ];

    const {
      responseHeaders,
      value: response,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: this.buildRequestUrl(false),
      headers: await this.getHeaders({
        betas,
        configHeaders,
        headers: options.headers,
        providerOptions: options.providerOptions,
      }),
      body: this.transformRequestBody(args, betas),
      failedResponseHandler: anthropicFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        anthropicResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const content: Array<LanguageModelV4Content> = [];
    const mcpToolCalls: Record<string, LanguageModelV4ToolCall> = {};
    const serverToolCalls: Record<string, string> = {}; // tool_use_id -> provider tool name
    let isJsonResponseFromTool = false;

    const hasWebSearchResults = response.content.some(
      part =>
        part.type === 'web_search_tool_result' &&
        Array.isArray(part.content) &&
        part.content.length > 0,
    );
    // The JSON response tool call becomes the text, so other text is dropped,
    // unless the model never called the tool and answered in text instead.
    const jsonResponseToolFallbackText = usesJsonResponseTool
      ? getJsonResponseToolFallbackText(response.content, response.stop_reason)
      : undefined;

    // map response content to content array
    for (const part of response.content) {
      if (
        response.stop_reason === 'schema_enforcement_failed' &&
        (part.type === 'tool_use' || part.type === 'text')
      ) {
        continue;
      }
      switch (part.type) {
        case 'text': {
          if (
            jsonResponseToolFallbackText == null ||
            jsonResponseToolFallbackText.has(part)
          ) {
            const citations = part.citations ?? [];

            content.push({
              type: 'text',
              text: part.text,
              ...(citations.length > 0 && {
                citations: citations.map(citation =>
                  mapAnthropicCitation(citation, citationDocuments),
                ),
              }),
              ...(citations.length > 0 && {
                providerMetadata: {
                  anthropic: {
                    citations,
                  },
                } satisfies AnthropicTextProviderMetadata,
              }),
            });

            // Process citations if present
            if (part.citations) {
              for (const citation of part.citations) {
                if (
                  citation.type === 'web_search_result_location' &&
                  hasWebSearchResults
                ) {
                  continue;
                }
                const source = createCitationSource(
                  citation,
                  citationDocuments,
                  this.generateId,
                );

                if (source) {
                  content.push(source);
                }
              }
            }
          }
          break;
        }
        case 'thinking': {
          content.push({
            type: 'reasoning',
            text: part.thinking,
            providerMetadata: {
              anthropic: {
                signature: part.signature,
              } satisfies AnthropicReasoningMetadata,
            },
          });
          break;
        }
        case 'redacted_thinking': {
          content.push({
            type: 'reasoning',
            text: '',
            providerMetadata: {
              anthropic: {
                redactedData: part.data,
              } satisfies AnthropicReasoningMetadata,
            },
          });
          break;
        }
        case 'container_upload': {
          content.push({
            type: 'custom',
            kind: 'anthropic.container_upload',
            providerMetadata: { anthropic: { fileId: part.file_id } },
          });
          break;
        }
        case 'compaction': {
          if (!part.content) {
            break;
          }

          content.push({
            type: 'text',
            text: part.content,
            providerMetadata: {
              anthropic: {
                type: 'compaction',
                ...(part.signature != null && {
                  signature: part.signature,
                }),
              },
            },
          });
          break;
        }
        case 'tool_use': {
          const isJsonResponseTool =
            usesJsonResponseTool && part.name === 'json';

          if (isJsonResponseTool) {
            isJsonResponseFromTool = true;

            // when a json response tool is used, the tool call becomes the text:
            content.push({
              type: 'text',
              text: JSON.stringify(part.input),
            });
          } else if (part.toolset_name != null) {
            validateToolsetMember({
              toolsetName: part.toolset_name,
              memberName: part.name,
              tools: preparedTools,
            });
            // toolset member calls (e.g. the computer toolset) are mapped to
            // the toolset tool with the member name as the `action`:
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName(part.toolset_name),
              input: JSON.stringify(
                toToolsetMemberInput({
                  memberName: part.name,
                  input: part.input,
                }),
              ),
              providerMetadata: {
                anthropic: {
                  toolsetName: part.toolset_name,
                  ...getAnthropicCallerMetadata(part.caller).providerMetadata
                    ?.anthropic,
                },
              },
            });
          } else {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: part.name,
              input: JSON.stringify(part.input),
              ...getAnthropicCallerMetadata(part.caller),
            });
          }

          break;
        }
        case 'server_tool_use': {
          // code execution 20250825 needs mapping:
          if (
            part.name === 'text_editor_code_execution' ||
            part.name === 'bash_code_execution'
          ) {
            // map tool names for the code execution 20250825 tool:
            // both map to 'code_execution'.
            const providerToolName = 'code_execution';
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName('code_execution'),
              input: JSON.stringify({ type: part.name, ...part.input }),
              providerExecuted: true,
              // Specific 'web_fetch' or 'web_search' tools may need code execution, which the Anthropic API
              // implicitly allows. In this scenario, we need to allow 'code_execution' tool calls even if the
              // tool was not explicitly provided. We therefore bypass the general validation by marking the
              // tool as dynamic.
              ...(markCodeExecutionDynamic &&
              providerToolName === 'code_execution'
                ? { dynamic: true }
                : {}),
              ...getAnthropicCallerMetadata(part.caller),
            });
          } else if (
            part.name === 'web_search' ||
            part.name === 'code_execution' ||
            part.name === 'web_fetch'
          ) {
            // For code_execution, inject 'programmatic-tool-call' type when input has { code } format
            const inputToSerialize =
              part.name === 'code_execution' &&
              part.input != null &&
              typeof part.input === 'object' &&
              'code' in part.input &&
              !('type' in part.input)
                ? { type: 'programmatic-tool-call', ...part.input }
                : part.input;

            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName(part.name),
              input: JSON.stringify(inputToSerialize),
              providerExecuted: true,
              // Specific 'web_fetch' or 'web_search' tools may need code execution, which the Anthropic API
              // implicitly allows. In this scenario, we need to allow 'code_execution' tool calls even if the
              // tool was not explicitly provided. We therefore bypass the general validation by marking the
              // tool as dynamic.
              ...(markCodeExecutionDynamic && part.name === 'code_execution'
                ? { dynamic: true }
                : {}),
              ...getAnthropicCallerMetadata(part.caller),
            });
          } else if (
            part.name === 'tool_search_tool_regex' ||
            part.name === 'tool_search_tool_bm25'
          ) {
            serverToolCalls[part.id] = part.name;
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName(part.name),
              input: JSON.stringify(part.input),
              providerExecuted: true,
              ...getAnthropicCallerMetadata(part.caller),
            });
          } else if (part.name === 'advisor') {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName('advisor'),
              input: JSON.stringify(part.input),
              providerExecuted: true,
              ...getAnthropicCallerMetadata(part.caller),
            });
          }

          break;
        }
        case 'mcp_tool_listing':
          content.push(createMcpToolListing(part));
          break;
        case 'mcp_tool_use': {
          mcpToolCalls[part.id] = {
            type: 'tool-call',
            toolCallId: part.id,
            toolName: part.name,
            input: JSON.stringify(part.input),
            providerExecuted: true,
            dynamic: true,
            providerMetadata: {
              anthropic: {
                type: 'mcp-tool-use',
                serverName: part.server_name,
              },
            },
          };
          content.push(mcpToolCalls[part.id]);
          break;
        }
        case 'mcp_tool_result': {
          content.push({
            type: 'tool-result',
            toolCallId: part.tool_use_id,
            toolName: mcpToolCalls[part.tool_use_id].toolName,
            isError: part.is_error,
            result: part.content,
            dynamic: true,
            providerMetadata: mcpToolCalls[part.tool_use_id].providerMetadata,
          });
          break;
        }
        case 'web_fetch_tool_result': {
          if (part.content.type === 'web_fetch_result') {
            citationDocuments.push({
              title: part.content.content.title ?? part.content.url,
              mediaType: part.content.content.source.media_type,
            });
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('web_fetch'),
              result: {
                type: 'web_fetch_result',
                url: part.content.url,
                retrievedAt: part.content.retrieved_at,
                content: {
                  type: part.content.content.type,
                  title: part.content.content.title,
                  citations: part.content.content.citations,
                  source: {
                    type: part.content.content.source.type,
                    mediaType: part.content.content.source.media_type,
                    data: part.content.content.source.data,
                  },
                },
              },
              ...getAnthropicCallerMetadata(part.caller),
            });
          } else if (part.content.type === 'web_fetch_tool_result_error') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('web_fetch'),
              isError: true,
              result: {
                type: 'web_fetch_tool_result_error',
                errorCode: part.content.error_code,
              },
              ...getAnthropicCallerMetadata(part.caller),
            });
          }
          break;
        }
        case 'web_search_tool_result': {
          if (Array.isArray(part.content)) {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('web_search'),
              result: part.content.map(result => ({
                url: result.url,
                ...(result.title != null ? { title: result.title } : {}),
                pageAge: result.page_age ?? null,
                encryptedContent: result.encrypted_content,
                type: result.type,
              })),
              ...getAnthropicCallerMetadata(part.caller),
            });

            for (const result of part.content) {
              content.push({
                type: 'source',
                sourceType: 'url',
                id: this.generateId(),
                url: result.url,
                ...(result.title != null ? { title: result.title } : {}),
                providerMetadata: {
                  anthropic: {
                    pageAge: result.page_age ?? null,
                  },
                },
              });
            }
          } else {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('web_search'),
              isError: true,
              result: {
                type: 'web_search_tool_result_error',
                errorCode: part.content.error_code,
              },
              ...getAnthropicCallerMetadata(part.caller),
            });
          }
          break;
        }

        // code execution 20250522:
        case 'code_execution_tool_result': {
          if (part.content.type === 'code_execution_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('code_execution'),
              result: {
                type: part.content.type,
                stdout: part.content.stdout,
                stderr: part.content.stderr,
                return_code: part.content.return_code,
                content: part.content.content ?? [],
              },
            });
          } else if (part.content.type === 'encrypted_code_execution_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('code_execution'),
              result: {
                type: part.content.type,
                encrypted_stdout: part.content.encrypted_stdout,
                stderr: part.content.stderr,
                return_code: part.content.return_code,
                content: part.content.content ?? [],
              },
            });
          } else if (part.content.type === 'code_execution_tool_result_error') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName('code_execution'),
              isError: true,
              result: {
                type: 'code_execution_tool_result_error',
                errorCode: part.content.error_code,
              },
            });
          }
          break;
        }

        // code execution 20250825:
        case 'bash_code_execution_tool_result':
        case 'text_editor_code_execution_tool_result': {
          content.push({
            type: 'tool-result',
            toolCallId: part.tool_use_id,
            toolName: toolNameMapping.toCustomToolName('code_execution'),
            result: part.content,
          });
          break;
        }

        // tool search tool results:
        case 'tool_search_tool_result': {
          let providerToolName = serverToolCalls[part.tool_use_id];

          if (providerToolName == null) {
            const bm25CustomName = toolNameMapping.toCustomToolName(
              'tool_search_tool_bm25',
            );
            const regexCustomName = toolNameMapping.toCustomToolName(
              'tool_search_tool_regex',
            );

            if (bm25CustomName !== 'tool_search_tool_bm25') {
              providerToolName = 'tool_search_tool_bm25';
            } else if (regexCustomName !== 'tool_search_tool_regex') {
              providerToolName = 'tool_search_tool_regex';
            } else {
              providerToolName = 'tool_search_tool_regex';
            }
          }

          if (part.content.type === 'tool_search_tool_search_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName(providerToolName),
              result: part.content.tool_references.map(ref => ({
                type: ref.type,
                toolName: ref.tool_name,
              })),
            });
          } else {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: toolNameMapping.toCustomToolName(providerToolName),
              isError: true,
              result: {
                type: 'tool_search_tool_result_error',
                errorCode: part.content.error_code,
              },
            });
          }
          break;
        }

        // advisor results for advisor_20260301:
        case 'advisor_tool_result': {
          const advisorToolName = toolNameMapping.toCustomToolName('advisor');
          if (part.content.type === 'advisor_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: advisorToolName,
              result: {
                type: 'advisor_result',
                text: part.content.text,
                ...(part.content.stop_reason != null && {
                  stopReason: part.content.stop_reason,
                }),
              },
            });
          } else if (part.content.type === 'advisor_redacted_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: advisorToolName,
              result: {
                type: 'advisor_redacted_result',
                encryptedContent: part.content.encrypted_content,
                ...(part.content.stop_reason != null && {
                  stopReason: part.content.stop_reason,
                }),
              },
            });
          } else {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: advisorToolName,
              isError: true,
              result: {
                type: 'advisor_tool_result_error',
                errorCode: part.content.error_code,
              },
            });
          }
          break;
        }

        case 'fallback': {
          content.push({
            type: 'custom',
            kind: 'anthropic.fallback',
            providerMetadata: {
              anthropic: {
                type: 'fallback',
                from: part.from,
                to: part.to,
              },
            },
          });
          break;
        }
      }
    }

    return {
      content,
      finishReason: {
        unified: mapAnthropicStopReason({
          finishReason: response.stop_reason,
          isJsonResponseFromTool,
        }),
        raw: response.stop_reason ?? undefined,
      },
      usage: convertAnthropicUsage({ usage: response.usage }),
      request: { body: args },
      response: {
        id: response.id ?? undefined,
        modelId: response.model ?? undefined,
        headers: responseHeaders,
        body: rawResponse,
      },
      warnings,
      providerMetadata: (() => {
        const stopDetails = mapAnthropicStopDetails(response.stop_details);
        const serviceTier =
          response.usage.service_tier ?? response.service_tier;

        const anthropicMetadata = {
          usage: response.usage as JSONObject,
          stopSequence: response.stop_sequence ?? null,
          ...(serviceTier != null ? { serviceTier } : {}),
          ...(stopDetails != null ? { stopDetails } : {}),
          ...(response.input_transformations != null
            ? { inputTransformations: response.input_transformations }
            : {}),
          ...(response.safeguard_results != null
            ? { safeguardResults: response.safeguard_results }
            : {}),

          iterations:
            response.usage.iterations?.map(mapAnthropicUsageIteration) ?? null,
          container: response.container
            ? {
                expiresAt: response.container.expires_at,
                id: response.container.id,
                skills:
                  response.container.skills?.map(skill => ({
                    type: skill.type,
                    skillId: skill.skill_id,
                    version: skill.version,
                  })) ?? null,
              }
            : null,
          contextManagement:
            mapAnthropicResponseContextManagement(
              response.context_management,
            ) ?? null,
        } satisfies AnthropicMessageMetadata;

        const providerMetadata: SharedV4ProviderMetadata = {
          anthropic: anthropicMetadata,
        };

        if (usedCustomProviderKey && providerOptionsName !== 'anthropic') {
          providerMetadata[providerOptionsName] = anthropicMetadata;
        }

        return providerMetadata;
      })(),
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    'use step';

    const configHeaders = this.config.headers
      ? await resolve(this.config.headers)
      : undefined;

    const {
      args: body,
      warnings,
      betas,
      usesJsonResponseTool,
      deferToolCalls,
      markCodeExecutionDynamic,
      includePings,
      toolNameMapping,
      preparedTools,
      providerOptionsName,
      usedCustomProviderKey,
    } = await this.getArgs({
      ...options,
      stream: true,
      userSuppliedBetas: this.getBetasFromHeaders(
        configHeaders,
        options.headers,
      ),
    });

    // Extract citation documents for response processing
    const citationDocuments = [
      ...this.extractCitationDocuments(options.prompt),
    ];

    const url = this.buildRequestUrl(true);
    const { responseHeaders, value: response } = await postJsonToApi({
      url,
      headers: await this.getHeaders({
        betas,
        configHeaders,
        headers: options.headers,
        providerOptions: options.providerOptions,
      }),
      body: this.transformRequestBody(body, betas),
      failedResponseHandler: anthropicFailedResponseHandler,
      successfulResponseHandler:
        createEventSourceResponseHandler(anthropicChunkSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    let finishReason: LanguageModelV4FinishReason = {
      unified: 'other',
      raw: undefined,
    };
    const usage: AnthropicUsage = {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      iterations: null,
    };

    const contentBlocks: Record<
      number,
      | {
          type: 'tool-call';
          toolCallId: string;
          toolName: string;
          input: string;
          providerExecuted?: boolean;
          firstDelta: boolean;
          providerToolName?: string;
          providerToolInputType?: string;
          /**
           * Set for toolset member calls (e.g. the computer toolset). The raw
           * member input is accumulated and emitted as a single delta with the
           * member name injected as `action` when the block completes.
           */
          toolset?: { name: string; memberName: string };
          caller?: {
            type:
              | 'code_execution_20250825'
              | 'code_execution_20260120'
              | 'direct';
            toolId?: string;
          };
        }
      | { type: 'text'; citations: Citation[] }
      | { type: 'reasoning' }
    > = {};
    const mcpToolCalls: Record<string, LanguageModelV4ToolCall> = {};
    const serverToolCalls: Record<string, string> = {}; // tool_use_id -> provider tool name

    let contextManagement:
      | AnthropicMessageMetadata['contextManagement']
      | null = null;
    let rawUsage: JSONObject | undefined = undefined;
    let stopSequence: string | null = null;
    let serviceTier: string | null = null;
    let stopDetails: AnthropicMessageMetadata['stopDetails'] = undefined;
    let inputTransformations: AnthropicMessageMetadata['inputTransformations'];
    let safeguardResults: AnthropicMessageMetadata['safeguardResults'];
    let container: AnthropicMessageMetadata['container'] | null = null;
    let isJsonResponseFromTool = false;
    // Text held back while the JSON response tool is in use: it is only the
    // answer if no tool block follows it and the model never calls the tool.
    type HeldBackText = { id: string; text: string; citations: Citation[] };
    const heldBackText: HeldBackText[] = [];
    const heldBackTextByIndex = new Map<number, HeldBackText>();
    const createTextEnd = (
      id: string,
      citations: Citation[],
    ): LanguageModelV4StreamPart => ({
      type: 'text-end',
      id,
      ...(citations.length > 0 && {
        citations: citations.map(citation =>
          mapAnthropicCitation(citation, citationDocuments),
        ),
        providerMetadata: {
          anthropic: { citations },
        } satisfies AnthropicTextProviderMetadata,
      }),
    });
    let hasWebSearchResults = false;
    const fallbackWebCitations: Citation[] = [];
    let isMessageOpen = false;
    let activeMessageId: string | null | undefined;
    let hasInvalidMessageSequence = false;

    let blockType:
      | 'text'
      | 'thinking'
      | 'tool_use'
      | 'redacted_thinking'
      | 'server_tool_use'
      | 'web_fetch_tool_result'
      | 'web_search_tool_result'
      | 'code_execution_tool_result'
      | 'text_editor_code_execution_tool_result'
      | 'bash_code_execution_tool_result'
      | 'tool_search_tool_result'
      | 'advisor_tool_result'
      | 'mcp_tool_use'
      | 'mcp_tool_result'
      | 'compaction'
      | undefined = undefined;

    const generateId = this.generateId;

    function finishToolCall(
      contentBlock: Extract<
        (typeof contentBlocks)[number],
        { type: 'tool-call' }
      >,
      controller: TransformStreamDefaultController<LanguageModelV4StreamPart>,
    ) {
      controller.enqueue({
        type: 'tool-input-end',
        id: contentBlock.toolCallId,
      });

      // For code_execution, inject 'programmatic-tool-call' type
      // when input has { code } format (programmatic tool calling)
      let finalInput = contentBlock.input === '' ? '{}' : contentBlock.input;
      if (contentBlock.providerToolName === 'code_execution') {
        try {
          const parsed = secureJsonParse(finalInput);
          if (
            parsed != null &&
            typeof parsed === 'object' &&
            'code' in parsed &&
            !('type' in parsed)
          ) {
            finalInput = JSON.stringify({
              type: 'programmatic-tool-call',
              ...parsed,
            });
          }
        } catch {
          // ignore parse errors, use original input
        }
      }

      controller.enqueue({
        type: 'tool-call',
        toolCallId: contentBlock.toolCallId,
        toolName: contentBlock.toolName,
        input: finalInput,
        providerExecuted: contentBlock.providerExecuted,
        // Specific 'web_fetch' or 'web_search' tools may need code execution, which the Anthropic API
        // implicitly allows. In this scenario, we need to allow 'code_execution' tool calls even if the
        // tool was not explicitly provided. We therefore bypass the general validation by marking the
        // tool as dynamic.
        ...(markCodeExecutionDynamic &&
        contentBlock.providerToolName === 'code_execution'
          ? { dynamic: true }
          : {}),
        ...((contentBlock.caller || contentBlock.toolset) && {
          providerMetadata: {
            anthropic: {
              ...(contentBlock.toolset && {
                toolsetName: contentBlock.toolset.name,
              }),
              ...(contentBlock.caller && {
                caller: contentBlock.caller,
              }),
            },
          },
        }),
      });
    }

    const transformedStream = response.pipeThrough(
      new TransformStream<
        ParseResult<InferSchema<typeof anthropicChunkSchema>>,
        LanguageModelV4StreamPart
      >({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings });
        },

        transform: function transformChunk(
          chunk,
          controller,
          emitRawChunks = true,
        ) {
          if (hasInvalidMessageSequence) {
            return;
          }

          if (options.includeRawChunks && emitRawChunks) {
            controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
          }

          if (!chunk.success) {
            controller.enqueue({ type: 'error', error: chunk.error });
            return;
          }

          const value = chunk.value;

          switch (value.type) {
            case 'ping': {
              if (includePings) controller.enqueue({ type: 'ping' });
              return;
            }

            case 'content_block_start': {
              const part = value.content_block;
              const contentBlockType = part.type;

              if (contentBlockType === 'mcp_tool_listing') {
                controller.enqueue(createMcpToolListing(part));
                return;
              }

              if (contentBlockType === 'fallback') {
                controller.enqueue({
                  type: 'custom',
                  kind: 'anthropic.fallback',
                  providerMetadata: {
                    anthropic: {
                      type: 'fallback',
                      from: part.from,
                      to: part.to,
                    },
                  },
                });
                return;
              }

              blockType = contentBlockType;

              // text before a tool call or result is preamble, not the answer:
              if (!TEXT_OR_THINKING_BLOCK_TYPES.has(contentBlockType)) {
                heldBackText.length = 0;
              }

              switch (contentBlockType) {
                case 'text': {
                  // when a json response tool is used, the tool call is returned as text,
                  // so the text content is held back until we know whether it was called:
                  if (usesJsonResponseTool) {
                    const entry = {
                      id: String(value.index),
                      text: '',
                      citations: [],
                    };
                    heldBackText.push(entry);
                    heldBackTextByIndex.set(value.index, entry);
                    return;
                  }

                  contentBlocks[value.index] = {
                    type: 'text',
                    citations: [],
                  };
                  controller.enqueue({
                    type: 'text-start',
                    id: String(value.index),
                  });
                  return;
                }

                case 'thinking': {
                  contentBlocks[value.index] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(value.index),
                  });
                  return;
                }

                case 'redacted_thinking': {
                  contentBlocks[value.index] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(value.index),
                    providerMetadata: {
                      anthropic: {
                        redactedData: part.data,
                      } satisfies AnthropicReasoningMetadata,
                    },
                  });
                  return;
                }

                case 'compaction': {
                  contentBlocks[value.index] = {
                    type: 'text',
                    citations: [],
                  };
                  controller.enqueue({
                    type: 'text-start',
                    id: String(value.index),
                    providerMetadata: {
                      anthropic: {
                        type: 'compaction',
                        ...(part.signature != null && {
                          signature: part.signature,
                        }),
                      },
                    },
                  });

                  // On-demand compaction blocks arrive complete in
                  // content_block_start, without compaction_delta events.
                  if (
                    part.signature != null &&
                    part.content != null &&
                    part.content !== ''
                  ) {
                    controller.enqueue({
                      type: 'text-delta',
                      id: String(value.index),
                      delta: part.content,
                    });
                  }

                  return;
                }

                case 'tool_use': {
                  const isJsonResponseTool =
                    usesJsonResponseTool && part.name === 'json';

                  if (isJsonResponseTool) {
                    isJsonResponseFromTool = true;

                    contentBlocks[value.index] = {
                      type: 'text',
                      citations: [],
                    };

                    controller.enqueue({
                      type: 'text-start',
                      id: String(value.index),
                    });
                  } else if (part.toolset_name != null) {
                    validateToolsetMember({
                      toolsetName: part.toolset_name,
                      memberName: part.name,
                      tools: preparedTools,
                    });
                    const callerInfo = getAnthropicCallerInfo(part.caller);
                    const customToolName = toolNameMapping.toCustomToolName(
                      part.toolset_name,
                    );
                    const hasNonEmptyInput =
                      part.input && Object.keys(part.input).length > 0;

                    // toolset member input is accumulated and emitted when the
                    // block completes (see content_block_stop):
                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: customToolName,
                      input: hasNonEmptyInput ? JSON.stringify(part.input) : '',
                      firstDelta: true,
                      toolset: {
                        name: part.toolset_name,
                        memberName: part.name,
                      },
                      ...(callerInfo && { caller: callerInfo }),
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: customToolName,
                    });
                  } else {
                    const callerInfo = getAnthropicCallerInfo(part.caller);

                    // Programmatic tool calling: for deferred tool calls from code_execution,
                    // input may be present directly in content_block_start.
                    // Only use if non-empty (empty {} means input comes via deltas)
                    const hasNonEmptyInput =
                      part.input && Object.keys(part.input).length > 0;
                    const initialInput = hasNonEmptyInput
                      ? JSON.stringify(part.input)
                      : '';

                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: part.name,
                      input: initialInput,
                      firstDelta: initialInput.length === 0,
                      ...(callerInfo && { caller: callerInfo }),
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: part.name,
                    });
                  }
                  return;
                }

                case 'server_tool_use': {
                  const callerInfo = getAnthropicCallerInfo(part.caller);

                  if (
                    [
                      'web_fetch',
                      'web_search',
                      // code execution 20250825:
                      'code_execution',
                      // code execution 20250825 text editor:
                      'text_editor_code_execution',
                      // code execution 20250825 bash:
                      'bash_code_execution',
                    ].includes(part.name)
                  ) {
                    // map tool names for the code execution 20250825 tool:
                    const providerToolName =
                      part.name === 'text_editor_code_execution' ||
                      part.name === 'bash_code_execution'
                        ? 'code_execution'
                        : part.name;
                    const providerToolInputType =
                      part.name === 'text_editor_code_execution' ||
                      part.name === 'bash_code_execution'
                        ? part.name
                        : part.name === 'code_execution'
                          ? 'programmatic-tool-call'
                          : undefined;

                    const customToolName =
                      toolNameMapping.toCustomToolName(providerToolName);

                    // Dynamic web tools provide input data here.
                    // Other tools like 'code_execution_20260120' provide input data via deltas.
                    // So we only use this if it's non-empty to avoid conflicts.
                    const finalInput =
                      part.input != null &&
                      typeof part.input === 'object' &&
                      Object.keys(part.input).length > 0
                        ? JSON.stringify(part.input)
                        : '';

                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: customToolName,
                      input: finalInput,
                      providerExecuted: true,
                      // Specific 'web_fetch' or 'web_search' tools may need code execution, which the Anthropic API
                      // implicitly allows. In this scenario, we need to allow 'code_execution' tool calls even if the
                      // tool was not explicitly provided. We therefore bypass the general validation by marking the
                      // tool as dynamic.
                      ...(markCodeExecutionDynamic &&
                      providerToolName === 'code_execution'
                        ? { dynamic: true }
                        : {}),
                      firstDelta: finalInput.length === 0,
                      providerToolName,
                      providerToolInputType,
                      ...(callerInfo && { caller: callerInfo }),
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: customToolName,
                      providerExecuted: true,
                      // Specific 'web_fetch' or 'web_search' tools may need code execution, which the Anthropic API
                      // implicitly allows. In this scenario, we need to allow 'code_execution' tool calls even if the
                      // tool was not explicitly provided. We therefore bypass the general validation by marking the
                      // tool as dynamic.
                      ...(markCodeExecutionDynamic &&
                      providerToolName === 'code_execution'
                        ? { dynamic: true }
                        : {}),
                    });
                  } else if (
                    part.name === 'tool_search_tool_regex' ||
                    part.name === 'tool_search_tool_bm25'
                  ) {
                    serverToolCalls[part.id] = part.name;
                    const customToolName = toolNameMapping.toCustomToolName(
                      part.name,
                    );

                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: customToolName,
                      input: '',
                      providerExecuted: true,
                      firstDelta: true,
                      providerToolName: part.name,
                      ...(callerInfo && { caller: callerInfo }),
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: customToolName,
                      providerExecuted: true,
                    });
                  } else if (part.name === 'advisor') {
                    const customToolName =
                      toolNameMapping.toCustomToolName('advisor');

                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: customToolName,
                      input: '{}',
                      providerExecuted: true,
                      firstDelta: true,
                      providerToolName: part.name,
                      ...(callerInfo && { caller: callerInfo }),
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: customToolName,
                      providerExecuted: true,
                    });
                  }

                  return;
                }

                case 'web_fetch_tool_result': {
                  if (part.content.type === 'web_fetch_result') {
                    citationDocuments.push({
                      title: part.content.content.title ?? part.content.url,
                      mediaType: part.content.content.source.media_type,
                    });
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: toolNameMapping.toCustomToolName('web_fetch'),
                      result: {
                        type: 'web_fetch_result',
                        url: part.content.url,
                        retrievedAt: part.content.retrieved_at,
                        content: {
                          type: part.content.content.type,
                          title: part.content.content.title,
                          citations: part.content.content.citations,
                          source: {
                            type: part.content.content.source.type,
                            mediaType: part.content.content.source.media_type,
                            data: part.content.content.source.data,
                          },
                        },
                      },
                      ...getAnthropicCallerMetadata(part.caller),
                    });
                  } else if (
                    part.content.type === 'web_fetch_tool_result_error'
                  ) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: toolNameMapping.toCustomToolName('web_fetch'),
                      isError: true,
                      result: {
                        type: 'web_fetch_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                      ...getAnthropicCallerMetadata(part.caller),
                    });
                  }

                  return;
                }

                case 'web_search_tool_result': {
                  if (Array.isArray(part.content)) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: toolNameMapping.toCustomToolName('web_search'),
                      result: part.content.map(result => ({
                        url: result.url,
                        ...(result.title != null
                          ? { title: result.title }
                          : {}),
                        pageAge: result.page_age ?? null,
                        encryptedContent: result.encrypted_content,
                        type: result.type,
                      })),
                      ...getAnthropicCallerMetadata(part.caller),
                    });

                    for (const result of part.content) {
                      hasWebSearchResults = true;
                      controller.enqueue({
                        type: 'source',
                        sourceType: 'url',
                        id: generateId(),
                        url: result.url,
                        ...(result.title != null
                          ? { title: result.title }
                          : {}),
                        providerMetadata: {
                          anthropic: {
                            pageAge: result.page_age ?? null,
                          },
                        },
                      });
                    }
                  } else {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: toolNameMapping.toCustomToolName('web_search'),
                      isError: true,
                      result: {
                        type: 'web_search_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                      ...getAnthropicCallerMetadata(part.caller),
                    });
                  }
                  return;
                }

                // code execution 20250522:
                case 'code_execution_tool_result': {
                  if (part.content.type === 'code_execution_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName:
                        toolNameMapping.toCustomToolName('code_execution'),
                      result: {
                        type: part.content.type,
                        stdout: part.content.stdout,
                        stderr: part.content.stderr,
                        return_code: part.content.return_code,
                        content: part.content.content ?? [],
                      },
                    });
                  } else if (
                    part.content.type === 'encrypted_code_execution_result'
                  ) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName:
                        toolNameMapping.toCustomToolName('code_execution'),
                      result: {
                        type: part.content.type,
                        encrypted_stdout: part.content.encrypted_stdout,
                        stderr: part.content.stderr,
                        return_code: part.content.return_code,
                        content: part.content.content ?? [],
                      },
                    });
                  } else if (
                    part.content.type === 'code_execution_tool_result_error'
                  ) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName:
                        toolNameMapping.toCustomToolName('code_execution'),
                      isError: true,
                      result: {
                        type: 'code_execution_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                    });
                  }

                  return;
                }

                // code execution 20250825:
                case 'bash_code_execution_tool_result':
                case 'text_editor_code_execution_tool_result': {
                  controller.enqueue({
                    type: 'tool-result',
                    toolCallId: part.tool_use_id,
                    toolName:
                      toolNameMapping.toCustomToolName('code_execution'),
                    result: part.content,
                  });
                  return;
                }

                // tool search tool results:
                case 'tool_search_tool_result': {
                  let providerToolName = serverToolCalls[part.tool_use_id];

                  if (providerToolName == null) {
                    const bm25CustomName = toolNameMapping.toCustomToolName(
                      'tool_search_tool_bm25',
                    );
                    const regexCustomName = toolNameMapping.toCustomToolName(
                      'tool_search_tool_regex',
                    );

                    if (bm25CustomName !== 'tool_search_tool_bm25') {
                      providerToolName = 'tool_search_tool_bm25';
                    } else if (regexCustomName !== 'tool_search_tool_regex') {
                      providerToolName = 'tool_search_tool_regex';
                    } else {
                      providerToolName = 'tool_search_tool_regex';
                    }
                  }

                  if (part.content.type === 'tool_search_tool_search_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName:
                        toolNameMapping.toCustomToolName(providerToolName),
                      result: part.content.tool_references.map(ref => ({
                        type: ref.type,
                        toolName: ref.tool_name,
                      })),
                    });
                  } else {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName:
                        toolNameMapping.toCustomToolName(providerToolName),
                      isError: true,
                      result: {
                        type: 'tool_search_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                    });
                  }
                  return;
                }

                // advisor results for advisor_20260301:
                // arrives fully formed in a single content_block_start (no deltas).
                case 'advisor_tool_result': {
                  const advisorToolName =
                    toolNameMapping.toCustomToolName('advisor');
                  if (part.content.type === 'advisor_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: advisorToolName,
                      result: {
                        type: 'advisor_result',
                        text: part.content.text,
                        ...(part.content.stop_reason != null && {
                          stopReason: part.content.stop_reason,
                        }),
                      },
                    });
                  } else if (part.content.type === 'advisor_redacted_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: advisorToolName,
                      result: {
                        type: 'advisor_redacted_result',
                        encryptedContent: part.content.encrypted_content,
                        ...(part.content.stop_reason != null && {
                          stopReason: part.content.stop_reason,
                        }),
                      },
                    });
                  } else {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: advisorToolName,
                      isError: true,
                      result: {
                        type: 'advisor_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                    });
                  }
                  return;
                }

                case 'mcp_tool_use': {
                  mcpToolCalls[part.id] = {
                    type: 'tool-call',
                    toolCallId: part.id,
                    toolName: part.name,
                    input: JSON.stringify(part.input),
                    providerExecuted: true,
                    dynamic: true,
                    providerMetadata: {
                      anthropic: {
                        type: 'mcp-tool-use',
                        serverName: part.server_name,
                      },
                    },
                  };
                  controller.enqueue(mcpToolCalls[part.id]);
                  return;
                }

                case 'mcp_tool_result': {
                  controller.enqueue({
                    type: 'tool-result',
                    toolCallId: part.tool_use_id,
                    toolName: mcpToolCalls[part.tool_use_id].toolName,
                    isError: part.is_error,
                    result: part.content,
                    dynamic: true,
                    providerMetadata:
                      mcpToolCalls[part.tool_use_id].providerMetadata,
                  });
                  return;
                }

                default: {
                  const _exhaustiveCheck: never = contentBlockType;
                  throw new Error(
                    `Unsupported content block type: ${_exhaustiveCheck}`,
                  );
                }
              }
            }

            case 'content_block_stop': {
              // when finishing a tool call block, send the full tool call:
              if (contentBlocks[value.index] != null) {
                const contentBlock = contentBlocks[value.index];

                switch (contentBlock.type) {
                  case 'text': {
                    controller.enqueue(
                      createTextEnd(
                        String(value.index),
                        contentBlock.citations,
                      ),
                    );
                    break;
                  }

                  case 'reasoning': {
                    controller.enqueue({
                      type: 'reasoning-end',
                      id: String(value.index),
                    });
                    break;
                  }

                  case 'tool-call':
                    // when a json response tool is used, the tool call is returned as text,
                    // so we ignore the tool call content:
                    const isJsonResponseTool =
                      usesJsonResponseTool && contentBlock.toolName === 'json';

                    if (!isJsonResponseTool) {
                      // toolset member calls: emit the accumulated input with
                      // the member name injected as `action` in one delta.
                      if (contentBlock.toolset != null) {
                        let memberInput: unknown = {};
                        try {
                          memberInput =
                            contentBlock.input === ''
                              ? {}
                              : secureJsonParse(contentBlock.input);
                        } catch {
                          throw new InvalidResponseDataError({
                            data: contentBlock.input,
                            message: 'Invalid toolset member input JSON.',
                          });
                        }

                        contentBlock.input = JSON.stringify(
                          toToolsetMemberInput({
                            memberName: contentBlock.toolset.memberName,
                            input: memberInput,
                          }),
                        );

                        controller.enqueue({
                          type: 'tool-input-delta',
                          id: contentBlock.toolCallId,
                          delta: contentBlock.input,
                        });
                      }

                      finishToolCall(contentBlock, controller);
                    }
                    break;
                }

                delete contentBlocks[value.index];
              }

              blockType = undefined; // reset block type

              return;
            }

            case 'content_block_delta': {
              const deltaType = value.delta.type;

              switch (deltaType) {
                case 'text_delta': {
                  // when a json response tool is used, the tool call is returned as text,
                  // so the text content is held back until we know whether it was called:
                  if (usesJsonResponseTool) {
                    const entry = heldBackTextByIndex.get(value.index);
                    if (entry != null) {
                      entry.text += value.delta.text;
                    }
                    return; // excluding the text-start will also exclude the text-end
                  }

                  controller.enqueue({
                    type: 'text-delta',
                    id: String(value.index),
                    delta: value.delta.text,
                  });

                  return;
                }

                case 'thinking_delta': {
                  controller.enqueue({
                    type: 'reasoning-delta',
                    id: String(value.index),
                    delta: value.delta.thinking,
                    ...(value.delta.estimated_tokens != null && {
                      providerMetadata: {
                        anthropic: {
                          estimatedTokens: value.delta.estimated_tokens,
                        } satisfies AnthropicReasoningMetadata,
                      },
                    }),
                  });

                  return;
                }

                case 'signature_delta': {
                  // signature are only supported on thinking blocks:
                  if (blockType === 'thinking') {
                    controller.enqueue({
                      type: 'reasoning-delta',
                      id: String(value.index),
                      delta: '',
                      providerMetadata: {
                        anthropic: {
                          signature: value.delta.signature,
                        } satisfies AnthropicReasoningMetadata,
                      },
                    });
                  }

                  return;
                }

                case 'compaction_delta': {
                  if (value.delta.content != null) {
                    controller.enqueue({
                      type: 'text-delta',
                      id: String(value.index),
                      delta: value.delta.content,
                    });
                  }

                  return;
                }

                case 'input_json_delta': {
                  const contentBlock = contentBlocks[value.index];
                  let delta = value.delta.partial_json;

                  // skip empty deltas to enable replacing the first character
                  // in the code execution 20250825 tool.
                  if (delta.length === 0) {
                    return;
                  }

                  if (isJsonResponseFromTool) {
                    if (contentBlock?.type !== 'text') {
                      return; // exclude reasoning
                    }

                    controller.enqueue({
                      type: 'text-delta',
                      id: String(value.index),
                      delta,
                    });
                  } else {
                    if (contentBlock?.type !== 'tool-call') {
                      return;
                    }

                    // toolset member input is emitted as a single delta once
                    // the block is complete (the member name is injected):
                    if (contentBlock.toolset != null) {
                      contentBlock.input += delta;
                      return;
                    }

                    // for the code execution 20250825, we need to add
                    // the type to the delta and change the tool name.
                    if (
                      contentBlock.firstDelta &&
                      contentBlock.providerToolInputType != null
                    ) {
                      delta = `{"type": "${contentBlock.providerToolInputType}",${delta.substring(1)}`;
                    }

                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: contentBlock.toolCallId,
                      delta,
                    });

                    contentBlock.input += delta;
                    contentBlock.firstDelta = false;
                  }

                  return;
                }

                case 'citations_delta': {
                  const citation = value.delta.citation;
                  const contentBlock = contentBlocks[value.index];

                  if (contentBlock?.type === 'text') {
                    contentBlock.citations.push(citation);
                  }
                  heldBackTextByIndex
                    .get(value.index)
                    ?.citations.push(citation);

                  if (citation.type === 'web_search_result_location') {
                    fallbackWebCitations.push(citation);
                  } else {
                    const source = createCitationSource(
                      citation,
                      citationDocuments,
                      generateId,
                    );
                    if (source) controller.enqueue(source);
                  }

                  return;
                }

                default: {
                  const _exhaustiveCheck: never = deltaType;
                  throw new Error(
                    `Unsupported delta type: ${_exhaustiveCheck}`,
                  );
                }
              }
            }

            case 'message_start': {
              if (isMessageOpen) {
                if (activeMessageId === value.message.id) {
                  return;
                }

                hasInvalidMessageSequence = true;
                controller.enqueue({
                  type: 'error',
                  error: new InvalidResponseDataError({
                    data: value,
                    message:
                      `Received message_start for message ${JSON.stringify(value.message.id)} ` +
                      `while message ${JSON.stringify(activeMessageId)} is still open.`,
                  }),
                });
                return;
              }

              serviceTier =
                value.message.usage.service_tier ??
                value.message.service_tier ??
                null;
              isMessageOpen = true;
              activeMessageId = value.message.id;
              heldBackTextByIndex.clear();

              usage.input_tokens = value.message.usage.input_tokens;
              usage.cache_read_input_tokens =
                value.message.usage.cache_read_input_tokens ?? 0;
              usage.cache_creation_input_tokens =
                value.message.usage.cache_creation_input_tokens ?? 0;

              rawUsage = {
                ...(value.message.usage as JSONObject),
              };

              if (value.message.input_transformations != null) {
                inputTransformations = value.message.input_transformations;
              }

              if (value.message.container != null) {
                container = {
                  expiresAt: value.message.container.expires_at,
                  id: value.message.container.id,
                  skills: null,
                };
              }

              if (value.message.stop_reason != null) {
                finishReason = {
                  unified: mapAnthropicStopReason({
                    finishReason: value.message.stop_reason,
                    isJsonResponseFromTool,
                  }),
                  raw: value.message.stop_reason,
                };
              }

              controller.enqueue({
                type: 'response-metadata',
                id: value.message.id ?? undefined,
                modelId: value.message.model ?? undefined,
              });

              controller.enqueue({
                type: 'custom',
                kind: 'anthropic.message_start',
                providerMetadata: {
                  anthropic: {
                    id: value.message.id ?? null,
                    model: value.message.model ?? null,
                    usage: rawUsage,
                  },
                },
              });

              // Resumed responses may include deferred tool calls and server tool results.
              if (value.message.content != null) {
                for (
                  let contentIndex = 0;
                  contentIndex < value.message.content.length;
                  contentIndex++
                ) {
                  const part = value.message.content[contentIndex];
                  if (part.type === 'tool_use') {
                    const callerInfo = getAnthropicCallerInfo(part.caller);

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: part.id,
                      toolName: part.name,
                    });

                    const inputStr = JSON.stringify(part.input ?? {});
                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: part.id,
                      delta: inputStr,
                    });

                    controller.enqueue({
                      type: 'tool-input-end',
                      id: part.id,
                    });

                    controller.enqueue({
                      type: 'tool-call',
                      toolCallId: part.id,
                      toolName: part.name,
                      input: inputStr,
                      ...(callerInfo && {
                        providerMetadata: {
                          anthropic: {
                            caller: callerInfo,
                          },
                        },
                      }),
                    });
                  } else {
                    // Reuse the block handler without emitting a synthetic raw chunk.
                    transformChunk(
                      {
                        success: true,
                        value: {
                          type: 'content_block_start',
                          index: contentIndex,
                          content_block: part,
                        },
                        rawValue: part,
                      },
                      controller,
                      false,
                    );
                  }
                }
              }

              return;
            }

            case 'message_delta': {
              // At the output limit Anthropic can omit content_block_stop.
              // Preserve partial client inputs for validation and reporting.
              if (value.delta.stop_reason === 'max_tokens') {
                for (const [index, block] of Object.entries(contentBlocks)) {
                  if (
                    block.type === 'tool-call' &&
                    !block.providerExecuted &&
                    block.toolset == null
                  ) {
                    finishToolCall(block, controller);
                    delete contentBlocks[Number(index)];
                  }
                }
              }

              if (
                value.usage.input_tokens != null &&
                usage.input_tokens !== value.usage.input_tokens
              ) {
                usage.input_tokens = value.usage.input_tokens;
              }
              usage.output_tokens = value.usage.output_tokens;
              if (value.usage.output_tokens_details != null) {
                usage.output_tokens_details = value.usage.output_tokens_details;
              }

              if (value.usage.cache_read_input_tokens != null) {
                usage.cache_read_input_tokens =
                  value.usage.cache_read_input_tokens;
              }
              if (value.usage.cache_creation_input_tokens != null) {
                usage.cache_creation_input_tokens =
                  value.usage.cache_creation_input_tokens;
              }
              if (value.usage.iterations != null) {
                usage.iterations = value.usage.iterations;
              }

              finishReason = {
                unified: mapAnthropicStopReason({
                  finishReason: value.delta.stop_reason,
                  isJsonResponseFromTool,
                }),
                raw: value.delta.stop_reason ?? undefined,
              };

              stopSequence = value.delta.stop_sequence ?? null;
              stopDetails = mapAnthropicStopDetails(value.delta.stop_details);
              container =
                value.delta.container != null
                  ? {
                      expiresAt: value.delta.container.expires_at,
                      id: value.delta.container.id,
                      skills:
                        value.delta.container.skills?.map(skill => ({
                          type: skill.type,
                          skillId: skill.skill_id,
                          version: skill.version,
                        })) ?? null,
                    }
                  : null;

              if (value.context_management) {
                contextManagement = mapAnthropicResponseContextManagement(
                  value.context_management,
                );
              }

              if (value.input_transformations != null) {
                inputTransformations = value.input_transformations;
              }

              // Earlier deltas may carry null while the classifier is still
              // running; the last non-null value is the final verdict.
              if (value.delta.safeguard_results != null) {
                safeguardResults = value.delta.safeguard_results;
              }

              serviceTier = value.usage.service_tier ?? serviceTier;

              rawUsage = {
                ...rawUsage,
                ...(value.usage as JSONObject),
              };

              return;
            }

            case 'message_stop': {
              isMessageOpen = false;
              activeMessageId = undefined;

              const anthropicMetadata = {
                usage: (rawUsage as JSONObject) ?? null,
                stopSequence,
                ...(serviceTier != null ? { serviceTier } : {}),
                ...(stopDetails != null ? { stopDetails } : {}),
                ...(inputTransformations != null
                  ? { inputTransformations }
                  : {}),
                ...(safeguardResults != null ? { safeguardResults } : {}),
                iterations:
                  usage.iterations?.map(mapAnthropicUsageIteration) ?? null,
                container,
                contextManagement,
              } satisfies AnthropicMessageMetadata;

              const providerMetadata: SharedV4ProviderMetadata = {
                anthropic: anthropicMetadata,
              };

              if (
                usedCustomProviderKey &&
                providerOptionsName !== 'anthropic'
              ) {
                providerMetadata[providerOptionsName] = anthropicMetadata;
              }

              if (!hasWebSearchResults) {
                for (const citation of fallbackWebCitations) {
                  const source = createCitationSource(
                    citation,
                    citationDocuments,
                    generateId,
                  );
                  if (source) controller.enqueue(source);
                }
              }
              fallbackWebCitations.length = 0;

              // a message that hands off to a tool or continuation is not the
              // final answer, so its held-back text is discarded:
              if (
                !isJsonResponseFromTool &&
                !isContinuationStopReason(finishReason.raw)
              ) {
                for (const { id, text, citations } of heldBackText) {
                  if (text.length === 0) continue;
                  controller.enqueue({ type: 'text-start', id });
                  controller.enqueue({ type: 'text-delta', id, delta: text });
                  controller.enqueue(createTextEnd(id, citations));
                }
              }
              heldBackText.length = 0;

              controller.enqueue({
                type: 'finish',
                finishReason,
                usage: convertAnthropicUsage({ usage, rawUsage }),
                providerMetadata,
              });
              return;
            }

            case 'error': {
              controller.enqueue({
                type: 'error',
                error: createAnthropicStreamError(value.error),
              });
              return;
            }

            default: {
              const _exhaustiveCheck: never = value;
              throw new Error(`Unsupported chunk type: ${_exhaustiveCheck}`);
            }
          }
        },
      }),
    );

    let hasOutput = false;
    let hasStreamError = false;
    // Keep streaming inputs, but wait for the stop reason to rule out a
    // schema failure. Report truncated calls for validation at max_tokens.
    const pendingToolCalls: LanguageModelV4ToolCall[] = [];
    let lastFinish:
      | Extract<LanguageModelV4StreamPart, { type: 'finish' }>
      | undefined;
    const streamWithFinishReason = transformedStream.pipeThrough(
      new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>(
        {
          transform(chunk, controller) {
            switch (chunk.type) {
              case 'response-metadata':
                hasOutput = false;
                break;
              case 'finish':
                if (
                  chunk.finishReason.unified === 'tool-calls' ||
                  chunk.finishReason.raw === 'max_tokens'
                ) {
                  for (const call of pendingToolCalls) controller.enqueue(call);
                }
                pendingToolCalls.length = 0;
                hasOutput = false;
                lastFinish = chunk;
                break;
              case 'error':
                hasStreamError = true;
                break;
              case 'text-delta':
              case 'reasoning-delta':
              case 'tool-input-delta':
                hasOutput ||= chunk.delta.length > 0;
                break;
              case 'tool-call':
                hasOutput = true;
                if (deferToolCalls && !chunk.providerExecuted) {
                  pendingToolCalls.push(chunk);
                  return;
                }
                break;
            }
            controller.enqueue(chunk);
          },
          flush(controller) {
            // Preserve the existing no-output error path. Only partial output
            // without a finish chunk receives an interrupted finish reason.
            if (hasOutput && !hasStreamError) {
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'interrupted', raw: undefined },
                // Keep the usage and metadata core already had before the cutoff.
                usage: lastFinish?.usage ?? {
                  inputTokens: {
                    total: undefined,
                    noCache: undefined,
                    cacheRead: undefined,
                    cacheWrite: undefined,
                  },
                  outputTokens: {
                    total: undefined,
                    text: undefined,
                    reasoning: undefined,
                  },
                },
                ...(lastFinish?.providerMetadata != null
                  ? { providerMetadata: lastFinish.providerMetadata }
                  : {}),
              });
            }
          },
        },
      ),
    );

    // The first chunk needs to be pulled immediately to check if it is an error
    const [streamForFirstChunk, streamForConsumer] =
      streamWithFinishReason.tee();

    const firstChunkReader = streamForFirstChunk.getReader();
    try {
      await firstChunkReader.read(); // streamStart comes first, ignored

      let result = await firstChunkReader.read();

      // Ignore transport-only parts while checking the first provider event.
      while (result.value?.type === 'raw' || result.value?.type === 'ping') {
        result = await firstChunkReader.read();
      }

      // The Anthropic API returns 200 responses when there are overloaded errors.
      // We handle the case where the first chunk is an error here and transform
      // it into an APICallError.
      if (result.value?.type === 'error') {
        const error = result.value.error;

        if (!isProviderStreamError(error)) {
          throw new Error('Expected a normalized Anthropic stream error');
        }

        throw new APICallError({
          message: error.message,
          url,
          requestBodyValues: body,
          statusCode: error.statusCode ?? 500,
          responseHeaders,
          responseBody: JSON.stringify(error.data),
          isRetryable: error.isRetryable ?? false,
        });
      }
    } finally {
      firstChunkReader.cancel().catch(() => {});
      firstChunkReader.releaseLock();
    }

    return {
      stream: streamForConsumer,
      request: { body },
      response: { headers: responseHeaders },
    };
  }
}

export { getAnthropicModelCapabilities as getModelCapabilities } from './anthropic-model-catalog';

export function hasDynamicFilteringWebToolWithoutCodeExecution(
  tools: AnthropicTool[] | undefined,
): boolean {
  if (!tools) {
    return false;
  }
  let hasDynamicFilteringWebTool = false;
  let hasCodeExecutionTool = false;
  for (const tool of tools) {
    if (
      'type' in tool &&
      (tool.type === 'web_fetch_20260209' ||
        tool.type === 'web_fetch_20260318' ||
        tool.type === 'web_search_20260209' ||
        tool.type === 'web_search_20260318')
    ) {
      hasDynamicFilteringWebTool = true;
      continue;
    }
    if (
      'type' in tool &&
      (tool.type === 'code_execution_20250522' ||
        tool.type === 'code_execution_20250825' ||
        tool.type === 'code_execution_20260120')
    ) {
      hasCodeExecutionTool = true;
      break;
    }
  }
  return hasDynamicFilteringWebTool && !hasCodeExecutionTool;
}

function resolveAnthropicReasoningConfig({
  reasoning,
  modelId,
  supportsAdaptiveThinking,
  supportsXhighEffort,
  rejectsThinkingDisabled,
  supportsBetweenToolsThinking,
  maxOutputTokensForModel,
  warnings,
}: {
  reasoning: LanguageModelV4CallOptions['reasoning'];
  modelId: string;
  supportsAdaptiveThinking: boolean;
  supportsXhighEffort: boolean;
  rejectsThinkingDisabled: boolean;
  supportsBetweenToolsThinking: boolean;
  maxOutputTokensForModel: number;
  warnings: SharedV4Warning[];
}): Pick<AnthropicLanguageModelOptions, 'thinking' | 'effort'> | undefined {
  if (!isCustomReasoning(reasoning)) {
    return undefined;
  }

  if (reasoning === 'none') {
    // `between_tools` is the lowest thinking setting on models that support
    // it: no upfront thinking, only short progress notes between tool calls.
    if (supportsBetweenToolsThinking) {
      warnings.push({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          `reasoning 'none' is not supported by ${modelId}; thinking cannot be disabled. ` +
          `Using 'between_tools' thinking, the lowest thinking setting, instead.`,
      });
      return { thinking: { type: 'between_tools' } };
    }

    // Models that always run adaptive thinking cannot disable it. Use low
    // effort to keep thinking short instead of sending a request that the
    // API would reject.
    if (rejectsThinkingDisabled) {
      warnings.push({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          `reasoning 'none' is not supported by ${modelId}; it always uses adaptive thinking. ` +
          `Using effort 'low' to minimize thinking instead.`,
      });
      return { effort: 'low' };
    }

    return { thinking: { type: 'disabled' } };
  }

  if (supportsAdaptiveThinking) {
    const effort = mapReasoningToProviderEffort({
      reasoning,
      effortMap: {
        low: 'low' as const,
        medium: 'medium' as const,
        high: 'high' as const,
        ...(supportsXhighEffort && { xhigh: 'xhigh' as const }),
        max: 'max' as const,
      },
      warnings,
    });
    return {
      thinking: { type: 'adaptive', display: 'summarized' },
      effort,
    };
  }

  const budgetTokens = mapReasoningToProviderBudget({
    reasoning,
    maxOutputTokens: maxOutputTokensForModel,
    maxReasoningBudget: maxOutputTokensForModel,
    warnings,
  });
  return { thinking: { type: 'enabled', budgetTokens } };
}

function mapAnthropicResponseContextManagement(
  contextManagement: AnthropicResponseContextManagement | null | undefined,
): AnthropicMessageMetadata['contextManagement'] | null {
  return contextManagement
    ? {
        appliedEdits: contextManagement.applied_edits
          .map(edit => {
            const strategy = edit.type;

            switch (strategy) {
              case 'clear_tool_uses_20250919':
                return {
                  type: edit.type,
                  clearedToolUses: edit.cleared_tool_uses,
                  clearedInputTokens: edit.cleared_input_tokens,
                };

              case 'clear_thinking_20251015':
                return {
                  type: edit.type,
                  clearedThinkingTurns: edit.cleared_thinking_turns,
                  clearedInputTokens: edit.cleared_input_tokens,
                };

              case 'compact_20260112':
                return {
                  type: edit.type,
                };
            }
          })
          .filter(edit => edit !== undefined),
      }
    : null;
}

function mapAnthropicStopDetails(
  stopDetails: AnthropicStopDetails | null | undefined,
): AnthropicMessageMetadata['stopDetails'] | undefined {
  if (stopDetails == null) {
    return undefined;
  }

  return {
    type: stopDetails.type,
    ...(stopDetails.category != null ? { category: stopDetails.category } : {}),
    ...(stopDetails.explanation != null
      ? { explanation: stopDetails.explanation }
      : {}),
    ...(stopDetails.recommended_model != null
      ? { recommendedModel: stopDetails.recommended_model }
      : {}),
  };
}
