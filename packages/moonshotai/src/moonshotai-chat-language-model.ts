import type {
  APICallError,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
  SharedV4Warning,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolve,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  createLanguageModelResponseMetadata as getResponseMetadata,
  createProviderStreamError,
  generateId,
  isCustomReasoning,
  mapReasoningToProviderEffort,
  parseProviderOptions,
  postJsonToApi,
  serializeModelOptions,
  StreamingToolCallTracker,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type FetchFunction,
  type InferSchema,
  type ParseResult,
  type ResponseHandler,
} from '@ai-sdk/provider-utils';
import { convertToMoonshotAIChatMessages } from './convert-to-moonshotai-chat-messages';
import { convertMoonshotAIChatUsage } from './convert-moonshotai-chat-usage';
import { mapMoonshotAIFinishReason } from './map-moonshotai-finish-reason';
import {
  moonshotAIChatChunkSchema,
  moonshotAIChatResponseSchema,
  moonshotAIErrorSchemaValidator,
  type MoonshotAIChatLogprob,
  type MoonshotAIChatTokenUsage,
} from './moonshotai-chat-api-types';
import {
  getMoonshotAILanguageModelEntry,
  type MoonshotAIReasoningEffort,
} from './moonshotai-model-catalog';
import {
  moonshotaiLanguageModelOptions,
  type MoonshotAIChatModelId,
} from './moonshotai-chat-options';
import { normalizeJsonSchemaForMFJS } from './normalize-json-schema-for-mfjs';
import { prepareTools } from './moonshotai-prepare-tools';

export type MoonshotAIChatConfig = {
  provider: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  url: (options: { modelId: string; path: string }) => string;
  fetch?: FetchFunction;
  includeUsage?: boolean;
  supportsStructuredOutputs?: boolean;
};

function createMoonshotAIStreamError(
  error: { message: string; type?: string | null; code?: string | null },
  data: unknown,
) {
  return createProviderStreamError({
    message: error.message,
    type: error.type ?? undefined,
    code: error.code ?? undefined,
    ...getMoonshotAIStreamErrorMetadata(error.type),
    data,
  });
}

function getMoonshotAIStreamErrorMetadata(type?: string | null): {
  statusCode?: number;
  isRetryable?: boolean;
} {
  switch (type) {
    case 'rate_limit_exceeded':
    case 'rate_limit_error':
      return { statusCode: 429, isRetryable: true };
    case 'server_error':
    case 'api_error':
    case 'internal_server_error':
      return { statusCode: 500, isRetryable: true };
    case 'overloaded_error':
    case 'service_unavailable':
      return { statusCode: 503, isRetryable: true };
    case 'timeout':
    case 'timeout_error':
      return { statusCode: 504, isRetryable: true };
    case 'authentication_error':
    case 'invalid_api_key':
      return { statusCode: 401, isRetryable: false };
    case 'permission_error':
      return { statusCode: 403, isRetryable: false };
    case 'not_found_error':
    case 'model_not_found':
      return { statusCode: 404, isRetryable: false };
    case 'bad_request':
    case 'context_length_exceeded':
    case 'invalid_request_error':
      return { statusCode: 400, isRetryable: false };
    default:
      return {};
  }
}

/**
 * Reasoning efforts sent for unlisted model IDs: the efforts every Kimi K3
 * model accepts. Other reasoning levels are mapped to the closest one.
 */
const moonshotReasoningEffortMap = {
  low: 'low',
  high: 'high',
  max: 'max',
} as const;

export class MoonshotAIChatLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: MoonshotAIChatModelId;

  // Moonshot AI does not fetch external URLs; the AI SDK downloads and
  // inlines URL file parts instead. ms:// file references from the Moonshot
  // Files API are passed through natively.
  readonly supportedUrls = {
    'image/*': [/^ms:\/\//],
    'video/*': [/^ms:\/\//],
  };

  private readonly config: MoonshotAIChatConfig;
  private readonly failedResponseHandler: ResponseHandler<APICallError>;

  static [WORKFLOW_SERIALIZE](model: MoonshotAIChatLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: MoonshotAIChatModelId;
    config: MoonshotAIChatConfig;
  }) {
    return new MoonshotAIChatLanguageModel(options.modelId, options.config);
  }

  constructor(modelId: MoonshotAIChatModelId, config: MoonshotAIChatConfig) {
    this.modelId = modelId;
    this.config = config;

    this.failedResponseHandler = createJsonErrorResponseHandler({
      errorSchema: moonshotAIErrorSchemaValidator,
      errorToMessage: error => error.error.message,
    });
  }

  get provider(): string {
    return this.config.provider;
  }

  private get providerOptionsName(): string {
    return this.config.provider.split('.')[0].trim();
  }

  private async getArgs({
    prompt,
    maxOutputTokens,
    temperature,
    topP,
    topK,
    frequencyPenalty,
    presencePenalty,
    reasoning,
    providerOptions,
    stopSequences,
    responseFormat,
    seed,
    toolChoice,
    tools,
  }: LanguageModelV4CallOptions) {
    const moonshotOptions =
      (await parseProviderOptions({
        provider: this.providerOptionsName,
        providerOptions,
        schema: moonshotaiLanguageModelOptions,
      })) ?? {};

    const allWarnings: SharedV4Warning[] = [];
    if (topK != null) {
      allWarnings.push({ type: 'unsupported', feature: 'topK' });
    }
    if (seed != null) {
      allWarnings.push({ type: 'unsupported', feature: 'seed' });
    }

    const modelEntry = getMoonshotAILanguageModelEntry(this.modelId);
    const supportsSamplingOptions =
      modelEntry.capabilities.language.sampling.temperature;

    if (!supportsSamplingOptions && temperature != null) {
      allWarnings.push({
        type: 'unsupported',
        feature: 'temperature',
        details: `temperature is fixed by model "${this.modelId}" and has been omitted.`,
      });
    }
    if (!supportsSamplingOptions && topP != null) {
      allWarnings.push({
        type: 'unsupported',
        feature: 'topP',
        details: `topP is fixed by model "${this.modelId}" and has been omitted.`,
      });
    }
    if (!supportsSamplingOptions && frequencyPenalty != null) {
      allWarnings.push({
        type: 'unsupported',
        feature: 'frequencyPenalty',
        details: `frequencyPenalty is fixed by model "${this.modelId}" and has been omitted.`,
      });
    }
    if (!supportsSamplingOptions && presencePenalty != null) {
      allWarnings.push({
        type: 'unsupported',
        feature: 'presencePenalty',
        details: `presencePenalty is fixed by model "${this.modelId}" and has been omitted.`,
      });
    }

    const {
      tools: moonshotTools,
      toolChoice: moonshotToolChoice,
      toolWarnings,
    } = prepareTools({ tools, toolChoice, modelId: this.modelId });

    const reasoningControl = modelEntry.requestConfig.language.reasoning;
    const requestedThinking = moonshotOptions.thinking;
    const requestedReasoningEffort = moonshotOptions.reasoningEffort;
    const preserveReasoning = moonshotOptions.reasoningHistory === 'preserved';

    if (requestedThinking?.budgetTokens != null) {
      allWarnings.push({
        type: 'deprecated',
        setting: 'providerOptions.moonshotai.thinking.budgetTokens',
        message:
          'Moonshot Chat Completions does not support budget_tokens. Remove budgetTokens; the option has been omitted.',
      });
    }

    let thinking: { type: 'enabled' | 'disabled'; keep?: 'all' } | undefined;
    let reasoningEffort: MoonshotAIReasoningEffort | undefined;

    const warnUnsupportedReasoningEffort = () => {
      if (requestedReasoningEffort != null) {
        allWarnings.push({
          type: 'unsupported',
          feature: 'reasoningEffort',
          details: `reasoningEffort is only supported by Kimi K3 and has been omitted for model "${this.modelId}".`,
        });
      }
    };

    switch (reasoningControl) {
      case 'effort': {
        if (requestedThinking != null) {
          allWarnings.push({
            type: 'unsupported',
            feature: 'thinking',
            details:
              'Kimi K3 always reasons and does not accept the thinking field. The option has been omitted.',
          });
        }
        // Kimi K3 reasoning cannot be disabled, so reasoning 'none' maps to
        // the lowest effort. A provider options effort that the model does not
        // accept maps to the closest accepted effort.
        reasoningEffort = mapReasoningToProviderEffort({
          reasoning: requestedReasoningEffort ?? reasoning,
          effortMap: Object.fromEntries(
            modelEntry.requestConfig.language.reasoningEfforts.map(effort => [
              effort,
              effort,
            ]),
          ),
          warnings: allWarnings,
        });
        break;
      }
      case 'thinking-always-on': {
        warnUnsupportedReasoningEffort();
        if (requestedThinking?.type === 'disabled') {
          allWarnings.push({
            type: 'unsupported',
            feature: 'thinking.type "disabled"',
            details: 'Kimi K2.7 thinking cannot be disabled.',
          });
        } else if (requestedThinking == null && reasoning === 'none') {
          allWarnings.push({
            type: 'compatibility',
            feature: 'reasoning',
            details:
              'reasoning "none" is not supported by Kimi K2.7; thinking cannot be disabled. Using thinking enabled instead.',
          });
        } else if (requestedThinking?.type === 'enabled') {
          thinking = { type: 'enabled' };
        }
        break;
      }
      case 'thinking-with-history': {
        warnUnsupportedReasoningEffort();
        const thinkingType =
          requestedThinking?.type ??
          (isCustomReasoning(reasoning)
            ? reasoning === 'none'
              ? 'disabled'
              : 'enabled'
            : undefined);
        if (thinkingType != null || preserveReasoning) {
          thinking = {
            type: thinkingType ?? 'enabled',
            ...(preserveReasoning ? { keep: 'all' as const } : {}),
          };
        }
        break;
      }
      case 'thinking': {
        warnUnsupportedReasoningEffort();
        const thinkingType =
          requestedThinking?.type ??
          (isCustomReasoning(reasoning)
            ? reasoning === 'none'
              ? 'disabled'
              : 'enabled'
            : undefined);
        if (thinkingType != null) {
          thinking = { type: thinkingType };
        }
        if (preserveReasoning) {
          allWarnings.push({
            type: 'unsupported',
            feature: `reasoningHistory 'preserved' is not supported by model "${this.modelId}"`,
          });
        }
        break;
      }
      case 'none': {
        warnUnsupportedReasoningEffort();
        if (requestedThinking != null) {
          allWarnings.push({
            type: 'unsupported',
            feature: 'thinking',
            details: `thinking is not supported by model "${this.modelId}" and has been omitted.`,
          });
        }
        if (isCustomReasoning(reasoning) && reasoning !== 'none') {
          allWarnings.push({
            type: 'unsupported',
            feature: 'reasoning',
            details: `reasoning is not supported by model "${this.modelId}".`,
          });
        }
        if (preserveReasoning) {
          allWarnings.push({
            type: 'unsupported',
            feature: `reasoningHistory 'preserved' is not supported by model "${this.modelId}"`,
          });
        }
        break;
      }
      case 'unknown': {
        // The capabilities of unknown models are not known, so reasoning
        // 'none' is sent as disabled thinking and the API decides.
        reasoningEffort =
          requestedReasoningEffort ??
          (isCustomReasoning(reasoning) && reasoning !== 'none'
            ? mapReasoningToProviderEffort({
                reasoning,
                effortMap: moonshotReasoningEffortMap,
                warnings: allWarnings,
              })
            : undefined);
        if (requestedThinking?.type != null) {
          thinking = { type: requestedThinking.type };
        } else if (reasoning === 'none') {
          thinking = { type: 'disabled' };
        }
        if (preserveReasoning) {
          allWarnings.push({
            type: 'unsupported',
            feature: `reasoningHistory 'preserved' is not supported by model "${this.modelId}"`,
          });
        }
        break;
      }
    }

    let response_format: Record<string, unknown> | undefined;
    if (responseFormat?.type === 'json') {
      if (
        this.config.supportsStructuredOutputs === true &&
        responseFormat.schema != null
      ) {
        // kimi-k2.5 produces nonsensical output when the top-level `$schema`
        // keyword injected by the AI SDK is present, even though it otherwise
        // supports structured outputs. Strip it from the schema sent to
        // Moonshot; the full original schema is still used for result
        // validation.
        const { $schema: _$schema, ...schemaWithoutDollarSchema } =
          responseFormat.schema;
        response_format = {
          type: 'json_schema',
          json_schema: {
            name: responseFormat.name ?? 'response',
            strict: moonshotOptions.strictJsonSchema ?? true,
            schema: normalizeJsonSchemaForMFJS(schemaWithoutDollarSchema),
          },
        };
      } else {
        response_format = { type: 'json_object' };
      }
    }

    const { messages, warnings: messageWarnings } =
      await convertToMoonshotAIChatMessages({
        modelId: this.modelId,
        prompt,
        providerOptionsName: this.providerOptionsName,
        responseFormat: response_format,
      });
    allWarnings.push(...messageWarnings);

    return {
      args: {
        model: this.modelId,
        ...((moonshotOptions.logprobs === true ||
          moonshotOptions.topLogprobs != null) && { logprobs: true }),
        ...(moonshotOptions.topLogprobs != null && {
          top_logprobs: moonshotOptions.topLogprobs,
        }),
        max_completion_tokens: maxOutputTokens,
        temperature: supportsSamplingOptions ? temperature : undefined,
        top_p: supportsSamplingOptions ? topP : undefined,
        frequency_penalty: supportsSamplingOptions
          ? frequencyPenalty
          : undefined,
        presence_penalty: supportsSamplingOptions ? presencePenalty : undefined,
        response_format,
        stop: stopSequences,
        messages,
        tools: moonshotTools,
        tool_choice: moonshotToolChoice,
        ...(moonshotOptions.prediction != null && {
          prediction: moonshotOptions.prediction,
        }),
        ...(thinking != null ? { thinking } : {}),
        ...(reasoningEffort != null && {
          reasoning_effort: reasoningEffort,
        }),
        ...(moonshotOptions.promptCacheKey != null && {
          prompt_cache_key: moonshotOptions.promptCacheKey,
        }),
        ...(moonshotOptions.promptCacheOptions != null && {
          prompt_cache_options: {
            mode: moonshotOptions.promptCacheOptions.mode ?? 'implicit',
            ...(moonshotOptions.promptCacheOptions.ttl != null && {
              ttl: moonshotOptions.promptCacheOptions.ttl,
            }),
          },
        }),
        ...(moonshotOptions.safetyIdentifier != null && {
          safety_identifier: moonshotOptions.safetyIdentifier,
        }),
      },
      warnings: [...allWarnings, ...toolWarnings],
    };
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const { args, warnings } = await this.getArgs({ ...options });

    const {
      responseHeaders,
      value: responseBody,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: this.config.url({
        path: '/chat/completions',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: args,
      failedResponseHandler: this.failedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        moonshotAIChatResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const choice = responseBody.choices[0];
    const content: Array<LanguageModelV4Content> = [];

    // reasoning content (before text):
    const reasoning = choice.message.reasoning_content;
    if (reasoning != null && reasoning.length > 0) {
      content.push({ type: 'reasoning', text: reasoning });
    }

    // tool calls:
    if (choice.message.tool_calls != null) {
      for (const toolCall of choice.message.tool_calls) {
        content.push({
          type: 'tool-call',
          toolCallId: toolCall.id || generateId(),
          toolName: toolCall.function.name,
          input: toolCall.function.arguments ?? '',
        });
      }
    }

    // text content:
    const text = choice.message.content;
    if (text != null && text.length > 0) {
      content.push({ type: 'text', text });
    }

    return {
      content,
      finishReason: {
        unified: mapMoonshotAIFinishReason(choice.finish_reason),
        raw: choice.finish_reason ?? undefined,
      },
      usage: convertMoonshotAIChatUsage(responseBody.usage),
      providerMetadata: {
        [this.providerOptionsName]: {
          ...extractCacheWriteTokensByTtl(responseHeaders),
          ...(choice.logprobs != null && { logprobs: choice.logprobs }),
          ...(responseBody.object != null && {
            responseObject: responseBody.object,
          }),
          ...(choice.index != null && { choiceIndex: choice.index }),
          ...(choice.message.role != null && {
            messageRole: choice.message.role,
          }),
          ...(choice.message.tool_calls != null && {
            toolCallTypes: choice.message.tool_calls
              .map(toolCall => toolCall.type)
              .filter(type => type != null),
          }),
        },
      },
      request: { body: args },
      response: {
        ...getResponseMetadata(responseBody),
        headers: responseHeaders,
        body: rawResponse,
      },
      warnings,
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const { args, warnings } = await this.getArgs({ ...options });

    const body = {
      ...args,
      stream: true,
      ...(this.config.includeUsage && {
        stream_options: { include_usage: true },
      }),
    };

    const { responseHeaders, value: response } = await postJsonToApi({
      url: this.config.url({
        path: '/chat/completions',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler: this.failedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(
        moonshotAIChatChunkSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    let toolCallTracker: StreamingToolCallTracker;

    // A clean end without the provider's completion signal is interrupted.
    let finishReason: LanguageModelV4FinishReason = {
      unified: 'interrupted',
      raw: undefined,
    };
    let topLevelUsage: MoonshotAIChatTokenUsage | undefined = undefined;
    let choiceUsage: MoonshotAIChatTokenUsage | undefined = undefined;
    const contentLogprobs: MoonshotAIChatLogprob[] = [];
    const providerOptionsName = this.providerOptionsName;
    let isFirstChunk = true;
    let isActiveReasoning = false;
    let isActiveText = false;
    let responseObject: 'chat.completion.chunk' | undefined;
    let choiceIndex: number | undefined;
    let messageRole: 'assistant' | undefined;
    const toolCallTypes = new Map<number, 'function'>();

    return {
      stream: response.pipeThrough(
        new TransformStream<
          ParseResult<InferSchema<typeof moonshotAIChatChunkSchema>>,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            toolCallTracker = new StreamingToolCallTracker(controller, {
              generateId,
            });
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            // emit raw chunk if requested (before anything else):
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // handle failed chunk parsing / validation:
            if (!chunk.success) {
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({ type: 'error', error: chunk.error });
              return;
            }
            const value = chunk.value;

            // handle error chunks:
            if ('error' in value) {
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({
                type: 'error',
                error: createMoonshotAIStreamError(value.error, value),
              });
              return;
            }

            if (isFirstChunk) {
              isFirstChunk = false;

              controller.enqueue({
                type: 'response-metadata',
                ...getResponseMetadata(value),
              });
            }

            if (value.usage != null) {
              topLevelUsage = value.usage;
            }

            if (value.object != null) {
              responseObject = value.object;
            }

            const choice = value.choices[0];

            if (choice?.usage != null) {
              choiceUsage = choice.usage;
            }

            if (choice?.index != null) {
              choiceIndex = choice.index;
            }

            if (choice?.finish_reason != null) {
              finishReason = {
                unified: mapMoonshotAIFinishReason(choice.finish_reason),
                raw: choice.finish_reason,
              };
            }

            if (choice?.logprobs?.content != null) {
              contentLogprobs.push(...choice.logprobs.content);
            }

            if (choice?.delta == null) {
              return;
            }

            const delta = choice.delta;

            if (delta.role != null) {
              messageRole = delta.role;
            }

            // enqueue reasoning before text deltas:
            const reasoningContent = delta.reasoning_content;
            if (reasoningContent) {
              if (!isActiveReasoning) {
                controller.enqueue({
                  type: 'reasoning-start',
                  id: 'reasoning-0',
                });
                isActiveReasoning = true;
              }

              controller.enqueue({
                type: 'reasoning-delta',
                id: 'reasoning-0',
                delta: reasoningContent,
              });
            }

            if (delta.content) {
              if (!isActiveText) {
                controller.enqueue({ type: 'text-start', id: 'txt-0' });
                isActiveText = true;
              }

              // end reasoning when text starts:
              if (isActiveReasoning) {
                controller.enqueue({
                  type: 'reasoning-end',
                  id: 'reasoning-0',
                });
                isActiveReasoning = false;
              }

              controller.enqueue({
                type: 'text-delta',
                id: 'txt-0',
                delta: delta.content,
              });
            }

            if (delta.tool_calls != null && delta.tool_calls.length > 0) {
              // end reasoning when tool calls start:
              if (isActiveReasoning) {
                controller.enqueue({
                  type: 'reasoning-end',
                  id: 'reasoning-0',
                });
                isActiveReasoning = false;
              }

              for (const [index, toolCallDelta] of delta.tool_calls.entries()) {
                const toolCallIndex = toolCallDelta.index ?? index;
                if (toolCallDelta.type != null) {
                  toolCallTypes.set(toolCallIndex, toolCallDelta.type);
                }
                toolCallTracker.processDelta({
                  ...toolCallDelta,
                  index: toolCallIndex,
                });
              }
            }
          },

          flush(controller) {
            if (isActiveReasoning) {
              controller.enqueue({ type: 'reasoning-end', id: 'reasoning-0' });
            }

            if (isActiveText) {
              controller.enqueue({ type: 'text-end', id: 'txt-0' });
            }

            toolCallTracker.flush();

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage: convertMoonshotAIChatUsage(topLevelUsage ?? choiceUsage),
              providerMetadata: {
                [providerOptionsName]: {
                  ...extractCacheWriteTokensByTtl(responseHeaders),
                  ...(contentLogprobs.length > 0 && {
                    logprobs: { content: contentLogprobs },
                  }),
                  ...(responseObject != null && { responseObject }),
                  ...(choiceIndex != null && { choiceIndex }),
                  ...(messageRole != null && { messageRole }),
                  ...(toolCallTypes.size > 0 && {
                    toolCallTypes: [...toolCallTypes.entries()]
                      .sort(([left], [right]) => left - right)
                      .map(([, type]) => type),
                  }),
                },
              },
            });
          },
        }),
      ),
      request: { body },
      response: { headers: responseHeaders },
    };
  }
}

function extractCacheWriteTokensByTtl(
  headers: Record<string, string | undefined> | undefined,
): { cacheWriteTokens?: { ttl5m: number; ttl1h: number } } {
  const ttl5m = parseTokenCountHeader(
    headers?.['msh-usage-cache-write-tokens-5m'],
  );
  const ttl1h = parseTokenCountHeader(
    headers?.['msh-usage-cache-write-tokens-1h'],
  );
  if (ttl5m == null && ttl1h == null) {
    return {};
  }
  return { cacheWriteTokens: { ttl5m: ttl5m ?? 0, ttl1h: ttl1h ?? 0 } };
}

function parseTokenCountHeader(value: string | undefined): number | undefined {
  if (value == null || !/^\d+$/.test(value.trim())) {
    return undefined;
  }
  return Number(value.trim());
}
