import {
  InvalidResponseDataError,
  type JSONObject,
  type LanguageModelV2,
  type LanguageModelV2CallWarning,
  type LanguageModelV2Content,
  type LanguageModelV2FinishReason,
  type LanguageModelV2FunctionTool,
  type LanguageModelV2Prompt,
  type LanguageModelV2Source,
  type LanguageModelV2StreamPart,
  type LanguageModelV2ToolCall,
  type LanguageModelV2Usage,
  type SharedV2ProviderMetadata,
  APICallError,
} from '@ai-sdk/provider';
import {
  type FetchFunction,
  type InferValidator,
  type ParseResult,
  type Resolvable,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonResponseHandler,
  generateId,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  secureJsonParse,
} from '@ai-sdk/provider-utils';
import { anthropicFailedResponseHandler } from './anthropic-error';
import type { AnthropicMessageMetadata } from './anthropic-message-metadata';
import {
  type AnthropicContainer,
  type AnthropicReasoningMetadata,
  type AnthropicStopDetails,
  type Citation,
  type AnthropicTool,
  anthropicMessagesChunkSchema,
  anthropicMessagesResponseSchema,
} from './anthropic-messages-api';
import {
  type AnthropicMessagesModelId,
  anthropicProviderOptions,
} from './anthropic-messages-options';
import { prepareTools } from './anthropic-prepare-tools';
import { convertToAnthropicMessagesPrompt } from './convert-to-anthropic-messages-prompt';
import { CacheControlValidator } from './get-cache-control';
import { mapAnthropicStopReason } from './map-anthropic-stop-reason';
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

/**
 * Maps the tool names of toolset tools (e.g. the computer toolset) to the
 * toolset name that the Anthropic API uses in `toolset_name`.
 */
function getAnthropicToolsetNames(
  tools: Parameters<LanguageModelV2['doGenerate']>[0]['tools'],
): Record<string, string> {
  const toolsetNames: Record<string, string> = {};

  for (const tool of tools ?? []) {
    if (
      tool.type === 'provider-defined' &&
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
  return {
    ...(typeof input === 'object' && input !== null && !Array.isArray(input)
      ? (input as JSONObject)
      : {}),
    action: memberName,
  };
}

function getJsonResponseToolName(
  tools: Parameters<LanguageModelV2['doGenerate']>[0]['tools'],
): string {
  const toolNames = new Set(tools?.map(tool => tool.name));
  let name = 'json';
  let suffix = 1;

  while (toolNames.has(name)) {
    name = `json_${suffix++}`;
  }

  return name;
}

function createCitationSource(
  citation: Citation,
  citationDocuments: Array<{
    title: string;
    filename?: string;
    mediaType: string;
  }>,
  generateId: () => string,
): LanguageModelV2Source | undefined {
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
    } satisfies SharedV2ProviderMetadata,
  };
}

type AnthropicMessagesConfig = {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  buildRequestUrl?: (baseURL: string, isStreaming: boolean) => string;
  transformRequestBody?: (
    args: Record<string, any>,
    betas: Set<string>,
  ) => Record<string, any>;
  supportedUrls?: () => LanguageModelV2['supportedUrls'];
  generateId?: () => string;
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
  jsonResponseToolName: string,
): Set<PART> {
  const text = new Set<PART>();
  if (isContinuationStopReason(stopReason)) {
    return text;
  }

  for (const part of content) {
    if (part.type === 'tool_use' && part.name === jsonResponseToolName) {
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

export class AnthropicMessagesLanguageModel implements LanguageModelV2 {
  readonly specificationVersion = 'v2';

  readonly modelId: AnthropicMessagesModelId;

  private readonly config: AnthropicMessagesConfig;
  private readonly generateId: () => string;

  constructor(
    modelId: AnthropicMessagesModelId,
    config: AnthropicMessagesConfig,
  ) {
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

  private async getArgs({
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
    providerOptions,
  }: Parameters<LanguageModelV2['doGenerate']>[0] & {
    userSuppliedBetas: Set<string>;
  }) {
    const warnings: LanguageModelV2CallWarning[] = [];

    if (frequencyPenalty != null) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'frequencyPenalty',
      });
    }

    if (presencePenalty != null) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'presencePenalty',
      });
    }

    if (seed != null) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'seed',
      });
    }

    if (temperature != null && temperature > 1) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'temperature',
        details: `${temperature} exceeds anthropic maximum of 1.0. clamped to 1.0`,
      });
      temperature = 1;
    } else if (temperature != null && temperature < 0) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'temperature',
        details: `${temperature} is below anthropic minimum of 0. clamped to 0`,
      });
      temperature = 0;
    }

    if (responseFormat?.type === 'json') {
      if (responseFormat.schema == null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'responseFormat',
          details:
            'JSON response format requires a schema. ' +
            'The response format is ignored.',
        });
      }
    }

    const anthropicOptions = await parseProviderOptions({
      provider: 'anthropic',
      providerOptions,
      schema: anthropicProviderOptions,
    });

    const {
      maxOutputTokens: maxOutputTokensForModel,
      supportsStructuredOutput,
      rejectsSamplingParameters,
      rejectsThinkingDisabledAboveHighEffort,
      rejectsThinkingDisabled,
      rejectsBudgetThinking,
      rejectsForcedToolUse,
      supportsBetweenToolsThinking,
      defaultPrefixMismatchBehavior,
      strictSchemaEnforcement,
      isKnownModel,
    } = getModelCapabilities(this.modelId);

    if (!isKnownModel && maxOutputTokens == null) {
      warnings.push({
        type: 'other',
        message:
          `The model "${this.modelId}" is unknown. ` +
          `The max output tokens have been limited to ${maxOutputTokensForModel}. ` +
          `Set maxOutputTokens explicitly to override this limit.`,
      });
    }

    if (rejectsSamplingParameters) {
      if (temperature != null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'temperature',
          details: `temperature is not supported by ${this.modelId} and will be ignored`,
        });
        temperature = undefined;
      }
      if (topK != null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'topK',
          details: `topK is not supported by ${this.modelId} and will be ignored`,
        });
        topK = undefined;
      }
      if (topP != null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'topP',
          details: `topP is not supported by ${this.modelId} and will be ignored`,
        });
        topP = undefined;
      }
    }

    const isAnthropicModel = isKnownModel || this.modelId.includes('claude-');

    const supportsResponseSchema =
      responseFormat?.type !== 'json' ||
      responseFormat.schema == null ||
      supportsNativeStructuredOutputSchema(responseFormat.schema);

    const structureOutputMode =
      anthropicOptions?.structuredOutputMode ??
      (strictSchemaEnforcement ||
      this.modelId.includes('claude-fable-5-1') ||
      this.modelId.includes('claude-fable-5-2') ||
      this.modelId.includes('claude-opus-5-5') ||
      this.modelId.includes('claude-sonnet-5-5')
        ? 'auto'
        : 'jsonTool');
    let useStructuredOutput =
      structureOutputMode === 'outputFormat' ||
      (structureOutputMode === 'auto' &&
        supportsStructuredOutput &&
        supportsResponseSchema);

    // The JSON response tool relies on forced tool use, which some models
    // reject (e.g. Opus 5.5, Fable 5.1, Fable 5.2). Fall back to native structured
    // outputs when the model supports them.
    if (
      !useStructuredOutput &&
      rejectsForcedToolUse &&
      supportsStructuredOutput &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      supportsResponseSchema
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions.anthropic.structuredOutputMode',
        details:
          `structuredOutputMode 'jsonTool' is not supported by ${this.modelId} because it rejects forced tool use. ` +
          `Using 'outputFormat' instead.`,
      });
      useStructuredOutput = true;
    }

    const jsonResponseToolName = getJsonResponseToolName(tools);
    const jsonResponseTool: LanguageModelV2FunctionTool | undefined =
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      !useStructuredOutput
        ? {
            type: 'function',
            name: jsonResponseToolName,
            description: 'Respond with a JSON object.',
            inputSchema: responseFormat.schema,
          }
        : undefined;

    if (
      jsonResponseTool != null &&
      anthropicOptions?.disableParallelToolUse === false
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions',
        details:
          '`disableParallelToolUse: false` is ignored when using the JSON response tool. ' +
          'Parallel tool use is disabled to ensure a single coherent JSON tool call.',
      });
    }

    // Create a shared cache control validator to track breakpoints across tools and messages
    const cacheControlValidator = new CacheControlValidator();

    const toolsetNames = getAnthropicToolsetNames(tools);

    const { prompt: messagesPrompt, betas } =
      await convertToAnthropicMessagesPrompt({
        prompt,
        sendReasoning: anthropicOptions?.sendReasoning ?? true,
        warnings,
        cacheControlValidator,
        toolsetNames,
      });

    // Some models always run adaptive thinking and reject `disabled` thinking
    // with a 400. Drop the unsupported setting and keep the request adaptive
    // so it still succeeds.
    if (rejectsThinkingDisabled && anthropicOptions?.thinking != null) {
      const thinking = anthropicOptions.thinking;

      if (
        'type' in thinking &&
        thinking.type === 'disabled' &&
        supportsBetweenToolsThinking
      ) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'providerOptions.anthropic.thinking',
          details:
            `thinking cannot be disabled for ${this.modelId}. ` +
            `Using 'between_tools' thinking, the lowest thinking setting, instead.`,
        });
        anthropicOptions.thinking = { type: 'between_tools' };
      } else if (
        'type' in thinking &&
        thinking.type === 'between_tools' &&
        !supportsBetweenToolsThinking
      ) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'providerOptions.anthropic.thinking',
          details: `'between_tools' thinking is not supported by ${this.modelId}. Using adaptive thinking instead.`,
        });
        anthropicOptions.thinking = { type: 'adaptive' };
      } else if ('type' in thinking && thinking.type === 'disabled') {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'providerOptions.anthropic.thinking',
          details:
            `thinking cannot be disabled for ${this.modelId}; it always uses adaptive thinking. ` +
            `The thinking setting has been removed. Lower 'effort' to reduce thinking.`,
        });
        anthropicOptions.thinking = undefined;
      }
    }

    // Models that only support adaptive thinking reject budget-based thinking
    // with a 400. Use adaptive thinking instead and let `effort` control how
    // much the model thinks.
    const budgetThinking = anthropicOptions?.thinking;
    if (
      anthropicOptions != null &&
      rejectsBudgetThinking &&
      budgetThinking != null &&
      'type' in budgetThinking &&
      budgetThinking.type === 'enabled'
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions.anthropic.thinking',
        details: rejectsThinkingDisabled
          ? `budget-based thinking is not supported by ${this.modelId}; it always uses adaptive thinking. ` +
            `Using adaptive thinking instead. Use 'effort' to control how much the model thinks.`
          : `budget-based thinking is not supported by ${this.modelId}. ` +
            `Using adaptive thinking instead. Use 'effort' to control how much the model thinks.`,
      });
      anthropicOptions.thinking = {
        type: 'adaptive',
        ...(budgetThinking.blockBinding != null && {
          blockBinding: budgetThinking.blockBinding,
        }),
      };
    }

    // Apply prefix recovery even when the caller relies on default thinking.
    const thinkingOptions =
      anthropicOptions?.thinking ??
      (defaultPrefixMismatchBehavior != null
        ? { type: 'adaptive' as const }
        : undefined);
    const thinkingType =
      thinkingOptions != null && 'type' in thinkingOptions
        ? thinkingOptions.type
        : undefined;

    // Newer models only allow disabling thinking at effort levels up to and
    // including `high`; at `xhigh` and `max` the API returns a 400. Lower
    // the effort to `high` to preserve the explicit request to run without
    // thinking.
    if (
      rejectsThinkingDisabledAboveHighEffort &&
      thinkingType === 'disabled' &&
      anthropicOptions != null &&
      (anthropicOptions.effort === 'xhigh' || anthropicOptions.effort === 'max')
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions.anthropic.effort',
        details:
          `effort '${anthropicOptions.effort}' is not supported by ${this.modelId} when thinking is disabled. ` +
          `The effort has been lowered to 'high'.`,
      });
      anthropicOptions.effort = 'high';
    }

    // `between_tools` thinking is only accepted at `low`, `medium`, and
    // `high` effort. Lower the effort to `high` to keep the minimal thinking
    // setting instead of sending a request that the API would reject.
    if (
      thinkingType === 'between_tools' &&
      anthropicOptions != null &&
      (anthropicOptions.effort === 'xhigh' || anthropicOptions.effort === 'max')
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions.anthropic.effort',
        details:
          `effort '${anthropicOptions.effort}' is not supported with 'between_tools' thinking. ` +
          `The effort has been lowered to 'high'.`,
      });
      anthropicOptions.effort = 'high';
    }

    const isThinking =
      thinkingType === 'enabled' ||
      thinkingType === 'adaptive' ||
      thinkingType === 'between_tools';
    let thinkingBudget =
      thinkingOptions != null && 'budgetTokens' in thinkingOptions
        ? thinkingOptions.budgetTokens
        : undefined;
    const thinkingDisplay =
      thinkingOptions != null && 'display' in thinkingOptions
        ? thinkingOptions.display
        : undefined;
    const prefixMismatchBehavior =
      (thinkingOptions != null && 'blockBinding' in thinkingOptions
        ? thinkingOptions.blockBinding?.prefixMismatchBehavior
        : undefined) ?? defaultPrefixMismatchBehavior;

    const maxTokens = maxOutputTokens ?? maxOutputTokensForModel;

    const baseArgs = {
      // model id:
      model: this.modelId,

      // standardized settings:
      max_tokens: maxTokens,
      temperature,
      top_k: topK,
      top_p: topP,
      stop_sequences: stopSequences,

      // provider specific settings:
      ...((isThinking || prefixMismatchBehavior != null) && {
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

      // container with agent skills:
      ...(anthropicOptions?.container && {
        container: {
          id: anthropicOptions.container.id,
          skills: anthropicOptions.container.skills?.map(skill => ({
            type: skill.type,
            skill_id: skill.skillId,
            version: skill.version,
          })),
        } satisfies AnthropicContainer,
      }),

      // context management:
      ...(anthropicOptions?.contextManagement && {
        context_management: {
          edits: anthropicOptions.contextManagement.edits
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
                  return undefined;
              }
            })
            .filter(edit => edit !== undefined),
        },
      }),

      // prompt:
      system: messagesPrompt.system,
      messages: messagesPrompt.messages,
    };

    if (isThinking) {
      if (thinkingType === 'enabled' && thinkingBudget == null) {
        warnings.push({
          type: 'other',
          message:
            'thinking budget is required when thinking is enabled. using default budget of 1024 tokens.',
        });

        baseArgs.thinking = {
          type: 'enabled',
          budget_tokens: 1024,
        };

        thinkingBudget = 1024;
      }

      if (baseArgs.temperature != null) {
        baseArgs.temperature = undefined;
        warnings.push({
          type: 'unsupported-setting',
          setting: 'temperature',
          details: 'temperature is not supported when thinking is enabled',
        });
      }

      if (topK != null) {
        baseArgs.top_k = undefined;
        warnings.push({
          type: 'unsupported-setting',
          setting: 'topK',
          details: 'topK is not supported when thinking is enabled',
        });
      }

      if (topP != null) {
        baseArgs.top_p = undefined;
        warnings.push({
          type: 'unsupported-setting',
          setting: 'topP',
          details: 'topP is not supported when thinking is enabled',
        });
      }

      // adjust max tokens to account for thinking:
      baseArgs.max_tokens = maxTokens + (thinkingBudget ?? 0);
    }

    // limit to max output tokens for known models to enable model switching without breaking it:
    if (isKnownModel && baseArgs.max_tokens > maxOutputTokensForModel) {
      // only warn if max output tokens is provided as input:
      if (maxOutputTokens != null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'maxOutputTokens',
          details:
            `${baseArgs.max_tokens} (maxOutputTokens + thinkingBudget) is greater than ${this.modelId} ${maxOutputTokensForModel} max output tokens. ` +
            `The max output tokens have been limited to ${maxOutputTokensForModel}.`,
        });
      }
      baseArgs.max_tokens = maxOutputTokensForModel;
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
            tool.type === 'provider-defined' &&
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

    if (anthropicOptions?.effort) {
      betas.add('effort-2025-11-24');
    }

    if (thinkingDisplay === 'updates') {
      betas.add('thinking-display-updates-2026-08-18');
    }

    if (thinkingDisplay === 'titles') {
      betas.add('thinking-display-titles-2026-12-01');
      betas.add('thinking-token-count-2026-05-13');
    }

    if (prefixMismatchBehavior != null) {
      betas.add('thinking-binding-controls-2026-08-01');
    }

    if (anthropicOptions?.taskBudget) {
      betas.add('task-budgets-2026-03-13');
    }

    if (anthropicOptions?.speed === 'fast') {
      betas.add('fast-mode-2026-02-01');
    }

    if (anthropicOptions?.fallbacks === 'default') {
      betas.add('server-side-fallback-2026-07-01');
    } else if (
      anthropicOptions?.fallbacks &&
      anthropicOptions.fallbacks.length > 0
    ) {
      betas.add('server-side-fallback-2026-06-01');
    }

    // structured output:
    if (
      useStructuredOutput &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null
    ) {
      betas.add('structured-outputs-2025-11-13');
    }

    // context management:
    const contextManagement = anthropicOptions?.contextManagement;
    if (contextManagement) {
      betas.add('context-management-2025-06-27');

      // Add compaction beta if compact edit is present
      if (contextManagement.edits.some(e => e.type === 'compact_20260112')) {
        betas.add('compact-2026-01-12');
      }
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
                    tool.name === toolChoice.toolName),
              ),
              jsonResponseTool,
            ],
            toolChoice: rejectsForcedToolUse
              ? { type: 'auto' }
              : tools != null && tools.length > 0
                ? { type: 'required' }
                : { type: 'tool', toolName: jsonResponseTool.name },
            disableParallelToolUse: true,
            cacheControlValidator,
            rejectsForcedToolUse,
            strictSchemaEnforcement,
          }
        : {
            tools: tools ?? [],
            toolChoice,
            disableParallelToolUse: anthropicOptions?.disableParallelToolUse,
            cacheControlValidator,
            rejectsForcedToolUse,
            strictSchemaEnforcement,
          },
    );

    // Extract cache control warnings once at the end
    const cacheWarnings = cacheControlValidator.getWarnings();

    return {
      args: {
        ...baseArgs,
        tools: anthropicTools,
        tool_choice: anthropicToolChoice,
      },
      warnings: [...warnings, ...toolWarnings, ...cacheWarnings],
      betas: new Set([
        ...betas,
        ...toolsBetas,
        ...userSuppliedBetas,
        ...(anthropicOptions?.anthropicBeta ?? []),
      ]),
      deferToolCalls:
        strictSchemaEnforcement &&
        (responseFormat?.type === 'json' ||
          anthropicTools?.some(tool => 'strict' in tool && tool.strict)),
      jsonResponseToolName:
        jsonResponseTool != null ? jsonResponseToolName : undefined,
    };
  }

  private async getHeaders({
    betas,
    headers,
  }: {
    betas: Set<string>;
    headers: Record<string, string | undefined> | undefined;
  }) {
    return combineHeaders(
      await resolve(this.config.headers),
      headers,
      betas.size > 0 ? { 'anthropic-beta': Array.from(betas).join(',') } : {},
    );
  }

  private async getBetasFromHeaders(
    requestHeaders: Record<string, string | undefined> | undefined,
  ) {
    const configHeaders = await resolve(this.config.headers);

    const configBetaHeader = configHeaders['anthropic-beta'] ?? '';
    const requestBetaHeader = requestHeaders?.['anthropic-beta'] ?? '';

    return new Set(
      [
        ...configBetaHeader.toLowerCase().split(','),
        ...requestBetaHeader.toLowerCase().split(','),
      ]
        .map(beta => beta.trim())
        .filter(beta => beta !== ''),
    );
  }

  private buildRequestUrl(isStreaming: boolean): string {
    return (
      this.config.buildRequestUrl?.(this.config.baseURL, isStreaming) ??
      `${this.config.baseURL}/messages`
    );
  }

  private transformRequestBody(
    args: Record<string, any>,
    betas: Set<string>,
  ): Record<string, any> {
    return this.config.transformRequestBody?.(args, betas) ?? args;
  }

  private extractCitationDocuments(prompt: LanguageModelV2Prompt): Array<{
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
      const citationsConfig = anthropic?.citations as
        | { enabled?: boolean }
        | undefined;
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
    options: Parameters<LanguageModelV2['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<LanguageModelV2['doGenerate']>>> {
    const { args, warnings, betas, jsonResponseToolName } = await this.getArgs({
      ...options,
      userSuppliedBetas: await this.getBetasFromHeaders(options.headers),
    });

    // Extract citation documents for response processing
    const citationDocuments = this.extractCitationDocuments(options.prompt);

    const {
      responseHeaders,
      value: response,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: this.buildRequestUrl(false),
      headers: await this.getHeaders({ betas, headers: options.headers }),
      body: this.transformRequestBody(args, betas),
      failedResponseHandler: anthropicFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        anthropicMessagesResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const content: Array<LanguageModelV2Content> = [];
    let isJsonResponseFromTool = false;

    // Keep final text if the model never called the JSON response tool.
    const jsonResponseToolFallbackText =
      jsonResponseToolName != null
        ? getJsonResponseToolFallbackText(
            response.content,
            response.stop_reason,
            jsonResponseToolName,
          )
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
            const webSearchCitations = part.citations?.filter(
              citation => citation.type === 'web_search_result_location',
            );

            content.push({
              type: 'text',
              text: part.text,
              ...(webSearchCitations != null &&
                webSearchCitations.length > 0 && {
                  providerMetadata: {
                    anthropic: {
                      citations: webSearchCitations,
                    },
                  },
                }),
            });

            // Process citations if present
            if (part.citations) {
              for (const citation of part.citations) {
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
        case 'compaction': {
          content.push({
            type: 'text',
            text: part.content,
            providerMetadata: {
              anthropic: {
                type: 'compaction',
              },
            },
          });
          break;
        }
        case 'tool_use': {
          const isJsonResponseTool = part.name === jsonResponseToolName;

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
              tools: args.tools,
            });
            // toolset member calls (e.g. the computer toolset) are mapped to
            // the toolset tool with the member name as the `action`:
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: part.toolset_name,
              input: JSON.stringify(
                toToolsetMemberInput({
                  memberName: part.name,
                  input: part.input,
                }),
              ),
              providerMetadata: {
                anthropic: { toolsetName: part.toolset_name },
              },
            });
          } else {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: part.name,
              input: JSON.stringify(part.input),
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
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: 'code_execution',
              input: JSON.stringify({ type: part.name, ...part.input }),
              providerExecuted: true,
            });
          } else if (
            part.name === 'web_search' ||
            part.name === 'code_execution' ||
            part.name === 'web_fetch'
          ) {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: part.name,
              input: JSON.stringify(part.input),
              providerExecuted: true,
            });
          }

          break;
        }
        case 'web_fetch_tool_result': {
          if (part.content.type === 'web_fetch_result') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: 'web_fetch',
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
              providerExecuted: true,
            });
          } else if (part.content.type === 'web_fetch_tool_result_error') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: 'web_fetch',
              isError: true,
              result: {
                type: 'web_fetch_tool_result_error',
                errorCode: part.content.error_code,
              },
              providerExecuted: true,
            });
          }
          break;
        }
        case 'web_search_tool_result': {
          if (Array.isArray(part.content)) {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: 'web_search',
              result: part.content.map(result => ({
                url: result.url,
                title: result.title,
                pageAge: result.page_age ?? null,
                encryptedContent: result.encrypted_content,
                type: result.type,
              })),
              providerExecuted: true,
            });

            for (const result of part.content) {
              content.push({
                type: 'source',
                sourceType: 'url',
                id: this.generateId(),
                url: result.url,
                title: result.title,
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
              toolName: 'web_search',
              isError: true,
              result: {
                type: 'web_search_tool_result_error',
                errorCode: part.content.error_code,
              },
              providerExecuted: true,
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
              toolName: 'code_execution',
              result: {
                type: part.content.type,
                stdout: part.content.stdout,
                stderr: part.content.stderr,
                return_code: part.content.return_code,
              },
              providerExecuted: true,
            });
          } else if (part.content.type === 'code_execution_tool_result_error') {
            content.push({
              type: 'tool-result',
              toolCallId: part.tool_use_id,
              toolName: 'code_execution',
              isError: true,
              result: {
                type: 'code_execution_tool_result_error',
                errorCode: part.content.error_code,
              },
              providerExecuted: true,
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
            toolName: 'code_execution',
            result: part.content,
            providerExecuted: true,
          });
          break;
        }

        // Server-side fallback marker: the AI SDK has no content primitive for
        // a model hop, so drop it. The hop is still observable via
        // usage.iterations.
        case 'fallback': {
          break;
        }
      }
    }

    let inputTokens: number;
    let outputTokens: number;

    // A turn served by a server-side fallback is the exception to summing the
    // iterations: the served answer comes from the fallback model, so the
    // executor `message` iteration is the blocked primary attempt (zero
    // output). The top-level totals already reflect the fallback answer, so
    // they are used directly.
    const servedByFallback = response.usage.iterations?.some(
      iter => iter.type === 'fallback_message',
    );

    if (
      response.usage.iterations &&
      response.usage.iterations.length > 0 &&
      !servedByFallback
    ) {
      const totals = response.usage.iterations.reduce(
        (acc, iter) => ({
          input: acc.input + iter.input_tokens,
          output: acc.output + iter.output_tokens,
        }),
        { input: 0, output: 0 },
      );
      inputTokens = totals.input;
      outputTokens = totals.output;
    } else {
      inputTokens = response.usage.input_tokens;
      outputTokens = response.usage.output_tokens;
    }

    const stopDetails = mapAnthropicStopDetails(response.stop_details);

    return {
      content,
      finishReason: mapAnthropicStopReason({
        finishReason: response.stop_reason,
        isJsonResponseFromTool,
      }),
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        cachedInputTokens: response.usage.cache_read_input_tokens ?? undefined,
      },
      request: { body: args },
      response: {
        id: response.id ?? undefined,
        modelId: response.model ?? undefined,
        headers: responseHeaders,
        body: rawResponse,
      },
      warnings,
      providerMetadata: {
        anthropic: {
          usage: response.usage as JSONObject,
          cacheCreationInputTokens:
            response.usage.cache_creation_input_tokens ?? null,
          stopSequence: response.stop_sequence ?? null,
          ...(response.stop_reason === 'schema_enforcement_failed' && {
            rawFinishReason: response.stop_reason,
          }),
          ...(stopDetails != null ? { stopDetails } : {}),
          iterations: response.usage.iterations
            ? response.usage.iterations.map(iter => ({
                type: iter.type,
                ...(iter.model != null ? { model: iter.model } : {}),
                inputTokens: iter.input_tokens,
                outputTokens: iter.output_tokens,
              }))
            : null,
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
          contextManagement: response.context_management
            ? {
                appliedEdits: response.context_management.applied_edits
                  .map(
                    (
                      edit:
                        | {
                            type: 'clear_tool_uses_20250919';
                            cleared_tool_uses: number;
                            cleared_input_tokens: number;
                          }
                        | {
                            type: 'clear_thinking_20251015';
                            cleared_thinking_turns: number;
                            cleared_input_tokens: number;
                          }
                        | { type: 'compact_20260112' },
                    ):
                      | {
                          type: 'clear_tool_uses_20250919';
                          clearedToolUses: number;
                          clearedInputTokens: number;
                        }
                      | {
                          type: 'clear_thinking_20251015';
                          clearedThinkingTurns: number;
                          clearedInputTokens: number;
                        }
                      | { type: 'compact_20260112' } => {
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
                    },
                  )
                  .filter(edit => edit !== undefined),
              }
            : null,
        } satisfies AnthropicMessageMetadata,
      },
    };
  }

  async doStream(
    options: Parameters<LanguageModelV2['doStream']>[0],
  ): Promise<Awaited<ReturnType<LanguageModelV2['doStream']>>> {
    const { args, warnings, betas, jsonResponseToolName, deferToolCalls } =
      await this.getArgs({
        ...options,
        userSuppliedBetas: await this.getBetasFromHeaders(options.headers),
      });

    // Extract citation documents for response processing
    const citationDocuments = this.extractCitationDocuments(options.prompt);

    const body = { ...args, stream: true };

    const url = this.buildRequestUrl(true);
    const { responseHeaders, value: response } = await postJsonToApi({
      url,
      headers: await this.getHeaders({ betas, headers: options.headers }),
      body: this.transformRequestBody(body, betas),
      failedResponseHandler: anthropicFailedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(
        anthropicMessagesChunkSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // Inputs stream immediately, but the schema check finishes after the block.
    const pendingToolCalls: LanguageModelV2ToolCall[] = [];
    let finishReason: LanguageModelV2FinishReason = 'unknown';
    const usage: LanguageModelV2Usage = {
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: undefined,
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
          /**
           * Set for toolset member calls (e.g. the computer toolset). The raw
           * member input is accumulated and emitted as a single delta with the
           * member name injected as `action` when the block completes.
           */
          toolset?: { name: string; memberName: string };
        }
      | { type: 'text'; citations: Citation[] }
      | { type: 'reasoning' }
    > = {};

    let rawUsage: JSONObject | undefined = undefined;
    let cacheCreationInputTokens: number | null = null;
    let stopSequence: string | null = null;
    let stopDetails: AnthropicMessageMetadata['stopDetails'] = undefined;
    let container: AnthropicMessageMetadata['container'] | null = null;
    let iterations: Array<{
      type: 'compaction' | 'message' | 'advisor_message' | 'fallback_message';
      model?: string | null;
      input_tokens: number;
      output_tokens: number;
    }> | null = null;
    let contextManagement:
      | AnthropicMessageMetadata['contextManagement']
      | null = null;
    let isJsonResponseFromTool = false;
    let rawStopReason: string | null | undefined;
    // Text held back while the JSON response tool is in use: it is only the
    // answer if no tool block follows it and the model never calls the tool.
    type HeldBackText = { id: string; text: string; citations: Citation[] };
    const heldBackText: HeldBackText[] = [];
    const heldBackTextByIndex = new Map<number, HeldBackText>();
    const createTextEnd = (
      id: string,
      citations: Citation[],
    ): LanguageModelV2StreamPart => ({
      type: 'text-end',
      id,
      ...(citations.length > 0 && {
        providerMetadata: { anthropic: { citations } },
      }),
    });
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
      | 'compaction'
      | undefined = undefined;

    const generateId = this.generateId;

    const transformedStream = response.pipeThrough(
      new TransformStream<
        ParseResult<InferValidator<typeof anthropicMessagesChunkSchema>>,
        LanguageModelV2StreamPart
      >({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings });
        },

        transform(chunk, controller) {
          if (hasInvalidMessageSequence) {
            return;
          }

          if (options.includeRawChunks) {
            controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
          }

          if (!chunk.success) {
            controller.enqueue({ type: 'error', error: chunk.error });
            return;
          }

          const value = chunk.value;

          switch (value.type) {
            case 'ping': {
              return; // ignored
            }

            case 'content_block_start': {
              const contentBlockType = value.content_block.type;

              // Server-side fallback marker: the AI SDK has no content
              // primitive for a model hop, so drop it. The hop is still
              // observable via usage.iterations.
              if (contentBlockType === 'fallback') {
                return;
              }

              blockType = contentBlockType;
              if (!TEXT_OR_THINKING_BLOCK_TYPES.has(contentBlockType)) {
                heldBackText.length = 0;
              }

              switch (contentBlockType) {
                case 'text': {
                  if (jsonResponseToolName != null) {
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
                        redactedData: value.content_block.data,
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
                      },
                    },
                  });
                  return;
                }

                case 'tool_use': {
                  const isJsonResponseTool =
                    value.content_block.name === jsonResponseToolName;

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
                  } else if (value.content_block.toolset_name != null) {
                    validateToolsetMember({
                      toolsetName: value.content_block.toolset_name,
                      memberName: value.content_block.name,
                      tools: args.tools,
                    });
                    // toolset member input is accumulated and emitted when the
                    // block completes (see content_block_stop):
                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: value.content_block.id,
                      toolName: value.content_block.toolset_name,
                      input: '',
                      firstDelta: true,
                      toolset: {
                        name: value.content_block.toolset_name,
                        memberName: value.content_block.name,
                      },
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: value.content_block.id,
                      toolName: value.content_block.toolset_name,
                    });
                  } else {
                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: value.content_block.id,
                      toolName: value.content_block.name,
                      input: '',
                      firstDelta: true,
                    };

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: value.content_block.id,
                      toolName: value.content_block.name,
                    });
                  }
                  return;
                }

                case 'server_tool_use': {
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
                    ].includes(value.content_block.name)
                  ) {
                    contentBlocks[value.index] = {
                      type: 'tool-call',
                      toolCallId: value.content_block.id,
                      toolName: value.content_block.name,
                      input: '',
                      providerExecuted: true,
                      firstDelta: true,
                    };

                    // map tool names for the code execution 20250825 tool:
                    const mappedToolName =
                      value.content_block.name ===
                        'text_editor_code_execution' ||
                      value.content_block.name === 'bash_code_execution'
                        ? 'code_execution'
                        : value.content_block.name;

                    controller.enqueue({
                      type: 'tool-input-start',
                      id: value.content_block.id,
                      toolName: mappedToolName,
                      providerExecuted: true,
                    });
                  }

                  return;
                }

                case 'web_fetch_tool_result': {
                  const part = value.content_block;

                  if (part.content.type === 'web_fetch_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: 'web_fetch',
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
                      providerExecuted: true,
                    });
                  } else if (
                    part.content.type === 'web_fetch_tool_result_error'
                  ) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: 'web_fetch',
                      isError: true,
                      result: {
                        type: 'web_fetch_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                      providerExecuted: true,
                    });
                  }

                  return;
                }

                case 'web_search_tool_result': {
                  const part = value.content_block;

                  if (Array.isArray(part.content)) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: 'web_search',
                      result: part.content.map(result => ({
                        url: result.url,
                        title: result.title,
                        pageAge: result.page_age ?? null,
                        encryptedContent: result.encrypted_content,
                        type: result.type,
                      })),
                      providerExecuted: true,
                    });

                    for (const result of part.content) {
                      controller.enqueue({
                        type: 'source',
                        sourceType: 'url',
                        id: generateId(),
                        url: result.url,
                        title: result.title,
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
                      toolName: 'web_search',
                      isError: true,
                      result: {
                        type: 'web_search_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                      providerExecuted: true,
                    });
                  }
                  return;
                }

                // code execution 20250522:
                case 'code_execution_tool_result': {
                  const part = value.content_block;

                  if (part.content.type === 'code_execution_result') {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: 'code_execution',
                      result: {
                        type: part.content.type,
                        stdout: part.content.stdout,
                        stderr: part.content.stderr,
                        return_code: part.content.return_code,
                      },
                      providerExecuted: true,
                    });
                  } else if (
                    part.content.type === 'code_execution_tool_result_error'
                  ) {
                    controller.enqueue({
                      type: 'tool-result',
                      toolCallId: part.tool_use_id,
                      toolName: 'code_execution',
                      isError: true,
                      result: {
                        type: 'code_execution_tool_result_error',
                        errorCode: part.content.error_code,
                      },
                      providerExecuted: true,
                    });
                  }

                  return;
                }

                // code execution 20250825:
                case 'bash_code_execution_tool_result':
                case 'text_editor_code_execution_tool_result': {
                  const part = value.content_block;
                  controller.enqueue({
                    type: 'tool-result',
                    toolCallId: part.tool_use_id,
                    toolName: 'code_execution',
                    result: part.content,
                    providerExecuted: true,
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
                    controller.enqueue({
                      type: 'text-end',
                      id: String(value.index),
                      ...(contentBlock.citations.length > 0 && {
                        providerMetadata: {
                          anthropic: {
                            citations: contentBlock.citations,
                          },
                        },
                      }),
                    });
                    break;
                  }

                  case 'reasoning': {
                    controller.enqueue({
                      type: 'reasoning-end',
                      id: String(value.index),
                    });
                    break;
                  }

                  case 'tool-call': {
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

                    controller.enqueue({
                      type: 'tool-input-end',
                      id: contentBlock.toolCallId,
                    });

                    // map tool names for the code execution 20250825 tool:
                    const toolName =
                      contentBlock.toolName === 'text_editor_code_execution' ||
                      contentBlock.toolName === 'bash_code_execution'
                        ? 'code_execution'
                        : contentBlock.toolName;

                    const call: LanguageModelV2ToolCall = {
                      type: 'tool-call',
                      toolCallId: contentBlock.toolCallId,
                      toolName,
                      input:
                        contentBlock.input === '' ? '{}' : contentBlock.input,
                      providerExecuted: contentBlock.providerExecuted,
                      ...(contentBlock.toolset && {
                        providerMetadata: {
                          anthropic: { toolsetName: contentBlock.toolset.name },
                        },
                      }),
                    };
                    if (deferToolCalls && !call.providerExecuted) {
                      pendingToolCalls.push(call);
                    } else {
                      controller.enqueue(call);
                    }
                    break;
                  }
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
                  // Hold text until we know whether the JSON response tool was called.
                  if (jsonResponseToolName != null) {
                    const entry = heldBackTextByIndex.get(value.index);
                    if (entry != null) entry.text += value.delta.text;
                    return;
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

                  if (contentBlock?.type === 'text') {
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
                      (contentBlock.toolName === 'bash_code_execution' ||
                        contentBlock.toolName === 'text_editor_code_execution')
                    ) {
                      delta = `{"type": "${contentBlock.toolName}",${delta.substring(1)}`;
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

                  if (citation.type === 'web_search_result_location') {
                    if (contentBlock?.type === 'text')
                      contentBlock.citations.push(citation);
                    heldBackTextByIndex
                      .get(value.index)
                      ?.citations.push(citation);
                  }

                  const source = createCitationSource(
                    citation,
                    citationDocuments,
                    generateId,
                  );

                  if (source) {
                    controller.enqueue(source);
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

              isMessageOpen = true;
              activeMessageId = value.message.id;
              heldBackTextByIndex.clear();

              usage.inputTokens = value.message.usage.input_tokens;
              usage.cachedInputTokens =
                value.message.usage.cache_read_input_tokens ?? undefined;

              rawUsage = {
                ...(value.message.usage as JSONObject),
              };

              cacheCreationInputTokens =
                value.message.usage.cache_creation_input_tokens ?? null;

              controller.enqueue({
                type: 'response-metadata',
                id: value.message.id ?? undefined,
                modelId: value.message.model ?? undefined,
              });

              return;
            }

            case 'message_delta': {
              if (value.usage.cache_read_input_tokens != null) {
                usage.cachedInputTokens = value.usage.cache_read_input_tokens;
              }
              if (value.usage.cache_creation_input_tokens != null) {
                cacheCreationInputTokens =
                  value.usage.cache_creation_input_tokens;
              }
              if (value.usage.iterations != null) {
                iterations = value.usage.iterations;
              }

              // A turn served by a server-side fallback is the exception to
              // summing the iterations: the served answer comes from the
              // fallback model, so the executor `message` iteration is the
              // blocked primary attempt (zero output). The top-level totals
              // already reflect the fallback answer, so they are used directly.
              const servedByFallback = value.usage.iterations?.some(
                iter => iter.type === 'fallback_message',
              );

              if (
                value.usage.iterations &&
                value.usage.iterations.length > 0 &&
                !servedByFallback
              ) {
                const totals = value.usage.iterations.reduce(
                  (acc, iter) => ({
                    input: acc.input + iter.input_tokens,
                    output: acc.output + iter.output_tokens,
                  }),
                  { input: 0, output: 0 },
                );
                usage.inputTokens = totals.input;
                usage.outputTokens = totals.output;
              } else {
                if (
                  value.usage.input_tokens != null &&
                  usage.inputTokens !== value.usage.input_tokens
                ) {
                  usage.inputTokens = value.usage.input_tokens;
                }
                usage.outputTokens = value.usage.output_tokens;
              }

              usage.totalTokens =
                (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);

              rawStopReason = value.delta.stop_reason;
              finishReason = mapAnthropicStopReason({
                finishReason: value.delta.stop_reason,
                isJsonResponseFromTool,
              });

              stopDetails = mapAnthropicStopDetails(value.delta.stop_details);

              stopSequence = value.delta.stop_sequence ?? null;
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

              if (value.context_management != null) {
                contextManagement = {
                  appliedEdits: value.context_management.applied_edits
                    .map(
                      (
                        edit:
                          | {
                              type: 'clear_tool_uses_20250919';
                              cleared_tool_uses: number;
                              cleared_input_tokens: number;
                            }
                          | {
                              type: 'clear_thinking_20251015';
                              cleared_thinking_turns: number;
                              cleared_input_tokens: number;
                            }
                          | { type: 'compact_20260112' },
                      ):
                        | {
                            type: 'clear_tool_uses_20250919';
                            clearedToolUses: number;
                            clearedInputTokens: number;
                          }
                        | {
                            type: 'clear_thinking_20251015';
                            clearedThinkingTurns: number;
                            clearedInputTokens: number;
                          }
                        | { type: 'compact_20260112' } => {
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
                      },
                    )
                    .filter(edit => edit !== undefined),
                };
              }

              rawUsage = {
                ...rawUsage,
                ...(value.usage as JSONObject),
              };

              return;
            }

            case 'message_stop': {
              isMessageOpen = false;
              activeMessageId = undefined;

              // Core skips execution on length, but callers can recover completed calls.
              if (
                finishReason === 'tool-calls' ||
                finishReason === 'stop' ||
                finishReason === 'length'
              ) {
                for (const call of pendingToolCalls) controller.enqueue(call);
              }
              pendingToolCalls.length = 0;

              // Text from a tool handoff or paused turn is not the final answer.
              if (
                !isJsonResponseFromTool &&
                rawStopReason !== 'schema_enforcement_failed' &&
                !isContinuationStopReason(rawStopReason)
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
                usage,
                providerMetadata: {
                  anthropic: {
                    usage: (rawUsage as JSONObject) ?? null,
                    cacheCreationInputTokens,
                    stopSequence,
                    ...(rawStopReason === 'schema_enforcement_failed' && {
                      rawFinishReason: rawStopReason,
                    }),
                    ...(stopDetails != null ? { stopDetails } : {}),
                    iterations: iterations
                      ? iterations.map(iter => ({
                          type: iter.type,
                          ...(iter.model != null ? { model: iter.model } : {}),
                          inputTokens: iter.input_tokens,
                          outputTokens: iter.output_tokens,
                        }))
                      : null,
                    container,
                    contextManagement,
                  } satisfies AnthropicMessageMetadata,
                },
              });
              return;
            }

            case 'error': {
              controller.enqueue({ type: 'error', error: value.error });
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

    // The first chunk needs to be pulled immediately to check if it is an error
    const [streamForFirstChunk, streamForConsumer] = transformedStream.tee();

    const firstChunkReader = streamForFirstChunk.getReader();
    try {
      await firstChunkReader.read(); // streamStart comes first, ignored

      let result = await firstChunkReader.read();

      // when raw chunks are enabled, the first chunk is a raw chunk, so we need to read the next chunk
      if (result.value?.type === 'raw') {
        result = await firstChunkReader.read();
      }

      // The Anthropic API returns 200 responses when there are overloaded errors.
      // We handle the case where the first chunk is an error here and transform
      // it into an APICallError.
      if (result.value?.type === 'error') {
        const error = result.value.error as { message: string; type: string };

        throw new APICallError({
          message: error.message,
          url,
          requestBodyValues: body,
          statusCode: error.type === 'overloaded_error' ? 529 : 500,
          responseHeaders,
          responseBody: JSON.stringify(error),
          isRetryable: error.type === 'overloaded_error',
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

/**
 * Returns the capabilities of a Claude model that are used for defaults and feature selection.
 *
 * @see https://docs.claude.com/en/docs/about-claude/models/overview#model-comparison-table
 * @see https://platform.claude.com/docs/en/build-with-claude/structured-outputs
 */
export function getModelCapabilities(modelId: string): {
  maxOutputTokens: number;
  supportsStructuredOutput: boolean;
  rejectsSamplingParameters: boolean;
  rejectsThinkingDisabledAboveHighEffort: boolean;
  /**
   * Thinking is always adaptive: `thinking.type` `disabled` and `enabled`
   * are rejected with a 400.
   */
  rejectsThinkingDisabled: boolean;
  /**
   * Budget-based thinking (`thinking.type` `enabled` with `budget_tokens`) is
   * rejected with a 400. Only adaptive thinking is supported.
   */
  rejectsBudgetThinking: boolean;
  /**
   * Forced tool use (`tool_choice` `any` or a named tool) is rejected with a 400.
   */
  rejectsForcedToolUse: boolean;
  /**
   * Supports `thinking.type` `between_tools`, the lowest thinking setting on
   * models that reject disabled thinking.
   */
  supportsBetweenToolsThinking: boolean;
  defaultPrefixMismatchBehavior?: 'drop_block';
  strictSchemaEnforcement?: boolean;
  isKnownModel: boolean;
} {
  if (/claude-(?:opus|sonnet)-5-6(?!\d)/.test(modelId)) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: true,
      supportsBetweenToolsThinking: false,
      defaultPrefixMismatchBehavior: 'drop_block',
      strictSchemaEnforcement: true,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-sonnet-5-5')) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: true,
      supportsBetweenToolsThinking: true,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-opus-5-5')) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: true,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-haiku-5-5')) {
    // Thinking can be turned off, but only up to `high` effort.
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-opus-5')) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    modelId.includes('claude-fable-5-1') ||
    modelId.includes('claude-fable-5-2')
  ) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: true,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-fable-5')) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    modelId.includes('claude-opus-4-8') ||
    modelId.includes('claude-opus-4-7') ||
    modelId.includes('claude-sonnet-5')
  ) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    modelId.includes('claude-sonnet-4-6') ||
    modelId.includes('claude-opus-4-6')
  ) {
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    modelId.includes('claude-sonnet-4-5') ||
    modelId.includes('claude-opus-4-5') ||
    modelId.includes('claude-haiku-4-5')
  ) {
    return {
      maxOutputTokens: 64000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-opus-4-1')) {
    return {
      maxOutputTokens: 32000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    modelId.includes('claude-sonnet-4-') ||
    modelId.includes('claude-3-7-sonnet')
  ) {
    return {
      maxOutputTokens: 64000,
      supportsStructuredOutput: false,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-opus-4-')) {
    return {
      maxOutputTokens: 32000,
      supportsStructuredOutput: false,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (modelId.includes('claude-3-haiku')) {
    return {
      maxOutputTokens: 4096,
      supportsStructuredOutput: false,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: true,
    };
  } else if (
    /claude-(?:instant(?:-|$)|v?2(?=$|[-.:])|3(?=$|[-.]))/.test(modelId)
  ) {
    return {
      maxOutputTokens: 4096,
      supportsStructuredOutput: false,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: false,
    };
  } else if (modelId.includes('claude-')) {
    // Known and legacy Claude families are handled above, so any remaining
    // Claude ID is assumed to be newer than the known list. Keep it unknown so
    // callers still receive the maxOutputTokens compatibility warning.
    return {
      maxOutputTokens: 128000,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      rejectsThinkingDisabledAboveHighEffort: true,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: false,
    };
  } else {
    // Non-Claude models (e.g. served through Anthropic-compatible APIs)
    // keep conservative defaults.
    return {
      maxOutputTokens: 4096,
      supportsStructuredOutput: false,
      rejectsSamplingParameters: false,
      rejectsThinkingDisabledAboveHighEffort: false,
      rejectsThinkingDisabled: false,
      rejectsBudgetThinking: false,
      rejectsForcedToolUse: false,
      supportsBetweenToolsThinking: false,
      isKnownModel: false,
    };
  }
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
