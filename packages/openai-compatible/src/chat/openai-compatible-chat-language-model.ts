import { openaiCompatibleRequestDefaults } from '../openai-compatible-model-catalog';
import {
  InvalidResponseDataError,
  type APICallError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4Content,
  type LanguageModelV4FinishReason,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4ResponseMetadata,
  type LanguageModelV4StreamPart,
  type LanguageModelV4StreamResult,
  type LanguageModelV4Usage,
  type SharedV4ProviderMetadata,
  type SharedV4ProviderOptions,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  generateId,
  isCustomReasoning,
  postJsonToApi,
  resolveProviderOptions,
  serializeModelOptions,
  StreamingToolCallTracker,
  validateTypes,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type InferSchema,
  type StreamingToolCallDelta,
  type FetchFunction,
  type ParseResult,
  type ResponseHandler,
} from '@ai-sdk/provider-utils';
import { z, type $ZodType, type ZodInfer } from '../zod';
import {
  resolveProviderOptionsKey,
  toCamelCase,
  warnIfDeprecatedProviderOptionsKey,
} from '../utils/to-camel-case';
import {
  defaultOpenAICompatibleErrorStructure,
  type ProviderErrorStructure,
} from '../openai-compatible-error';
import { convertOpenAICompatibleChatUsage } from './convert-openai-compatible-chat-usage';
import { convertToOpenAICompatibleChatMessages } from './convert-to-openai-compatible-chat-messages';
import { getResponseMetadata } from './get-response-metadata';
import { mapOpenAICompatibleFinishReason } from './map-openai-compatible-finish-reason';
import {
  openaiCompatibleLanguageModelChatOptions,
  type OpenAICompatibleChatModelId,
} from './openai-compatible-chat-language-model-options';
import type { MetadataExtractor } from './openai-compatible-metadata-extractor';
import { prepareTools } from './openai-compatible-prepare-tools';

type OpenAICompatibleStreamingToolCallDelta = StreamingToolCallDelta & {
  extra_content?: {
    google?: {
      thought_signature?: string | null;
    } | null;
  } | null;
};

export type OpenAICompatibleChatConfig = {
  provider: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  url: (options: { modelId: string; path: string }) => string;
  fetch?: FetchFunction;
  includeUsage?: boolean;
  errorStructure?: ProviderErrorStructure<any>;
  metadataExtractor?: MetadataExtractor;

  /**
   * Whether the model supports structured outputs.
   */
  supportsStructuredOutputs?: boolean;

  /**
   * Whether the model supports multi-part content in tool results.
   */
  supportsMultiPartToolContent?: boolean;

  /**
   * The supported URLs for the model.
   */
  supportedUrls?: () => LanguageModelV4['supportedUrls'];

  /**
   * Optional function to transform the request body before sending it to the API.
   * This is useful for proxy providers that may require a different request format
   * than the official OpenAI API.
   * The optional warnings array can be used to report request transformations.
   */
  transformRequestBody?: (
    args: Record<string, any>,
    warnings?: SharedV4Warning[],
  ) => Record<string, any>;

  /**
   * Optional function to map the top-level `reasoning` option to the
   * `reasoning_effort` request value. It is not applied to a `reasoningEffort`
   * from provider options, which is always sent unchanged. By default, the
   * reasoning value is sent directly.
   */
  mapReasoning?: (options: {
    reasoning: Exclude<
      LanguageModelV4CallOptions['reasoning'],
      'provider-default' | undefined
    >;
    warnings: SharedV4Warning[];
  }) => string | undefined;

  /**
   * Optional usage converter for OpenAI-compatible providers with different
   * token accounting semantics.
   */
  convertUsage?: (
    usage: ZodInfer<ReturnType<typeof openaiCompatibleTokenUsageSchema>>,
  ) => LanguageModelV4Usage;
};

type PendingToolCall = {
  id: string | null;
  bufferedArguments: string;
  extraContent: OpenAICompatibleStreamingToolCallDelta['extra_content'];
};

export class OpenAICompatibleChatLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly supportsStructuredOutputs: boolean;

  readonly modelId: OpenAICompatibleChatModelId;
  protected readonly config: OpenAICompatibleChatConfig;
  private readonly failedResponseHandler: ResponseHandler<APICallError>;
  private readonly chunkSchema; // type inferred via constructor

  static [WORKFLOW_SERIALIZE](model: OpenAICompatibleChatLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: OpenAICompatibleChatConfig;
  }) {
    return new OpenAICompatibleChatLanguageModel(
      options.modelId,
      options.config,
    );
  }

  constructor(
    modelId: OpenAICompatibleChatModelId,
    config: OpenAICompatibleChatConfig,
  ) {
    this.modelId = modelId;
    this.config = config;

    // initialize error handling:
    const errorStructure =
      config.errorStructure ?? defaultOpenAICompatibleErrorStructure;
    this.chunkSchema = createOpenAICompatibleChatChunkSchema(
      errorStructure.errorSchema,
    );
    this.failedResponseHandler = createJsonErrorResponseHandler(errorStructure);

    this.supportsStructuredOutputs =
      config.supportsStructuredOutputs ??
      openaiCompatibleRequestDefaults.language.supportsStructuredOutputs;
  }

  get provider(): string {
    return this.config.provider;
  }

  private get providerOptionsName(): string {
    return this.config.provider.split('.')[0].trim();
  }

  get supportedUrls() {
    return this.config.supportedUrls?.() ?? {};
  }

  private transformRequestBody(
    args: Record<string, any>,
    warnings: SharedV4Warning[],
  ): Record<string, any> {
    return this.config.transformRequestBody?.(args, warnings) ?? args;
  }

  private convertUsage(
    usage: ZodInfer<ReturnType<typeof openaiCompatibleTokenUsageSchema>>,
  ): LanguageModelV4Usage {
    return (
      this.config.convertUsage?.(usage) ??
      convertOpenAICompatibleChatUsage(usage)
    );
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
    const warnings: SharedV4Warning[] = [];

    // All option keys are merged in order; later keys win.
    const { options: resolvedCompatibleOptions, namespaces } =
      await resolveProviderOptions({
        providerOptions,
        namespaces: [
          'openai-compatible',
          'openaiCompatible',
          this.providerOptionsName,
          toCamelCase(this.providerOptionsName),
        ],
        resolution: 'merge',
        schema: openaiCompatibleLanguageModelChatOptions,
      });

    // Check for deprecated 'openai-compatible' key
    if (namespaces.includes('openai-compatible')) {
      warnings.push({
        type: 'deprecated',
        setting: "providerOptions key 'openai-compatible'",
        message: "Use 'openaiCompatible' instead.",
      });
    }

    // Warn when the raw (non-camelCase) provider name is used
    warnIfDeprecatedProviderOptionsKey({
      rawName: this.providerOptionsName,
      providerOptions,
      warnings,
    });

    const compatibleOptions = resolvedCompatibleOptions ?? {};

    const strictJsonSchema = compatibleOptions?.strictJsonSchema ?? true;

    if (topK != null) {
      warnings.push({ type: 'unsupported', feature: 'topK' });
    }

    if (
      responseFormat?.type === 'json' &&
      responseFormat.schema != null &&
      !this.supportsStructuredOutputs
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'responseFormat',
        details:
          'JSON response format schema is only supported with structuredOutputs',
      });
    }

    const {
      tools: openaiTools,
      toolChoice: openaiToolChoice,
      toolWarnings,
    } = prepareTools({
      tools,
      toolChoice,
    });

    const metadataKey = resolveProviderOptionsKey(
      this.providerOptionsName,
      providerOptions,
    );

    const reasoningEffort =
      compatibleOptions.reasoningEffort !== undefined
        ? compatibleOptions.reasoningEffort
        : isCustomReasoning(reasoning)
          ? this.config.mapReasoning != null
            ? this.config.mapReasoning({ reasoning, warnings })
            : reasoning
          : undefined;

    return {
      metadataKey,
      args: {
        // model id:
        model: this.modelId,

        // model specific settings:
        user: compatibleOptions.user,

        // standardized settings:
        max_tokens: maxOutputTokens,
        temperature,
        top_p: topP,
        frequency_penalty: frequencyPenalty,
        presence_penalty: presencePenalty,
        response_format:
          responseFormat?.type === 'json'
            ? this.supportsStructuredOutputs === true &&
              responseFormat.schema != null
              ? {
                  type: 'json_schema',
                  json_schema: {
                    schema: responseFormat.schema,
                    strict: strictJsonSchema,
                    name: responseFormat.name ?? 'response',
                    description: responseFormat.description,
                  },
                }
              : { type: 'json_object' }
            : undefined,

        stop: stopSequences,
        seed,
        ...Object.fromEntries(
          Object.entries({
            ...providerOptions?.[this.providerOptionsName],
            ...providerOptions?.[toCamelCase(this.providerOptionsName)],
          }).filter(
            ([key]) =>
              !Object.keys(
                openaiCompatibleLanguageModelChatOptions.shape,
              ).includes(key),
          ),
        ),

        // only write reasoning_effort when it has a value: an explicit `null` must be
        // sent as `null`, and an unset option must not overwrite a raw
        // `reasoning_effort` passed through provider options:
        ...(reasoningEffort !== undefined
          ? { reasoning_effort: reasoningEffort }
          : {}),
        // an unset textVerbosity must not overwrite a raw `verbosity`
        // passed through provider options:
        ...(compatibleOptions.textVerbosity !== undefined
          ? { verbosity: compatibleOptions.textVerbosity }
          : {}),

        // messages:
        messages: convertToOpenAICompatibleChatMessages(prompt, {
          provider: this.providerOptionsName,
          providerOptionsKey: metadataKey,
          supportsMultiPartToolContent:
            this.config.supportsMultiPartToolContent,
        }),

        // tools:
        tools: openaiTools,
        tool_choice: openaiToolChoice,
      },
      warnings: [...warnings, ...toolWarnings],
    };
  }

  /**
   * Builds the body and warnings `doGenerate` would send, without a network call or `stream`
   * fields. Serialize `body` with `JSON.stringify`, as it can hold `undefined` values.
   * Call headers, the abort signal and subclass overrides of `doGenerate` aren't applied.
   */
  async prepareRequest(options: LanguageModelV4CallOptions): Promise<{
    body: Record<string, unknown>;
    warnings: SharedV4Warning[];
  }> {
    const { body, warnings } = await this.prepareGenerateRequest(options);
    return { body, warnings };
  }

  /**
   * Converts a Chat Completions response body into a generate result, without
   * a network call. Throws if the body is invalid or has no choices.
   */
  async convertResponse({
    body,
    providerOptions,
  }: {
    body: unknown;
    /** The request's providerOptions, so the providerMetadata key matches `doGenerate`. Defaults to the provider name. */
    providerOptions?: SharedV4ProviderOptions;
  }): Promise<LanguageModelV4GenerateResult> {
    const response = await validateTypes({
      value: body,
      schema: OpenAICompatibleChatResponseSchema,
    });

    const result = await this.convertGenerateResponse({
      response,
      rawResponse: body,
      metadataKey: resolveProviderOptionsKey(
        this.providerOptionsName,
        providerOptions,
      ),
    });

    return { ...result, warnings: [] };
  }

  private async prepareGenerateRequest(options: LanguageModelV4CallOptions) {
    const { args, warnings, metadataKey } = await this.getArgs({ ...options });
    const body = this.transformRequestBody(args, warnings);
    return { body, warnings, metadataKey };
  }

  private async convertGenerateResponse({
    response,
    rawResponse,
    metadataKey,
  }: {
    response: OpenAICompatibleChatResponse;
    rawResponse: unknown;
    metadataKey: string;
  }): Promise<{
    content: Array<LanguageModelV4Content>;
    finishReason: LanguageModelV4FinishReason;
    usage: LanguageModelV4Usage;
    providerMetadata: SharedV4ProviderMetadata;
    response: LanguageModelV4ResponseMetadata;
  }> {
    const choice = response.choices[0];
    if (choice == null) {
      throw new InvalidResponseDataError({
        data: rawResponse,
        message: 'Response did not contain any choices.',
      });
    }

    const content: Array<LanguageModelV4Content> = [];

    // reasoning content:
    const reasoning =
      choice.message.reasoning_content ?? choice.message.reasoning;
    if (reasoning != null && reasoning.length > 0) {
      const signature = choice.message.reasoning_signature;
      content.push({
        type: 'reasoning',
        text: reasoning,
        ...(signature == null
          ? {}
          : {
              providerOptions: {
                [this.providerOptionsName]: { reasoningSignature: signature },
              },
            }),
      });
    }

    content.push(...convertOpenAICompatibleContent(choice.message.content));

    // When the model refuses to answer, the API returns the refusal in
    // `refusal` and sets `content` to null, so surface it as text instead of
    // dropping it. Content and refusal are both returned when the model
    // refuses after answering, so keep both:
    const refusal = choice.message.refusal;
    const hasRefusal = refusal != null && refusal.length > 0;
    if (hasRefusal) {
      content.push({ type: 'text', text: refusal });
    }

    // tool calls:
    if (choice.message.tool_calls != null) {
      for (const toolCall of choice.message.tool_calls) {
        const thoughtSignature =
          toolCall.extra_content?.google?.thought_signature;
        content.push({
          type: 'tool-call',
          toolCallId: toolCall.id || generateId(),
          toolName: toolCall.function.name,
          input: toolCall.function.arguments,
          ...(thoughtSignature
            ? {
                providerMetadata: {
                  [metadataKey]: { thoughtSignature },
                },
              }
            : {}),
        });
      }
    }

    // provider metadata:
    const providerMetadata: SharedV4ProviderMetadata = {
      [metadataKey]: {},
      ...(await this.config.metadataExtractor?.extractMetadata?.({
        parsedBody: rawResponse,
      })),
    };
    const completionTokenDetails = response.usage?.completion_tokens_details;
    if (completionTokenDetails?.accepted_prediction_tokens != null) {
      providerMetadata[metadataKey].acceptedPredictionTokens =
        completionTokenDetails?.accepted_prediction_tokens;
    }
    if (completionTokenDetails?.rejected_prediction_tokens != null) {
      providerMetadata[metadataKey].rejectedPredictionTokens =
        completionTokenDetails?.rejected_prediction_tokens;
    }

    return {
      content,
      finishReason: {
        unified: mapOpenAICompatibleFinishReason(choice.finish_reason, {
          hasRefusal,
        }),
        raw: choice.finish_reason ?? undefined,
      },
      usage: this.convertUsage(response.usage),
      providerMetadata,
      response: getResponseMetadata(response),
    };
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const {
      body: transformedBody,
      warnings,
      metadataKey,
    } = await this.prepareGenerateRequest(options);
    const body = JSON.stringify(transformedBody);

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
      body: transformedBody,
      failedResponseHandler: this.failedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        OpenAICompatibleChatResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const result = await this.convertGenerateResponse({
      response: responseBody,
      rawResponse,
      metadataKey,
    });

    return {
      ...result,
      request: { body },
      response: {
        ...result.response,
        headers: responseHeaders,
        body: rawResponse,
      },
      warnings,
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const { args, warnings, metadataKey } = await this.getArgs({
      ...options,
    });

    const body = this.transformRequestBody(
      {
        ...args,
        stream: true,

        // only include stream_options when in strict compatibility mode:
        stream_options: this.config.includeUsage
          ? { include_usage: true }
          : undefined,
      },
      warnings,
    );

    const metadataExtractor =
      this.config.metadataExtractor?.createStreamExtractor();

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
        this.chunkSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const providerOptionsName = metadataKey;
    let toolCallTracker: StreamingToolCallTracker<OpenAICompatibleStreamingToolCallDelta>;

    // Buffers tool-call deltas by `index` until `function.name` is known.
    // Some OpenAI-compatible providers send the first delta without
    // `function.name`, which the shared tracker rejects on first chunk.
    const pendingToolCalls = new Map<number, PendingToolCall>();
    const forwardedToolCallIndices = new Set<number>();

    const processToolCallDelta = (
      toolCallDelta: OpenAICompatibleStreamingToolCallDelta,
    ) => {
      const index = toolCallDelta.index;

      if (index == null || forwardedToolCallIndices.has(index)) {
        toolCallTracker.processDelta(toolCallDelta);
        return;
      }

      let pending = pendingToolCalls.get(index);
      if (pending == null) {
        pending = {
          id: toolCallDelta.id ?? null,
          bufferedArguments: '',
          extraContent: toolCallDelta.extra_content ?? null,
        };
        pendingToolCalls.set(index, pending);
      } else {
        if (pending.id == null && toolCallDelta.id != null) {
          pending.id = toolCallDelta.id;
        }
        if (
          pending.extraContent == null &&
          toolCallDelta.extra_content != null
        ) {
          pending.extraContent = toolCallDelta.extra_content;
        }
      }

      const argumentsDelta = toolCallDelta.function?.arguments;
      if (argumentsDelta != null) {
        pending.bufferedArguments += argumentsDelta;
      }

      const name = toolCallDelta.function?.name;
      if (name != null) {
        const forwardDelta: OpenAICompatibleStreamingToolCallDelta = {
          index,
          id: pending.id,
          function: {
            name,
            arguments: pending.bufferedArguments,
          },
          extra_content: pending.extraContent ?? undefined,
        };
        toolCallTracker.processDelta(forwardDelta);
        pendingToolCalls.delete(index);
        forwardedToolCallIndices.add(index);
      }
    };

    let finishReason: LanguageModelV4FinishReason | undefined;
    let rawFinishReason: string | undefined = undefined;
    let usage:
      | ZodInfer<ReturnType<typeof openaiCompatibleTokenUsageSchema>>
      | undefined = undefined;
    let metadataExtracted = false;
    let isActiveReasoning = false;
    let isActiveText = false;
    let hasRefusal = false;
    // The signature can arrive on any reasoning delta, so it is held until the
    // reasoning block closes and handed over with its `reasoning-end`.
    let reasoningSignature: string | undefined;
    const endReasoning = (
      controller: TransformStreamDefaultController<LanguageModelV4StreamPart>,
    ) => {
      controller.enqueue({
        type: 'reasoning-end',
        id: 'reasoning-0',
        ...(reasoningSignature === undefined
          ? {}
          : {
              providerMetadata: {
                [this.providerOptionsName]: { reasoningSignature },
              },
            }),
      });
      isActiveReasoning = false;
      reasoningSignature = undefined;
    };
    const convertUsage = (
      usage: ZodInfer<ReturnType<typeof openaiCompatibleTokenUsageSchema>>,
    ) => this.convertUsage(usage);

    return {
      stream: response.pipeThrough(
        new TransformStream<
          ParseResult<ZodInfer<typeof this.chunkSchema>>,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            toolCallTracker =
              new StreamingToolCallTracker<OpenAICompatibleStreamingToolCallDelta>(
                controller,
                {
                  generateId,
                  extractMetadata: delta => {
                    const thoughtSignature =
                      delta.extra_content?.google?.thought_signature;

                    return thoughtSignature
                      ? { [providerOptionsName]: { thoughtSignature } }
                      : undefined;
                  },
                  buildToolCallProviderMetadata: metadata => metadata,
                },
              );
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            // Emit raw chunk if requested (before anything else)
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // handle failed chunk parsing / validation:
            if (!chunk.success) {
              finishReason = { unified: 'error', raw: undefined };
              rawFinishReason = undefined;
              controller.enqueue({ type: 'error', error: chunk.error });
              return;
            }

            metadataExtractor?.processChunk(chunk.rawValue);

            // handle error chunks:
            if ('error' in chunk.value) {
              finishReason = { unified: 'error', raw: undefined };
              rawFinishReason = undefined;
              controller.enqueue({
                type: 'error',
                error: chunk.value.error,
              });
              return;
            }

            // TODO we lost type safety on Chunk, most likely due to the error schema. MUST FIX
            // remove this workaround when the issue is fixed
            const value = chunk.value as ZodInfer<
              ReturnType<typeof chunkBaseSchema>
            >;

            // Extract and emit response metadata once. Usually it comes in the
            // first chunk, but some providers prepend a placeholder chunk with
            // empty metadata.
            if (!metadataExtracted) {
              const metadata = getResponseMetadata(value);
              if (Object.values(metadata).some(Boolean)) {
                metadataExtracted = true;
                controller.enqueue({
                  type: 'response-metadata',
                  ...metadata,
                });
              }
            }

            if (value.usage != null) {
              usage = value.usage;
            }

            const choice = value.choices[0];

            // store the raw finish reason and map it in `flush`, after all
            // chunks have been read: many OpenAI-compatible servers send the
            // last delta (which can contain a refusal) in the same chunk as
            // the finish reason, and a refusal turns `stop` into
            // `content-filter`:
            if (choice?.finish_reason != null) {
              rawFinishReason = choice.finish_reason;
            }

            if (choice?.delta == null) {
              return;
            }

            const delta = choice.delta;

            const enqueueReasoningDelta = (reasoningDelta: string) => {
              if (isActiveText) {
                controller.enqueue({ type: 'text-end', id: 'txt-0' });
                isActiveText = false;
              }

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
                delta: reasoningDelta,
              });
            };

            const enqueueTextDelta = (textDelta: string) => {
              if (isActiveReasoning) {
                endReasoning(controller);
              }

              if (!isActiveText) {
                controller.enqueue({ type: 'text-start', id: 'txt-0' });
                isActiveText = true;
              }

              controller.enqueue({
                type: 'text-delta',
                id: 'txt-0',
                delta: textDelta,
              });
            };

            if (delta.reasoning_signature != null) {
              reasoningSignature = delta.reasoning_signature;
            }

            // enqueue reasoning before text deltas:
            const reasoningContent = delta.reasoning_content ?? delta.reasoning;
            if (reasoningContent) {
              enqueueReasoningDelta(reasoningContent);
            }

            for (const contentPart of convertOpenAICompatibleContent(
              delta.content,
            )) {
              if (contentPart.type === 'reasoning') {
                enqueueReasoningDelta(contentPart.text);
              } else {
                enqueueTextDelta(contentPart.text);
              }
            }

            // When the model refuses to answer, the API streams the refusal in
            // `refusal` instead of `content`. Content and refusal deltas can
            // both occur, so append each to the same text part instead of
            // dropping one:
            const refusal = delta.refusal;
            if (refusal != null && refusal.length > 0) {
              hasRefusal = true;
              enqueueTextDelta(refusal);
            }

            if (delta.tool_calls != null && delta.tool_calls.length > 0) {
              // end active reasoning block before tool calls start
              if (isActiveReasoning) {
                endReasoning(controller);
              }

              for (const toolCallDelta of delta.tool_calls) {
                processToolCallDelta(toolCallDelta);
              }
            }
          },

          flush(controller) {
            if (isActiveReasoning) {
              endReasoning(controller);
            }

            if (isActiveText) {
              controller.enqueue({ type: 'text-end', id: 'txt-0' });
            }

            // Forward any tool-call deltas that never received a
            // `function.name`. The tracker will throw on the missing name,
            // preserving the original invalid-response semantics.
            for (const [index, pending] of pendingToolCalls) {
              toolCallTracker.processDelta({
                index,
                id: pending.id,
                function: { arguments: pending.bufferedArguments },
              });
            }
            pendingToolCalls.clear();

            toolCallTracker.flush();

            // map the stored finish reason now that all deltas (including
            // refusals that arrived in the same chunk as the finish reason)
            // have been read:
            if (rawFinishReason != null) {
              finishReason = {
                unified: mapOpenAICompatibleFinishReason(rawFinishReason, {
                  hasRefusal,
                }),
                raw: rawFinishReason,
              };
            }

            if (finishReason == null) {
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({
                type: 'error',
                error: new InvalidResponseDataError({
                  data: undefined,
                  message: 'Response stream ended without a finish reason.',
                }),
              });
            }

            const providerMetadata: SharedV4ProviderMetadata = {
              [providerOptionsName]: {},
              ...metadataExtractor?.buildMetadata(),
            };
            if (
              usage?.completion_tokens_details?.accepted_prediction_tokens !=
              null
            ) {
              providerMetadata[providerOptionsName].acceptedPredictionTokens =
                usage?.completion_tokens_details?.accepted_prediction_tokens;
            }
            if (
              usage?.completion_tokens_details?.rejected_prediction_tokens !=
              null
            ) {
              providerMetadata[providerOptionsName].rejectedPredictionTokens =
                usage?.completion_tokens_details?.rejected_prediction_tokens;
            }

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage: convertUsage(usage),
              providerMetadata,
            });
          },
        }),
      ),
      request: { body },
      response: { headers: responseHeaders },
    };
  }
}

// Loose, nested objects included: the parsed value is returned as `usage.raw`.
const openaiCompatibleTokenUsageSchema = () =>
  z
    .looseObject({
      prompt_tokens: z.number().nullish(),
      completion_tokens: z.number().nullish(),
      total_tokens: z.number().nullish(),
      prompt_tokens_details: z
        .looseObject({
          cached_tokens: z.number().nullish(),
          cache_write_tokens: z.number().nullish(),
        })
        .nullish(),
      completion_tokens_details: z
        .looseObject({
          reasoning_tokens: z.number().nullish(),
          accepted_prediction_tokens: z.number().nullish(),
          rejected_prediction_tokens: z.number().nullish(),
        })
        .nullish(),
    })
    .nullish();

const openAICompatibleContentSchema = () =>
  z
    .union([
      z.string(),
      z.array(
        z.looseObject({
          type: z.string(),
        }),
      ),
    ])
    .nullish();

function convertOpenAICompatibleContent(
  content: ZodInfer<ReturnType<typeof openAICompatibleContentSchema>>,
): Array<Extract<LanguageModelV4Content, { type: 'text' | 'reasoning' }>> {
  if (content == null) {
    return [];
  }

  if (typeof content === 'string') {
    return content.length > 0 ? [{ type: 'text', text: content }] : [];
  }

  const result: Array<
    Extract<LanguageModelV4Content, { type: 'text' | 'reasoning' }>
  > = [];

  for (const part of content) {
    if (part.type === 'text' && typeof part.text === 'string') {
      if (part.text.length > 0) {
        result.push({ type: 'text', text: part.text });
      }
    } else if (part.type === 'thinking' && Array.isArray(part.thinking)) {
      const reasoningText = part.thinking
        .filter(
          chunk =>
            chunk != null &&
            typeof chunk === 'object' &&
            'type' in chunk &&
            chunk.type === 'text' &&
            'text' in chunk &&
            typeof chunk.text === 'string',
        )
        .map(chunk => chunk.text)
        .join('');

      if (reasoningText.length > 0) {
        result.push({ type: 'reasoning', text: reasoningText });
      }
    }
  }

  return result;
}

// limited version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const OpenAICompatibleChatResponseSchema = lazySchema(() =>
  zodSchema(
    z.looseObject({
      id: z.string().nullish(),
      created: z.number().nullish(),
      model: z.string().nullish(),
      choices: z.array(
        z.object({
          message: z.object({
            role: z.literal('assistant').nullish(),
            content: openAICompatibleContentSchema(),
            // set instead of `content` when the model refuses to answer. Some
            // OpenAI-compatible servers send non-string values (e.g. `false`),
            // which are ignored instead of failing the whole response:
            refusal: z
              .unknown()
              .nullish()
              .transform(value =>
                typeof value === 'string' ? value : undefined,
              ),
            reasoning_content: z.string().nullish(),
            reasoning: z.string().nullish(),
            // See the streaming delta schema below for why the signature is read.
            reasoning_signature: z.string().nullish(),
            tool_calls: z
              .array(
                z.object({
                  id: z.string().nullish(),
                  function: z.object({
                    name: z.string(),
                    arguments: z.string(),
                  }),
                  // Support for Google Gemini thought signatures via OpenAI compatibility
                  extra_content: z
                    .object({
                      google: z
                        .object({
                          thought_signature: z.string().nullish(),
                        })
                        .nullish(),
                    })
                    .nullish(),
                }),
              )
              .nullish(),
          }),
          finish_reason: z.string().nullish(),
        }),
      ),
      usage: openaiCompatibleTokenUsageSchema(),
    }),
  ),
);

type OpenAICompatibleChatResponse = InferSchema<
  typeof OpenAICompatibleChatResponseSchema
>;

const chunkBaseSchema = () =>
  z.looseObject({
    id: z.string().nullish(),
    created: z.number().nullish(),
    model: z.string().nullish(),
    choices: z.array(
      z.object({
        delta: z
          .object({
            role: z.enum(['assistant', '']).nullish(),
            content: openAICompatibleContentSchema(),
            // set instead of `content` when the model refuses to answer. Some
            // OpenAI-compatible servers send non-string values (e.g. `false`),
            // which are ignored instead of failing the whole response:
            refusal: z
              .unknown()
              .nullish()
              .transform(value =>
                typeof value === 'string' ? value : undefined,
              ),
            // Most openai-compatible models set `reasoning_content`, but some
            // providers serving `gpt-oss` set `reasoning`. See #7866
            reasoning_content: z.string().nullish(),
            reasoning: z.string().nullish(),
            // A gateway fronting a signed-thinking backend sends the signature
            // alongside the reasoning text. Without it the replayed block is
            // unsigned, which the backend discards or rejects.
            reasoning_signature: z.string().nullish(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number().nullish(), //google does not send index
                  id: z.string().nullish(),
                  function: z.object({
                    name: z.string().nullish(),
                    arguments: z.string().nullish(),
                  }),
                  // Support for Google Gemini thought signatures via OpenAI compatibility
                  extra_content: z
                    .object({
                      google: z
                        .object({
                          thought_signature: z.string().nullish(),
                        })
                        .nullish(),
                    })
                    .nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
        finish_reason: z.string().nullish(),
      }),
    ),
    usage: openaiCompatibleTokenUsageSchema(),
  });

// limited version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const createOpenAICompatibleChatChunkSchema = <ERROR_SCHEMA extends $ZodType>(
  errorSchema: ERROR_SCHEMA,
) => z.union([chunkBaseSchema(), errorSchema]);
