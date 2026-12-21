import type {
  JSONObject,
  LanguageModelV2,
  LanguageModelV2CallWarning,
  LanguageModelV2Content,
  LanguageModelV2FinishReason,
  LanguageModelV2Reasoning,
  LanguageModelV2StreamPart,
  LanguageModelV2ToolCall,
  LanguageModelV2Usage,
  SharedV2ProviderMetadata,
  LanguageModelV2FunctionTool,
} from '@ai-sdk/provider';
import {
  getModelCapabilities,
  sanitizeJsonSchema,
  supportsNativeStructuredOutputSchema,
} from '@ai-sdk/anthropic/internal';
import {
  lazySchema,
  zodSchema,
  type FetchFunction,
  type ParseResult,
  type Resolvable,
  combineHeaders,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  injectJsonInstructionIntoMessages,
  parseProviderOptions,
  postJsonToApi,
  resolve,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  type BedrockConverseInput,
  type BedrockStopReason,
  BEDROCK_STOP_REASONS,
} from './bedrock-api-types';
import {
  type AmazonBedrockChatModelSettings,
  type BedrockChatModelId,
  bedrockProviderOptions,
} from './bedrock-chat-options';
import {
  isAnthropicModel as detectAnthropicModel,
  supportsClaude5NativeStructuredOutput,
} from './bedrock-anthropic-model-support';
import {
  bedrockFailedResponseHandler,
  BedrockErrorSchema,
} from './bedrock-error';
import type { BedrockReasoningMetadata } from './bedrock-reasoning-metadata';
import { createBedrockEventStreamResponseHandler } from './bedrock-event-stream-response-handler';
import { prepareTools } from './bedrock-prepare-tools';
import { convertToBedrockChatMessages } from './convert-to-bedrock-chat-messages';
import { mapBedrockFinishReason } from './map-bedrock-finish-reason';

type BedrockChatConfig = {
  baseUrl: () => string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  generateId: () => string;
  modelFamily?: AmazonBedrockChatModelSettings['modelFamily'];
};

const anthropicProviderOptions = lazySchema(() =>
  zodSchema(
    z.object({
      disableParallelToolUse: z.boolean().optional(),
      structuredOutputMode: z
        .enum(['outputFormat', 'jsonTool', 'auto'])
        .optional(),
    }),
  ),
);

export class BedrockChatLanguageModel implements LanguageModelV2 {
  readonly specificationVersion = 'v2';
  readonly provider = 'amazon-bedrock';

  constructor(
    readonly modelId: BedrockChatModelId,
    private readonly config: BedrockChatConfig,
  ) {}

  private async getArgs({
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
  }: Parameters<LanguageModelV2['doGenerate']>[0]): Promise<{
    command: BedrockConverseInput;
    warnings: LanguageModelV2CallWarning[];
    usesJsonResponseTool: boolean;
    deferToolCalls: boolean;
    betas: Set<string>;
  }> {
    // Parse provider options
    const bedrockOptions =
      (await parseProviderOptions({
        provider: 'bedrock',
        providerOptions,
        schema: bedrockProviderOptions,
      })) ?? {};

    const anthropicOptions = await parseProviderOptions({
      provider: 'anthropic',
      providerOptions,
      schema: anthropicProviderOptions,
    });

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
        details: `${temperature} exceeds bedrock maximum of 1.0. clamped to 1.0`,
      });
      temperature = 1;
    } else if (temperature != null && temperature < 0) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'temperature',
        details: `${temperature} is below bedrock minimum of 0. clamped to 0`,
      });
      temperature = 0;
    }

    if (
      responseFormat != null &&
      responseFormat.type !== 'text' &&
      responseFormat.type !== 'json'
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'responseFormat',
        details: 'Only text and json response formats are supported.',
      });
    }

    const isAnthropicModel = detectAnthropicModel({
      modelId: this.modelId,
      modelFamily: this.config.modelFamily,
      reasoningBudgetTokens: bedrockOptions.reasoningConfig?.budgetTokens,
    });
    const openAIModelId = /^(?:[^.]+\.)?(openai\..+)$/.exec(this.modelId)?.[1];
    const isOpenAIModel = openAIModelId != null;
    const isOpenAIGptOssModel =
      openAIModelId?.startsWith('openai.gpt-oss-') ?? false;
    const {
      rejectsForcedToolUse,
      rejectsBudgetThinking,
      defaultPrefixMismatchBehavior,
      strictSchemaEnforcement,
    } = getModelCapabilities(this.modelId);

    let thinkingType = bedrockOptions.reasoningConfig?.type;
    if (
      isAnthropicModel &&
      rejectsBudgetThinking &&
      thinkingType === 'enabled'
    ) {
      warnings.push({
        type: 'unsupported-setting',
        setting: 'providerOptions.bedrock.reasoningConfig',
        details: `Budget-based thinking is not supported by ${this.modelId}. Using adaptive thinking instead.`,
      });
      thinkingType = 'adaptive';
    }
    if (isAnthropicModel && defaultPrefixMismatchBehavior != null) {
      if (thinkingType === 'disabled') {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'providerOptions.bedrock.reasoningConfig',
          details: `Thinking cannot be disabled for ${this.modelId}. Using adaptive thinking instead.`,
        });
      }
      thinkingType = 'adaptive';
    }
    const isThinkingRequested =
      thinkingType === 'enabled' || thinkingType === 'adaptive';

    const structuredOutputMode =
      bedrockOptions.structuredOutputMode ??
      anthropicOptions?.structuredOutputMode ??
      'auto';

    if (structuredOutputMode === 'jsonTool') {
      const additionalModelRequestFields = {
        ...bedrockOptions.additionalModelRequestFields,
      };
      const outputConfig = additionalModelRequestFields.output_config;

      if (
        outputConfig != null &&
        typeof outputConfig === 'object' &&
        !Array.isArray(outputConfig)
      ) {
        const outputConfigWithoutFormat = { ...outputConfig };
        delete outputConfigWithoutFormat.format;

        if (Object.keys(outputConfigWithoutFormat).length > 0) {
          additionalModelRequestFields.output_config =
            outputConfigWithoutFormat;
        } else {
          delete additionalModelRequestFields.output_config;
        }

        bedrockOptions.additionalModelRequestFields =
          additionalModelRequestFields;
      }
    }

    const modelSupportsNativeStructuredOutput =
      this.config.modelFamily === 'anthropic' ||
      supportsClaude5NativeStructuredOutput(this.modelId) ||
      (supportsNativeStructuredOutput(this.modelId) && isThinkingRequested);

    const useNativeStructuredOutput =
      isAnthropicModel &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      (structuredOutputMode === 'outputFormat' ||
        (structuredOutputMode === 'auto' &&
          modelSupportsNativeStructuredOutput &&
          supportsNativeStructuredOutputSchema(responseFormat.schema)));

    const useJsonInstructionForStructuredOutput =
      !useNativeStructuredOutput &&
      isAnthropicModel &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      rejectsForcedToolUse;

    const jsonResponseTool: LanguageModelV2FunctionTool | undefined =
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      !useNativeStructuredOutput &&
      !useJsonInstructionForStructuredOutput
        ? {
            type: 'function',
            name: 'json',
            description: 'Respond with a JSON object.',
            inputSchema: responseFormat.schema,
          }
        : undefined;

    const { toolConfig, additionalTools, toolWarnings, betas } =
      await prepareTools({
        tools: jsonResponseTool
          ? [
              ...(tools ?? []).filter(
                tool =>
                  toolChoice?.type !== 'none' &&
                  (toolChoice?.type !== 'tool' ||
                    tool.name === toolChoice.toolName),
              ),
              jsonResponseTool,
            ]
          : tools,
        toolChoice:
          jsonResponseTool != null ? { type: 'required' } : toolChoice,
        modelId: this.modelId,
        modelFamily: this.config.modelFamily,
        reasoningBudgetTokens: bedrockOptions.reasoningConfig?.budgetTokens,
        disableParallelToolUse: anthropicOptions?.disableParallelToolUse,
      });

    warnings.push(...toolWarnings);

    if (additionalTools) {
      bedrockOptions.additionalModelRequestFields = {
        ...bedrockOptions.additionalModelRequestFields,
        ...additionalTools,
      };
    }

    if (isAnthropicModel && defaultPrefixMismatchBehavior != null) {
      betas.add('thinking-binding-controls-2026-08-01');
    }

    if (betas.size > 0 || bedrockOptions.anthropicBeta) {
      const rawBetas =
        bedrockOptions.additionalModelRequestFields?.anthropic_beta;
      const existingBetas =
        bedrockOptions.anthropicBeta ??
        (Array.isArray(rawBetas) ? rawBetas : []);
      const mergedBetas = [...new Set([...existingBetas, ...betas])];

      bedrockOptions.additionalModelRequestFields = {
        ...bedrockOptions.additionalModelRequestFields,
        anthropic_beta: mergedBetas,
      };
    }

    const thinkingBudget =
      thinkingType === 'enabled'
        ? bedrockOptions.reasoningConfig?.budgetTokens
        : undefined;
    const thinkingDisplay =
      thinkingType === 'adaptive'
        ? bedrockOptions.reasoningConfig?.display
        : undefined;
    const isAnthropicThinkingEnabled = isAnthropicModel && isThinkingRequested;

    const inferenceConfig = {
      ...(maxOutputTokens != null && { maxTokens: maxOutputTokens }),
      ...(temperature != null && { temperature }),
      ...(topP != null && { topP }),
      ...(topK != null && { topK }),
      ...(stopSequences != null && { stopSequences }),
    };

    if (isAnthropicThinkingEnabled) {
      if (thinkingBudget != null) {
        if (inferenceConfig.maxTokens != null) {
          inferenceConfig.maxTokens += thinkingBudget;
        } else {
          inferenceConfig.maxTokens = thinkingBudget + 4096; // Default + thinking budget maxTokens = 4096, TODO update default in v5
        }
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          thinking: {
            type: 'enabled',
            budget_tokens: thinkingBudget,
          },
        };
      } else if (thinkingType === 'adaptive') {
        const thinking = bedrockOptions.additionalModelRequestFields?.thinking;
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          thinking: {
            type: 'adaptive',
            ...(defaultPrefixMismatchBehavior != null && {
              block_binding: thinking?.block_binding ?? {
                prefix_mismatch_behavior: defaultPrefixMismatchBehavior,
              },
              ...(thinking?.display != null && { display: thinking.display }),
            }),
            ...(thinkingDisplay != null && { display: thinkingDisplay }),
          },
        };
      }
    } else if (!isAnthropicModel) {
      if (bedrockOptions.reasoningConfig?.budgetTokens != null) {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'budgetTokens',
          details:
            'budgetTokens applies only to Anthropic models on Bedrock and will be ignored for this model.',
        });
      }
      if (thinkingType === 'adaptive') {
        warnings.push({
          type: 'unsupported-setting',
          setting: 'adaptive thinking',
          details:
            'adaptive thinking type applies only to Anthropic models on Bedrock.',
        });
      }
    }

    const maxReasoningEffort =
      bedrockOptions.reasoningConfig?.maxReasoningEffort;
    if (maxReasoningEffort != null) {
      if (isAnthropicModel) {
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          output_config: {
            ...bedrockOptions.additionalModelRequestFields?.output_config,
            effort: maxReasoningEffort,
          },
        };
      } else if (isOpenAIModel) {
        // gpt-oss models expect `reasoning_effort` as a flat value, while
        // GPT-5.x models expect a nested `reasoning.effort` object.
        bedrockOptions.additionalModelRequestFields = isOpenAIGptOssModel
          ? {
              ...bedrockOptions.additionalModelRequestFields,
              reasoning_effort: maxReasoningEffort,
            }
          : {
              ...bedrockOptions.additionalModelRequestFields,
              reasoning: {
                ...bedrockOptions.additionalModelRequestFields?.reasoning,
                effort: maxReasoningEffort,
              },
            };
      } else {
        // other models (such as Nova 2) use reasoningConfig format
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          reasoningConfig: {
            ...(bedrockOptions.reasoningConfig?.type != null && {
              type: bedrockOptions.reasoningConfig.type,
            }),
            maxReasoningEffort,
          },
        };
      }
    }

    if (
      useNativeStructuredOutput &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null
    ) {
      bedrockOptions.additionalModelRequestFields = {
        ...bedrockOptions.additionalModelRequestFields,
        output_config: {
          ...bedrockOptions.additionalModelRequestFields?.output_config,
          format: {
            type: 'json_schema',
            schema: sanitizeJsonSchema(responseFormat.schema),
          },
        },
      };
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.temperature != null) {
      delete inferenceConfig.temperature;
      warnings.push({
        type: 'unsupported-setting',
        setting: 'temperature',
        details: 'temperature is not supported when thinking is enabled',
      });
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.topP != null) {
      delete inferenceConfig.topP;
      warnings.push({
        type: 'unsupported-setting',
        setting: 'topP',
        details: 'topP is not supported when thinking is enabled',
      });
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.topK != null) {
      delete inferenceConfig.topK;
      warnings.push({
        type: 'unsupported-setting',
        setting: 'topK',
        details: 'topK is not supported when thinking is enabled',
      });
    }

    // Filter tool content from prompt when no tools are available
    const hasAnyTools = (toolConfig.tools?.length ?? 0) > 0 || additionalTools;
    let filteredPrompt = prompt;

    if (!hasAnyTools) {
      const hasToolContent = prompt.some(
        message =>
          'content' in message &&
          Array.isArray(message.content) &&
          message.content.some(
            part => part.type === 'tool-call' || part.type === 'tool-result',
          ),
      );

      if (hasToolContent) {
        filteredPrompt = prompt
          .map(message =>
            message.role === 'system'
              ? message
              : {
                  ...message,
                  content: message.content.filter(
                    part =>
                      part.type !== 'tool-call' && part.type !== 'tool-result',
                  ),
                },
          )
          .filter(
            message => message.role === 'system' || message.content.length > 0,
          ) as typeof prompt;

        warnings.push({
          type: 'unsupported-setting',
          setting: 'toolContent',
          details:
            'Tool calls and results removed from conversation because Bedrock does not support tool content without active tools.',
        });
      }
    }

    if (useJsonInstructionForStructuredOutput) {
      filteredPrompt = injectJsonInstructionIntoMessages({
        messages: filteredPrompt,
        schema: responseFormat!.schema,
        schemaSuffix:
          'You MUST answer with only a JSON object that matches the JSON schema above. Do not wrap it in markdown fences or include any other text.',
      });
    }

    const { system, messages } =
      await convertToBedrockChatMessages(filteredPrompt);

    // Filter out reasoningConfig from providerOptions.bedrock to prevent sending it to Bedrock API
    const {
      reasoningConfig: _,
      additionalModelRequestFields: __,
      serviceTier: ___,
      structuredOutputMode: ____,
      anthropicBeta: _____,
      ...filteredBedrockOptions
    } = providerOptions?.bedrock || {};

    const additionalModelResponseFieldPaths = isAnthropicModel
      ? ['/delta/stop_sequence']
      : undefined;

    return {
      command: {
        system,
        messages,
        additionalModelRequestFields:
          bedrockOptions.additionalModelRequestFields,
        ...(additionalModelResponseFieldPaths && {
          additionalModelResponseFieldPaths,
        }),
        ...(Object.keys(inferenceConfig).length > 0 && {
          inferenceConfig,
        }),
        ...(bedrockOptions.serviceTier != null && {
          serviceTier: {
            type: bedrockOptions.serviceTier,
          },
        }),
        ...filteredBedrockOptions,
        ...(toolConfig.tools !== undefined && toolConfig.tools.length > 0
          ? { toolConfig }
          : {}),
      },
      warnings,
      usesJsonResponseTool: jsonResponseTool != null,
      deferToolCalls:
        strictSchemaEnforcement === true &&
        (useNativeStructuredOutput ||
          toolConfig.tools?.some(
            tool => 'toolSpec' in tool && tool.toolSpec.strict,
          ) === true),
      betas,
    };
  }

  readonly supportedUrls: Record<string, RegExp[]> = {
    'image/*': [/^s3:\/\//],
  };

  private async getHeaders({
    headers,
  }: {
    headers: Record<string, string | undefined> | undefined;
  }) {
    return combineHeaders(await resolve(this.config.headers), headers);
  }

  async doGenerate(
    options: Parameters<LanguageModelV2['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<LanguageModelV2['doGenerate']>>> {
    const {
      command: args,
      warnings,
      usesJsonResponseTool,
    } = await this.getArgs(options);

    const url = `${this.getUrl(this.modelId)}/converse`;
    const { value: response, responseHeaders } = await postJsonToApi({
      url,
      headers: await this.getHeaders({ headers: options.headers }),
      body: args,
      failedResponseHandler: createJsonErrorResponseHandler({
        errorSchema: BedrockErrorSchema,
        errorToMessage: error => `${error.message ?? 'Unknown error'}`,
      }),
      successfulResponseHandler: createJsonResponseHandler(
        BedrockResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const content: Array<LanguageModelV2Content> = [];
    let isJsonResponseFromTool = false;

    // map response content to content array
    for (const part of response.output.message.content) {
      if (
        response.stopReason === 'schema_enforcement_failed' &&
        !part.reasoningContent
      ) {
        continue;
      }

      // text
      if (part.text) {
        content.push({ type: 'text', text: part.text });
      } else if (part.text == null && part.citationsContent) {
        for (const generatedContent of part.citationsContent.content ?? []) {
          if (generatedContent.text != null) {
            content.push({ type: 'text', text: generatedContent.text });
          }
        }
      }

      // reasoning
      if (part.reasoningContent) {
        if ('reasoningText' in part.reasoningContent) {
          const reasoning: LanguageModelV2Reasoning = {
            type: 'reasoning',
            text: part.reasoningContent.reasoningText.text,
          };

          if (part.reasoningContent.reasoningText.signature) {
            reasoning.providerMetadata = {
              bedrock: {
                signature: part.reasoningContent.reasoningText.signature,
              } satisfies BedrockReasoningMetadata,
            };
          }

          content.push(reasoning);
        } else if ('redactedReasoning' in part.reasoningContent) {
          content.push({
            type: 'reasoning',
            text: '',
            providerMetadata: {
              bedrock: {
                redactedData:
                  part.reasoningContent.redactedReasoning.data ?? '',
              } satisfies BedrockReasoningMetadata,
            },
          });
        } else if ('redactedContent' in part.reasoningContent) {
          content.push({
            type: 'reasoning',
            text: '',
            providerMetadata: {
              bedrock: {
                redactedContent: part.reasoningContent.redactedContent,
              } satisfies BedrockReasoningMetadata,
            },
          });
        }
      }

      // tool calls
      if (part.toolUse) {
        const isJsonResponseTool =
          usesJsonResponseTool && part.toolUse.name === 'json';

        if (isJsonResponseTool) {
          isJsonResponseFromTool = true;
          // when a json response tool is used, the tool call becomes the text:
          content.push({
            type: 'text',
            text: JSON.stringify(part.toolUse.input),
          });
        } else {
          content.push({
            type: 'tool-call' as const,
            toolCallId: part.toolUse?.toolUseId ?? this.config.generateId(),
            toolName: part.toolUse?.name ?? `tool-${this.config.generateId()}`,
            input: JSON.stringify(part.toolUse?.input ?? {}),
          });
        }
      }
    }

    // provider metadata:
    const stopSequence =
      response.additionalModelResponseFields?.delta?.stop_sequence ?? null;

    const providerMetadata =
      response.trace || response.usage || isJsonResponseFromTool || stopSequence
        ? {
            bedrock: {
              ...(response.trace && typeof response.trace === 'object'
                ? { trace: response.trace as JSONObject }
                : {}),
              ...(response.usage?.cacheWriteInputTokens != null && {
                usage: {
                  cacheWriteInputTokens: response.usage.cacheWriteInputTokens,
                },
              }),
              ...(isJsonResponseFromTool && { isJsonResponseFromTool: true }),
              stopSequence,
              ...(response.stopReason === 'schema_enforcement_failed' && {
                rawFinishReason: response.stopReason,
              }),
            },
          }
        : undefined;

    return {
      content,
      finishReason: mapBedrockFinishReason(
        response.stopReason as BedrockStopReason,
        isJsonResponseFromTool,
      ),
      usage: {
        inputTokens: response.usage?.inputTokens,
        outputTokens: response.usage?.outputTokens,
        totalTokens: response.usage?.inputTokens + response.usage?.outputTokens,
        cachedInputTokens: response.usage?.cacheReadInputTokens ?? undefined,
      },
      response: {
        // TODO add id, timestamp, etc
        headers: responseHeaders,
      },
      warnings,
      ...(providerMetadata && { providerMetadata }),
    };
  }

  async doStream(
    options: Parameters<LanguageModelV2['doStream']>[0],
  ): Promise<Awaited<ReturnType<LanguageModelV2['doStream']>>> {
    const {
      command: args,
      warnings,
      usesJsonResponseTool,
      deferToolCalls,
    } = await this.getArgs(options);
    const pendingToolCalls: LanguageModelV2ToolCall[] = [];
    const url = `${this.getUrl(this.modelId)}/converse-stream`;

    const { value: response, responseHeaders } = await postJsonToApi({
      url,
      headers: await this.getHeaders({ headers: options.headers }),
      body: args,
      failedResponseHandler: bedrockFailedResponseHandler,
      successfulResponseHandler:
        createBedrockEventStreamResponseHandler(BedrockStreamSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    let finishReason: LanguageModelV2FinishReason = 'unknown';
    const usage: LanguageModelV2Usage = {
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: undefined,
    };
    let providerMetadata: SharedV2ProviderMetadata | undefined = undefined;
    let isJsonResponseFromTool = false;
    let stopSequence: string | null = null;
    let rawFinishReason: string | undefined;

    const contentBlocks: Record<
      number,
      | {
          type: 'tool-call';
          toolCallId: string;
          toolName: string;
          jsonText: string;
          isJsonResponseTool?: boolean;
        }
      | { type: 'text' }
      | { type: 'reasoning'; redactedContent?: string }
    > = {};

    return {
      stream: response.pipeThrough(
        new TransformStream<
          ParseResult<z.infer<typeof BedrockStreamSchema>>,
          LanguageModelV2StreamPart
        >({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            function enqueueError(bedrockError: Record<string, any>) {
              finishReason = 'error';
              controller.enqueue({ type: 'error', error: bedrockError });
            }

            // Emit raw chunk if requested (before anything else)
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // handle failed chunk parsing / validation:
            if (!chunk.success) {
              enqueueError(chunk.error);
              return;
            }

            const value = chunk.value;

            // handle errors:
            if (value.internalServerException) {
              enqueueError(value.internalServerException);
              return;
            }
            if (value.modelStreamErrorException) {
              enqueueError(value.modelStreamErrorException);
              return;
            }
            if (value.serviceUnavailableException) {
              enqueueError(value.serviceUnavailableException);
              return;
            }
            if (value.throttlingException) {
              enqueueError(value.throttlingException);
              return;
            }
            if (value.validationException) {
              enqueueError(value.validationException);
              return;
            }

            if (value.messageStop) {
              rawFinishReason = value.messageStop.stopReason;
              finishReason = mapBedrockFinishReason(
                rawFinishReason as BedrockStopReason,
                isJsonResponseFromTool,
              );
              // Core skips execution on length, but callers can recover completed calls.
              if (
                finishReason === 'tool-calls' ||
                finishReason === 'stop' ||
                finishReason === 'length'
              ) {
                for (const call of pendingToolCalls) controller.enqueue(call);
              }
              pendingToolCalls.length = 0;
              stopSequence =
                value.messageStop.additionalModelResponseFields?.delta
                  ?.stop_sequence ?? null;
            }

            if (value.metadata) {
              usage.inputTokens =
                value.metadata.usage?.inputTokens ?? usage.inputTokens;
              usage.outputTokens =
                value.metadata.usage?.outputTokens ?? usage.outputTokens;
              usage.totalTokens =
                (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
              usage.cachedInputTokens =
                value.metadata.usage?.cacheReadInputTokens ??
                usage.cachedInputTokens;

              const cacheUsage =
                value.metadata.usage?.cacheWriteInputTokens != null
                  ? {
                      usage: {
                        cacheWriteInputTokens:
                          value.metadata.usage.cacheWriteInputTokens,
                      },
                    }
                  : undefined;

              const trace = value.metadata.trace
                ? {
                    trace: value.metadata.trace as JSONObject,
                  }
                : undefined;

              if (cacheUsage || trace) {
                providerMetadata = {
                  bedrock: {
                    ...cacheUsage,
                    ...trace,
                  },
                };
              }
            }

            if (
              value.contentBlockStart?.contentBlockIndex != null &&
              !value.contentBlockStart?.start?.toolUse
            ) {
              const blockIndex = value.contentBlockStart.contentBlockIndex;
              contentBlocks[blockIndex] = { type: 'text' };
              controller.enqueue({
                type: 'text-start',
                id: String(blockIndex),
              });
            }

            if (
              value.contentBlockDelta?.delta &&
              'text' in value.contentBlockDelta.delta &&
              value.contentBlockDelta.delta.text
            ) {
              const blockIndex = value.contentBlockDelta.contentBlockIndex || 0;

              if (contentBlocks[blockIndex] == null) {
                contentBlocks[blockIndex] = { type: 'text' };

                controller.enqueue({
                  type: 'text-start',
                  id: String(blockIndex),
                });
              }

              controller.enqueue({
                type: 'text-delta',
                id: String(blockIndex),
                delta: value.contentBlockDelta.delta.text,
              });
            }

            if (value.contentBlockStop?.contentBlockIndex != null) {
              const blockIndex = value.contentBlockStop.contentBlockIndex;
              const contentBlock = contentBlocks[blockIndex];

              if (contentBlock != null) {
                if (contentBlock.type === 'reasoning') {
                  controller.enqueue({
                    type: 'reasoning-end',
                    id: String(blockIndex),
                    ...(contentBlock.redactedContent != null
                      ? {
                          providerMetadata: {
                            bedrock: {
                              redactedContent: contentBlock.redactedContent,
                            } satisfies BedrockReasoningMetadata,
                          },
                        }
                      : {}),
                  });
                } else if (contentBlock.type === 'text') {
                  controller.enqueue({
                    type: 'text-end',
                    id: String(blockIndex),
                  });
                } else if (contentBlock.type === 'tool-call') {
                  if (contentBlock.isJsonResponseTool) {
                    isJsonResponseFromTool = true;
                    // when this specific tool is the json response tool, emit the tool input as text
                    controller.enqueue({
                      type: 'text-start',
                      id: String(blockIndex),
                    });
                    controller.enqueue({
                      type: 'text-delta',
                      id: String(blockIndex),
                      delta: contentBlock.jsonText,
                    });
                    controller.enqueue({
                      type: 'text-end',
                      id: String(blockIndex),
                    });
                  } else {
                    controller.enqueue({
                      type: 'tool-input-end',
                      id: contentBlock.toolCallId,
                    });
                    const call: LanguageModelV2ToolCall = {
                      type: 'tool-call',
                      toolCallId: contentBlock.toolCallId,
                      toolName: contentBlock.toolName,
                      input:
                        contentBlock.jsonText === ''
                          ? '{}'
                          : contentBlock.jsonText,
                    };
                    if (deferToolCalls) {
                      pendingToolCalls.push(call);
                    } else {
                      controller.enqueue(call);
                    }
                  }
                }

                delete contentBlocks[blockIndex];
              }
            }

            if (
              value.contentBlockDelta?.delta &&
              'reasoningContent' in value.contentBlockDelta.delta &&
              value.contentBlockDelta.delta.reasoningContent
            ) {
              const blockIndex = value.contentBlockDelta.contentBlockIndex || 0;
              const reasoningContent =
                value.contentBlockDelta.delta.reasoningContent;

              if ('text' in reasoningContent && reasoningContent.text) {
                if (contentBlocks[blockIndex] == null) {
                  contentBlocks[blockIndex] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(blockIndex),
                  });
                }

                controller.enqueue({
                  type: 'reasoning-delta',
                  id: String(blockIndex),
                  delta: reasoningContent.text,
                });
              } else if (
                'signature' in reasoningContent &&
                reasoningContent.signature
              ) {
                if (contentBlocks[blockIndex] == null) {
                  contentBlocks[blockIndex] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(blockIndex),
                  });
                }
                controller.enqueue({
                  type: 'reasoning-delta',
                  id: String(blockIndex),
                  delta: '',
                  providerMetadata: {
                    bedrock: {
                      signature: reasoningContent.signature,
                    } satisfies BedrockReasoningMetadata,
                  },
                });
              } else if ('data' in reasoningContent && reasoningContent.data) {
                if (contentBlocks[blockIndex] == null) {
                  contentBlocks[blockIndex] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(blockIndex),
                  });
                }
                controller.enqueue({
                  type: 'reasoning-delta',
                  id: String(blockIndex),
                  delta: '',
                  providerMetadata: {
                    bedrock: {
                      redactedData: reasoningContent.data,
                    } satisfies BedrockReasoningMetadata,
                  },
                });
              } else if (
                'redactedContent' in reasoningContent &&
                reasoningContent.redactedContent
              ) {
                if (contentBlocks[blockIndex] == null) {
                  contentBlocks[blockIndex] = { type: 'reasoning' };
                  controller.enqueue({
                    type: 'reasoning-start',
                    id: String(blockIndex),
                  });
                }

                const contentBlock = contentBlocks[blockIndex];
                if (contentBlock.type === 'reasoning') {
                  // accumulate and attach once via reasoning-end: the merged
                  // provider metadata of a reasoning part is last-write-wins,
                  // so per-delta metadata would drop earlier chunks
                  contentBlock.redactedContent =
                    (contentBlock.redactedContent ?? '') +
                    reasoningContent.redactedContent;
                }
              }
            }

            const contentBlockStart = value.contentBlockStart;
            if (contentBlockStart?.start?.toolUse != null) {
              const toolUse = contentBlockStart.start.toolUse;
              const blockIndex = contentBlockStart.contentBlockIndex!;
              const isJsonResponseTool =
                usesJsonResponseTool && toolUse.name === 'json';

              contentBlocks[blockIndex] = {
                type: 'tool-call',
                toolCallId: toolUse.toolUseId!,
                toolName: toolUse.name!,
                jsonText: '',
                isJsonResponseTool,
              };

              // when this specific tool is the json response tool, we don't emit tool events
              if (!isJsonResponseTool) {
                controller.enqueue({
                  type: 'tool-input-start',
                  id: toolUse.toolUseId!,
                  toolName: toolUse.name!,
                });
              }
            }

            const contentBlockDelta = value.contentBlockDelta;
            if (
              contentBlockDelta?.delta &&
              'toolUse' in contentBlockDelta.delta &&
              contentBlockDelta.delta.toolUse
            ) {
              const blockIndex = contentBlockDelta.contentBlockIndex!;
              const contentBlock = contentBlocks[blockIndex];

              if (contentBlock?.type === 'tool-call') {
                const delta = contentBlockDelta.delta.toolUse.input ?? '';

                // when this specific tool is the json response tool, we don't emit tool events
                if (!contentBlock.isJsonResponseTool) {
                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: contentBlock.toolCallId,
                    delta: delta,
                  });
                }

                contentBlock.jsonText += delta;
              }
            }
          },
          flush(controller) {
            if (
              isJsonResponseFromTool ||
              stopSequence != null ||
              rawFinishReason === 'schema_enforcement_failed'
            ) {
              providerMetadata = {
                bedrock: {
                  ...providerMetadata?.bedrock,
                  ...(isJsonResponseFromTool && {
                    isJsonResponseFromTool: true,
                  }),
                  ...(rawFinishReason === 'schema_enforcement_failed' && {
                    rawFinishReason,
                  }),
                  stopSequence,
                },
              };
            }

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage,
              ...(providerMetadata && { providerMetadata }),
            });
          },
        }),
      ),
      // TODO request?
      response: { headers: responseHeaders },
    };
  }

  private getUrl(modelId: string) {
    const encodedModelId = encodeURIComponent(modelId);
    return `${this.config.baseUrl()}/model/${encodedModelId}`;
  }
}

// Native structured output can fail to adhere to complex schemas on Sonnet
// 4.6, while Haiku 4.5 support varies between Bedrock accounts.
const MODELS_WITHOUT_RELIABLE_NATIVE_STRUCTURED_OUTPUT = [
  'anthropic.claude-sonnet-4-6',
  'anthropic.claude-haiku-4-5',
];

function supportsNativeStructuredOutput(modelId: string): boolean {
  if (
    MODELS_WITHOUT_RELIABLE_NATIVE_STRUCTURED_OUTPUT.some(model =>
      modelId.includes(model),
    )
  ) {
    return false;
  }

  return (
    modelId.includes('anthropic.claude-sonnet-4-5') ||
    modelId.includes('anthropic.claude-opus-4-5') ||
    modelId.includes('anthropic.claude-opus-4-6')
  );
}

const BedrockStopReasonSchema = z.union([
  z.enum(BEDROCK_STOP_REASONS),
  z.string(),
]);

const BedrockAdditionalModelResponseFieldsSchema = z
  .object({
    delta: z
      .object({
        stop_sequence: z.string().nullish(),
      })
      .nullish(),
  })
  .catchall(z.unknown());

const BedrockToolUseSchema = z.object({
  toolUseId: z.string(),
  name: z.string(),
  input: z.unknown(),
});

const BedrockCitationsContentSchema = () =>
  z.object({
    content: z
      .array(
        z.object({
          text: z.string().nullish(),
        }),
      )
      .nullish(),
  });

const BedrockReasoningTextSchema = () =>
  z.object({
    signature: z.string().nullish(),
    text: z.string(),
  });

const BedrockRedactedReasoningSchema = () =>
  z.object({
    data: z.string(),
  });

// limited version of the schema, focused on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const BedrockResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      metrics: z
        .object({
          latencyMs: z.number(),
        })
        .nullish(),
      output: z.object({
        message: z.object({
          content: z.array(
            z.object({
              text: z.string().nullish(),
              citationsContent: BedrockCitationsContentSchema().nullish(),
              toolUse: BedrockToolUseSchema.nullish(),
              reasoningContent: z
                .union([
                  z.object({
                    reasoningText: BedrockReasoningTextSchema(),
                  }),
                  z.object({
                    redactedReasoning: BedrockRedactedReasoningSchema(),
                  }),
                  // `redactedContent` is a member of the documented
                  // ReasoningContentBlock union. OpenAI models on Bedrock
                  // (e.g. `us.openai.gpt-5.6-luna`) return their encrypted
                  // reasoning in this shape.
                  z.object({
                    redactedContent: z.string(),
                  }),
                ])
                .nullish(),
            }),
          ),
          role: z.string(),
        }),
      }),
      stopReason: BedrockStopReasonSchema,
      additionalModelResponseFields:
        BedrockAdditionalModelResponseFieldsSchema.nullish(),
      trace: z.unknown().nullish(),
      usage: z.object({
        inputTokens: z.number(),
        outputTokens: z.number(),
        totalTokens: z.number(),
        cacheReadInputTokens: z.number().nullish(),
        cacheWriteInputTokens: z.number().nullish(),
      }),
    }),
  ),
);

// limited version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const BedrockStreamSchema = z.object({
  contentBlockDelta: z
    .object({
      contentBlockIndex: z.number(),
      delta: z
        .union([
          z.object({ text: z.string() }),
          z.object({
            citation: z.record(z.string(), z.unknown()),
          }),
          z.object({ toolUse: z.object({ input: z.string() }) }),
          z.object({
            reasoningContent: z.object({ text: z.string() }),
          }),
          z.object({
            reasoningContent: z.object({
              signature: z.string(),
            }),
          }),
          z.object({
            reasoningContent: z.object({ data: z.string() }),
          }),
          // `redactedContent` is a member of the documented
          // ReasoningContentBlockDelta union. OpenAI models on Bedrock stream
          // their encrypted reasoning in this shape.
          z.object({
            reasoningContent: z.object({ redactedContent: z.string() }),
          }),
        ])
        .nullish(),
    })
    .nullish(),
  contentBlockStart: z
    .object({
      contentBlockIndex: z.number(),
      start: z
        .object({
          toolUse: BedrockToolUseSchema.nullish(),
        })
        .nullish(),
    })
    .nullish(),
  contentBlockStop: z
    .object({
      contentBlockIndex: z.number(),
    })
    .nullish(),
  internalServerException: z.record(z.string(), z.unknown()).nullish(),
  messageStop: z
    .object({
      additionalModelResponseFields:
        BedrockAdditionalModelResponseFieldsSchema.nullish(),
      stopReason: BedrockStopReasonSchema,
    })
    .nullish(),
  metadata: z
    .object({
      trace: z.unknown().nullish(),
      usage: z
        .object({
          cacheReadInputTokens: z.number().nullish(),
          cacheWriteInputTokens: z.number().nullish(),
          inputTokens: z.number(),
          outputTokens: z.number(),
        })
        .nullish(),
    })
    .nullish(),
  modelStreamErrorException: z.record(z.string(), z.unknown()).nullish(),
  serviceUnavailableException: z.record(z.string(), z.unknown()).nullish(),
  throttlingException: z.record(z.string(), z.unknown()).nullish(),
  validationException: z.record(z.string(), z.unknown()).nullish(),
});

export {
  type BedrockReasoningMetadata,
  bedrockReasoningMetadataSchema,
} from './bedrock-reasoning-metadata';
