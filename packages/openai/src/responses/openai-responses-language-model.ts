import {
  APICallError,
  InvalidResponseDataError,
  UnsupportedFunctionalityError,
  type JSONValue,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4Content,
  type LanguageModelV4FinishReason,
  type LanguageModelV4FunctionTool,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4Prompt,
  type LanguageModelV4ProviderTool,
  type LanguageModelV4StreamPart,
  type LanguageModelV4StreamResult,
  type LanguageModelV4ToolApprovalRequest,
  type SharedV4ProviderMetadata,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  resolve,
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonResponseHandler,
  createToolNameMapping,
  generateId,
  isRecord,
  postJsonToApi,
  resolveProviderOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type InferSchema,
  type ParseResult,
} from '@ai-sdk/provider-utils';
import { normalizeOpenAIJsonSchema } from '../normalize-openai-json-schema';
import { withOpenAIResponseRedaction } from '../redact-openai-tool-credentials';
import {
  prepareOpenAIConfigForWorkflowDeserialize,
  type OpenAIConfig,
} from '../openai-config';
import { openaiFailedResponseHandler } from '../openai-error';
import { getOpenAILanguageModelEntry } from '../openai-model-catalog';
import {
  createOpenAIProviderStreamError,
  throwIfOpenAIStreamErrorBeforeOutput,
} from '../openai-stream-error';
import { removeUnsupportedPromptCacheBreakpoints } from '../remove-unsupported-prompt-cache-breakpoints';
import { resolveOpenAIReasoningEffort } from '../resolve-openai-reasoning-effort';
import type { applyPatchInputSchema } from '../tool/apply-patch';
import type {
  codeInterpreterInputSchema,
  codeInterpreterOutputSchema,
} from '../tool/code-interpreter';
import type { computerInputSchema } from '../tool/computer';
import type { fileSearchOutputSchema } from '../tool/file-search';
import type { imageGenerationOutputSchema } from '../tool/image-generation';
import type { localShellInputSchema } from '../tool/local-shell';
import type { mcpOutputSchema } from '../tool/mcp';
import type {
  programmaticToolCallingInputSchema,
  programmaticToolCallingOutputSchema,
} from '../tool/programmatic-tool-calling';
import type { shellInputSchema, shellOutputSchema } from '../tool/shell';
import type {
  toolSearchInputSchema,
  toolSearchOutputSchema,
} from '../tool/tool-search';
import type {
  OpenAIVideoReadInput,
  OpenAIVideoReadOutput,
} from '../tool/video-read';
import type { webSearchOutputSchema } from '../tool/web-search';
import {
  convertOpenAIResponsesUsage,
  type OpenAIResponsesUsage,
} from './convert-openai-responses-usage';
import { convertToOpenAIResponsesInput } from './convert-to-openai-responses-input';
import {
  expandParallelToolCall,
  isUndeclaredParallelToolCall,
} from './expand-parallel-tool-call';
import {
  mapOpenAIResponsesAnnotationSource,
  mapOpenAIResponsesCitations,
} from './map-openai-responses-annotation';
import { mapOpenAIResponseFinishReason } from './map-openai-responses-finish-reason';
import {
  openaiResponsesChunkSchema,
  openaiResponsesResponseSchema,
  type OpenAIResponsesApplyPatchOperationDiffDeltaChunk,
  type OpenAIResponsesApplyPatchOperationDiffDoneChunk,
  type OpenAIResponsesChunk,
  type OpenAIResponsesComputerAction,
  type OpenAIResponsesIncludeOptions,
  type OpenAIResponsesIncludeValue,
  type OpenAIResponsesLogprobs,
  type OpenAIResponsesWebSearchAction,
  type OpenAIResponsesWebSearchResult,
} from './openai-responses-api';
import {
  openaiLanguageModelResponsesOptionsSchema,
  TOP_LOGPROBS_MAX,
  type OpenAILanguageModelResponsesOptions,
  type OpenAIResponsesAdditionalTool,
  type OpenAIResponsesModelId,
} from './openai-responses-language-model-options';
import {
  findAdditionalToolDefinition,
  prepareResponsesTools,
} from './openai-responses-prepare-tools';
import { normalizeOpenAIResponsesTextFormat } from './openai-responses-text-format';
import type {
  ResponsesCompactionProviderMetadata,
  ResponsesProviderMetadata,
  ResponsesReasoningProviderMetadata,
  ResponsesTextProviderMetadata,
  ResponsesToolCallProviderMetadata,
} from './openai-responses-provider-metadata';

/**
 * `response.completed` repeats every output item, including base64 image
 * generation results, so it can be much larger than the default maximum event
 * size. The limit is about the maximum length of a string in V8.
 */
const MAX_RESPONSES_EVENT_SIZE = 512 * 1024 * 1024;

/**
 * Extracts a mapping from MCP approval request IDs to their corresponding tool call IDs
 * from the prompt. When an MCP tool requires approval, we generate a tool call ID to track
 * the pending approval in our system. When the user responds to the approval (and we
 * continue the conversation), we need to map the approval request ID back to our tool call ID
 * so that tool results reference the correct tool call.
 */
function extractApprovalRequestIdToToolCallIdMapping(
  prompt: LanguageModelV4Prompt,
): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const message of prompt) {
    if (message.role !== 'assistant') continue;
    for (const part of message.content) {
      if (part.type !== 'tool-call') continue;
      const approvalRequestId = part.providerOptions?.openai
        ?.approvalRequestId as string | undefined;
      if (approvalRequestId != null) {
        mapping[approvalRequestId] = part.toolCallId;
      }
    }
  }
  return mapping;
}

function mapComputerAction(
  action: OpenAIResponsesComputerAction,
): InferSchema<typeof computerInputSchema>['actions'][number] {
  switch (action.type) {
    case 'click':
      return {
        type: 'click',
        button: action.button,
        x: action.x,
        y: action.y,
        ...(action.keys != null && { keys: action.keys }),
      };
    case 'double_click':
      return {
        type: 'double_click',
        x: action.x,
        y: action.y,
        ...(action.keys != null && { keys: action.keys }),
      };
    case 'drag':
      return {
        type: 'drag',
        path: action.path,
        ...(action.keys != null && { keys: action.keys }),
      };
    case 'keypress':
      return action;
    case 'move':
      return {
        type: 'move',
        x: action.x,
        y: action.y,
        ...(action.keys != null && { keys: action.keys }),
      };
    case 'screenshot':
      return action;
    case 'scroll':
      return {
        type: 'scroll',
        x: action.x,
        y: action.y,
        scrollX: action.scroll_x,
        scrollY: action.scroll_y,
        ...(action.keys != null && { keys: action.keys }),
      };
    case 'type':
      return action;
    case 'wait':
      return action;
  }
}

function mapComputerCallInput({
  action,
  actions,
  pending_safety_checks,
  status,
}: {
  action?: OpenAIResponsesComputerAction | null;
  actions?: OpenAIResponsesComputerAction[] | null;
  pending_safety_checks?: Array<{
    id: string;
    code?: string | null;
    message?: string | null;
  }> | null;
  status: 'in_progress' | 'completed' | 'incomplete';
}): InferSchema<typeof computerInputSchema> {
  return {
    actions: (actions ?? (action != null ? [action] : [])).map(
      mapComputerAction,
    ),
    pendingSafetyChecks:
      pending_safety_checks?.map(safetyCheck => ({
        id: safetyCheck.id,
        ...(safetyCheck.code != null && { code: safetyCheck.code }),
        ...(safetyCheck.message != null && { message: safetyCheck.message }),
      })) ?? [],
    status,
  };
}

function mapVideoMetadataCallInput(part: {
  execution: 'client' | 'server';
  file_id?: string | null;
  video_id?: string | null;
}): OpenAIVideoReadInput {
  return {
    type: 'metadata',
    execution: part.execution,
    ...(part.file_id != null && { fileId: part.file_id }),
    ...(part.video_id != null && { videoId: part.video_id }),
  };
}

function mapVideoMetadataCallOutput(part: {
  execution: 'client' | 'server';
  output?:
    | string
    | {
        duration_seconds: number;
        has_audio: boolean;
        height: number;
        width: number;
        source_fps?: number | null;
      }
    | null;
}) {
  return {
    type: 'metadata' as const,
    execution: part.execution,
    output:
      part.output == null
        ? ''
        : typeof part.output === 'string'
          ? part.output
          : {
              durationSeconds: part.output.duration_seconds,
              width: part.output.width,
              height: part.output.height,
              hasAudio: part.output.has_audio,
              ...(part.output.source_fps != null && {
                sourceFps: part.output.source_fps,
              }),
            },
  };
}

function mapVideoReadCallInput(part: {
  execution?: 'client' | 'server' | null;
  status: 'in_progress' | 'completed' | 'incomplete';
  file_id?: string | null;
  video_id?: string | null;
  start_seconds?: number | null;
  end_seconds?: number | null;
  modalities?: Array<'frames' | 'audio'> | null;
  frames?: {
    fps: number;
    crop?: { x: number; y: number; width: number; height: number } | null;
    size?: { width: number; height: number } | null;
  } | null;
  compression?: number | null;
}): OpenAIVideoReadInput {
  if (
    part.status !== 'completed' ||
    part.start_seconds == null ||
    part.end_seconds == null ||
    part.modalities == null
  ) {
    throw new InvalidResponseDataError({
      data: part,
      message: 'OpenAI returned an incomplete video read call.',
    });
  }

  return {
    type: 'read',
    execution: part.execution ?? (part.video_id != null ? 'client' : 'server'),
    status: part.status,
    ...(part.file_id != null && { fileId: part.file_id }),
    ...(part.video_id != null && { videoId: part.video_id }),
    startSeconds: part.start_seconds,
    endSeconds: part.end_seconds,
    modalities: part.modalities,
    ...(part.frames != null && {
      frames: {
        fps: part.frames.fps,
        ...(part.frames.crop != null && { crop: part.frames.crop }),
        ...(part.frames.size != null && { size: part.frames.size }),
      },
    }),
    ...(part.compression != null && { compression: part.compression }),
  };
}

function mapVideoReadCallOutput(part: {
  execution: 'client' | 'server';
  status: 'in_progress' | 'completed' | 'incomplete';
  output?:
    | string
    | {
        frames?: Array<{
          timestamp_seconds: number;
          image_url?: string | null;
        }> | null;
        audio?: {
          start_seconds: number;
          audio_url?: string | null;
        } | null;
      }
    | null;
}): OpenAIVideoReadOutput {
  if (part.status !== 'completed') {
    throw new InvalidResponseDataError({
      data: part,
      message: 'OpenAI returned an incomplete video read output.',
    });
  }

  return {
    type: 'read',
    execution: part.execution,
    status: part.status,
    ...(part.output != null && {
      output:
        typeof part.output === 'string'
          ? part.output
          : {
              ...(part.output.frames != null && {
                frames: part.output.frames.map(frame => ({
                  timestampSeconds: frame.timestamp_seconds,
                  ...(frame.image_url != null && { imageUrl: frame.image_url }),
                })),
              }),
              ...(part.output.audio != null && {
                audio: {
                  startSeconds: part.output.audio.start_seconds,
                  ...(part.output.audio.audio_url != null && {
                    audioUrl: part.output.audio.audio_url,
                  }),
                },
              }),
            },
    }),
  };
}

export const openaiResponsesSupportedUrls: Record<string, RegExp[]> = {
  'image/*': [/^https?:\/\/.*$/],
  'application/pdf': [/^https?:\/\/.*$/],
};

/**
 * Enforces OpenAI's configuration update restrictions,
 * returning a string describing the unsupported reason if any.
 *
 * @see https://developers.openai.com/api/docs/guides/reasoning#change-reasoning-mid-conversation
 */
function getConfigurationUpdateUnsupportedReason({
  modelCapabilities,
  options,
}: {
  modelCapabilities: { configurationUpdates: boolean };
  options: OpenAILanguageModelResponsesOptions | undefined;
}): string | undefined {
  if (!modelCapabilities.configurationUpdates) {
    return 'Configuration updates are only supported by GPT-6 and later models';
  }

  if (
    options?.reasoningMode === 'pro' ||
    options?.contextManagement != null ||
    options?.truncation === 'auto'
  ) {
    return 'Configuration updates require standard reasoning mode without automatic compaction or automatic truncation';
  }

  return undefined;
}

export class OpenAIResponsesLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: OpenAIResponsesModelId;

  private readonly config: OpenAIConfig;

  static [WORKFLOW_SERIALIZE](model: OpenAIResponsesLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: Parameters<typeof prepareOpenAIConfigForWorkflowDeserialize>[0];
  }) {
    return new OpenAIResponsesLanguageModel(
      options.modelId,
      prepareOpenAIConfigForWorkflowDeserialize(options.config),
    );
  }

  constructor(modelId: OpenAIResponsesModelId, config: OpenAIConfig) {
    this.modelId = modelId;
    this.config = config;
  }

  readonly supportedUrls = openaiResponsesSupportedUrls;

  get provider(): string {
    return this.config.provider;
  }

  static async prepareRequest({
    modelId,
    config,
    supportsPersistentReasoning = false,
    options: {
      maxOutputTokens,
      temperature,
      stopSequences,
      topP,
      topK,
      presencePenalty,
      frequencyPenalty,
      seed,
      prompt,
      reasoning,
      providerOptions,
      tools,
      toolChoice,
      responseFormat,
    },
  }: {
    modelId: OpenAIResponsesModelId;
    config: OpenAIConfig;
    supportsPersistentReasoning?: boolean;
    options: LanguageModelV4CallOptions;
  }) {
    const warnings: SharedV4Warning[] = [];
    const {
      capabilities: { language: modelCapabilities },
      requestConfig: { language: modelRequestConfig },
      providerOptions: { language: modelProviderOptions },
    } = getOpenAILanguageModelEntry(modelId);

    if (topK != null) {
      warnings.push({ type: 'unsupported', feature: 'topK' });
    }

    if (seed != null) {
      warnings.push({ type: 'unsupported', feature: 'seed' });
    }

    if (presencePenalty != null) {
      warnings.push({ type: 'unsupported', feature: 'presencePenalty' });
    }

    if (frequencyPenalty != null) {
      warnings.push({ type: 'unsupported', feature: 'frequencyPenalty' });
    }

    if (stopSequences != null) {
      warnings.push({ type: 'unsupported', feature: 'stopSequences' });
    }

    const providerOptionsName =
      config.providerOptionsName ??
      (config.provider.includes('azure') ? 'azure' : 'openai');
    // The provider key (e.g. `azure`) and `openai` are alternatives: the first
    // present one is used as a whole.
    const { options: openaiOptions } = await resolveProviderOptions({
      providerOptions,
      namespaces: [providerOptionsName, 'openai'],
      resolution: 'first',
      schema: openaiLanguageModelResponsesOptionsSchema,
    });

    const persistentReasoning = openaiOptions?.persistentReasoning;
    if (persistentReasoning != null) {
      const unsupported = (message: string) =>
        new UnsupportedFunctionalityError({
          functionality: 'persistentReasoning',
          message,
        });
      if (
        !supportsPersistentReasoning ||
        modelProviderOptions.persistentReasoning === false ||
        openaiOptions?.forceReasoning === false
      ) {
        throw unsupported(
          'Persistent reasoning requires GPT-6.3 Astra on the Responses API.',
        );
      }
      if (
        openaiOptions?.conversation != null ||
        openaiOptions?.truncation != null ||
        openaiOptions?.reasoningMode === 'pro'
      ) {
        throw unsupported(
          'Persistent reasoning does not support conversations, truncation, or pro reasoning mode.',
        );
      }
      if (
        reasoning != null ||
        openaiOptions?.reasoningEffort != null ||
        openaiOptions?.reasoningEffortUpdate != null
      ) {
        throw unsupported(
          'Omit fixed reasoning effort and effort updates when enabling persistent reasoning.',
        );
      }
    }

    const resolvedReasoningEffort = resolveOpenAIReasoningEffort({
      providerReasoningEffort: openaiOptions?.reasoningEffort,
      reasoning,
      supportedReasoningEfforts: modelCapabilities.reasoning.efforts,
      warnings,
    });

    const resolvedReasoningSummary =
      openaiOptions?.reasoningSummary !== undefined
        ? openaiOptions.reasoningSummary
        : resolvedReasoningEffort != null && resolvedReasoningEffort !== 'none'
          ? 'detailed'
          : undefined;

    const isReasoningModel =
      openaiOptions?.forceReasoning ??
      modelCapabilities.reasoning.support === true;

    if (openaiOptions?.conversation && openaiOptions?.previousResponseId) {
      warnings.push({
        type: 'unsupported',
        feature: 'conversation',
        details: 'conversation and previousResponseId cannot be used together',
      });
    }

    const toolNameMapping = createToolNameMapping({
      tools,
      providerToolNames: {
        'openai.code_interpreter': 'code_interpreter',
        'openai.computer': 'computer',
        'openai.file_search': 'file_search',
        'openai.image_generation': 'image_generation',
        'openai.local_shell': 'local_shell',
        'openai.shell': 'shell',
        'openai.web_search': 'web_search',
        'openai.web_search_preview': 'web_search_preview',
        'openai.mcp': 'mcp',
        'openai.apply_patch': 'apply_patch',
        'openai.tool_search': 'tool_search',
        'openai.programmatic_tool_calling': 'programmatic_tool_calling',
        'openai.video_read': 'video_read',
      },
    });

    const customProviderToolNames = new Set<string>();
    // OpenAI requires function_call_output.output to contain valid JSON when the
    // function declares output_schema. Preserve the affected SDK tool names so
    // prompt conversion can apply that encoding only to their results.
    const outputSchemaToolNames = new Set<string>();
    const supportsVideoUnderstanding =
      modelCapabilities.endpoints.responses.videoUnderstanding;
    const supportsAudioUnderstanding =
      modelCapabilities.endpoints.responses.audioUnderstanding;
    const {
      tools: openaiTools,
      toolChoice: openaiToolChoice,
      toolWarnings,
    } = await prepareResponsesTools({
      tools,
      toolChoice,
      allowedTools: openaiOptions?.allowedTools ?? undefined,
      toolNameMapping,
      customProviderToolNames,
      outputSchemaToolNames,
      supportsAsyncToolCalling: modelCapabilities.tools.async,
      supportsVideoUnderstanding,
      providerOptionsName,
    });
    const videoReadExecution = openaiTools?.find(
      (tool): tool is Extract<typeof tool, { type: 'video_read' }> =>
        tool.type === 'video_read',
    )?.execution;

    if (
      videoReadExecution === 'client' &&
      openaiOptions?.previousResponseId != null
    ) {
      throw new UnsupportedFunctionalityError({
        functionality: 'client video reads with previousResponseId',
        message:
          'Omit previousResponseId to use the default stateless client video loop.',
      });
    }

    const store =
      openaiOptions?.store ??
      (videoReadExecution === 'client' && openaiOptions?.conversation == null
        ? false
        : undefined);

    if (persistentReasoning != null && store === false) {
      throw new UnsupportedFunctionalityError({
        functionality: 'persistentReasoning',
        message:
          'Persistent reasoning requires stored responses in the AI SDK.',
      });
    }

    // Prompts can contain client-supplied conversation history. Only the tools
    // registered for this request may be loaded from such history; each entry
    // resolves to the definition derived from its registered tool. Cache the
    // resolutions because replayed history can repeat an entry.
    const additionalToolResolutions = new Map<
      string,
      ReturnType<typeof findAdditionalToolDefinition>
    >();
    const allowedToolNames =
      openaiOptions?.allowedTools != null
        ? new Set(
            openaiOptions.allowedTools.toolNames.map(name =>
              toolNameMapping.toProviderToolName(name),
            ),
          )
        : undefined;
    const findAdditionalToolForRequest = ({
      type,
      name,
    }: Pick<OpenAIResponsesAdditionalTool, 'type' | 'name'>) => {
      const key = `${type}:${name}`;
      let resolution = additionalToolResolutions.get(key);

      if (resolution == null) {
        resolution = findAdditionalToolDefinition({
          tools,
          providerOptionsName,
          additionalTool: { type, name },
          allowedToolNames,
        });
        additionalToolResolutions.set(key, resolution);
      }

      return resolution;
    };

    const configurationUpdateUnsupportedReason =
      getConfigurationUpdateUnsupportedReason({
        modelCapabilities,
        options: openaiOptions,
      });

    const { input, warnings: inputWarnings } =
      await convertToOpenAIResponsesInput({
        prompt: removeUnsupportedPromptCacheBreakpoints({
          prompt,
          providerOptionsNames: [providerOptionsName, 'openai'],
          support: modelCapabilities.promptCache.breakpoints,
          warnings,
        }),
        toolNameMapping,
        systemMessageMode:
          openaiOptions?.systemMessageMode ??
          (isReasoningModel
            ? 'developer'
            : modelRequestConfig.systemMessageMode),
        providerOptionsName,
        configurationUpdateUnsupportedReason,
        explicitMessageItemType: config.explicitMessageItemType,
        fileIdPrefixes: config.fileIdPrefixes,
        passThroughUnsupportedFiles:
          openaiOptions?.passThroughUnsupportedFiles ?? false,
        store: store ?? true,
        isReasoningModel,
        hasConversation: openaiOptions?.conversation != null,
        hasPreviousResponseId: openaiOptions?.previousResponseId != null,
        hasLocalShellTool: hasOpenAITool('openai.local_shell'),
        hasShellTool: hasOpenAITool('openai.shell'),
        hasApplyPatchTool: hasOpenAITool('openai.apply_patch'),
        hasComputerTool: hasOpenAITool('openai.computer'),
        toolSearchToolName: getOpenAIToolName('openai.tool_search'),
        videoReadToolName: getOpenAIToolName('openai.video_read'),
        videoReadExecution,
        supportsVideoUnderstanding,
        supportsAudioUnderstanding,
        customProviderToolNames:
          customProviderToolNames.size > 0
            ? customProviderToolNames
            : undefined,
        outputSchemaToolNames:
          outputSchemaToolNames.size > 0 ? outputSchemaToolNames : undefined,
        findAdditionalToolDefinition: findAdditionalToolForRequest,
      });

    warnings.push(...inputWarnings);

    // The schema accepts update efforts supported by any supported model. Check
    // whether this specific model supports the requested effort.
    const supportedReasoningEfforts = modelCapabilities.reasoning.efforts;
    const getUpdateEffortUnsupportedReason = (effort: string | undefined) =>
      effort != null && supportedReasoningEfforts?.includes(effort) === false
        ? `${modelId} only supports the following reasoning efforts: ${supportedReasoningEfforts.join(', ')}`
        : undefined;

    // Reject configuration updates whose effort value is unsupported by the selected model.
    for (const item of input) {
      if (item.type === 'configuration_update') {
        if (persistentReasoning != null && item.reasoning?.effort != null) {
          throw new UnsupportedFunctionalityError({
            functionality: 'persistentReasoning',
            message:
              'Omit message-level reasoning effort updates when enabling persistent reasoning.',
          });
        }
        const unsupportedReason = getUpdateEffortUnsupportedReason(
          item.reasoning?.effort,
        );
        if (unsupportedReason != null) {
          throw new UnsupportedFunctionalityError({
            functionality: 'Message-level reasoningEffortUpdate',
            message: unsupportedReason,
          });
        }
      }
    }

    const reasoningEffortUpdate = openaiOptions?.reasoningEffortUpdate;
    const requestUpdateUnsupportedReason =
      configurationUpdateUnsupportedReason ??
      getUpdateEffortUnsupportedReason(reasoningEffortUpdate);
    if (
      reasoningEffortUpdate != null &&
      requestUpdateUnsupportedReason != null
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'reasoningEffortUpdate',
        details: requestUpdateUnsupportedReason,
      });
    } else if (reasoningEffortUpdate != null) {
      const firstItem = input[0];
      // If the first item already sets this effort, prepending another update
      // would create an adjacent pair that OpenAI rejects.
      if (
        firstItem?.type !== 'configuration_update' ||
        firstItem.reasoning?.effort !== reasoningEffortUpdate
      ) {
        input.unshift({
          type: 'configuration_update',
          reasoning: { effort: reasoningEffortUpdate },
        });
      }
    }

    // Conversion and prepending can make updates adjacent, so check afterward
    // to catch combinations that OpenAI would reject.
    for (let i = 1; i < input.length; i++) {
      if (
        input[i - 1].type === 'configuration_update' &&
        input[i].type === 'configuration_update'
      ) {
        throw new UnsupportedFunctionalityError({
          functionality: 'Adjacent configuration updates',
          message:
            'Configuration updates cannot be consecutive. Set reasoningEffortUpdate and textFormatUpdate in the same empty system message, and omit request-level reasoningEffortUpdate when using message-level updates.',
        });
      }
    }

    // A compaction trigger is a request control, not conversation history.
    // OpenAI requires it to be the final input item, so append it only after
    // the complete prompt has been converted.
    if (openaiOptions?.compactionTrigger) {
      input.push({ type: 'compaction_trigger' });
    }

    const strictJsonSchema = openaiOptions?.strictJsonSchema ?? true;
    const normalizedResponseFormatSchema =
      openaiOptions?.textFormat == null &&
      responseFormat?.type === 'json' &&
      responseFormat.schema != null
        ? normalizeOpenAIJsonSchema(responseFormat.schema)
        : undefined;

    if (normalizedResponseFormatSchema != null) {
      warnings.push(...normalizedResponseFormatSchema.warnings);
    }

    const requestTextFormat =
      openaiOptions?.textFormat != null
        ? normalizeOpenAIResponsesTextFormat(openaiOptions.textFormat, warnings)
        : undefined;

    let include: OpenAIResponsesIncludeOptions = openaiOptions?.include;

    function addInclude(key: OpenAIResponsesIncludeValue) {
      if (include == null) {
        include = [key];
      } else if (!include.includes(key)) {
        include = [...include, key];
      }
    }

    function getOpenAIToolName(id: string) {
      return tools?.find(tool => tool.type === 'provider' && tool.id === id)
        ?.name;
    }

    function hasOpenAITool(id: string) {
      return getOpenAIToolName(id) != null;
    }

    // when logprobs are requested, automatically include them:
    const topLogprobs =
      typeof openaiOptions?.logprobs === 'number'
        ? openaiOptions?.logprobs
        : openaiOptions?.logprobs === true
          ? TOP_LOGPROBS_MAX
          : undefined;

    if (topLogprobs) {
      addInclude('message.output_text.logprobs');
    }

    // when a web search tool is present, automatically include the sources:
    const webSearchToolName = (
      tools?.find(
        tool =>
          tool.type === 'provider' &&
          (tool.id === 'openai.web_search' ||
            tool.id === 'openai.web_search_preview'),
      ) as LanguageModelV4ProviderTool | undefined
    )?.name;

    if (
      webSearchToolName &&
      config.supportsWebSearchSourcesInclude !== false &&
      openaiOptions?.includeWebSearchSources !== false
    ) {
      addInclude('web_search_call.action.sources');
    }

    // when web search requests image results, automatically include the results
    // (OpenAI requires `web_search_call.results` for image-only searches and
    // omits image results without it):
    const hasImageWebSearch = openaiTools?.some(
      tool =>
        tool.type === 'web_search' &&
        tool.search_content_types?.includes('image'),
    );

    if (hasImageWebSearch) {
      addInclude('web_search_call.results');
    }

    // when a code interpreter tool is present, automatically include the outputs:
    if (hasOpenAITool('openai.code_interpreter')) {
      addInclude('code_interpreter_call.outputs');
    }

    // store defaults to true in the OpenAI responses API, so check for false exactly:
    if (
      store === false &&
      isReasoningModel &&
      (config.supportsEncryptedReasoningWithPreviousResponseId !== false ||
        openaiOptions?.previousResponseId == null)
    ) {
      addInclude('reasoning.encrypted_content');
    }

    const baseArgs = {
      model: config.requestModelId ?? modelId,
      input,
      temperature,
      top_p: topP,
      max_output_tokens: maxOutputTokens,

      ...((responseFormat?.type === 'json' ||
        requestTextFormat != null ||
        openaiOptions?.textVerbosity) && {
        text: {
          ...(requestTextFormat != null
            ? { format: requestTextFormat }
            : responseFormat?.type === 'json' && {
                format:
                  normalizedResponseFormatSchema != null
                    ? {
                        type: 'json_schema',
                        strict: strictJsonSchema,
                        name: responseFormat.name ?? 'response',
                        description: responseFormat.description,
                        schema: normalizedResponseFormatSchema.schema,
                      }
                    : { type: 'json_object' },
              }),
          ...(openaiOptions?.textVerbosity && {
            verbosity: openaiOptions.textVerbosity,
          }),
        },
      }),

      // provider options:
      conversation: openaiOptions?.conversation,
      max_tool_calls: openaiOptions?.maxToolCalls,
      metadata: openaiOptions?.metadata,
      parallel_tool_calls: openaiOptions?.parallelToolCalls,
      previous_response_id: openaiOptions?.previousResponseId,
      store,
      user: openaiOptions?.user,
      instructions: openaiOptions?.instructions,
      service_tier: openaiOptions?.serviceTier,
      include,
      prompt_cache_key: openaiOptions?.promptCacheKey,
      prompt_cache_options: openaiOptions?.promptCacheOptions && {
        mode: openaiOptions.promptCacheOptions.mode,
        ttl: openaiOptions.promptCacheOptions.ttl,
        prewarm: openaiOptions.promptCacheOptions.prewarm,
        comparison_response_id:
          openaiOptions.promptCacheOptions.comparisonResponseId,
      },
      prompt_cache_retention: openaiOptions?.promptCacheRetention,
      safety_identifier: openaiOptions?.safetyIdentifier,
      top_logprobs: topLogprobs,
      truncation: openaiOptions?.truncation,

      // context management (server-side compaction):
      ...(openaiOptions?.contextManagement && {
        context_management: openaiOptions.contextManagement.map(cm => ({
          type: cm.type,
          compact_threshold: cm.compactThreshold,
        })),
      }),

      // model-specific settings:
      ...(isReasoningModel &&
        (resolvedReasoningEffort != null ||
          resolvedReasoningSummary != null ||
          openaiOptions?.reasoningMode != null ||
          openaiOptions?.reasoningContext != null ||
          persistentReasoning != null) && {
          reasoning: {
            ...(persistentReasoning != null && {
              experimental: { persistent: persistentReasoning },
            }),
            ...(resolvedReasoningEffort != null && {
              effort: resolvedReasoningEffort,
            }),
            ...(resolvedReasoningSummary != null && {
              summary: resolvedReasoningSummary,
            }),
            ...(openaiOptions?.reasoningMode != null && {
              mode: openaiOptions.reasoningMode,
            }),
            ...(openaiOptions?.reasoningContext != null && {
              context: openaiOptions.reasoningContext,
            }),
          },
        }),
    };

    if (
      !modelCapabilities.promptCache.retention &&
      baseArgs.prompt_cache_retention != null
    ) {
      baseArgs.prompt_cache_retention = undefined;
      warnings.push({
        type: 'unsupported',
        feature: 'promptCacheRetention',
        details:
          'promptCacheRetention is not supported by GPT-6 and later models; use promptCacheOptions instead',
      });
    }

    // remove unsupported settings for reasoning models
    // see https://platform.openai.com/docs/guides/reasoning#limitations
    if (isReasoningModel) {
      // Input updates change the effort used to validate sampling parameters.
      let effectiveReasoningEffort = resolvedReasoningEffort;
      for (const item of input) {
        if (item.type === 'configuration_update') {
          effectiveReasoningEffort =
            item.reasoning?.effort ?? effectiveReasoningEffort;
        }
      }

      // supported models allow temperature, topP, and logprobs when reasoning effort is none
      //  https://platform.openai.com/docs/guides/latest-model#gpt-5-1-parameter-compatibility
      if (
        !(
          effectiveReasoningEffort === 'none' &&
          modelCapabilities.reasoning.sampling === 'reasoning-effort-none'
        )
      ) {
        if (baseArgs.temperature != null) {
          baseArgs.temperature = undefined;
          warnings.push({
            type: 'unsupported',
            feature: 'temperature',
            details: 'temperature is not supported for reasoning models',
          });
        }

        if (baseArgs.top_p != null) {
          baseArgs.top_p = undefined;
          warnings.push({
            type: 'unsupported',
            feature: 'topP',
            details: 'topP is not supported for reasoning models',
          });
        }

        if (
          modelCapabilities.endpoints.responses.logprobsRequireNonReasoning &&
          (baseArgs.top_logprobs != null ||
            baseArgs.include?.includes('message.output_text.logprobs'))
        ) {
          baseArgs.top_logprobs = undefined;
          const filteredInclude = baseArgs.include?.filter(
            value => value !== 'message.output_text.logprobs',
          );
          baseArgs.include =
            filteredInclude != null && filteredInclude.length > 0
              ? filteredInclude
              : undefined;
          warnings.push({
            type: 'unsupported',
            feature: 'logprobs',
            details: 'logprobs is not supported for reasoning models',
          });
        }
      }
    } else {
      if (openaiOptions?.reasoningEffort != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'reasoningEffort',
          details: 'reasoningEffort is not supported for non-reasoning models',
        });
      }

      if (openaiOptions?.reasoningSummary != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'reasoningSummary',
          details: 'reasoningSummary is not supported for non-reasoning models',
        });
      }

      if (openaiOptions?.reasoningMode != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'reasoningMode',
          details: 'reasoningMode is not supported for non-reasoning models',
        });
      }

      if (openaiOptions?.reasoningContext != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'reasoningContext',
          details: 'reasoningContext is not supported for non-reasoning models',
        });
      }
    }

    // Validate flex processing support
    if (
      openaiOptions?.serviceTier === 'flex' &&
      !modelCapabilities.serviceTiers.flex
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'serviceTier',
        details:
          'flex processing is only available for o3, o4-mini, and gpt-5 models',
      });
      // Remove from args if not supported
      delete (baseArgs as any).service_tier;
    }

    // Validate priority processing support
    if (
      (openaiOptions?.serviceTier === 'priority' ||
        openaiOptions?.serviceTier === 'fast') &&
      !modelCapabilities.serviceTiers.priority
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'serviceTier',
        details:
          'priority processing is only available for supported models (gpt-4, gpt-5, gpt-5-mini, o3, o4-mini) and requires Enterprise access. gpt-5-nano is not supported',
      });
      // Remove from args if not supported
      delete (baseArgs as any).service_tier;
    }

    const shellToolEnvType = (
      tools?.find(
        tool => tool.type === 'provider' && tool.id === 'openai.shell',
      ) as { args?: { environment?: { type?: string } } } | undefined
    )?.args?.environment?.type;

    const isShellProviderExecuted =
      shellToolEnvType === 'containerAuto' ||
      shellToolEnvType === 'containerReference';

    return {
      webSearchToolName,
      args: withOpenAIResponseRedaction({
        ...baseArgs,
        tools:
          persistentReasoning == null
            ? openaiTools
            : [...(openaiTools ?? []), { type: 'clock' as const }],
        tool_choice: openaiToolChoice,
      }),
      warnings: [...warnings, ...toolWarnings],
      store,
      toolNameMapping,
      providerOptionsName,
      isShellProviderExecuted,
    };
  }

  private getArgs(options: LanguageModelV4CallOptions) {
    return OpenAIResponsesLanguageModel.prepareRequest({
      modelId: this.modelId,
      config: this.config,
      supportsPersistentReasoning: true,
      options,
    });
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const {
      args: body,
      warnings,
      webSearchToolName,
      toolNameMapping,
      providerOptionsName,
      isShellProviderExecuted,
    } = await this.getArgs(options);
    const url = this.config.url({
      path: '/responses',
      modelId: this.config.requestModelId ?? this.modelId,
    });

    const approvalRequestIdToDummyToolCallIdFromPrompt =
      extractApprovalRequestIdToToolCallIdMapping(options.prompt);

    const {
      responseHeaders,
      value: response,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler: openaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        openaiResponsesResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    if (response.error) {
      throw new APICallError({
        message: response.error.message,
        url,
        requestBodyValues: body,
        statusCode: 400,
        responseHeaders,
        responseBody: rawResponse as string,
        isRetryable: false,
      });
    }

    if (response.output == null) {
      const detail = response.incomplete_details?.reason;
      throw new APICallError({
        message: detail
          ? `Responses API returned no output (${detail})`
          : 'Responses API returned no output',
        url,
        requestBodyValues: body,
        statusCode: 500,
        responseHeaders,
        responseBody: rawResponse as string,
        isRetryable: false,
      });
    }

    const content: Array<LanguageModelV4Content> = [];
    let reasoningDeadline: ResponsesProviderMetadata['reasoningDeadline'];
    const logprobs: Array<OpenAIResponsesLogprobs> = [];
    const functionTools =
      options.tools?.filter(
        (tool): tool is LanguageModelV4FunctionTool => tool.type === 'function',
      ) ?? [];
    const hasWebSearchActionSources = response.output.some(
      part =>
        part.type === 'web_search_call' &&
        part.action?.type === 'search' &&
        part.action.sources?.some(source => source.type === 'url'),
    );

    const hasFileSearchResults = response.output.some(
      part =>
        part.type === 'file_search_call' && (part.results?.length ?? 0) > 0,
    );
    const retrievedFileIds = new Set<string>();

    // flag that checks if there have been client-side tool calls (not executed by openai)
    let hasFunctionCall = false;
    const hostedToolSearchCallIds: string[] = [];

    // flag that checks if the model refused to answer:
    let hasRefusal = false;

    let structuredOutputText: string | undefined;

    // map response content to content array
    for (const part of response.output) {
      switch (part.type) {
        case 'reasoning_deadline':
          reasoningDeadline = { deadline: part.deadline, reason: part.reason };
          break;
        case 'current_time_reminder':
        case 'clock_call':
        case 'clock_call_output':
          break;
        case 'reasoning': {
          // when there are no summary parts, we need to add an empty reasoning part:
          if (part.summary.length === 0) {
            part.summary.push({ type: 'summary_text', text: '' });
          }

          for (const summary of part.summary) {
            content.push({
              type: 'reasoning' as const,
              text: summary.text,
              providerMetadata: {
                [providerOptionsName]: {
                  itemId: part.id,
                  reasoningEncryptedContent: part.encrypted_content ?? null,
                } satisfies ResponsesReasoningProviderMetadata,
              },
            });
          }
          break;
        }

        case 'image_generation_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('image_generation'),
            input: '{}',
            providerExecuted: true,
          });

          content.push({
            type: 'tool-result',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('image_generation'),
            result: {
              result: part.result,
            } satisfies InferSchema<typeof imageGenerationOutputSchema>,
          });

          break;
        }

        case 'tool_search_call': {
          const toolCallId = part.call_id ?? part.id;
          const isHosted = part.execution === 'server';

          if (isHosted) {
            hostedToolSearchCallIds.push(toolCallId);
          } else {
            hasFunctionCall = true;
          }

          content.push({
            type: 'tool-call',
            toolCallId,
            toolName: toolNameMapping.toCustomToolName('tool_search'),
            input: JSON.stringify({
              arguments: part.arguments,
              call_id: part.call_id,
            } satisfies InferSchema<typeof toolSearchInputSchema>),
            ...(isHosted ? { providerExecuted: true } : {}),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'tool_search_output': {
          const toolCallId =
            part.call_id ?? hostedToolSearchCallIds.shift() ?? part.id;

          content.push({
            type: 'tool-result',
            toolCallId,
            toolName: toolNameMapping.toCustomToolName('tool_search'),
            result: {
              tools: part.tools,
            } satisfies InferSchema<typeof toolSearchOutputSchema>,
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'video_metadata_call': {
          const isHosted = part.execution === 'server';
          if (!isHosted) {
            hasFunctionCall = true;
          }

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('video_read'),
            input: JSON.stringify(mapVideoMetadataCallInput(part)),
            ...(isHosted ? { providerExecuted: true } : {}),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'video_metadata_call_output': {
          content.push({
            type: 'tool-result',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('video_read'),
            result: mapVideoMetadataCallOutput(part),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'video_read_call': {
          const mappedInput = mapVideoReadCallInput(part);
          const isHosted = mappedInput.execution === 'server';
          if (!isHosted) {
            hasFunctionCall = true;
          }

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('video_read'),
            input: JSON.stringify(mappedInput),
            ...(isHosted ? { providerExecuted: true } : {}),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'video_read_call_output': {
          content.push({
            type: 'tool-result',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('video_read'),
            result: mapVideoReadCallOutput(part),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'local_shell_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('local_shell'),
            input: JSON.stringify({
              action: part.action,
            } satisfies InferSchema<typeof localShellInputSchema>),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'shell_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('shell'),
            input: JSON.stringify({
              action: {
                commands: part.action.commands,
                timeoutMs: part.action.timeout_ms ?? undefined,
                maxOutputLength: part.action.max_output_length ?? undefined,
              },
            } satisfies InferSchema<typeof shellInputSchema>),
            ...(isShellProviderExecuted && { providerExecuted: true }),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'shell_call_output': {
          content.push({
            type: 'tool-result',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('shell'),
            result: {
              ...(part.max_output_length != null && {
                maxOutputLength: part.max_output_length,
              }),
              output: part.output.map(item => ({
                stdout: item.stdout,
                stderr: item.stderr,
                outcome:
                  item.outcome.type === 'exit'
                    ? {
                        type: 'exit' as const,
                        exitCode: item.outcome.exit_code,
                      }
                    : { type: 'timeout' as const },
              })),
            } satisfies InferSchema<typeof shellOutputSchema>,
          });
          break;
        }

        case 'message': {
          // Parse only the last final answer for JSON output, while preserving
          // every message and its metadata in the generated content.
          if (
            options.responseFormat?.type === 'json' &&
            part.phase === 'final_answer'
          ) {
            structuredOutputText = part.content
              .map(contentPart =>
                contentPart.type === 'output_text'
                  ? contentPart.text
                  : contentPart.refusal,
              )
              .join('');
          }

          for (const contentPart of part.content) {
            if (contentPart.type === 'refusal') {
              hasRefusal = true;

              content.push({
                type: 'text',
                text: contentPart.refusal,
                providerMetadata: {
                  [providerOptionsName]: {
                    itemId: part.id,
                    ...(part.phase != null && { phase: part.phase }),
                  } satisfies ResponsesTextProviderMetadata,
                },
              });

              continue;
            }

            if (
              options.providerOptions?.[providerOptionsName]?.logprobs &&
              contentPart.logprobs
            ) {
              logprobs.push(contentPart.logprobs);
            }

            const providerMetadata: SharedV4ProviderMetadata[string] = {
              itemId: part.id,
              ...(part.phase != null && { phase: part.phase }),
              ...(contentPart.annotations.length > 0 && {
                annotations: contentPart.annotations,
              }),
            } satisfies ResponsesTextProviderMetadata;

            content.push({
              type: 'text',
              text: contentPart.text,
              ...(contentPart.annotations.some(
                annotation => annotation.type !== 'file_path',
              ) && {
                citations: mapOpenAIResponsesCitations(
                  contentPart.annotations,
                  providerOptionsName,
                ),
              }),
              providerMetadata: {
                [providerOptionsName]: providerMetadata,
              },
            });

            for (const annotation of contentPart.annotations) {
              // Use citation-derived sources only when retrieval data is unavailable.
              if (
                (annotation.type === 'url_citation' &&
                  hasWebSearchActionSources) ||
                (annotation.type === 'file_citation' && hasFileSearchResults)
              ) {
                continue;
              }
              content.push(
                mapOpenAIResponsesAnnotationSource(
                  annotation,
                  providerOptionsName,
                  this.config.generateId?.() ?? generateId(),
                ),
              );
            }
          }

          break;
        }

        case 'function_call': {
          hasFunctionCall = true;

          const expandedToolCalls = await expandParallelToolCall({
            toolCall: {
              toolCallId: part.call_id,
              toolName: part.name,
              input: part.arguments,
            },
            tools: functionTools,
            providerOptionsName,
            itemId: part.id,
          });

          if (expandedToolCalls != null) {
            content.push(...expandedToolCalls);
            break;
          }

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: part.name,
            input: part.arguments,
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
                ...(part.async != null && { async: part.async }),
                ...(part.namespace != null && { namespace: part.namespace }),
                ...(part.caller != null && {
                  caller:
                    part.caller.type === 'program'
                      ? {
                          type: 'program',
                          callerId: part.caller.caller_id,
                        }
                      : part.caller,
                }),
              } satisfies ResponsesToolCallProviderMetadata,
            },
          });
          break;
        }

        case 'program': {
          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName(
              'programmatic_tool_calling',
            ),
            input: JSON.stringify({
              code: part.code,
              fingerprint: part.fingerprint,
            } satisfies InferSchema<typeof programmaticToolCallingInputSchema>),
            providerExecuted: true,
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });
          break;
        }

        case 'program_output': {
          content.push({
            type: 'tool-result',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName(
              'programmatic_tool_calling',
            ),
            result: {
              result: part.result,
              status: part.status,
            } satisfies InferSchema<typeof programmaticToolCallingOutputSchema>,
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });
          break;
        }

        case 'custom_tool_call': {
          hasFunctionCall = true;
          const toolName = toolNameMapping.toCustomToolName(part.name);

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName,
            input: JSON.stringify(part.input),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
                ...(part.async != null && { async: part.async }),
              } satisfies ResponsesToolCallProviderMetadata,
            },
          });
          break;
        }

        case 'web_search_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName(
              webSearchToolName ?? 'web_search',
            ),
            input: JSON.stringify({}),
            providerExecuted: true,
          });

          content.push({
            type: 'tool-result',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName(
              webSearchToolName ?? 'web_search',
            ),
            ...mapWebSearchResult(part),
          });

          if (part.action?.type === 'search') {
            for (const source of part.action.sources ?? []) {
              if (source.type === 'url') {
                content.push({
                  type: 'source',
                  sourceType: 'url',
                  id: this.config.generateId?.() ?? generateId(),
                  url: source.url,
                });
              }
            }
          }

          break;
        }

        case 'mcp_call': {
          const toolCallId =
            part.approval_request_id != null
              ? (approvalRequestIdToDummyToolCallIdFromPrompt[
                  part.approval_request_id
                ] ?? part.id)
              : part.id;

          const toolName = `mcp.${part.name}`;

          content.push({
            type: 'tool-call',
            toolCallId,
            toolName,
            input: part.arguments,
            providerExecuted: true,
            dynamic: true,
          });

          content.push({
            type: 'tool-result',
            toolCallId,
            toolName,
            result: {
              type: 'call',
              serverLabel: part.server_label,
              name: part.name,
              arguments: part.arguments,
              ...(part.output != null ? { output: part.output } : {}),
              ...(part.error != null
                ? { error: part.error as unknown as JSONValue }
                : {}),
            } satisfies InferSchema<typeof mcpOutputSchema>,
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });
          break;
        }

        case 'mcp_list_tools': {
          // skip
          break;
        }

        case 'mcp_approval_request': {
          const approvalRequestId = part.approval_request_id ?? part.id;
          const dummyToolCallId = this.config.generateId?.() ?? generateId();
          const toolName = `mcp.${part.name}`;

          content.push({
            type: 'tool-call',
            toolCallId: dummyToolCallId,
            toolName,
            input: part.arguments,
            providerExecuted: true,
            dynamic: true,
          });

          content.push({
            type: 'tool-approval-request',
            approvalId: approvalRequestId,
            toolCallId: dummyToolCallId,
          } satisfies LanguageModelV4ToolApprovalRequest);
          break;
        }

        case 'computer_call': {
          if (part.call_id == null) {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName('computer_use'),
              input: '',
              providerExecuted: true,
            });

            content.push({
              type: 'tool-result',
              toolCallId: part.id,
              toolName: toolNameMapping.toCustomToolName('computer_use'),
              result: {
                type: 'computer_use_tool_result',
                status: part.status,
              },
            });
            break;
          }

          hasFunctionCall = true;
          const toolName = toolNameMapping.toCustomToolName('computer');

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName,
            input: JSON.stringify(mapComputerCallInput(part)),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });
          break;
        }

        case 'file_search_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('file_search'),
            input: '{}',
            providerExecuted: true,
          });

          content.push({
            type: 'tool-result',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('file_search'),
            result: {
              queries: part.queries,
              results:
                part.results?.map(result => ({
                  attributes: result.attributes,
                  fileId: result.file_id,
                  filename: result.filename,
                  score: result.score,
                  text: result.text,
                })) ?? null,
            } satisfies InferSchema<typeof fileSearchOutputSchema>,
          });
          for (const result of part.results ?? []) {
            if (retrievedFileIds.has(result.file_id)) {
              continue;
            }
            retrievedFileIds.add(result.file_id);
            content.push({
              type: 'source',
              sourceType: 'document',
              id: this.config.generateId?.() ?? generateId(),
              mediaType: 'text/plain',
              title: result.filename,
              filename: result.filename,
              providerMetadata: {
                [providerOptionsName]: {
                  type: 'file_search',
                  fileId: result.file_id,
                },
              },
            });
          }
          break;
        }

        case 'code_interpreter_call': {
          content.push({
            type: 'tool-call',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('code_interpreter'),
            input: JSON.stringify({
              code: part.code,
              containerId: part.container_id,
            } satisfies InferSchema<typeof codeInterpreterInputSchema>),
            providerExecuted: true,
          });

          content.push({
            type: 'tool-result',
            toolCallId: part.id,
            toolName: toolNameMapping.toCustomToolName('code_interpreter'),
            result: {
              outputs: part.outputs,
            } satisfies InferSchema<typeof codeInterpreterOutputSchema>,
          });
          break;
        }

        case 'apply_patch_call': {
          hasFunctionCall = true;

          content.push({
            type: 'tool-call',
            toolCallId: part.call_id,
            toolName: toolNameMapping.toCustomToolName('apply_patch'),
            input: JSON.stringify({
              callId: part.call_id,
              operation: part.operation,
            } satisfies InferSchema<typeof applyPatchInputSchema>),
            providerMetadata: {
              [providerOptionsName]: {
                itemId: part.id,
              },
            },
          });

          break;
        }

        case 'compaction': {
          content.push({
            type: 'custom',
            kind: 'openai.compaction',
            providerMetadata: {
              [providerOptionsName]: {
                type: 'compaction',
                itemId: part.id,
                encryptedContent: part.encrypted_content,
              } satisfies ResponsesCompactionProviderMetadata,
            },
          });
          break;
        }
      }
    }

    const providerMetadata: SharedV4ProviderMetadata = {
      [providerOptionsName]: {
        responseId: response.id,
        ...(reasoningDeadline != null ? { reasoningDeadline } : {}),
        ...(logprobs.length > 0 ? { logprobs } : {}),
        ...(typeof response.service_tier === 'string'
          ? { serviceTier: response.service_tier }
          : {}),
        ...(response.reasoning?.context != null
          ? { reasoningContext: response.reasoning.context }
          : {}),
        ...(response.prompt_cache_diagnostics != null
          ? { promptCacheDiagnostics: response.prompt_cache_diagnostics }
          : {}),
        ...(response.input_transformations != null
          ? { inputTransformations: response.input_transformations }
          : {}),
      } satisfies ResponsesProviderMetadata,
    };

    const usage = response.usage!; // defined when there is no error

    return {
      content,
      ...(structuredOutputText !== undefined && { structuredOutputText }),
      finishReason: {
        unified: mapOpenAIResponseFinishReason({
          finishReason: response.incomplete_details?.reason,
          hasFunctionCall,
          hasRefusal,
        }),
        raw: response.incomplete_details?.reason ?? undefined,
      },
      usage: convertOpenAIResponsesUsage(usage),
      request: { body },
      response: {
        id: response.id,
        timestamp: new Date(response.created_at! * 1000),
        modelId: response.model,
        headers: responseHeaders,
        body: withOpenAIResponseRedaction(rawResponse),
      },
      providerMetadata,
      warnings,
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const {
      args: body,
      warnings,
      webSearchToolName,
      toolNameMapping,
      store,
      providerOptionsName,
      isShellProviderExecuted,
    } = await this.getArgs(options);

    const url = this.config.url({
      path: '/responses',
      modelId: this.config.requestModelId ?? this.modelId,
    });

    const { responseHeaders, value: response } = await postJsonToApi({
      url,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: withOpenAIResponseRedaction({
        ...body,
        stream: true,
      }),
      failedResponseHandler: openaiFailedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(
        openaiResponsesChunkSchema,
        { maxEventSize: MAX_RESPONSES_EVENT_SIZE },
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const checkedResponse = await throwIfOpenAIStreamErrorBeforeOutput({
      stream: response,
      getError: chunk =>
        isErrorChunk(chunk) ||
        (isResponseFailedChunk(chunk) && chunk.response.error != null)
          ? chunk
          : undefined,
      isOutputChunk: isResponseOutputChunk,
      isAcceptedChunk: isResponseInProgressChunk,
      url,
      requestBodyValues: body,
      responseHeaders,
    });

    const self = this;

    const approvalRequestIdToDummyToolCallIdFromPrompt =
      extractApprovalRequestIdToToolCallIdMapping(options.prompt);

    const functionTools =
      options.tools?.filter(
        (tool): tool is LanguageModelV4FunctionTool => tool.type === 'function',
      ) ?? [];

    const approvalRequestIdToDummyToolCallIdFromStream = new Map<
      string,
      string
    >();

    // A clean end without the provider's completion signal is interrupted.
    let finishReason: LanguageModelV4FinishReason = {
      unified: 'interrupted',
      raw: undefined,
    };
    let usage: OpenAIResponsesUsage | undefined = undefined;
    const logprobs: Array<OpenAIResponsesLogprobs> = [];
    let responseId: string | null = null;

    const ongoingToolCalls: Record<
      number,
      | {
          toolName: string;
          toolCallId: string;
          codeInterpreter?: {
            containerId: string;
          };
          applyPatch?: {
            hasDiff: boolean;
            endEmitted: boolean;
          };
          toolSearchExecution?: 'server' | 'client';
          suppressInputStreaming?: boolean;
          bufferedInputDeltas?: string[];
          async?: boolean | null;
        }
      | undefined
    > = {};

    // set annotations in 'text-end' part providerMetadata.
    let ongoingAnnotations: Array<
      Extract<
        OpenAIResponsesChunk,
        { type: 'response.output_text.annotation.added' }
      >['annotation']
    > = [];
    let hasWebSearchActionSources = false;
    let hasFileSearchResults = false;
    const retrievedFileIds = new Set<string>();
    const fallbackAnnotations: typeof ongoingAnnotations = [];

    // track the phase of the current message being streamed
    let activeMessagePhase: 'commentary' | 'final_answer' | undefined;

    // flag that checks if there have been client-side tool calls (not executed by openai)
    let hasFunctionCall = false;

    // flag that checks if the model refused to answer:
    let hasRefusal = false;

    const activeReasoning: Record<
      string,
      {
        encryptedContent?: string | null;
        // summary index as string to reasoning part state:
        summaryParts: Record<string, 'active' | 'can-conclude' | 'concluded'>;
      }
    > = {};

    // OpenAI-compatible providers can rotate opaque item ids between events.
    // output_index remains stable for the lifetime of an output item.
    const activeOutputItemIds: Record<number, string | undefined> = {};
    const resolveOutputItemId = ({
      itemId,
      outputIndex,
    }: {
      itemId: string;
      outputIndex?: number | null;
    }) =>
      outputIndex == null
        ? itemId
        : (activeOutputItemIds[outputIndex] ?? itemId);

    let serviceTier: string | undefined;
    let reasoningContext: ResponsesProviderMetadata['reasoningContext'];
    let reasoningDeadline: ResponsesProviderMetadata['reasoningDeadline'];
    let promptCacheDiagnostics: ResponsesProviderMetadata['promptCacheDiagnostics'];
    let inputTransformations: ResponsesProviderMetadata['inputTransformations'];
    const hostedToolSearchCallIds: string[] = [];
    let encounteredStreamError = false;

    const result = {
      stream: checkedResponse.pipeThrough(
        new TransformStream<
          ParseResult<OpenAIResponsesChunk>,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // handle failed chunk parsing / validation:
            if (!chunk.success) {
              const error = isOpenAIChatCompletionChunk(chunk.rawValue)
                ? createOpenAIResponsesChatCompletionsMismatchError({
                    value: chunk.rawValue,
                    cause: chunk.error,
                    url,
                    requestBodyValues: body,
                    responseHeaders,
                  })
                : chunk.error;

              encounteredStreamError = true;
              finishReason = { unified: 'error', raw: undefined };
              controller.enqueue({ type: 'error', error });
              return;
            }

            const value = chunk.value;

            if (isResponseOutputItemAddedChunk(value)) {
              if (value.item.type === 'function_call') {
                const suppressInputStreaming = isUndeclaredParallelToolCall({
                  toolName: value.item.name,
                  tools: functionTools,
                });

                ongoingToolCalls[value.output_index] = {
                  toolName: value.item.name,
                  toolCallId: value.item.call_id,
                  suppressInputStreaming,
                  bufferedInputDeltas: suppressInputStreaming ? [] : undefined,
                  async: value.item.async,
                };

                if (!suppressInputStreaming) {
                  controller.enqueue({
                    type: 'tool-input-start',
                    id: value.item.call_id,
                    toolName: value.item.name,
                  });
                }
              } else if (value.item.type === 'custom_tool_call') {
                const toolName = toolNameMapping.toCustomToolName(
                  value.item.name,
                );
                ongoingToolCalls[value.output_index] = {
                  toolName,
                  toolCallId: value.item.call_id,
                  async: value.item.async,
                };

                controller.enqueue({
                  type: 'tool-input-start',
                  id: value.item.call_id,
                  toolName,
                  inputEncoding: 'text',
                });
              } else if (value.item.type === 'web_search_call') {
                ongoingToolCalls[value.output_index] = {
                  toolName: toolNameMapping.toCustomToolName(
                    webSearchToolName ?? 'web_search',
                  ),
                  toolCallId: value.item.id,
                };

                controller.enqueue({
                  type: 'tool-input-start',
                  id: value.item.id,
                  toolName: toolNameMapping.toCustomToolName(
                    webSearchToolName ?? 'web_search',
                  ),
                  providerExecuted: true,
                });

                controller.enqueue({
                  type: 'tool-input-end',
                  id: value.item.id,
                });

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.id,
                  toolName: toolNameMapping.toCustomToolName(
                    webSearchToolName ?? 'web_search',
                  ),
                  input: JSON.stringify({}),
                  providerExecuted: true,
                });
              } else if (value.item.type === 'computer_call') {
                const toolCallId = value.item.call_id ?? value.item.id;
                ongoingToolCalls[value.output_index] = {
                  toolName: toolNameMapping.toCustomToolName('computer'),
                  toolCallId,
                };

                controller.enqueue({
                  type: 'tool-input-start',
                  id: toolCallId,
                  toolName: toolNameMapping.toCustomToolName('computer'),
                });
              } else if (value.item.type === 'code_interpreter_call') {
                ongoingToolCalls[value.output_index] = {
                  toolName:
                    toolNameMapping.toCustomToolName('code_interpreter'),
                  toolCallId: value.item.id,
                  codeInterpreter: {
                    containerId: value.item.container_id,
                  },
                };

                controller.enqueue({
                  type: 'tool-input-start',
                  id: value.item.id,
                  toolName:
                    toolNameMapping.toCustomToolName('code_interpreter'),
                  providerExecuted: true,
                });

                controller.enqueue({
                  type: 'tool-input-delta',
                  id: value.item.id,
                  delta: `{"containerId":"${value.item.container_id}","code":"`,
                });
              } else if (value.item.type === 'file_search_call') {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.id,
                  toolName: toolNameMapping.toCustomToolName('file_search'),
                  input: '{}',
                  providerExecuted: true,
                });
              } else if (value.item.type === 'image_generation_call') {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.id,
                  toolName:
                    toolNameMapping.toCustomToolName('image_generation'),
                  input: '{}',
                  providerExecuted: true,
                });
              } else if (value.item.type === 'tool_search_call') {
                const toolCallId = value.item.id;
                const toolName =
                  toolNameMapping.toCustomToolName('tool_search');
                const isHosted = value.item.execution === 'server';

                ongoingToolCalls[value.output_index] = {
                  toolName,
                  toolCallId,
                  toolSearchExecution: value.item.execution ?? 'server',
                };

                if (isHosted) {
                  controller.enqueue({
                    type: 'tool-input-start',
                    id: toolCallId,
                    toolName,
                    providerExecuted: true,
                  });
                }
              } else if (value.item.type === 'tool_search_output') {
                // handled on output_item.done so we can pair it with the call
              } else if (
                value.item.type === 'video_metadata_call' ||
                value.item.type === 'video_metadata_call_output' ||
                value.item.type === 'video_read_call' ||
                value.item.type === 'video_read_call_output'
              ) {
                // handled on output_item.done with the finalized item fields
              } else if (
                value.item.type === 'mcp_call' ||
                value.item.type === 'mcp_list_tools' ||
                value.item.type === 'mcp_approval_request'
              ) {
                // Emit MCP tool-call/approval parts on output_item.done instead, so we can:
                // - alias mcp_call IDs when an approval_request_id is present
                // - emit a proper tool-approval-request part for MCP approvals
              } else if (value.item.type === 'apply_patch_call') {
                const { call_id: callId, operation } = value.item;

                ongoingToolCalls[value.output_index] = {
                  toolName: toolNameMapping.toCustomToolName('apply_patch'),
                  toolCallId: callId,
                  applyPatch: {
                    // delete_file doesn't have diff
                    hasDiff: operation.type === 'delete_file',
                    endEmitted: operation.type === 'delete_file',
                  },
                };

                controller.enqueue({
                  type: 'tool-input-start',
                  id: callId,
                  toolName: toolNameMapping.toCustomToolName('apply_patch'),
                });

                if (operation.type === 'delete_file') {
                  const inputString = JSON.stringify({
                    callId,
                    operation,
                  } satisfies InferSchema<typeof applyPatchInputSchema>);

                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: callId,
                    delta: inputString,
                  });

                  controller.enqueue({
                    type: 'tool-input-end',
                    id: callId,
                  });
                } else {
                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: callId,
                    delta: `{"callId":"${escapeJSONDelta(callId)}","operation":{"type":"${escapeJSONDelta(operation.type)}","path":"${escapeJSONDelta(operation.path)}","diff":"`,
                  });
                }
              } else if (value.item.type === 'shell_call') {
                ongoingToolCalls[value.output_index] = {
                  toolName: toolNameMapping.toCustomToolName('shell'),
                  toolCallId: value.item.call_id,
                };
              } else if (value.item.type === 'shell_call_output') {
                // shell_call_output is handled in output_item.done
              } else if (value.item.type === 'message') {
                activeOutputItemIds[value.output_index] = value.item.id;
                ongoingAnnotations = [];
                activeMessagePhase = value.item.phase ?? undefined;
                controller.enqueue({
                  type: 'text-start',
                  id: value.item.id,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                      ...(value.item.phase != null && {
                        phase: value.item.phase,
                      }),
                    },
                  },
                });
              } else if (
                isResponseOutputItemAddedChunk(value) &&
                value.item.type === 'reasoning'
              ) {
                activeOutputItemIds[value.output_index] = value.item.id;
                activeReasoning[value.item.id] = {
                  encryptedContent: value.item.encrypted_content,
                  summaryParts: { 0: 'active' },
                };

                controller.enqueue({
                  type: 'reasoning-start',
                  id: `${value.item.id}:0`,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                      reasoningEncryptedContent:
                        value.item.encrypted_content ?? null,
                    } satisfies ResponsesReasoningProviderMetadata,
                  },
                });
              }
            } else if (isResponseOutputItemDoneChunk(value)) {
              if (value.item.type === 'reasoning_deadline') {
                reasoningDeadline = {
                  deadline: value.item.deadline,
                  reason: value.item.reason,
                };
              }
              if (value.item.type === 'message') {
                const itemId = resolveOutputItemId({
                  itemId: value.item.id,
                  outputIndex: value.output_index,
                });
                const phase = value.item.phase ?? activeMessagePhase;
                activeMessagePhase = undefined;
                controller.enqueue({
                  type: 'text-end',
                  id: itemId,
                  ...(ongoingAnnotations.some(
                    annotation => annotation.type !== 'file_path',
                  ) && {
                    citations: mapOpenAIResponsesCitations(
                      ongoingAnnotations,
                      providerOptionsName,
                    ),
                  }),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId,
                      ...(phase != null && { phase }),
                      ...(ongoingAnnotations.length > 0 && {
                        annotations: ongoingAnnotations,
                      }),
                    } satisfies ResponsesTextProviderMetadata,
                  },
                });
                activeOutputItemIds[value.output_index] = undefined;
              } else if (value.item.type === 'function_call') {
                const item = value.item;
                const ongoingToolCall = ongoingToolCalls[value.output_index];
                ongoingToolCalls[value.output_index] = undefined;
                hasFunctionCall = true;

                const suppressInputStreaming =
                  ongoingToolCall?.suppressInputStreaming ??
                  isUndeclaredParallelToolCall({
                    toolName: item.name,
                    tools: functionTools,
                  });

                const enqueueUnexpandedToolCall = () => {
                  if (suppressInputStreaming) {
                    controller.enqueue({
                      type: 'tool-input-start',
                      id: item.call_id,
                      toolName: item.name,
                    });

                    const bufferedInputDeltas =
                      ongoingToolCall?.bufferedInputDeltas ?? [];

                    if (bufferedInputDeltas.length > 0) {
                      for (const delta of bufferedInputDeltas) {
                        controller.enqueue({
                          type: 'tool-input-delta',
                          id: item.call_id,
                          delta,
                        });
                      }
                    } else if (item.arguments.length > 0) {
                      controller.enqueue({
                        type: 'tool-input-delta',
                        id: item.call_id,
                        delta: item.arguments,
                      });
                    }
                  }

                  controller.enqueue({
                    type: 'tool-input-end',
                    id: item.call_id,
                    ...(item.namespace != null && {
                      providerMetadata: {
                        [providerOptionsName]: {
                          namespace: item.namespace,
                        },
                      },
                    }),
                  });

                  controller.enqueue({
                    type: 'tool-call',
                    toolCallId: item.call_id,
                    toolName: item.name,
                    input: item.arguments,
                    providerMetadata: {
                      [providerOptionsName]: {
                        itemId: item.id,
                        ...(item.async != null
                          ? { async: item.async }
                          : ongoingToolCall?.async != null
                            ? { async: ongoingToolCall.async }
                            : {}),
                        ...(item.namespace != null && {
                          namespace: item.namespace,
                        }),
                        ...(item.caller != null && {
                          caller:
                            item.caller.type === 'program'
                              ? {
                                  type: 'program',
                                  callerId: item.caller.caller_id,
                                }
                              : item.caller,
                        }),
                      } satisfies ResponsesToolCallProviderMetadata,
                    },
                  });
                };

                if (!suppressInputStreaming) {
                  enqueueUnexpandedToolCall();
                  return;
                }

                return expandParallelToolCall({
                  toolCall: {
                    toolCallId: item.call_id,
                    toolName: item.name,
                    input: item.arguments,
                  },
                  tools: functionTools,
                  providerOptionsName,
                  itemId: item.id,
                }).then(expandedToolCalls => {
                  if (expandedToolCalls == null) {
                    enqueueUnexpandedToolCall();
                    return;
                  }

                  for (const toolCall of expandedToolCalls) {
                    controller.enqueue({
                      type: 'tool-input-start',
                      id: toolCall.toolCallId,
                      toolName: toolCall.toolName,
                    });
                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: toolCall.toolCallId,
                      delta: toolCall.input,
                    });
                    controller.enqueue({
                      type: 'tool-input-end',
                      id: toolCall.toolCallId,
                    });
                    controller.enqueue(toolCall);
                  }
                });
              } else if (value.item.type === 'program') {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName(
                    'programmatic_tool_calling',
                  ),
                  input: JSON.stringify({
                    code: value.item.code,
                    fingerprint: value.item.fingerprint,
                  } satisfies InferSchema<
                    typeof programmaticToolCallingInputSchema
                  >),
                  providerExecuted: true,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'program_output') {
                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName(
                    'programmatic_tool_calling',
                  ),
                  result: {
                    result: value.item.result,
                    status: value.item.status,
                  } satisfies InferSchema<
                    typeof programmaticToolCallingOutputSchema
                  >,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'custom_tool_call') {
                const ongoingToolCall = ongoingToolCalls[value.output_index];
                ongoingToolCalls[value.output_index] = undefined;
                hasFunctionCall = true;
                const toolName = toolNameMapping.toCustomToolName(
                  value.item.name,
                );

                controller.enqueue({
                  type: 'tool-input-end',
                  id: value.item.call_id,
                });

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName,
                  input: JSON.stringify(value.item.input),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                      ...(value.item.async != null
                        ? { async: value.item.async }
                        : ongoingToolCall?.async != null
                          ? { async: ongoingToolCall.async }
                          : {}),
                    } satisfies ResponsesToolCallProviderMetadata,
                  },
                });
              } else if (value.item.type === 'web_search_call') {
                ongoingToolCalls[value.output_index] = undefined;

                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.id,
                  toolName: toolNameMapping.toCustomToolName(
                    webSearchToolName ?? 'web_search',
                  ),
                  ...mapWebSearchResult(value.item),
                });

                if (value.item.action?.type === 'search') {
                  for (const source of value.item.action.sources ?? []) {
                    if (source.type === 'url') {
                      hasWebSearchActionSources = true;
                      controller.enqueue({
                        type: 'source',
                        sourceType: 'url',
                        id: self.config.generateId?.() ?? generateId(),
                        url: source.url,
                      });
                    }
                  }
                }
              } else if (value.item.type === 'computer_call') {
                ongoingToolCalls[value.output_index] = undefined;

                if (value.item.call_id == null) {
                  controller.enqueue({
                    type: 'tool-input-end',
                    id: value.item.id,
                  });
                  controller.enqueue({
                    type: 'tool-call',
                    toolCallId: value.item.id,
                    toolName: toolNameMapping.toCustomToolName('computer_use'),
                    input: '',
                    providerExecuted: true,
                  });
                  controller.enqueue({
                    type: 'tool-result',
                    toolCallId: value.item.id,
                    toolName: toolNameMapping.toCustomToolName('computer_use'),
                    result: {
                      type: 'computer_use_tool_result',
                      status: value.item.status,
                    },
                  });
                  return;
                }

                hasFunctionCall = true;
                const toolName = toolNameMapping.toCustomToolName('computer');
                const input = JSON.stringify(mapComputerCallInput(value.item));

                controller.enqueue({
                  type: 'tool-input-delta',
                  id: value.item.call_id,
                  delta: input,
                });

                controller.enqueue({
                  type: 'tool-input-end',
                  id: value.item.call_id,
                });

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName,
                  input,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'file_search_call') {
                ongoingToolCalls[value.output_index] = undefined;

                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.id,
                  toolName: toolNameMapping.toCustomToolName('file_search'),
                  result: {
                    queries: value.item.queries,
                    results:
                      value.item.results?.map(result => ({
                        attributes: result.attributes,
                        fileId: result.file_id,
                        filename: result.filename,
                        score: result.score,
                        text: result.text,
                      })) ?? null,
                  } satisfies InferSchema<typeof fileSearchOutputSchema>,
                });
                for (const result of value.item.results ?? []) {
                  hasFileSearchResults = true;
                  if (retrievedFileIds.has(result.file_id)) {
                    continue;
                  }
                  retrievedFileIds.add(result.file_id);
                  controller.enqueue({
                    type: 'source',
                    sourceType: 'document',
                    id: self.config.generateId?.() ?? generateId(),
                    mediaType: 'text/plain',
                    title: result.filename,
                    filename: result.filename,
                    providerMetadata: {
                      [providerOptionsName]: {
                        type: 'file_search',
                        fileId: result.file_id,
                      },
                    },
                  });
                }
              } else if (value.item.type === 'code_interpreter_call') {
                ongoingToolCalls[value.output_index] = undefined;

                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.id,
                  toolName:
                    toolNameMapping.toCustomToolName('code_interpreter'),
                  result: {
                    outputs: value.item.outputs,
                  } satisfies InferSchema<typeof codeInterpreterOutputSchema>,
                });
              } else if (value.item.type === 'image_generation_call') {
                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.id,
                  toolName:
                    toolNameMapping.toCustomToolName('image_generation'),
                  result: {
                    result: value.item.result,
                  } satisfies InferSchema<typeof imageGenerationOutputSchema>,
                });
              } else if (value.item.type === 'tool_search_call') {
                const toolCall = ongoingToolCalls[value.output_index];
                const isHosted = value.item.execution === 'server';

                if (toolCall != null) {
                  const toolCallId = isHosted
                    ? toolCall.toolCallId
                    : (value.item.call_id ?? value.item.id);

                  if (isHosted) {
                    hostedToolSearchCallIds.push(toolCallId);
                  } else {
                    hasFunctionCall = true;
                    controller.enqueue({
                      type: 'tool-input-start',
                      id: toolCallId,
                      toolName: toolCall.toolName,
                    });
                  }

                  controller.enqueue({
                    type: 'tool-input-end',
                    id: toolCallId,
                  });

                  controller.enqueue({
                    type: 'tool-call',
                    toolCallId,
                    toolName: toolCall.toolName,
                    input: JSON.stringify({
                      arguments: value.item.arguments,
                      call_id: isHosted ? null : toolCallId,
                    } satisfies InferSchema<typeof toolSearchInputSchema>),
                    ...(isHosted ? { providerExecuted: true } : {}),
                    providerMetadata: {
                      [providerOptionsName]: {
                        itemId: value.item.id,
                      },
                    },
                  });
                }

                ongoingToolCalls[value.output_index] = undefined;
              } else if (value.item.type === 'tool_search_output') {
                const toolCallId =
                  value.item.call_id ??
                  hostedToolSearchCallIds.shift() ??
                  value.item.id;

                controller.enqueue({
                  type: 'tool-result',
                  toolCallId,
                  toolName: toolNameMapping.toCustomToolName('tool_search'),
                  result: {
                    tools: value.item.tools,
                  } satisfies InferSchema<typeof toolSearchOutputSchema>,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'video_metadata_call') {
                const toolName = toolNameMapping.toCustomToolName('video_read');
                const mappedInput = mapVideoMetadataCallInput(value.item);
                const input = JSON.stringify(mappedInput);
                const isHosted = mappedInput.execution === 'server';
                if (!isHosted) {
                  hasFunctionCall = true;
                }

                controller.enqueue({
                  type: 'tool-input-start',
                  id: value.item.call_id,
                  toolName,
                  ...(isHosted ? { providerExecuted: true } : {}),
                });
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: value.item.call_id,
                  delta: input,
                });
                controller.enqueue({
                  type: 'tool-input-end',
                  id: value.item.call_id,
                });
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName,
                  input,
                  ...(isHosted ? { providerExecuted: true } : {}),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'video_metadata_call_output') {
                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName('video_read'),
                  result: mapVideoMetadataCallOutput(value.item),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'video_read_call') {
                const toolName = toolNameMapping.toCustomToolName('video_read');
                const mappedInput = mapVideoReadCallInput(value.item);
                const input = JSON.stringify(mappedInput);
                const isHosted = mappedInput.execution === 'server';
                if (!isHosted) {
                  hasFunctionCall = true;
                }

                controller.enqueue({
                  type: 'tool-input-start',
                  id: value.item.call_id,
                  toolName,
                  ...(isHosted ? { providerExecuted: true } : {}),
                });
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: value.item.call_id,
                  delta: input,
                });
                controller.enqueue({
                  type: 'tool-input-end',
                  id: value.item.call_id,
                });
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName,
                  input,
                  ...(isHosted ? { providerExecuted: true } : {}),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'video_read_call_output') {
                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName('video_read'),
                  result: mapVideoReadCallOutput(value.item),
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'mcp_call') {
                ongoingToolCalls[value.output_index] = undefined;

                const approvalRequestId =
                  value.item.approval_request_id ?? undefined;

                // when MCP tools require approval, we track them with our own
                // tool call IDs and then map OpenAI's approval_request_id back to our ID so results match.
                const aliasedToolCallId =
                  approvalRequestId != null
                    ? (approvalRequestIdToDummyToolCallIdFromStream.get(
                        approvalRequestId,
                      ) ??
                      approvalRequestIdToDummyToolCallIdFromPrompt[
                        approvalRequestId
                      ] ??
                      value.item.id)
                    : value.item.id;

                const toolName = `mcp.${value.item.name}`;

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: aliasedToolCallId,
                  toolName,
                  input: value.item.arguments,
                  providerExecuted: true,
                  dynamic: true,
                });

                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: aliasedToolCallId,
                  toolName,
                  result: {
                    type: 'call',
                    serverLabel: value.item.server_label,
                    name: value.item.name,
                    arguments: value.item.arguments,
                    ...(value.item.output != null
                      ? { output: value.item.output }
                      : {}),
                    ...(value.item.error != null
                      ? { error: value.item.error as unknown as JSONValue }
                      : {}),
                  } satisfies InferSchema<typeof mcpOutputSchema>,
                  providerMetadata: {
                    [providerOptionsName]: {
                      itemId: value.item.id,
                    },
                  },
                });
              } else if (value.item.type === 'mcp_list_tools') {
                // Skip listTools - we don't expose this to the UI or send it back
                ongoingToolCalls[value.output_index] = undefined;

                // skip
              } else if (value.item.type === 'apply_patch_call') {
                const toolCall = ongoingToolCalls[value.output_index];
                if (
                  toolCall?.applyPatch &&
                  !toolCall.applyPatch.endEmitted &&
                  value.item.operation.type !== 'delete_file'
                ) {
                  if (!toolCall.applyPatch.hasDiff) {
                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: toolCall.toolCallId,
                      delta: escapeJSONDelta(value.item.operation.diff),
                    });
                  }

                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: toolCall.toolCallId,
                    delta: '"}}',
                  });

                  controller.enqueue({
                    type: 'tool-input-end',
                    id: toolCall.toolCallId,
                  });

                  toolCall.applyPatch.endEmitted = true;
                }

                // Emit the final tool-call with complete diff when status is 'completed'
                if (toolCall && value.item.status === 'completed') {
                  hasFunctionCall = true;

                  controller.enqueue({
                    type: 'tool-call',
                    toolCallId: toolCall.toolCallId,
                    toolName: toolNameMapping.toCustomToolName('apply_patch'),
                    input: JSON.stringify({
                      callId: value.item.call_id,
                      operation: value.item.operation,
                    } satisfies InferSchema<typeof applyPatchInputSchema>),
                    providerMetadata: {
                      [providerOptionsName]: {
                        itemId: value.item.id,
                      },
                    },
                  });
                }

                ongoingToolCalls[value.output_index] = undefined;
              } else if (value.item.type === 'mcp_approval_request') {
                ongoingToolCalls[value.output_index] = undefined;

                const dummyToolCallId =
                  self.config.generateId?.() ?? generateId();
                const approvalRequestId =
                  value.item.approval_request_id ?? value.item.id;
                approvalRequestIdToDummyToolCallIdFromStream.set(
                  approvalRequestId,
                  dummyToolCallId,
                );

                const toolName = `mcp.${value.item.name}`;

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: dummyToolCallId,
                  toolName,
                  input: value.item.arguments,
                  providerExecuted: true,
                  dynamic: true,
                });

                controller.enqueue({
                  type: 'tool-approval-request',
                  approvalId: approvalRequestId,
                  toolCallId: dummyToolCallId,
                });
              } else if (value.item.type === 'local_shell_call') {
                ongoingToolCalls[value.output_index] = undefined;

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName('local_shell'),
                  input: JSON.stringify({
                    action: {
                      type: 'exec',
                      command: value.item.action.command,
                      timeoutMs: value.item.action.timeout_ms,
                      user: value.item.action.user,
                      workingDirectory: value.item.action.working_directory,
                      env: value.item.action.env,
                    },
                  } satisfies InferSchema<typeof localShellInputSchema>),
                  providerMetadata: {
                    [providerOptionsName]: { itemId: value.item.id },
                  },
                });
              } else if (value.item.type === 'shell_call') {
                ongoingToolCalls[value.output_index] = undefined;

                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName('shell'),
                  input: JSON.stringify({
                    action: {
                      commands: value.item.action.commands,
                      timeoutMs: value.item.action.timeout_ms ?? undefined,
                      maxOutputLength:
                        value.item.action.max_output_length ?? undefined,
                    },
                  } satisfies InferSchema<typeof shellInputSchema>),
                  ...(isShellProviderExecuted && {
                    providerExecuted: true,
                  }),
                  providerMetadata: {
                    [providerOptionsName]: { itemId: value.item.id },
                  },
                });
              } else if (value.item.type === 'shell_call_output') {
                controller.enqueue({
                  type: 'tool-result',
                  toolCallId: value.item.call_id,
                  toolName: toolNameMapping.toCustomToolName('shell'),
                  result: {
                    ...(value.item.max_output_length != null && {
                      maxOutputLength: value.item.max_output_length,
                    }),
                    output: value.item.output.map(
                      (item: {
                        stdout: string;
                        stderr: string;
                        outcome:
                          | { type: 'exit'; exit_code: number }
                          | { type: 'timeout' };
                      }) => ({
                        stdout: item.stdout,
                        stderr: item.stderr,
                        outcome:
                          item.outcome.type === 'exit'
                            ? {
                                type: 'exit' as const,
                                exitCode: item.outcome.exit_code,
                              }
                            : { type: 'timeout' as const },
                      }),
                    ),
                  } satisfies InferSchema<typeof shellOutputSchema>,
                });
              } else if (value.item.type === 'reasoning') {
                const itemId = resolveOutputItemId({
                  itemId: value.item.id,
                  outputIndex: value.output_index,
                });
                const activeReasoningPart = activeReasoning[itemId];

                if (activeReasoningPart != null) {
                  // get all active or can-conclude summary parts' ids
                  // to conclude ongoing reasoning parts:
                  const summaryPartIndices = Object.entries(
                    activeReasoningPart.summaryParts,
                  )
                    .filter(
                      ([_, status]) =>
                        status === 'active' || status === 'can-conclude',
                    )
                    .map(([summaryIndex]) => summaryIndex);

                  for (const summaryIndex of summaryPartIndices) {
                    controller.enqueue({
                      type: 'reasoning-end',
                      id: `${itemId}:${summaryIndex}`,
                      providerMetadata: {
                        [providerOptionsName]: {
                          itemId,
                          reasoningEncryptedContent:
                            value.item.encrypted_content ?? null,
                        } satisfies ResponsesReasoningProviderMetadata,
                      },
                    });
                  }

                  delete activeReasoning[itemId];
                }
                activeOutputItemIds[value.output_index] = undefined;
              } else if (value.item.type === 'compaction') {
                controller.enqueue({
                  type: 'custom',
                  kind: 'openai.compaction',
                  providerMetadata: {
                    [providerOptionsName]: {
                      type: 'compaction',
                      itemId: value.item.id,
                      encryptedContent: value.item.encrypted_content,
                    } satisfies ResponsesCompactionProviderMetadata,
                  },
                });
              }
            } else if (isResponseFunctionCallArgumentsDeltaChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall != null) {
                if (toolCall.suppressInputStreaming) {
                  toolCall.bufferedInputDeltas?.push(value.delta);
                } else {
                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: toolCall.toolCallId,
                    delta: value.delta,
                  });
                }
              }
            } else if (isResponseCustomToolCallInputDeltaChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall != null) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta: value.delta,
                });
              }
            } else if (isResponseApplyPatchCallOperationDiffDeltaChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall?.applyPatch) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta: escapeJSONDelta(value.delta),
                });

                toolCall.applyPatch.hasDiff = true;
              }
            } else if (isResponseApplyPatchCallOperationDiffDoneChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall?.applyPatch && !toolCall.applyPatch.endEmitted) {
                if (!toolCall.applyPatch.hasDiff) {
                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: toolCall.toolCallId,
                    delta: escapeJSONDelta(value.diff),
                  });

                  toolCall.applyPatch.hasDiff = true;
                }

                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta: '"}}',
                });

                controller.enqueue({
                  type: 'tool-input-end',
                  id: toolCall.toolCallId,
                });

                toolCall.applyPatch.endEmitted = true;
              }
            } else if (isResponseImageGenerationCallPartialImageChunk(value)) {
              controller.enqueue({
                type: 'tool-result',
                toolCallId: value.item_id,
                toolName: toolNameMapping.toCustomToolName('image_generation'),
                result: {
                  result: value.partial_image_b64,
                } satisfies InferSchema<typeof imageGenerationOutputSchema>,
                preliminary: true,
              });
            } else if (isResponseCodeInterpreterCallCodeDeltaChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall != null) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta: escapeJSONDelta(value.delta),
                });
              }
            } else if (isResponseCodeInterpreterCallCodeDoneChunk(value)) {
              const toolCall = ongoingToolCalls[value.output_index];

              if (toolCall != null) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta: '"}',
                });

                controller.enqueue({
                  type: 'tool-input-end',
                  id: toolCall.toolCallId,
                });

                // immediately send the tool call after the input end:
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: toolCall.toolCallId,
                  toolName:
                    toolNameMapping.toCustomToolName('code_interpreter'),
                  input: JSON.stringify({
                    code: value.code,
                    containerId: toolCall.codeInterpreter!.containerId,
                  } satisfies InferSchema<typeof codeInterpreterInputSchema>),
                  providerExecuted: true,
                });
              }
            } else if (isResponseCreatedChunk(value)) {
              responseId = value.response.id;
              controller.enqueue({
                type: 'response-metadata',
                id: value.response.id,
                timestamp: new Date(value.response.created_at * 1000),
                modelId: value.response.model,
              });
            } else if (isTextDeltaChunk(value)) {
              const itemId = resolveOutputItemId({
                itemId: value.item_id,
                outputIndex: value.output_index,
              });
              controller.enqueue({
                type: 'text-delta',
                id: itemId,
                delta: value.delta,
              });

              if (
                options.providerOptions?.[providerOptionsName]?.logprobs &&
                value.logprobs
              ) {
                logprobs.push(value.logprobs);
              }
            } else if (isRefusalDeltaChunk(value)) {
              hasRefusal = true;

              const itemId = resolveOutputItemId({
                itemId: value.item_id,
                outputIndex: value.output_index,
              });
              controller.enqueue({
                type: 'text-delta',
                id: itemId,
                delta: value.delta,
              });
            } else if (isRefusalDoneChunk(value)) {
              hasRefusal = true;
            } else if (value.type === 'response.reasoning_summary_part.added') {
              const itemId = resolveOutputItemId({
                itemId: value.item_id,
                outputIndex: value.output_index,
              });
              // the first reasoning start is pushed in isResponseOutputItemAddedReasoningChunk
              if (value.summary_index > 0) {
                const activeReasoningPart = activeReasoning[itemId];

                if (activeReasoningPart != null) {
                  activeReasoningPart.summaryParts[value.summary_index] =
                    'active';

                  // since there is a new active summary part, we can conclude all can-conclude summary parts
                  for (const summaryIndex of Object.keys(
                    activeReasoningPart.summaryParts,
                  )) {
                    if (
                      activeReasoningPart.summaryParts[summaryIndex] ===
                      'can-conclude'
                    ) {
                      controller.enqueue({
                        type: 'reasoning-end',
                        id: `${itemId}:${summaryIndex}`,
                        providerMetadata: {
                          [providerOptionsName]: {
                            itemId,
                          } satisfies ResponsesReasoningProviderMetadata,
                        },
                      });
                      activeReasoningPart.summaryParts[summaryIndex] =
                        'concluded';
                    }
                  }

                  controller.enqueue({
                    type: 'reasoning-start',
                    id: `${itemId}:${value.summary_index}`,
                    providerMetadata: {
                      [providerOptionsName]: {
                        itemId,
                        reasoningEncryptedContent:
                          activeReasoningPart.encryptedContent ?? null,
                      } satisfies ResponsesReasoningProviderMetadata,
                    },
                  });
                }
              }
            } else if (value.type === 'response.reasoning_summary_text.delta') {
              const itemId = resolveOutputItemId({
                itemId: value.item_id,
                outputIndex: value.output_index,
              });
              controller.enqueue({
                type: 'reasoning-delta',
                id: `${itemId}:${value.summary_index}`,
                delta: value.delta,
                providerMetadata: {
                  [providerOptionsName]: {
                    itemId,
                  } satisfies ResponsesReasoningProviderMetadata,
                },
              });
            } else if (value.type === 'response.reasoning_summary_part.done') {
              const itemId = resolveOutputItemId({
                itemId: value.item_id,
                outputIndex: value.output_index,
              });
              const activeReasoningPart = activeReasoning[itemId];

              if (activeReasoningPart != null) {
                // when OpenAI stores the message data, we can immediately conclude the reasoning part
                // since we do not need to send the encrypted content.
                if (store) {
                  controller.enqueue({
                    type: 'reasoning-end',
                    id: `${itemId}:${value.summary_index}`,
                    providerMetadata: {
                      [providerOptionsName]: {
                        itemId,
                      } satisfies ResponsesReasoningProviderMetadata,
                    },
                  });

                  // mark the summary part as concluded
                  activeReasoningPart.summaryParts[value.summary_index] =
                    'concluded';
                } else {
                  // mark the summary part as can-conclude only
                  // because we need to have a final summary part with the encrypted content
                  activeReasoningPart.summaryParts[value.summary_index] =
                    'can-conclude';
                }
              }
            } else if (isResponseFinishedChunk(value)) {
              if (!encounteredStreamError) {
                finishReason = {
                  unified: mapOpenAIResponseFinishReason({
                    finishReason: value.response.incomplete_details?.reason,
                    hasFunctionCall,
                    hasRefusal,
                  }),
                  raw: value.response.incomplete_details?.reason ?? undefined,
                };
              }
              usage = value.response.usage ?? undefined;
              promptCacheDiagnostics =
                value.response.prompt_cache_diagnostics ?? undefined;
              inputTransformations =
                value.response.input_transformations ?? undefined;
              if (typeof value.response.service_tier === 'string') {
                serviceTier = value.response.service_tier;
              }
              if (value.response.reasoning?.context != null) {
                reasoningContext = value.response.reasoning.context;
              }
            } else if (isResponseFailedChunk(value)) {
              promptCacheDiagnostics =
                value.response.prompt_cache_diagnostics ?? undefined;
              inputTransformations =
                value.response.input_transformations ?? undefined;
              const incompleteReason =
                value.response.incomplete_details?.reason;
              finishReason = {
                unified: incompleteReason
                  ? mapOpenAIResponseFinishReason({
                      finishReason: incompleteReason,
                      hasFunctionCall,
                    })
                  : 'error',
                raw: incompleteReason ?? 'error',
              };
              usage = value.response.usage ?? undefined;
              if (value.response.reasoning?.context != null) {
                reasoningContext = value.response.reasoning.context;
              }

              if (!encounteredStreamError && value.response.error != null) {
                encounteredStreamError = true;
                const error = {
                  type: 'response.failed',
                  sequence_number: value.sequence_number,
                  response: {
                    error: value.response.error,
                    incomplete_details: value.response.incomplete_details,
                    service_tier: value.response.service_tier,
                  },
                };
                controller.enqueue({
                  type: 'error',
                  error: createOpenAIProviderStreamError(error) ?? error,
                });
              }
            } else if (isResponseAnnotationAddedChunk(value)) {
              ongoingAnnotations.push(value.annotation);
              if (
                value.annotation.type === 'url_citation' ||
                value.annotation.type === 'file_citation'
              ) {
                // Retrieval events may arrive after the annotation. Decide the
                // compatibility fallback once the complete source set is known.
                fallbackAnnotations.push(value.annotation);
              } else {
                controller.enqueue(
                  mapOpenAIResponsesAnnotationSource(
                    value.annotation,
                    providerOptionsName,
                    self.config.generateId?.() ?? generateId(),
                  ),
                );
              }
            } else if (isErrorChunk(value)) {
              encounteredStreamError = true;
              finishReason = { unified: 'error', raw: 'error' };
              controller.enqueue({
                type: 'error',
                error: createOpenAIProviderStreamError(value) ?? value,
              });
            }
          },

          flush(controller) {
            for (const annotation of fallbackAnnotations) {
              if (
                (annotation.type === 'url_citation' &&
                  hasWebSearchActionSources) ||
                (annotation.type === 'file_citation' && hasFileSearchResults)
              ) {
                continue;
              }
              controller.enqueue(
                mapOpenAIResponsesAnnotationSource(
                  annotation,
                  providerOptionsName,
                  self.config.generateId?.() ?? generateId(),
                ),
              );
            }

            for (const toolCall of Object.values(ongoingToolCalls)) {
              if (!toolCall?.suppressInputStreaming) {
                continue;
              }

              controller.enqueue({
                type: 'tool-input-start',
                id: toolCall.toolCallId,
                toolName: toolCall.toolName,
              });

              for (const delta of toolCall.bufferedInputDeltas ?? []) {
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.toolCallId,
                  delta,
                });
              }
            }

            const providerMetadata: SharedV4ProviderMetadata = {
              [providerOptionsName]: {
                responseId: responseId,
                ...(reasoningDeadline != null ? { reasoningDeadline } : {}),
                ...(logprobs.length > 0 ? { logprobs } : {}),
                ...(serviceTier !== undefined ? { serviceTier } : {}),
                ...(reasoningContext !== undefined ? { reasoningContext } : {}),
                ...(promptCacheDiagnostics !== undefined
                  ? { promptCacheDiagnostics }
                  : {}),
                ...(inputTransformations !== undefined
                  ? { inputTransformations }
                  : {}),
              } satisfies ResponsesProviderMetadata,
            };

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage: convertOpenAIResponsesUsage(usage),
              providerMetadata,
            });
          },
        }),
      ),
      request: { body },
      response: { headers: responseHeaders },
    };

    return result;
  }
}

function isTextDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.output_text.delta' } {
  return chunk.type === 'response.output_text.delta';
}

function isRefusalDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.refusal.delta' } {
  return chunk.type === 'response.refusal.delta';
}

function isRefusalDoneChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.refusal.done' } {
  return chunk.type === 'response.refusal.done';
}

function isOpenAIChatCompletionChunk(value: unknown): boolean {
  return (
    isRecord(value) &&
    Array.isArray(value.choices) &&
    typeof value.type !== 'string'
  );
}

function createOpenAIResponsesChatCompletionsMismatchError({
  value,
  cause,
  url,
  requestBodyValues,
  responseHeaders,
}: {
  value: unknown;
  cause: unknown;
  url: string;
  requestBodyValues: unknown;
  responseHeaders?: Record<string, string>;
}): APICallError {
  return new APICallError({
    message:
      'Received a Chat Completions stream while using the OpenAI Responses API. ' +
      "The default OpenAI provider model uses the Responses API. If your custom baseURL targets a Chat Completions-compatible endpoint, use openai.chat('model-id') or createOpenAI(...).chat('model-id') instead. " +
      'You can also use @ai-sdk/openai-compatible for OpenAI-compatible providers.',
    url,
    requestBodyValues,
    responseHeaders,
    responseBody: JSON.stringify(value),
    cause,
    data: value,
    isRetryable: false,
  });
}

function isResponseOutputItemDoneChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.output_item.done' } {
  return chunk.type === 'response.output_item.done';
}

function isResponseFinishedChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.completed' | 'response.incomplete';
} {
  return (
    chunk.type === 'response.completed' || chunk.type === 'response.incomplete'
  );
}

function isResponseFailedChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.failed' } {
  return chunk.type === 'response.failed';
}

function isResponseCreatedChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.created' } {
  return chunk.type === 'response.created';
}

function isResponseFunctionCallArgumentsDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.function_call_arguments.delta';
} {
  return chunk.type === 'response.function_call_arguments.delta';
}

function isResponseCustomToolCallInputDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.custom_tool_call_input.delta';
} {
  return chunk.type === 'response.custom_tool_call_input.delta';
}

function isResponseImageGenerationCallPartialImageChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.image_generation_call.partial_image';
} {
  return chunk.type === 'response.image_generation_call.partial_image';
}

function isResponseCodeInterpreterCallCodeDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.code_interpreter_call_code.delta';
} {
  return chunk.type === 'response.code_interpreter_call_code.delta';
}

function isResponseCodeInterpreterCallCodeDoneChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.code_interpreter_call_code.done';
} {
  return chunk.type === 'response.code_interpreter_call_code.done';
}

function isResponseApplyPatchCallOperationDiffDeltaChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesApplyPatchOperationDiffDeltaChunk {
  return chunk.type === 'response.apply_patch_call_operation_diff.delta';
}

function isResponseApplyPatchCallOperationDiffDoneChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesApplyPatchOperationDiffDoneChunk {
  return chunk.type === 'response.apply_patch_call_operation_diff.done';
}

function isResponseOutputItemAddedChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.output_item.added' } {
  return chunk.type === 'response.output_item.added';
}

function isResponseAnnotationAddedChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & {
  type: 'response.output_text.annotation.added';
} {
  return chunk.type === 'response.output_text.annotation.added';
}

function isErrorChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'error' } {
  return chunk.type === 'error';
}

function isResponseInProgressChunk(
  chunk: OpenAIResponsesChunk,
): chunk is OpenAIResponsesChunk & { type: 'response.in_progress' } {
  return chunk.type === 'response.in_progress';
}

function isResponseOutputChunk(chunk: OpenAIResponsesChunk): boolean {
  return !(
    chunk.type === 'response.created' ||
    chunk.type === 'response.in_progress' ||
    chunk.type === 'response.failed' ||
    chunk.type === 'error' ||
    chunk.type === 'unknown_chunk'
  );
}

export function mapWebSearchResult({
  action,
  results,
  status,
}: {
  action?: OpenAIResponsesWebSearchAction | null;
  results?: Array<OpenAIResponsesWebSearchResult> | null;
  status: string;
}):
  | { isError: true; result: { status: string } }
  | { result: InferSchema<typeof webSearchOutputSchema> } {
  return status === 'completed'
    ? { result: mapWebSearchOutput(action, results) }
    : { isError: true, result: { status } };
}

function mapWebSearchOutput(
  action: OpenAIResponsesWebSearchAction | null | undefined,
  results?: Array<OpenAIResponsesWebSearchResult> | null,
): InferSchema<typeof webSearchOutputSchema> {
  const mappedResults = results?.map(item => {
    switch (item.type) {
      case 'image_result':
        return {
          type: 'imageResult' as const,
          imageUrl: item.image_url,
          sourceWebsiteUrl: item.source_website_url,
          ...(item.thumbnail_url != null && {
            thumbnailUrl: item.thumbnail_url,
          }),
          ...(item.caption != null && { caption: item.caption }),
          ...(item.image_width != null && { imageWidth: item.image_width }),
          ...(item.image_height != null && { imageHeight: item.image_height }),
          ...(item.thumbnail_width != null && {
            thumbnailWidth: item.thumbnail_width,
          }),
          ...(item.thumbnail_height != null && {
            thumbnailHeight: item.thumbnail_height,
          }),
        };
      case 'text_result':
        return {
          type: 'textResult' as const,
          ...(item.url != null && { url: item.url }),
          ...(item.title != null && { title: item.title }),
          ...(item.snippet != null && { snippet: item.snippet }),
        };
    }
  });

  if (action == null) {
    return {
      ...(mappedResults != null && { results: mappedResults }),
    };
  }

  switch (action.type) {
    case 'search':
      return {
        action: {
          type: 'search',
          query: action.query ?? undefined,
          ...(action.queries != null && { queries: action.queries }),
        },
        ...(mappedResults != null && { results: mappedResults }),
        // include sources when provided by the Responses API (behind include flag)
        ...(action.sources != null && { sources: action.sources }),
      };
    case 'open_page':
      return {
        action: { type: 'openPage', url: action.url },
        ...(mappedResults != null && { results: mappedResults }),
      };
    case 'find_in_page':
      return {
        action: {
          type: 'findInPage',
          url: action.url,
          pattern: action.pattern,
        },
        ...(mappedResults != null && { results: mappedResults }),
      };
  }
}

// The delta is embedded in a JSON string.
// To escape it, we use JSON.stringify and slice to remove the outer quotes.
function escapeJSONDelta(delta: string) {
  return JSON.stringify(delta).slice(1, -1);
}
