import type {
  JSONObject,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3FunctionTool,
  LanguageModelV3GenerateResult,
  LanguageModelV3Reasoning,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3ToolCall,
  SharedV3ProviderMetadata,
  SharedV3Warning,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  injectJsonInstructionIntoMessages,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  type FetchFunction,
  type ParseResult,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import {
  getModelCapabilities,
  sanitizeJsonSchema,
  supportsNativeStructuredOutputSchema,
} from '@ai-sdk/anthropic/internal';
import { z } from 'zod/v4';
import {
  BEDROCK_STOP_REASONS,
  type BedrockConverseInput,
  type BedrockStopReason,
} from './bedrock-api-types';
import {
  amazonBedrockLanguageModelOptions,
  type BedrockChatModelId,
  type AmazonBedrockChatModelSettings,
} from './bedrock-chat-options';
import {
  isAnthropicModel as detectAnthropicModel,
  supportsNativeStructuredOutput,
  supportsStrictTools,
} from './bedrock-anthropic-model-support';
import {
  bedrockFailedResponseHandler,
  BedrockErrorSchema,
} from './bedrock-error';
import { createBedrockEventStreamResponseHandler } from './bedrock-event-stream-response-handler';
import { prepareTools } from './bedrock-prepare-tools';
import {
  convertBedrockUsage,
  type BedrockUsage,
} from './convert-bedrock-usage';
import { convertToBedrockChatMessages } from './convert-to-bedrock-chat-messages';
import { mapBedrockFinishReason } from './map-bedrock-finish-reason';
import { isMistralModel, normalizeToolCallId } from './normalize-tool-call-id';
import type { BedrockReasoningMetadata } from './bedrock-reasoning-metadata';

type BedrockChatConfig = {
  baseUrl: () => string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  generateId: () => string;
  modelFamily?: AmazonBedrockChatModelSettings['modelFamily'];
};

function isJsonResponseToolName(name: string): boolean {
  return name === 'json' || name === 'json<|channel|>commentary';
}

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

export class BedrockChatLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = 'v3';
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
  }: LanguageModelV3CallOptions): Promise<{
    command: BedrockConverseInput;
    warnings: SharedV3Warning[];
    usesJsonInstruction: boolean;
    usesJsonResponseTool: boolean;
    deferToolCalls: boolean;
    betas: Set<string>;
  }> {
    // Parse provider options
    const bedrockOptions =
      (await parseProviderOptions({
        provider: 'bedrock',
        providerOptions,
        schema: amazonBedrockLanguageModelOptions,
      })) ?? {};

    const anthropicOptions = await parseProviderOptions({
      provider: 'anthropic',
      providerOptions,
      schema: anthropicProviderOptions,
    });

    const warnings: SharedV3Warning[] = [];

    if (frequencyPenalty != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'frequencyPenalty',
      });
    }

    if (presencePenalty != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'presencePenalty',
      });
    }

    if (seed != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'seed',
      });
    }

    // Amazon Ergo is called with an inference profile ID or ARN.
    const isAmazonErgoModel = this.modelId.includes('amazon.ergo-1.0');

    // Amazon Ergo rejects these settings on the Converse API. They are removed
    // before the temperature is clamped, so that it is not clamped.
    if (isAmazonErgoModel) {
      if (temperature != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'temperature',
          details:
            'temperature is not supported by this model on the Converse API',
        });
        temperature = undefined;
      }

      if (topP != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'topP',
          details: 'topP is not supported by this model on the Converse API',
        });
        topP = undefined;
      }

      if (stopSequences != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'stopSequences',
          details:
            'stopSequences is not supported by this model on the Converse API',
        });
        stopSequences = undefined;
      }
    }

    if (temperature != null && temperature > 1) {
      warnings.push({
        type: 'unsupported',
        feature: 'temperature',
        details: `${temperature} exceeds bedrock maximum of 1.0. clamped to 1.0`,
      });
      temperature = 1;
    } else if (temperature != null && temperature < 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'temperature',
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
        type: 'unsupported',
        feature: 'responseFormat',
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
      supportsStructuredOutput: modelSupportsStructuredOutput,
      rejectsForcedToolUse,
      rejectsThinkingDisabled,
      rejectsBudgetThinking,
      rejectsThinkingDisabledAboveHighEffort,
      supportsBetweenToolsThinking,
      defaultPrefixMismatchBehavior,
      strictSchemaEnforcement,
      isKnownModel,
    } = getModelCapabilities(this.modelId);

    let thinkingType:
      | 'enabled'
      | 'disabled'
      | 'adaptive'
      | 'between_tools'
      | undefined = bedrockOptions.reasoningConfig?.type;
    let maxReasoningEffort = bedrockOptions.reasoningConfig?.maxReasoningEffort;

    if (isAnthropicModel && thinkingType === 'disabled') {
      if (
        /claude-(?:instant|v?2|3-(?:5-)?(?:haiku|sonnet|opus))(?=[-.:]|$)/.test(
          this.modelId,
        )
      ) {
        // Claude 3.5 and earlier do not accept a thinking field, even disabled.
        thinkingType = undefined;
      } else if (rejectsThinkingDisabled) {
        thinkingType = supportsBetweenToolsThinking
          ? 'between_tools'
          : 'adaptive';
        warnings.push({
          type: 'unsupported',
          feature: 'providerOptions.bedrock.reasoningConfig',
          details:
            `thinking cannot be disabled for ${this.modelId}. ` +
            `Using '${thinkingType}' thinking instead.`,
        });
      }

      const effort =
        maxReasoningEffort ??
        bedrockOptions.additionalModelRequestFields?.output_config?.effort;

      if (
        ((thinkingType === 'disabled' &&
          rejectsThinkingDisabledAboveHighEffort) ||
          thinkingType === 'between_tools') &&
        (effort === 'xhigh' || effort === 'max')
      ) {
        warnings.push({
          type: 'unsupported',
          feature:
            maxReasoningEffort != null
              ? 'providerOptions.bedrock.reasoningConfig.maxReasoningEffort'
              : 'providerOptions.bedrock.additionalModelRequestFields.output_config.effort',
          details:
            `effort '${effort}' is not supported by ${this.modelId} with '${thinkingType}' thinking. ` +
            `The effort has been lowered to 'high'.`,
        });
        maxReasoningEffort = 'high';
      }
    }

    if (
      isAnthropicModel &&
      rejectsBudgetThinking &&
      thinkingType === 'enabled'
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.bedrock.reasoningConfig',
        details: `Budget-based thinking is not supported by ${this.modelId}. Using adaptive thinking instead.`,
      });
      thinkingType = 'adaptive';
    }

    if (isAnthropicModel && defaultPrefixMismatchBehavior != null) {
      thinkingType ??= 'adaptive';
    }

    const isThinkingEnabled =
      thinkingType === 'enabled' ||
      thinkingType === 'adaptive' ||
      thinkingType === 'between_tools';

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
      supportsNativeStructuredOutput(this.modelId) &&
      (modelSupportsStructuredOutput ||
        isThinkingEnabled ||
        this.config.modelFamily === 'anthropic');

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
      (rejectsForcedToolUse ||
        (this.modelId.includes('claude-') &&
          (!isKnownModel || !modelSupportsStructuredOutput) &&
          !supportsNativeStructuredOutput(this.modelId) &&
          structuredOutputMode !== 'jsonTool') ||
        (structuredOutputMode !== 'jsonTool' &&
          !supportsStrictTools(this.modelId) &&
          tools != null &&
          tools.length > 0));

    const jsonResponseTool: LanguageModelV3FunctionTool | undefined =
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
        strictSchemaEnforcement,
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
    const isAnthropicThinkingEnabled = isAnthropicModel && isThinkingEnabled;

    const inferenceConfig = {
      ...(maxOutputTokens != null && { maxTokens: maxOutputTokens }),
      ...(temperature != null && { temperature }),
      ...(topP != null && { topP }),
      ...(topK != null && { topK }),
      ...(stopSequences != null && { stopSequences }),
    };

    if (isAnthropicModel) {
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
      } else if (
        thinkingType === 'disabled' ||
        thinkingType === 'between_tools'
      ) {
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          thinking: { type: thinkingType },
        };
      }
    } else {
      if (bedrockOptions.reasoningConfig?.budgetTokens != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'budgetTokens',
          details:
            'budgetTokens applies only to Anthropic models on Bedrock and will be ignored for this model.',
        });
      }
      if (thinkingType === 'adaptive') {
        warnings.push({
          type: 'unsupported',
          feature: 'adaptive thinking',
          details:
            'adaptive thinking type applies only to Anthropic models on Bedrock.',
        });
      }
    }

    if (maxReasoningEffort != null) {
      if (isAnthropicModel) {
        bedrockOptions.additionalModelRequestFields = {
          ...bedrockOptions.additionalModelRequestFields,
          output_config: {
            ...bedrockOptions.additionalModelRequestFields?.output_config,
            effort: maxReasoningEffort,
          },
        };
      } else if (isOpenAIModel || isAmazonErgoModel) {
        // gpt-oss models expect `reasoning_effort` as a flat value, while
        // GPT-5.x models and Amazon Ergo expect a nested `reasoning.effort`
        // object.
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
            ...(thinkingType != null &&
              thinkingType !== 'adaptive' && { type: thinkingType }),
            ...(thinkingBudget != null && { budgetTokens: thinkingBudget }),
            maxReasoningEffort,
          },
        };
      }
    }

    if (useNativeStructuredOutput) {
      bedrockOptions.additionalModelRequestFields = {
        ...bedrockOptions.additionalModelRequestFields,
        output_config: {
          ...bedrockOptions.additionalModelRequestFields?.output_config,
          format: {
            type: 'json_schema',
            schema: sanitizeJsonSchema(responseFormat!.schema!),
          },
        },
      };
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.temperature != null) {
      delete inferenceConfig.temperature;
      warnings.push({
        type: 'unsupported',
        feature: 'temperature',
        details: 'temperature is not supported when thinking is enabled',
      });
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.topP != null) {
      delete inferenceConfig.topP;
      warnings.push({
        type: 'unsupported',
        feature: 'topP',
        details: 'topP is not supported when thinking is enabled',
      });
    }

    if (isAnthropicThinkingEnabled && inferenceConfig.topK != null) {
      delete inferenceConfig.topK;
      warnings.push({
        type: 'unsupported',
        feature: 'topK',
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
          type: 'unsupported',
          feature: 'toolContent',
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

    const isMistral = isMistralModel(this.modelId);
    const { system, messages } = await convertToBedrockChatMessages(
      filteredPrompt,
      isMistral,
    );

    // Filter out reasoningConfig from providerOptions.bedrock to prevent sending it to Bedrock API
    const {
      reasoningConfig: _,
      additionalModelRequestFields: __,
      serviceTier: ___,
      structuredOutputMode: ____,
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
      usesJsonInstruction: useJsonInstructionForStructuredOutput,
      usesJsonResponseTool: jsonResponseTool != null,
      deferToolCalls:
        strictSchemaEnforcement === true &&
        (useNativeStructuredOutput ||
          tools?.some(tool => tool.type === 'function' && tool.strict) ===
            true),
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
    options: LanguageModelV3CallOptions,
  ): Promise<LanguageModelV3GenerateResult> {
    const {
      command: args,
      warnings,
      usesJsonInstruction,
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

    const content: Array<LanguageModelV3Content> = [];
    let isJsonResponseFromTool = false;
    const jsonObjectTextExtractor = usesJsonInstruction
      ? new JsonObjectTextExtractor()
      : undefined;

    // map response content to content array
    for (const part of response.output.message.content) {
      if (
        response.stopReason === 'schema_enforcement_failed' &&
        !part.reasoningContent
      ) {
        continue;
      }
      // text
      const citationText = part.citationsContent?.content
        ?.map(generatedContent => generatedContent.text)
        .filter((text): text is string => text != null)
        .join('');
      const text = part.text ?? (citationText ? citationText : undefined);

      if (text != null) {
        content.push({
          type: 'text',
          text: jsonObjectTextExtractor?.process(text) ?? text,
        });
      }

      // reasoning
      if (part.reasoningContent) {
        if ('reasoningText' in part.reasoningContent) {
          const reasoning: LanguageModelV3Reasoning = {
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
          usesJsonResponseTool && isJsonResponseToolName(part.toolUse.name);

        if (isJsonResponseTool) {
          isJsonResponseFromTool = true;
          // when a json response tool is used, the tool call becomes the text:
          content.push({
            type: 'text',
            text: JSON.stringify(part.toolUse.input),
          });
        } else {
          const isMistral = isMistralModel(this.modelId);
          const rawToolCallId =
            part.toolUse?.toolUseId ?? this.config.generateId();
          content.push({
            type: 'tool-call' as const,
            toolCallId: normalizeToolCallId(rawToolCallId, isMistral),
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
      response.trace ||
      response.usage ||
      response.performanceConfig ||
      response.serviceTier ||
      isJsonResponseFromTool ||
      stopSequence
        ? {
            bedrock: {
              ...(response.trace && typeof response.trace === 'object'
                ? { trace: response.trace as JSONObject }
                : {}),
              ...(response.performanceConfig && {
                performanceConfig: response.performanceConfig,
              }),
              ...(response.serviceTier && {
                serviceTier: response.serviceTier,
              }),
              ...((response.usage?.cacheWriteInputTokens != null ||
                response.usage?.cacheDetails != null) && {
                usage: {
                  ...(response.usage.cacheWriteInputTokens != null && {
                    cacheWriteInputTokens: response.usage.cacheWriteInputTokens,
                  }),
                  ...(response.usage.cacheDetails != null && {
                    cacheDetails: response.usage.cacheDetails,
                  }),
                },
              }),
              ...(isJsonResponseFromTool && { isJsonResponseFromTool: true }),
              stopSequence,
            },
          }
        : undefined;

    return {
      content,
      finishReason: {
        unified: mapBedrockFinishReason(
          response.stopReason as BedrockStopReason,
          isJsonResponseFromTool,
        ),
        raw: response.stopReason ?? undefined,
      },
      usage: convertBedrockUsage(response.usage),
      response: {
        id: responseHeaders?.['x-amzn-requestid'] ?? undefined,
        timestamp:
          responseHeaders?.['date'] != null
            ? new Date(responseHeaders['date'])
            : undefined,
        modelId: this.modelId,
        headers: responseHeaders,
      },
      warnings,
      request: { body: args },
      ...(providerMetadata && { providerMetadata }),
    };
  }

  async doStream(
    options: LanguageModelV3CallOptions,
  ): Promise<LanguageModelV3StreamResult> {
    const {
      command: args,
      warnings,
      usesJsonInstruction,
      usesJsonResponseTool,
      deferToolCalls,
    } = await this.getArgs(options);
    const modelId = this.modelId;
    const isMistral = isMistralModel(modelId);
    const pendingToolCalls: LanguageModelV3ToolCall[] = [];
    const url = `${this.getUrl(modelId)}/converse-stream`;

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

    let finishReason: LanguageModelV3FinishReason = {
      unified: 'other',
      raw: undefined,
    };
    let usage: BedrockUsage | undefined = undefined;
    let providerMetadata: SharedV3ProviderMetadata | undefined = undefined;
    let isJsonResponseFromTool = false;
    let stopSequence: string | null = null;
    const jsonObjectTextExtractor = usesJsonInstruction
      ? new JsonObjectTextExtractor()
      : undefined;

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
          LanguageModelV3StreamPart
        >({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings });
            controller.enqueue({
              type: 'response-metadata',
              id: responseHeaders?.['x-amzn-requestid'] ?? undefined,
              timestamp:
                responseHeaders?.['date'] != null
                  ? new Date(responseHeaders['date'])
                  : undefined,
              modelId,
            });
          },

          transform(chunk, controller) {
            function enqueueError(bedrockError: Record<string, any>) {
              finishReason = { unified: 'error', raw: undefined };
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
              finishReason = {
                unified: mapBedrockFinishReason(
                  value.messageStop.stopReason as BedrockStopReason,
                  isJsonResponseFromTool,
                ),
                raw: value.messageStop.stopReason ?? undefined,
              };
              if (finishReason.unified === 'tool-calls') {
                for (const call of pendingToolCalls) controller.enqueue(call);
              }
              pendingToolCalls.length = 0;
              stopSequence =
                value.messageStop.additionalModelResponseFields?.delta
                  ?.stop_sequence ?? null;
            }

            if (value.metadata) {
              if (value.metadata.usage) {
                usage = value.metadata.usage;
              }

              const cacheUsage =
                value.metadata.usage?.cacheWriteInputTokens != null ||
                value.metadata.usage?.cacheDetails != null
                  ? {
                      usage: {
                        ...(value.metadata.usage?.cacheWriteInputTokens !=
                          null && {
                          cacheWriteInputTokens:
                            value.metadata.usage.cacheWriteInputTokens,
                        }),
                        ...(value.metadata.usage?.cacheDetails != null && {
                          cacheDetails: value.metadata.usage.cacheDetails,
                        }),
                      },
                    }
                  : undefined;

              const trace = value.metadata.trace
                ? {
                    trace: value.metadata.trace as JSONObject,
                  }
                : undefined;

              if (
                cacheUsage ||
                trace ||
                value.metadata.performanceConfig ||
                value.metadata.serviceTier
              ) {
                providerMetadata = {
                  bedrock: {
                    ...cacheUsage,
                    ...trace,
                    ...(value.metadata.performanceConfig && {
                      performanceConfig: value.metadata.performanceConfig,
                    }),
                    ...(value.metadata.serviceTier && {
                      serviceTier: value.metadata.serviceTier,
                    }),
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

              const textDelta =
                jsonObjectTextExtractor?.process(
                  value.contentBlockDelta.delta.text,
                ) ?? value.contentBlockDelta.delta.text;

              if (textDelta.length > 0) {
                controller.enqueue({
                  type: 'text-delta',
                  id: String(blockIndex),
                  delta: textDelta,
                });
              }
            }

            if (value.contentBlockStop?.contentBlockIndex != null) {
              const blockIndex = value.contentBlockStop.contentBlockIndex;
              const contentBlock = contentBlocks[blockIndex];

              if (contentBlock != null) {
                if (contentBlock.type === 'reasoning') {
                  const redactedPayload: BedrockReasoningMetadata | null =
                    contentBlock.redactedContent != null
                      ? { redactedContent: contentBlock.redactedContent }
                      : null;
                  controller.enqueue({
                    type: 'reasoning-end',
                    id: String(blockIndex),
                    ...(redactedPayload != null
                      ? {
                          providerMetadata: {
                            bedrock: redactedPayload,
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
                    const call: LanguageModelV3ToolCall = {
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
                usesJsonResponseTool && isJsonResponseToolName(toolUse.name);

              const normalizedToolCallId = normalizeToolCallId(
                toolUse.toolUseId!,
                isMistral,
              );
              contentBlocks[blockIndex] = {
                type: 'tool-call',
                toolCallId: normalizedToolCallId,
                toolName: toolUse.name!,
                jsonText: '',
                isJsonResponseTool,
              };

              // when this specific tool is the json response tool, we don't emit tool events
              if (!isJsonResponseTool) {
                controller.enqueue({
                  type: 'tool-input-start',
                  id: normalizedToolCallId,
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
            // Update provider metadata with isJsonResponseFromTool and stopSequence if needed
            if (isJsonResponseFromTool || stopSequence != null) {
              if (providerMetadata) {
                providerMetadata.bedrock = {
                  ...providerMetadata.bedrock,
                  ...(isJsonResponseFromTool && {
                    isJsonResponseFromTool: true,
                  }),
                  stopSequence,
                };
              } else {
                providerMetadata = {
                  bedrock: {
                    ...(isJsonResponseFromTool && {
                      isJsonResponseFromTool: true,
                    }),
                    stopSequence,
                  },
                };
              }
            }

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage: convertBedrockUsage(usage),
              ...(providerMetadata && { providerMetadata }),
            });
          },
        }),
      ),
      request: { body: args },
      response: { headers: responseHeaders },
    };
  }

  private getUrl(modelId: string) {
    return `${this.config.baseUrl()}/model/${encodeURIComponent(modelId)}`;
  }
}

class JsonObjectTextExtractor {
  private started = false;
  private completed = false;
  private depth = 0;
  private inString = false;
  private escaped = false;

  process(text: string): string {
    let result = '';

    for (const character of text) {
      if (this.completed) {
        break;
      }

      if (!this.started) {
        if (character !== '{') {
          continue;
        }

        this.started = true;
        this.depth = 1;
        result += character;
        continue;
      }

      result += character;

      if (this.escaped) {
        this.escaped = false;
        continue;
      }

      if (character === '\\' && this.inString) {
        this.escaped = true;
        continue;
      }

      if (character === '"') {
        this.inString = !this.inString;
        continue;
      }

      if (this.inString) {
        continue;
      }

      if (character === '{') {
        this.depth++;
      } else if (character === '}') {
        this.depth--;

        if (this.depth === 0) {
          this.completed = true;
        }
      }
    }

    return result;
  }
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
  input: z.unknown().optional(),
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

const AmazonBedrockCacheDetailSchema = z
  .object({
    inputTokens: z.number(),
    ttl: z.string(),
  })
  .catchall(z.json());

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
              citationsContent: z
                .object({
                  content: z
                    .array(
                      z.object({
                        text: z.string().nullish(),
                      }),
                    )
                    .nullish(),
                })
                .nullish(),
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
      performanceConfig: z.object({ latency: z.string() }).nullish(),
      serviceTier: z.object({ type: z.string() }).nullish(),
      usage: z
        .object({
          inputTokens: z.number(),
          outputTokens: z.number(),
          totalTokens: z.number(),
          cacheReadInputTokens: z.number().nullish(),
          cacheWriteInputTokens: z.number().nullish(),
          cacheDetails: z.array(AmazonBedrockCacheDetailSchema).nullish(),
        })
        .catchall(z.json()),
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
      performanceConfig: z.object({ latency: z.string() }).nullish(),
      serviceTier: z.object({ type: z.string() }).nullish(),
      usage: z
        .object({
          cacheReadInputTokens: z.number().nullish(),
          cacheWriteInputTokens: z.number().nullish(),
          cacheDetails: z.array(AmazonBedrockCacheDetailSchema).nullish(),
          inputTokens: z.number(),
          outputTokens: z.number(),
          totalTokens: z.number().optional(),
        })
        .catchall(z.json())
        .nullish(),
    })
    .nullish(),
  modelStreamErrorException: z.record(z.string(), z.unknown()).nullish(),
  serviceUnavailableException: z.record(z.string(), z.unknown()).nullish(),
  throttlingException: z.record(z.string(), z.unknown()).nullish(),
  validationException: z.record(z.string(), z.unknown()).nullish(),
});

export {
  bedrockReasoningMetadataSchema,
  type BedrockReasoningMetadata,
} from './bedrock-reasoning-metadata';
