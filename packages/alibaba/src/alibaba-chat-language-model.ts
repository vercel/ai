import type {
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
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonResponseHandler,
  createLanguageModelResponseMetadata as getResponseMetadata,
  generateId,
  injectJsonInstructionIntoMessages,
  isCustomReasoning,
  mapReasoningToProviderBudget,
  mapReasoningToProviderEffort,
  parseProviderOptions,
  postJsonToApi,
  serializeJsonBody,
  serializeModelOptions,
  StreamingToolCallTracker,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type InferSchema,
  type ParseResult,
} from '@ai-sdk/provider-utils';
import { z, type ZodInfer } from './zod';
import {
  alibabaLanguageModelChatOptions,
  type AlibabaChatModelId,
} from './alibaba-chat-language-model-options';
import type { AlibabaConfig } from './alibaba-config';
import { alibabaFailedResponseHandler } from './alibaba-error';
import { getAlibabaLanguageModelEntry } from './alibaba-model-catalog';
import { prepareTools } from './alibaba-prepare-tools';
import { convertAlibabaUsage } from './convert-alibaba-usage';
import { convertToAlibabaChatMessages } from './convert-to-alibaba-chat-messages';
import { CacheControlValidator } from './get-cache-control';
import { mapAlibabaFinishReason } from './map-alibaba-finish-reason';
import { supportsJsonSchemaOutput } from './supports-json-schema-output';
import { supportsPreservedThinking } from './supports-preserved-thinking';

/**
 * Alibaba language model implementation.
 *
 * Implements LanguageModelV4 interface for Alibaba Cloud's Qwen models.
 * Supports OpenAI-compatible chat completions API with Alibaba-specific features:
 * - Reasoning/thinking mode (enable_thinking, reasoning_content)
 * - Thinking budget control (thinking_budget)
 * - Prompt caching (cached_tokens tracking)
 */
export class AlibabaChatLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';
  readonly modelId: AlibabaChatModelId;

  private readonly config: AlibabaConfig;

  static [WORKFLOW_SERIALIZE](model: AlibabaChatLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: AlibabaChatModelId;
    config: AlibabaConfig;
  }) {
    return new AlibabaChatLanguageModel(options.modelId, options.config);
  }

  constructor(modelId: AlibabaChatModelId, config: AlibabaConfig) {
    this.modelId = modelId;
    this.config = config;
  }

  get provider(): string {
    return this.config.provider;
  }

  readonly supportedUrls: Record<string, RegExp[]> = {
    'audio/*': [/^https?:\/\/.*$/],
    'image/*': [/^https?:\/\/.*$/],
    'video/*': [/^https?:\/\/.*$/],
  };

  /**
   * Builds request arguments for Alibaba API call.
   * Converts AI SDK options to Alibaba API format.
   */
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
    reasoning,
    providerOptions,
    tools,
    toolChoice,
  }: LanguageModelV4CallOptions) {
    const warnings: SharedV4Warning[] = [];

    const cacheControlValidator = new CacheControlValidator();

    const alibabaOptions = await parseProviderOptions({
      provider: 'alibaba',
      providerOptions,
      schema: alibabaLanguageModelChatOptions,
    });

    // Warn about unsupported features
    if (frequencyPenalty != null) {
      warnings.push({ type: 'unsupported', feature: 'frequencyPenalty' });
    }

    // Preserved thinking defaults to on for models that support it; an
    // explicit option always passes through. Unsupported models without an
    // explicit option omit the wire field entirely.
    const preserveThinking =
      alibabaOptions?.preserveThinking ??
      (supportsPreservedThinking(this.modelId) ? true : undefined);

    const useJsonSchema =
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      supportsJsonSchemaOutput(this.modelId);

    const useJsonObject = responseFormat?.type === 'json' && !useJsonSchema;

    if (useJsonObject && responseFormat.schema != null) {
      warnings.push({
        type: 'compatibility',
        feature: 'responseFormat JSON schema',
        details:
          `Alibaba does not support JSON Schema output for model ${this.modelId}. ` +
          'JSON Object mode is used instead. The schema was injected into the system message and will only be validated locally.',
      });
    }

    const resolvedPrompt = useJsonObject
      ? injectJsonInstructionIntoMessages({
          messages: prompt,
          schema: responseFormat.schema,
        })
      : prompt;

    // Build base request arguments
    const baseArgs = {
      model: this.modelId,
      max_tokens: maxOutputTokens,
      temperature,
      top_p: topP,
      top_k: topK,
      presence_penalty: presencePenalty,
      stop: stopSequences,
      seed,
      response_format:
        responseFormat?.type === 'json'
          ? useJsonSchema
            ? {
                type: 'json_schema',
                json_schema: {
                  schema: responseFormat.schema,
                  name: responseFormat.name ?? 'response',
                  description: responseFormat.description,
                },
              }
            : { type: 'json_object' }
          : undefined,

      ...resolveAlibabaThinking({
        reasoning,
        reasoningCapabilities: getAlibabaLanguageModelEntry(this.modelId)
          .capabilities.language.reasoning,
        alibabaOptions,
        warnings,
      }),

      ...(preserveThinking != null
        ? { preserve_thinking: preserveThinking }
        : {}),

      ...(alibabaOptions?.promptCacheOptions != null
        ? { prompt_cache_options: alibabaOptions.promptCacheOptions }
        : {}),

      // Convert messages with cache control support
      messages: convertToAlibabaChatMessages({
        prompt: resolvedPrompt,
        cacheControlValidator,
        preserveThinking: preserveThinking ?? false,
      }),
    };

    // Prepare tools
    const {
      tools: alibabaTools,
      toolChoice: alibabaToolChoice,
      toolWarnings,
    } = prepareTools({ tools, toolChoice });

    warnings.push(...cacheControlValidator.getWarnings());

    return {
      args: {
        ...baseArgs,
        tools: alibabaTools,
        tool_choice: alibabaToolChoice,
        ...(alibabaTools != null &&
        alibabaOptions?.parallelToolCalls !== undefined
          ? { parallel_tool_calls: alibabaOptions.parallelToolCalls }
          : {}),
      },
      warnings: [...warnings, ...toolWarnings],
    };
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const { args, warnings } = await this.getArgs(options);

    const {
      responseHeaders,
      value: response,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/chat/completions`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: args,
      failedResponseHandler: alibabaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        alibabaChatResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const choice = response.choices[0];
    const content: Array<LanguageModelV4Content> = [];

    // reasoning content (Alibaba uses 'reasoning_content' field):
    const reasoning = choice.message.reasoning_content;
    if (reasoning != null && reasoning.length > 0) {
      content.push({
        type: 'reasoning',
        text: reasoning,
      });
    }

    // text content:
    const text = choice.message.content;
    if (text != null && text.length > 0) {
      content.push({ type: 'text', text });
    }

    // tool calls:
    if (choice.message.tool_calls != null) {
      for (const toolCall of choice.message.tool_calls) {
        content.push({
          type: 'tool-call',
          toolCallId: toolCall.id || generateId(),
          toolName: toolCall.function.name,
          input: toolCall.function.arguments,
        });
      }
    }

    return {
      content,
      finishReason: {
        unified: mapAlibabaFinishReason(choice.finish_reason),
        raw: choice.finish_reason ?? undefined,
      },
      usage: convertAlibabaUsage(response.usage),
      request: { body: stringifyRequestBody(args) },
      response: {
        ...getResponseMetadata(response),
        headers: responseHeaders,
        body: rawResponse,
      },
      warnings,
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const { args, warnings } = await this.getArgs(options);
    const body = {
      ...args,
      stream: true,
      stream_options: this.config.includeUsage
        ? { include_usage: true }
        : undefined,
    };

    const { responseHeaders, value: response } = await postJsonToApi({
      url: `${this.config.baseURL}/chat/completions`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler: alibabaFailedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(
        alibabaChatChunkSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // Track state across chunks
    // A clean end without the provider's completion signal is interrupted.
    let finishReason: LanguageModelV4FinishReason = {
      unified: 'interrupted',
      raw: undefined,
    };
    let usage: ZodInfer<ReturnType<typeof alibabaUsageSchema>> | undefined =
      undefined;

    let isFirstChunk = true;
    let activeText = false;
    let activeReasoningId: string | null = null;

    let toolCallTracker: StreamingToolCallTracker;

    return {
      stream: response.pipeThrough(
        new TransformStream<
          ParseResult<InferSchema<typeof alibabaChatChunkSchema>>,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            toolCallTracker = new StreamingToolCallTracker(controller, {
              generateId,
            });
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            // Emit raw chunk if requested (before anything else)
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // Handle parse errors
            if (!chunk.success) {
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({ type: 'error', error: chunk.error });
              return;
            }

            const value = chunk.value;

            // Emit response metadata on first chunk
            if (isFirstChunk) {
              isFirstChunk = false;
              controller.enqueue({
                type: 'response-metadata',
                ...getResponseMetadata(value),
              });
            }

            // Track usage (appears in final chunk)
            if (value.usage != null) {
              usage = value.usage;
            }

            // Skip processing if no choices (usage-only chunk)
            if (value.choices.length === 0) {
              return;
            }

            const choice = value.choices[0];
            const delta = choice.delta;

            // Handle reasoning content streaming (Alibaba thinking mode)
            if (
              delta.reasoning_content != null &&
              delta.reasoning_content.length > 0
            ) {
              if (activeReasoningId == null) {
                // End any active text before starting reasoning
                if (activeText) {
                  controller.enqueue({ type: 'text-end', id: '0' });
                  activeText = false;
                }

                activeReasoningId = generateId();
                controller.enqueue({
                  type: 'reasoning-start',
                  id: activeReasoningId,
                });
              }

              controller.enqueue({
                type: 'reasoning-delta',
                id: activeReasoningId,
                delta: delta.reasoning_content,
              });
            }

            // Handle text content streaming
            if (delta.content != null && delta.content.length > 0) {
              // End any active reasoning before starting text
              if (activeReasoningId != null) {
                controller.enqueue({
                  type: 'reasoning-end',
                  id: activeReasoningId,
                });
                activeReasoningId = null;
              }

              if (!activeText) {
                controller.enqueue({ type: 'text-start', id: '0' });
                activeText = true;
              }

              controller.enqueue({
                type: 'text-delta',
                id: '0',
                delta: delta.content,
              });
            }

            // Handle tool call streaming
            if (delta.tool_calls != null && delta.tool_calls.length > 0) {
              // End any active reasoning or text before tool calls
              if (activeReasoningId != null) {
                controller.enqueue({
                  type: 'reasoning-end',
                  id: activeReasoningId,
                });
                activeReasoningId = null;
              }
              if (activeText) {
                controller.enqueue({ type: 'text-end', id: '0' });
                activeText = false;
              }

              for (const toolCallDelta of delta.tool_calls) {
                toolCallTracker.processDelta(toolCallDelta);
              }
            }

            // Track finish reason
            if (choice.finish_reason != null) {
              finishReason = {
                unified: mapAlibabaFinishReason(choice.finish_reason),
                raw: choice.finish_reason,
              };
            }
          },

          flush(controller) {
            if (activeReasoningId != null) {
              controller.enqueue({
                type: 'reasoning-end',
                id: activeReasoningId,
              });
            }

            if (activeText) {
              controller.enqueue({ type: 'text-end', id: '0' });
            }

            toolCallTracker.flush();

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage: convertAlibabaUsage(usage),
            });
          },
        }),
      ),
      request: { body: stringifyRequestBody(body) },
      response: { headers: responseHeaders },
    };
  }
}

function resolveAlibabaThinking({
  reasoning,
  reasoningCapabilities,
  alibabaOptions,
  warnings,
}: {
  reasoning: LanguageModelV4CallOptions['reasoning'];
  reasoningCapabilities: { readonly portableEfforts?: readonly string[] };
  alibabaOptions:
    | InferSchema<typeof alibabaLanguageModelChatOptions>
    | undefined;
  warnings: SharedV4Warning[];
}): {
  enable_thinking?: boolean;
  thinking_budget?: number;
  reasoning_effort?: string;
} {
  if (
    alibabaOptions?.enableThinking != null ||
    alibabaOptions?.thinkingBudget != null ||
    alibabaOptions?.reasoningEffort != null
  ) {
    return {
      ...(alibabaOptions.enableThinking != null
        ? { enable_thinking: alibabaOptions.enableThinking }
        : {}),
      ...(alibabaOptions.thinkingBudget != null
        ? { thinking_budget: alibabaOptions.thinkingBudget }
        : {}),
      ...(alibabaOptions.reasoningEffort != null
        ? { reasoning_effort: alibabaOptions.reasoningEffort }
        : {}),
    };
  }

  if (!isCustomReasoning(reasoning)) {
    return {};
  }

  const { portableEfforts: efforts } = reasoningCapabilities;

  if (efforts == null) {
    return { reasoning_effort: reasoning };
  }

  if (efforts.length > 0) {
    const reasoningEffort = mapReasoningToProviderEffort({
      reasoning,
      effortMap: Object.fromEntries(efforts.map(effort => [effort, effort])),
      warnings,
    });
    return reasoningEffort != null ? { reasoning_effort: reasoningEffort } : {};
  }

  if (reasoning === 'none') {
    return { enable_thinking: false };
  }

  const thinkingBudget = mapReasoningToProviderBudget({
    reasoning,
    maxOutputTokens: 16384,
    maxReasoningBudget: 16384,
    warnings,
  });

  return {
    enable_thinking: true,
    thinking_budget: thinkingBudget,
  };
}

/**
 * Reference for schemas below:
 * https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions
 */
const alibabaUsageSchema = () =>
  z.looseObject({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    total_tokens: z.number(),
    prompt_tokens_details: z
      .looseObject({
        cached_tokens: z.number().nullish(),
        cache_creation_input_tokens: z.number().nullish(),
        cache_type: z.string().nullish(),
        cache_creation: z
          .looseObject({
            ephemeral_5m_input_tokens: z.number().nullish(),
            ephemeral_1h_input_tokens: z.number().nullish(),
          })
          .nullish(),
      })
      .nullish(),
    completion_tokens_details: z
      .looseObject({
        reasoning_tokens: z.number().nullish(),
      })
      .nullish(),
  });

const alibabaChatResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
      created: z.number().nullish(),
      model: z.string().nullish(),
      choices: z.array(
        z.object({
          message: z.object({
            role: z.literal('assistant').nullish(),
            content: z.string().nullish(),
            reasoning_content: z.string().nullish(), // Alibaba thinking mode
            tool_calls: z
              .array(
                z.object({
                  id: z.string(),
                  type: z.literal('function'),
                  function: z.object({
                    name: z.string(),
                    arguments: z.string(),
                  }),
                }),
              )
              .nullish(),
          }),
          finish_reason: z.string().nullish(),
          index: z.number(),
        }),
      ),
      usage: alibabaUsageSchema().nullish(),
    }),
  ),
);

const alibabaChatChunkSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
      created: z.number().nullish(),
      model: z.string().nullish(),
      choices: z.array(
        z.object({
          delta: z.object({
            role: z.enum(['assistant']).nullish(),
            content: z.string().nullish(),
            reasoning_content: z.string().nullish(), // Alibaba thinking mode delta
            tool_calls: z
              .array(
                z.object({
                  index: z.number().nullish(), // Index for accumulating tool calls
                  id: z.string().nullish(),
                  type: z.literal('function').nullish(),
                  function: z
                    .object({
                      name: z.string().nullish(),
                      arguments: z.string().nullish(),
                    })
                    .nullish(),
                }),
              )
              .nullish(),
          }),
          finish_reason: z.string().nullish(),
          index: z.number(),
        }),
      ),
      usage: alibabaUsageSchema().nullish(), // Usage only appears in final chunk
    }),
  ),
);

// Request bodies with very large strings are not passed to JSON.stringify,
// which can abort the process on them (nodejs/node#66489).
function stringifyRequestBody(body: unknown): string {
  const serialized = serializeJsonBody(body);
  return typeof serialized === 'string'
    ? serialized
    : new TextDecoder().decode(serialized);
}
