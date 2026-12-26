import {
  APICallError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4Citation,
  type LanguageModelV4Content,
  type LanguageModelV4FinishReason,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4StreamPart,
  type LanguageModelV4StreamResult,
  type LanguageModelV4Usage,
  type SharedV4ProviderMetadata,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  resolve,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  createProviderStreamError,
  generateId as defaultGenerateId,
  jsonSchema,
  mapReasoningToProviderEffort,
  parseProviderOptions,
  postJsonToApi,
  SerializationError,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type ParseResult,
} from '@ai-sdk/provider-utils';
import { z } from '../zod';
import {
  asOpenResponsesExtensionRecord,
  createOpenResponsesExtensionRegistry,
  getOpenResponsesExtensionToolType,
  isOpenResponsesExtensionEvent,
  isOpenResponsesExtensionItem,
  isOpenResponsesJSONObject,
  type OpenResponsesExtensionContentPart,
  type OpenResponsesExtensionItem,
  type OpenResponsesExtensionRecord,
  type OpenResponsesExtensionRegistration,
  type OpenResponsesExtensionRegistry,
} from '../open-responses-extension';
import { convertToOpenResponsesInput } from './convert-to-open-responses-input';
import {
  openResponsesErrorSchema,
  type Annotation,
  type LogProb,
  type OpenResponsesRequestBody,
  type OpenResponsesResponseBody,
  type OpenResponsesChunk,
  type ReasoningBody,
  type ResponseError,
  type StreamOptionsParam,
  type ToolChoiceParam,
} from './open-responses-api';
import { mapOpenResponsesFinishReason } from './map-open-responses-finish-reason';
import type { OpenResponsesConfig } from './open-responses-config';
import { openResponsesLanguageModelOptions } from './open-responses-language-model-options';

const defaultFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: openResponsesErrorSchema,
  errorToMessage: error => error.error.message,
});

export class OpenResponsesLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: string;

  private readonly config: OpenResponsesConfig;
  private readonly extensionRegistry: OpenResponsesExtensionRegistry;

  static [WORKFLOW_SERIALIZE](model: OpenResponsesLanguageModel) {
    if (model.extensionRegistry.byExtensionId.size > 0) {
      throw new SerializationError({
        message:
          'Open Responses models with registered extensions cannot be serialized across workflow boundaries. Recreate the provider with its extension codecs inside the workflow step.',
      });
    }

    if (model.config.transformRequestBody != null) {
      throw new SerializationError({
        message:
          'Open Responses models with a transformRequestBody hook cannot be serialized across workflow boundaries. Recreate the provider inside the workflow step.',
      });
    }

    if (typeof model.config.supportedUrls === 'function') {
      throw new SerializationError({
        message:
          'Open Responses models with a supportedUrls callback cannot be serialized across workflow boundaries. Pass a static Record<string, RegExp[]> or recreate the provider inside the workflow step.',
      });
    }

    const serialized = serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });

    const serializedSupportedUrls =
      model.config.supportedUrls != null
        ? Object.fromEntries(
            Object.entries(model.config.supportedUrls).map(
              ([mediaType, patterns]) => [
                mediaType,
                patterns.map(pattern => ({
                  source: pattern.source,
                  flags: pattern.flags,
                })),
              ],
            ),
          )
        : undefined;

    return {
      ...serialized,
      ...(serializedSupportedUrls != null && {
        supportedUrls: serializedSupportedUrls,
      }),
    };
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: OpenResponsesConfig;
    supportedUrls?: Record<string, Array<{ source: string; flags: string }>>;
  }) {
    const supportedUrls =
      options.supportedUrls != null
        ? Object.fromEntries(
            Object.entries(options.supportedUrls).map(
              ([mediaType, patterns]) => [
                mediaType,
                patterns.map(
                  pattern => new RegExp(pattern.source, pattern.flags),
                ),
              ],
            ),
          )
        : options.config.supportedUrls;

    return new OpenResponsesLanguageModel(options.modelId, {
      ...options.config,
      generateId: options.config.generateId ?? defaultGenerateId,
      ...(supportedUrls != null && { supportedUrls }),
    });
  }

  constructor(modelId: string, config: OpenResponsesConfig) {
    this.modelId = modelId;
    this.config = config;
    this.extensionRegistry =
      config.extensionRegistry ?? createOpenResponsesExtensionRegistry();
  }

  get supportedUrls(): Record<string, RegExp[]> {
    const configured =
      typeof this.config.supportedUrls === 'function'
        ? this.config.supportedUrls()
        : this.config.supportedUrls;
    return (
      configured ?? {
        'image/*': [/^https?:\/\/.*$/],
      }
    );
  }

  get provider(): string {
    return this.config.provider;
  }

  private async getArgs({
    maxOutputTokens,
    temperature,
    stopSequences,
    topP,
    topK,
    presencePenalty,
    frequencyPenalty,
    seed,
    reasoning,
    prompt,
    providerOptions,
    tools,
    toolChoice,
    responseFormat,
  }: LanguageModelV4CallOptions): Promise<{
    body: Omit<OpenResponsesRequestBody, 'stream' | 'stream_options'>;
    streamOptions: StreamOptionsParam | undefined;
    logprobsRequested: boolean;
    extensionToolNamesById: Map<string, string>;
    warnings: SharedV4Warning[];
  }> {
    const warnings: SharedV4Warning[] = [];

    if (stopSequences != null) {
      warnings.push({ type: 'unsupported', feature: 'stopSequences' });
    }

    if (topK != null) {
      warnings.push({ type: 'unsupported', feature: 'topK' });
    }

    if (seed != null) {
      warnings.push({ type: 'unsupported', feature: 'seed' });
    }

    const openResponsesOptions = await parseProviderOptions({
      provider: this.config.providerOptionsName,
      providerOptions,
      schema: openResponsesLanguageModelOptions,
    });

    const providerToolsByName = new Map(
      (tools ?? [])
        .filter(tool => tool.type === 'provider')
        .map(tool => [tool.name, tool]),
    );

    const {
      input,
      instructions,
      warnings: inputWarnings,
    } = await convertToOpenResponsesInput({
      prompt,
      providerOptionsName: this.config.providerOptionsName,
      extensionRegistry: this.extensionRegistry,
      providerToolsByName,
      strictResponseInput: this.config.strictResponseInput,
      customToolId: this.config.customToolId,
      systemMessageMode: openResponsesOptions?.systemMessageMode ?? undefined,
      store: openResponsesOptions?.store ?? undefined,
    });

    warnings.push(...inputWarnings);

    const extensionToolNamesById = new Map<string, string>();
    const convertedTools: NonNullable<OpenResponsesRequestBody['tools']> = [];
    const encodedProviderToolsByName = new Map<
      string,
      {
        toolType: OpenResponsesExtensionRecord<string>['type'];
        encodeToolChoice: OpenResponsesExtensionRegistration['encodeToolChoice'];
        tool: Extract<
          NonNullable<LanguageModelV4CallOptions['tools']>[number],
          { type: 'provider' }
        >;
      }
    >();

    for (const tool of tools ?? []) {
      if (tool.type === 'provider') {
        if (
          this.config.customToolId != null &&
          tool.id === this.config.customToolId
        ) {
          const format =
            tool.args.format != null &&
            typeof tool.args.format === 'object' &&
            !Array.isArray(tool.args.format)
              ? tool.args.format
              : undefined;

          convertedTools.push({
            type: 'custom',
            name: tool.name,
            description:
              typeof tool.args.description === 'string'
                ? tool.args.description
                : undefined,
            format:
              format != null &&
              'type' in format &&
              format.type === 'grammar' &&
              'syntax' in format &&
              (format.syntax === 'regex' || format.syntax === 'lark') &&
              'definition' in format &&
              typeof format.definition === 'string'
                ? {
                    type: 'grammar',
                    syntax: format.syntax,
                    definition: format.definition,
                  }
                : format != null && 'type' in format && format.type === 'text'
                  ? { type: 'text' }
                  : undefined,
          });
          continue;
        }
        const extension = this.extensionRegistry.byProviderToolId.get(tool.id);
        let encoded: OpenResponsesExtensionRecord<string> | undefined;

        if (extension != null) {
          const toolType = getOpenResponsesExtensionToolType(extension)!;
          try {
            const fields = await extension.encodeTool({
              name: tool.name,
              args: tool.args,
            });

            if (isOpenResponsesJSONObject(fields)) {
              encoded = {
                ...fields,
                type: toolType,
              };
            }
          } catch {
            // Encoding failures are reported as unsupported below.
          }
        }

        if (encoded == null) {
          warnings.push({
            type: 'unsupported',
            feature: `provider-defined tool ${tool.id}`,
          });
        } else if (extension != null) {
          convertedTools.push(asOpenResponsesExtensionRecord(encoded));
          extensionToolNamesById.set(extension.id, tool.name);
          encodedProviderToolsByName.set(tool.name, {
            toolType: getOpenResponsesExtensionToolType(extension)!,
            encodeToolChoice: extension.encodeToolChoice,
            tool,
          });
        }
      } else {
        const strict = tool.strict ?? openResponsesOptions?.strictJsonSchema;
        convertedTools.push({
          type: 'function',
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
          ...(strict != null ? { strict } : {}),
        });
      }
    }

    // Convert tool choice to the Open Responses format
    let convertedToolChoice: ToolChoiceParam | undefined;
    if (toolChoice?.type === 'tool') {
      const registeredTool = encodedProviderToolsByName.get(
        toolChoice.toolName,
      );

      if (registeredTool == null) {
        if (
          this.config.customToolId != null &&
          providerToolsByName.get(toolChoice.toolName)?.id ===
            this.config.customToolId
        ) {
          convertedToolChoice = {
            type: 'custom',
            name: toolChoice.toolName,
          };
        } else if (!providerToolsByName.has(toolChoice.toolName)) {
          convertedToolChoice = {
            type: 'function',
            name: toolChoice.toolName,
          };
        }
      } else {
        const { encodeToolChoice, tool, toolType } = registeredTool;
        let fields: unknown = {};

        try {
          fields = await encodeToolChoice?.({
            name: tool.name,
            args: tool.args,
          });
        } catch {
          fields = undefined;
        }

        if (encodeToolChoice != null && !isOpenResponsesJSONObject(fields)) {
          warnings.push({
            type: 'unsupported',
            feature: `tool choice for provider-defined tool ${tool.id}`,
          });
        } else {
          convertedToolChoice = asOpenResponsesExtensionRecord({
            ...(isOpenResponsesJSONObject(fields) ? fields : {}),
            type: toolType,
          });
        }
      }
    } else {
      convertedToolChoice = toolChoice?.type;
    }

    const textFormat =
      responseFormat?.type === 'json' && this.config.structuredOutputs !== false
        ? responseFormat.schema != null
          ? {
              type: 'json_schema' as const,
              name: responseFormat.name ?? 'response',
              description: responseFormat.description,
              schema: responseFormat.schema,
              strict: openResponsesOptions?.strictJsonSchema ?? true,
            }
          : { type: 'json_object' as const }
        : undefined;

    if (
      responseFormat?.type === 'json' &&
      this.config.structuredOutputs === false
    ) {
      warnings.push({ type: 'unsupported', feature: 'responseFormat' });
    }

    const textParam =
      textFormat != null || openResponsesOptions?.textVerbosity != null
        ? {
            ...(textFormat != null && { format: textFormat }),
            ...(openResponsesOptions?.textVerbosity != null && {
              verbosity: openResponsesOptions.textVerbosity,
            }),
          }
        : undefined;

    const resolvedReasoningEffort = mapReasoningToProviderEffort({
      reasoning,
      providerOptionsEffort: openResponsesOptions?.reasoningEffort,
      // The Open Responses efforts, plus 'max', which is passed through so
      // that compatible servers can interpret it.
      effortMap: {
        none: 'none',
        low: 'low',
        medium: 'medium',
        high: 'high',
        xhigh: 'xhigh',
        max: 'max',
      },
      warnings,
    });

    const streamOptions: StreamOptionsParam | undefined =
      openResponsesOptions?.streamOptions?.includeObfuscation != null
        ? {
            include_obfuscation:
              openResponsesOptions.streamOptions.includeObfuscation,
          }
        : undefined;

    const include: Array<
      'reasoning.encrypted_content' | 'message.output_text.logprobs'
    > = [...(openResponsesOptions?.include ?? [])];

    if (
      openResponsesOptions?.topLogprobs != null &&
      !include.includes('message.output_text.logprobs')
    ) {
      include.push('message.output_text.logprobs');
    }

    const logprobsRequested =
      openResponsesOptions?.topLogprobs != null ||
      include.includes('message.output_text.logprobs');

    return {
      body: {
        model: this.modelId,
        input,
        instructions,
        previous_response_id:
          openResponsesOptions?.previousResponseId ?? undefined,
        include: include.length > 0 ? include : undefined,
        store: openResponsesOptions?.store ?? undefined,
        metadata: openResponsesOptions?.metadata ?? undefined,
        parallel_tool_calls:
          openResponsesOptions?.parallelToolCalls ?? undefined,
        max_tool_calls: openResponsesOptions?.maxToolCalls ?? undefined,
        safety_identifier: openResponsesOptions?.safetyIdentifier ?? undefined,
        prompt_cache_key: openResponsesOptions?.promptCacheKey ?? undefined,
        truncation: openResponsesOptions?.truncation ?? undefined,
        service_tier: openResponsesOptions?.serviceTier ?? undefined,
        top_logprobs: openResponsesOptions?.topLogprobs ?? undefined,
        max_output_tokens: maxOutputTokens,
        temperature,
        top_p: topP,
        presence_penalty: presencePenalty,
        frequency_penalty: frequencyPenalty,
        reasoning:
          resolvedReasoningEffort != null ||
          openResponsesOptions?.reasoningSummary != null
            ? {
                ...(resolvedReasoningEffort != null && {
                  effort: resolvedReasoningEffort,
                }),
                ...(openResponsesOptions?.reasoningSummary != null && {
                  summary: openResponsesOptions.reasoningSummary,
                }),
              }
            : undefined,
        tools: convertedTools.length ? convertedTools : undefined,
        tool_choice: convertedToolChoice,
        ...(textParam != null && { text: textParam }),
      },
      streamOptions,
      logprobsRequested,
      extensionToolNamesById,
      warnings,
    };
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const {
      body: rawBody,
      logprobsRequested,
      extensionToolNamesById,
      warnings,
    } = await this.getArgs(options);
    const body =
      this.config.transformRequestBody?.(rawBody, {
        providerOptions: options.providerOptions,
        warnings,
      }) ?? rawBody;

    const {
      responseHeaders,
      value: response,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: this.config.url,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler:
        this.config.failedResponseHandler ?? defaultFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        // do not validate the response body, only apply types to the response body
        jsonSchema<OpenResponsesResponseBody>(() => {
          throw new Error('json schema not implemented');
        }),
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    if (response.error) {
      const errorMetadata = this.config.getResponseErrorMetadata?.(
        response.error,
      );
      throw new APICallError({
        message: response.error.message,
        url: this.config.url,
        requestBodyValues: body,
        statusCode: errorMetadata?.statusCode ?? 400,
        isRetryable: errorMetadata?.isRetryable,
        responseHeaders,
        responseBody: rawResponse as string,
        data: response.error,
      });
    }

    if (response.output == null) {
      const detail = response.incomplete_details?.reason ?? response.status;
      throw new APICallError({
        message: detail
          ? `Responses API returned no output (${detail})`
          : 'Responses API returned no output',
        url: this.config.url,
        requestBodyValues: body,
        statusCode: 500,
        responseHeaders,
        responseBody: rawResponse as string,
        isRetryable: false,
      });
    }

    const content: Array<LanguageModelV4Content> = [];
    const logprobs: Array<Array<LogProb>> = [];
    let hasToolCalls = false;
    let hasRefusal = false;

    for (const part of response.output) {
      switch (part.type) {
        // TODO AI SDK 7 adjust reasoning in the specification to better support the reasoning structure from open responses.
        case 'reasoning': {
          if ((part.content?.length ?? 0) > 0) {
            for (const contentPart of part.content!) {
              content.push({
                type: 'reasoning',
                text: contentPart.text,
                providerMetadata: createReasoningProviderMetadata({
                  part,
                  providerOptionsName: this.config.providerOptionsName,
                  reasoningContent: [contentPart],
                }),
              });
            }
          } else {
            content.push({
              type: 'reasoning',
              text: part.summary.map(summaryPart => summaryPart.text).join(''),
              providerMetadata: createReasoningProviderMetadata({
                part,
                providerOptionsName: this.config.providerOptionsName,
              }),
            });
          }
          break;
        }

        case 'message': {
          for (const contentPart of part.content) {
            if (contentPart.type === 'refusal') {
              hasRefusal = true;
              content.push({
                type: 'text',
                text: contentPart.refusal,
                providerMetadata: {
                  [this.config.providerOptionsName]: {
                    itemId: part.id,
                    ...(part.phase != null && { phase: part.phase }),
                  },
                },
              });
              continue;
            }

            if (!('text' in contentPart)) {
              continue;
            }

            const annotations = getOutputTextAnnotations(contentPart);

            if (
              logprobsRequested &&
              'logprobs' in contentPart &&
              Array.isArray(contentPart.logprobs) &&
              contentPart.logprobs.length > 0
            ) {
              logprobs.push(contentPart.logprobs);
            }

            const generateId = this.config.generateId ?? defaultGenerateId;

            content.push({
              type: 'text',
              text: contentPart.text,
              ...(annotations.length > 0 && {
                citations: mapOpenResponsesCitations(annotations),
              }),
              providerMetadata: {
                [this.config.providerOptionsName]: {
                  itemId: part.id,
                  ...(part.phase != null && { phase: part.phase }),
                  ...(annotations.length > 0 && { annotations }),
                },
              },
            });

            for (const annotation of annotations) {
              content.push({
                type: 'source',
                sourceType: 'url',
                id: generateId(),
                url: annotation.url,
                title: annotation.title,
              });
            }
          }

          break;
        }

        case 'function_call': {
          hasToolCalls = true;
          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: part.name,
            input: part.arguments,
            providerMetadata: {
              [this.config.providerOptionsName]: { itemId: part.id },
            },
          });
          break;
        }

        case 'custom_tool_call': {
          hasToolCalls = true;
          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: part.name,
            input: JSON.stringify(part.input),
            providerMetadata: {
              [this.config.providerOptionsName]: { itemId: part.id },
            },
          });
          break;
        }

        default: {
          if (!isOpenResponsesExtensionItem(part)) {
            break;
          }

          const decoded = await decodeExtensionItem({
            extensionRegistry: this.extensionRegistry,
            item: part,
            mode: 'generate',
            providerOptionsName: this.config.providerOptionsName,
            extensionToolNamesById,
            generateId: this.config.generateId ?? defaultGenerateId,
          });

          if (decoded != null) {
            content.push(...decoded);
            hasToolCalls ||= decoded.some(
              part => part.type === 'tool-call' && !part.providerExecuted,
            );
          }
          break;
        }
      }
    }

    const usage = response.usage;
    const inputTokens = usage?.input_tokens;
    const cachedInputTokens = usage?.input_tokens_details?.cached_tokens;
    const cacheWriteTokens = usage?.input_tokens_details?.cache_write_tokens;
    const outputTokens = usage?.output_tokens;
    const reasoningTokens = usage?.output_tokens_details?.reasoning_tokens;

    return {
      content,
      finishReason: {
        unified: mapOpenResponsesFinishReason({
          finishReason: response.incomplete_details?.reason,
          hasToolCalls,
          hasRefusal,
        }),
        raw: response.incomplete_details?.reason ?? undefined,
      },
      usage: {
        inputTokens: {
          total: inputTokens,
          noCache:
            (inputTokens ?? 0) -
            (cachedInputTokens ?? 0) -
            (cacheWriteTokens ?? 0),
          cacheRead: cachedInputTokens,
          cacheWrite: cacheWriteTokens,
        },
        outputTokens: {
          total: outputTokens,
          text: (outputTokens ?? 0) - (reasoningTokens ?? 0),
          reasoning: reasoningTokens,
        },
        raw: response.usage,
      },
      request: { body },
      response: {
        id: response.id,
        timestamp: new Date(response.created_at * 1000),
        modelId: response.model,
        headers: responseHeaders,
        body: rawResponse,
      },
      providerMetadata: {
        [this.config.providerOptionsName]: {
          responseId: response.id,
          ...(response.service_tier != null && {
            serviceTier: response.service_tier,
          }),
          ...(logprobs.length > 0 && { logprobs }),
        },
      },
      warnings,
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const {
      body: rawBody,
      streamOptions,
      logprobsRequested,
      extensionToolNamesById,
      warnings,
    } = await this.getArgs(options);

    const streamBody: OpenResponsesRequestBody = {
      ...rawBody,
      stream: true,
      ...(streamOptions != null && { stream_options: streamOptions }),
    };

    const body =
      this.config.transformRequestBody?.(streamBody, {
        providerOptions: options.providerOptions,
        warnings,
      }) ?? streamBody;

    const { responseHeaders, value: response } = await postJsonToApi({
      url: this.config.url,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler:
        this.config.failedResponseHandler ?? defaultFailedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(z.any()),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const usage: LanguageModelV4Usage = {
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
    };

    const updateUsage = (
      responseUsage?: OpenResponsesResponseBody['usage'],
    ) => {
      if (!responseUsage) {
        return;
      }

      const inputTokens = responseUsage.input_tokens;
      const cachedInputTokens =
        responseUsage.input_tokens_details?.cached_tokens;
      const cacheWriteTokens =
        responseUsage.input_tokens_details?.cache_write_tokens;
      const outputTokens = responseUsage.output_tokens;
      const reasoningTokens =
        responseUsage.output_tokens_details?.reasoning_tokens;

      usage.inputTokens = {
        total: inputTokens,
        noCache:
          (inputTokens ?? 0) -
          (cachedInputTokens ?? 0) -
          (cacheWriteTokens ?? 0),
        cacheRead: cachedInputTokens,
        cacheWrite: cacheWriteTokens,
      };
      usage.outputTokens = {
        total: outputTokens,
        text: (outputTokens ?? 0) - (reasoningTokens ?? 0),
        reasoning: reasoningTokens,
      };
      usage.raw = responseUsage;
    };

    let activeReasoningId: string | undefined;
    let hasToolCalls = false;
    let hasRefusal = false;
    let responseId: string | undefined;
    let serviceTier: string | undefined;
    const logprobs: Array<Array<LogProb>> = [];
    const streamedAnnotationsByItemId = new Map<
      string,
      Array<{ contentIndex: number; annotation: Annotation }>
    >();
    const streamedTextLengthsByItemId = new Map<string, Map<number, number>>();
    const streamedLogprobsByItemId = new Map<string, Map<number, LogProb[]>>();
    const streamedTextDeltaItemIds = new Set<string>();
    // A clean end without the provider's completion signal is interrupted.
    let finishReason: LanguageModelV4FinishReason = {
      unified: 'interrupted',
      raw: undefined,
    };
    const toolCallsByItemId = new Map<
      string,
      { toolName?: string; toolCallId?: string; arguments?: string }
    >();
    const customToolCallsByItemId = new Map<
      string,
      { toolName?: string; toolCallId?: string; input?: string }
    >();
    const providerOptionsName = this.config.providerOptionsName;
    const generateId = this.config.generateId ?? defaultGenerateId;
    const extensionRegistry = this.extensionRegistry;
    const extensionStreamState = new Map<string, unknown>();
    const getResponseErrorMetadata = this.config.getResponseErrorMetadata;

    return {
      stream: response.pipeThrough(
        new TransformStream<
          ParseResult<OpenResponsesChunk>,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings });
          },

          async transform(parseResult, controller) {
            if (options.includeRawChunks) {
              controller.enqueue({
                type: 'raw',
                rawValue: parseResult.rawValue,
              });
            }

            if (!parseResult.success) {
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({ type: 'error', error: parseResult.error });
              return;
            }

            const chunk = parseResult.value;

            if (isOpenResponsesExtensionEvent(chunk)) {
              const extension = extensionRegistry.byEventType.get(chunk.type);
              if (extension?.decodeEvent != null) {
                try {
                  const decoded = await extension.decodeEvent({
                    event: chunk,
                    state: extensionStreamState,
                    toolName: extensionToolNamesById.get(extension.id),
                    generateId,
                  });
                  for (const part of decoded ?? []) {
                    controller.enqueue(part);
                    hasToolCalls ||=
                      (part.type === 'tool-call' && !part.providerExecuted) ||
                      (part.type === 'tool-input-start' &&
                        !part.providerExecuted);
                  }
                } catch (error) {
                  finishReason = { unified: 'error', raw: undefined };
                  controller.enqueue({ type: 'error', error });
                }
                return;
              }
            }

            if (chunk.type === 'response.created') {
              responseId = chunk.response.id;
              serviceTier = chunk.response.service_tier ?? serviceTier;
              controller.enqueue({
                type: 'response-metadata',
                id: chunk.response.id,
                timestamp: new Date(chunk.response.created_at * 1000),
                modelId: chunk.response.model,
              });
            } else if (
              chunk.type === 'response.output_item.added' &&
              chunk.item.type === 'function_call'
            ) {
              toolCallsByItemId.set(chunk.item.id, {
                toolName: chunk.item.name,
                toolCallId: chunk.item.call_id,
                arguments: chunk.item.arguments,
              });
              controller.enqueue({
                type: 'tool-input-start',
                id: chunk.item.call_id,
                toolName: chunk.item.name,
              });
            } else if (
              chunk.type === 'response.function_call_arguments.delta'
            ) {
              const functionCallChunk = chunk;
              const toolCall = toolCallsByItemId.get(functionCallChunk.item_id);

              if (toolCall == null) {
                toolCallsByItemId.set(functionCallChunk.item_id, {
                  arguments: functionCallChunk.delta,
                });
              } else {
                toolCall.arguments =
                  (toolCall.arguments ?? '') + functionCallChunk.delta;
              }

              controller.enqueue({
                type: 'tool-input-delta',
                id:
                  toolCall?.toolCallId ??
                  functionCallChunk.call_id ??
                  functionCallChunk.item_id,
                delta: functionCallChunk.delta,
              });
            } else if (chunk.type === 'response.function_call_arguments.done') {
              const functionCallChunk = chunk;
              const toolCall = toolCallsByItemId.get(functionCallChunk.item_id);

              if (toolCall == null) {
                toolCallsByItemId.set(functionCallChunk.item_id, {
                  arguments: functionCallChunk.arguments,
                });
                return;
              }

              toolCall.arguments = functionCallChunk.arguments;
            } else if (
              chunk.type === 'response.output_item.done' &&
              chunk.item.type === 'function_call'
            ) {
              const toolCall = toolCallsByItemId.get(chunk.item.id);
              const toolName = toolCall?.toolName ?? chunk.item.name;
              const toolCallId = toolCall?.toolCallId ?? chunk.item.call_id;
              const input =
                chunk.item.arguments !== ''
                  ? chunk.item.arguments
                  : (toolCall?.arguments ?? '');

              controller.enqueue({
                type: 'tool-input-end',
                id: toolCallId,
              });
              controller.enqueue({
                type: 'tool-call',
                toolCallId,
                toolName,
                input,
                providerMetadata: {
                  [providerOptionsName]: {
                    itemId: chunk.item.id,
                  },
                },
              });
              hasToolCalls = true;

              toolCallsByItemId.delete(chunk.item.id);
            } else if (
              chunk.type === 'response.output_item.added' &&
              chunk.item.type === 'custom_tool_call'
            ) {
              customToolCallsByItemId.set(chunk.item.id, {
                toolName: chunk.item.name,
                toolCallId: chunk.item.call_id,
                input: chunk.item.input,
              });
              controller.enqueue({
                type: 'tool-input-start',
                id: chunk.item.call_id,
                toolName: chunk.item.name,
              });
            } else if (chunk.type === 'response.custom_tool_call_input.delta') {
              const toolCall = customToolCallsByItemId.get(chunk.item_id);
              if (toolCall == null) {
                customToolCallsByItemId.set(chunk.item_id, {
                  input: chunk.delta,
                });
              } else {
                toolCall.input = (toolCall.input ?? '') + chunk.delta;
              }
              controller.enqueue({
                type: 'tool-input-delta',
                id:
                  customToolCallsByItemId.get(chunk.item_id)?.toolCallId ??
                  chunk.item_id,
                delta: chunk.delta,
              });
            } else if (chunk.type === 'response.custom_tool_call_input.done') {
              const toolCall = customToolCallsByItemId.get(chunk.item_id);
              if (toolCall == null) {
                customToolCallsByItemId.set(chunk.item_id, {
                  input: chunk.input,
                });
              } else {
                toolCall.input = chunk.input;
              }
            } else if (
              chunk.type === 'response.output_item.done' &&
              chunk.item.type === 'custom_tool_call'
            ) {
              const toolCall = customToolCallsByItemId.get(chunk.item.id);
              const toolCallId = toolCall?.toolCallId ?? chunk.item.call_id;
              const input =
                chunk.item.input !== ''
                  ? chunk.item.input
                  : (toolCall?.input ?? '');
              controller.enqueue({ type: 'tool-input-end', id: toolCallId });
              controller.enqueue({
                type: 'tool-call',
                toolCallId,
                toolName: toolCall?.toolName ?? chunk.item.name,
                input: JSON.stringify(input),
                providerMetadata: {
                  [providerOptionsName]: { itemId: chunk.item.id },
                },
              });
              hasToolCalls = true;
              customToolCallsByItemId.delete(chunk.item.id);
            } else if (
              chunk.type === 'response.output_item.done' &&
              isOpenResponsesExtensionItem(chunk.item) &&
              extensionRegistry.byItemType.has(chunk.item.type)
            ) {
              try {
                const decoded = await decodeExtensionItem({
                  extensionRegistry,
                  item: chunk.item,
                  mode: 'stream',
                  providerOptionsName,
                  extensionToolNamesById,
                  generateId,
                });

                for (const part of decoded ?? []) {
                  controller.enqueue(part);
                  hasToolCalls ||=
                    part.type === 'tool-call' && !part.providerExecuted;
                }
              } catch (error) {
                finishReason = { unified: 'error', raw: undefined };
                controller.enqueue({ type: 'error', error });
              }
            }

            // Reasoning events (note: response.reasoning_text.delta is an LM Studio extension, not in official spec)
            else if (
              chunk.type === 'response.output_item.added' &&
              chunk.item.type === 'reasoning'
            ) {
              controller.enqueue({
                type: 'reasoning-start',
                id: chunk.item.id,
              });
              activeReasoningId = chunk.item.id;
            } else if (
              chunk.type === 'response.reasoning_summary_text.delta' ||
              (chunk as { type: string }).type ===
                'response.reasoning_text.delta'
            ) {
              const reasoningChunk = chunk as {
                item_id: string;
                delta: string;
              };
              controller.enqueue({
                type: 'reasoning-delta',
                id: reasoningChunk.item_id,
                delta: reasoningChunk.delta,
              });
            } else if (
              chunk.type === 'response.output_item.done' &&
              chunk.item.type === 'reasoning'
            ) {
              controller.enqueue({
                type: 'reasoning-end',
                id: chunk.item.id,
                providerMetadata: createReasoningProviderMetadata({
                  part: chunk.item,
                  providerOptionsName,
                }),
              });
              if (activeReasoningId === chunk.item.id) {
                activeReasoningId = undefined;
              }
            }

            // Text events
            else if (
              chunk.type === 'response.output_item.added' &&
              chunk.item.type === 'message'
            ) {
              controller.enqueue({
                type: 'text-start',
                id: chunk.item.id,
                ...(chunk.item.phase != null && {
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: chunk.item.id,
                      phase: chunk.item.phase,
                    },
                  },
                }),
              });
            } else if (chunk.type === 'response.output_text.delta') {
              const lengths =
                streamedTextLengthsByItemId.get(chunk.item_id) ??
                new Map<number, number>();
              const contentIndex = chunk.content_index ?? 0;
              lengths.set(
                contentIndex,
                (lengths.get(contentIndex) ?? 0) + chunk.delta.length,
              );
              streamedTextLengthsByItemId.set(chunk.item_id, lengths);
              if (
                logprobsRequested &&
                Array.isArray(chunk.logprobs) &&
                chunk.logprobs.length > 0
              ) {
                const byContent =
                  streamedLogprobsByItemId.get(chunk.item_id) ??
                  new Map<number, LogProb[]>();
                const existing = byContent.get(contentIndex) ?? [];
                existing.push(...chunk.logprobs);
                byContent.set(contentIndex, existing);
                streamedLogprobsByItemId.set(chunk.item_id, byContent);
              }
              streamedTextDeltaItemIds.add(chunk.item_id);
              controller.enqueue({
                type: 'text-delta',
                id: chunk.item_id,
                delta: chunk.delta,
              });
            } else if (chunk.type === 'response.refusal.delta') {
              hasRefusal = true;
              const lengths =
                streamedTextLengthsByItemId.get(chunk.item_id) ??
                new Map<number, number>();
              const contentIndex = chunk.content_index ?? 0;
              lengths.set(
                contentIndex,
                (lengths.get(contentIndex) ?? 0) + chunk.delta.length,
              );
              streamedTextLengthsByItemId.set(chunk.item_id, lengths);
              streamedTextDeltaItemIds.add(chunk.item_id);
              controller.enqueue({
                type: 'text-delta',
                id: chunk.item_id,
                delta: chunk.delta,
              });
            } else if (chunk.type === 'response.refusal.done') {
              hasRefusal = true;
              const contentIndex = chunk.content_index ?? 0;
              const lengths =
                streamedTextLengthsByItemId.get(chunk.item_id) ??
                new Map<number, number>();
              lengths.set(contentIndex, chunk.refusal.length);
              streamedTextLengthsByItemId.set(chunk.item_id, lengths);
            } else if (chunk.type === 'response.output_text.done') {
              const contentIndex = chunk.content_index ?? 0;
              const lengths =
                streamedTextLengthsByItemId.get(chunk.item_id) ??
                new Map<number, number>();
              lengths.set(contentIndex, chunk.text.length);
              streamedTextLengthsByItemId.set(chunk.item_id, lengths);
              if (
                logprobsRequested &&
                Array.isArray(chunk.logprobs) &&
                chunk.logprobs.length > 0
              ) {
                const byContent =
                  streamedLogprobsByItemId.get(chunk.item_id) ??
                  new Map<number, LogProb[]>();
                byContent.set(contentIndex, chunk.logprobs);
                streamedLogprobsByItemId.set(chunk.item_id, byContent);
              }
            } else if (chunk.type === 'response.output_text.annotation.added') {
              if (chunk.annotation.type === 'url_citation') {
                const existing =
                  streamedAnnotationsByItemId.get(chunk.item_id) ?? [];
                existing.push({
                  contentIndex: chunk.content_index ?? 0,
                  annotation: chunk.annotation,
                });
                streamedAnnotationsByItemId.set(chunk.item_id, existing);
                controller.enqueue({
                  type: 'source',
                  sourceType: 'url',
                  id: generateId(),
                  url: chunk.annotation.url,
                  title: chunk.annotation.title,
                });
              }
            } else if (
              chunk.type === 'response.output_item.done' &&
              chunk.item.type === 'message'
            ) {
              const doneAnnotations: Annotation[] = [];
              const contentOffsets = new Map<number, number>();
              let cumulativeOffset = 0;

              const hadStreamedTextDelta = streamedTextDeltaItemIds.has(
                chunk.item.id,
              );
              streamedTextDeltaItemIds.delete(chunk.item.id);

              for (let i = 0; i < chunk.item.content.length; i++) {
                const contentPart = chunk.item.content[i];
                contentOffsets.set(i, cumulativeOffset);
                if (contentPart.type === 'refusal') {
                  hasRefusal = true;
                  if (!hadStreamedTextDelta && contentPart.refusal.length > 0) {
                    controller.enqueue({
                      type: 'text-delta',
                      id: chunk.item.id,
                      delta: contentPart.refusal,
                    });
                  }
                  cumulativeOffset += contentPart.refusal.length;
                  continue;
                }
                for (const annotation of getOutputTextAnnotations(
                  contentPart,
                )) {
                  doneAnnotations.push({
                    ...annotation,
                    start_index: annotation.start_index + cumulativeOffset,
                    end_index: annotation.end_index + cumulativeOffset,
                  });
                }
                if ('text' in contentPart) {
                  cumulativeOffset += contentPart.text.length;
                }
              }

              const streamedEntries = streamedAnnotationsByItemId.get(
                chunk.item.id,
              );
              let annotations = doneAnnotations;
              if (
                annotations.length === 0 &&
                streamedEntries != null &&
                streamedEntries.length > 0
              ) {
                const lengths = streamedTextLengthsByItemId.get(chunk.item.id);
                const getOffset = (contentIndex: number): number => {
                  if (contentOffsets.has(contentIndex)) {
                    return contentOffsets.get(contentIndex)!;
                  }
                  if (lengths == null) {
                    return 0;
                  }
                  let offset = 0;
                  for (const [index, length] of lengths) {
                    if (index < contentIndex) {
                      offset += length;
                    }
                  }
                  return offset;
                };

                annotations = streamedEntries.map(
                  ({ contentIndex, annotation }) => {
                    const offset = getOffset(contentIndex);
                    return {
                      ...annotation,
                      start_index: annotation.start_index + offset,
                      end_index: annotation.end_index + offset,
                    };
                  },
                );
              }

              streamedAnnotationsByItemId.delete(chunk.item.id);
              streamedTextLengthsByItemId.delete(chunk.item.id);

              if (logprobsRequested) {
                const doneLogprobs: Array<Array<LogProb>> = [];
                for (const contentPart of chunk.item.content) {
                  if (
                    'logprobs' in contentPart &&
                    Array.isArray(contentPart.logprobs) &&
                    contentPart.logprobs.length > 0
                  ) {
                    doneLogprobs.push(contentPart.logprobs);
                  }
                }
                if (doneLogprobs.length > 0) {
                  logprobs.push(...doneLogprobs);
                } else {
                  const streamedByContent = streamedLogprobsByItemId.get(
                    chunk.item.id,
                  );
                  if (streamedByContent != null) {
                    const sortedEntries = [...streamedByContent.entries()].sort(
                      ([a], [b]) => a - b,
                    );
                    for (const [, partLogprobs] of sortedEntries) {
                      if (partLogprobs.length > 0) {
                        logprobs.push(partLogprobs);
                      }
                    }
                  }
                }
              }
              streamedLogprobsByItemId.delete(chunk.item.id);

              controller.enqueue({
                type: 'text-end',
                id: chunk.item.id,
                ...(annotations.length > 0 && {
                  citations: mapOpenResponsesCitations(annotations),
                }),
                providerMetadata: {
                  [providerOptionsName]: {
                    itemId: chunk.item.id,
                    ...(chunk.item.phase != null && {
                      phase: chunk.item.phase,
                    }),
                    ...(annotations.length > 0 && { annotations }),
                  },
                },
              });

              if (streamedEntries == null) {
                for (const annotation of annotations) {
                  controller.enqueue({
                    type: 'source',
                    sourceType: 'url',
                    id: generateId(),
                    url: annotation.url,
                    title: annotation.title,
                  });
                }
              }
            } else if (
              chunk.type === 'response.completed' ||
              chunk.type === 'response.incomplete'
            ) {
              responseId = chunk.response.id ?? responseId;
              serviceTier = chunk.response.service_tier ?? serviceTier;
              const reason = chunk.response.incomplete_details?.reason;
              finishReason = {
                unified: mapOpenResponsesFinishReason({
                  finishReason: reason,
                  hasToolCalls,
                  hasRefusal,
                }),
                raw: reason ?? undefined,
              };
              updateUsage(chunk.response.usage);
            } else if (chunk.type === 'response.failed') {
              responseId = chunk.response.id ?? responseId;
              serviceTier = chunk.response.service_tier ?? serviceTier;
              finishReason = {
                unified: 'error',
                raw: chunk.response.error?.code ?? chunk.response.status,
              };
              updateUsage(chunk.response.usage);
              if (chunk.response.error != null) {
                controller.enqueue({
                  type: 'error',
                  error: createOpenResponsesStreamError({
                    type: chunk.type,
                    error: chunk.response.error,
                    data: chunk,
                    getResponseErrorMetadata,
                  }),
                });
              }
            } else if (chunk.type === 'error') {
              finishReason = {
                unified: 'error',
                raw: chunk.error.code,
              };
              controller.enqueue({
                type: 'error',
                error: createOpenResponsesStreamError({
                  type: chunk.type,
                  error: chunk.error,
                  data: chunk,
                  getResponseErrorMetadata,
                }),
              });
            }
          },

          flush(controller) {
            if (activeReasoningId != null) {
              controller.enqueue({
                type: 'reasoning-end',
                id: activeReasoningId,
              });
            }

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage,
              providerMetadata:
                responseId != null
                  ? {
                      [providerOptionsName]: {
                        responseId,
                        ...(serviceTier != null && { serviceTier }),
                        ...(logprobs.length > 0 && { logprobs }),
                      },
                    }
                  : undefined,
            });
          },
        }),
      ),
      request: { body },
      response: { headers: responseHeaders },
    };
  }
}

function createOpenResponsesStreamError({
  type,
  error,
  data,
  getResponseErrorMetadata,
}: {
  type: 'error' | 'response.failed';
  error: ResponseError;
  data: unknown;
  getResponseErrorMetadata: OpenResponsesConfig['getResponseErrorMetadata'];
}) {
  return createProviderStreamError({
    message: error.message,
    type,
    code: error.code,
    ...getResponseErrorMetadata?.(error),
    data,
  });
}

function createReasoningProviderMetadata({
  part,
  providerOptionsName,
  reasoningContent = part.content,
}: {
  part: ReasoningBody;
  providerOptionsName: string;
  reasoningContent?: ReasoningBody['content'];
}): SharedV4ProviderMetadata {
  return {
    [providerOptionsName]: {
      itemId: part.id,
      reasoningSummary: part.summary.map(summaryPart => ({
        type: 'summary_text',
        text: summaryPart.text,
      })),
      reasoningContent:
        reasoningContent == null
          ? null
          : reasoningContent.map(contentPart => ({
              type: 'reasoning_text',
              text: contentPart.text,
            })),
      ...(part.encrypted_content != null && {
        reasoningEncryptedContent: part.encrypted_content,
      }),
    },
  };
}

async function decodeExtensionItem({
  extensionRegistry,
  item,
  mode,
  providerOptionsName,
  extensionToolNamesById,
  generateId,
}: {
  extensionRegistry: OpenResponsesExtensionRegistry;
  item: OpenResponsesExtensionItem<string>;
  mode: 'generate' | 'stream';
  providerOptionsName: string;
  extensionToolNamesById: Map<string, string>;
  generateId: () => string;
}): Promise<OpenResponsesExtensionContentPart[] | undefined> {
  const extension = extensionRegistry.byItemType.get(item.type);
  if (extension == null) {
    return undefined;
  }

  const decoded = await extension.decodeItem({
    item,
    mode,
    toolName: extensionToolNamesById.get(extension.id),
    generateId,
  });
  if (decoded == null) {
    return undefined;
  }

  return [
    createExtensionReplayCarrier({
      extension,
      item,
      providerOptionsName,
    }),
    ...decoded.map(part =>
      addExtensionItemReferenceMetadata({
        extension,
        item,
        part,
        providerOptionsName,
      }),
    ),
  ];
}

function createExtensionReplayCarrier({
  extension,
  item,
  providerOptionsName,
}: {
  extension: OpenResponsesExtensionRegistration;
  item: OpenResponsesExtensionItem<string>;
  providerOptionsName: string;
}): OpenResponsesExtensionContentPart {
  return {
    type: 'custom',
    kind: 'open-responses.extension-replay',
    providerMetadata: {
      [providerOptionsName]: {
        openResponsesExtension: {
          id: extension.id,
          item,
        },
      },
    },
  };
}

function addExtensionItemReferenceMetadata({
  extension,
  item,
  part,
  providerOptionsName,
}: {
  extension: OpenResponsesExtensionRegistration;
  item: OpenResponsesExtensionItem<string>;
  part: OpenResponsesExtensionContentPart;
  providerOptionsName: string;
}): OpenResponsesExtensionContentPart {
  const providerMetadata = part.providerMetadata ?? {};

  return {
    ...part,
    providerMetadata: {
      ...providerMetadata,
      [providerOptionsName]: {
        ...providerMetadata[providerOptionsName],
        openResponsesExtension: {
          id: extension.id,
          itemId: item.id,
        },
      },
    },
  };
}

function mapOpenResponsesCitations(
  annotations: Annotation[],
): LanguageModelV4Citation[] {
  return annotations.map(annotation => ({
    source: {
      type: 'source',
      sourceType: 'url',
      id: annotation.url,
      url: annotation.url,
      title: annotation.title,
    },
    startIndex: annotation.start_index,
    endIndex: annotation.end_index,
  }));
}

function getOutputTextAnnotations(value: unknown): Annotation[] {
  if (
    value == null ||
    typeof value !== 'object' ||
    !('annotations' in value) ||
    !Array.isArray(value.annotations) ||
    !value.annotations.every(
      annotation =>
        annotation != null &&
        typeof annotation === 'object' &&
        (annotation as { type?: unknown }).type === 'url_citation' &&
        typeof (annotation as { start_index?: unknown }).start_index ===
          'number' &&
        typeof (annotation as { end_index?: unknown }).end_index === 'number' &&
        typeof (annotation as { url?: unknown }).url === 'string' &&
        typeof (annotation as { title?: unknown }).title === 'string',
    )
  ) {
    return [];
  }

  return value.annotations.map(annotation => ({
    type: 'url_citation',
    start_index: (annotation as { start_index: number }).start_index,
    end_index: (annotation as { end_index: number }).end_index,
    url: (annotation as { url: string }).url,
    title: (annotation as { title: string }).title,
  }));
}
