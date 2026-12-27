import {
  UnsupportedFunctionalityError,
  type LanguageModelV4Prompt,
  type LanguageModelV4ToolCallPart,
  type LanguageModelV4ToolResultOutput,
  type LanguageModelV4ToolResultPart,
  type SharedV4ProviderOptions,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  secureJsonParse,
  stringifyWithBigIntAndCycles,
  lazySchema,
  zodSchema,
  type InferSchema,
  convertToBase64,
  getTopLevelMediaType,
  isFullMediaType,
  isNonNullable,
  isRecord,
  parseJSON,
  parseProviderOptions,
  resolveFullMediaType,
  resolveProviderReference,
  safeParseJSON,
  safeValidateTypes,
  validateTypes,
  type ToolNameMapping,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  openaiResponsesFilePartOptionsSchema,
  openaiResponsesSystemMessageOptionsSchema,
  openaiResponsesToolResultOptionsSchema,
  type OpenAIResponsesAdditionalTool,
} from './openai-responses-language-model-options';
import { normalizeOpenAIResponsesTextFormat } from './openai-responses-text-format';
import {
  applyPatchInputSchema,
  applyPatchOutputSchema,
} from '../tool/apply-patch';
import {
  codeInterpreterInputSchema,
  codeInterpreterOutputSchema,
} from '../tool/code-interpreter';
import { computerInputSchema, computerOutputSchema } from '../tool/computer';
import {
  localShellInputSchema,
  localShellOutputSchema,
} from '../tool/local-shell';
import { shellInputSchema, shellOutputSchema } from '../tool/shell';
import type {
  OpenAIResponsesCodeInterpreterCall,
  OpenAIResponsesCompactionItem,
  OpenAIResponsesCustomToolCallOutput,
  OpenAIResponsesFunctionCallOutput,
  OpenAIResponsesInput,
  OpenAIResponsesInputAudioFormat,
  OpenAIResponsesPromptCacheBreakpoint,
  OpenAIResponsesReasoning,
  OpenAIResponsesToolCaller,
  OpenAIResponsesVideoMetadataCallOutput,
  OpenAIResponsesVideoReadCallOutput,
  OpenAIResponsesWebSearchCall,
  OpenAIResponsesWebSearchResult,
} from './openai-responses-api';
import {
  toolSearchInputSchema,
  toolSearchOutputSchema,
} from '../tool/tool-search';
import {
  videoReadInputSchema,
  videoReadOutputSchema,
} from '../tool/video-read';
import {
  programmaticToolCallingInputSchema,
  programmaticToolCallingOutputSchema,
} from '../tool/programmatic-tool-calling';
import { webSearchOutputSchema } from '../tool/web-search';
import {
  getParallelToolCallMetadata,
  type ParallelToolCallMetadata,
} from './expand-parallel-tool-call';

function serializeToolCallArguments(input: unknown): string {
  if (typeof input === 'string') {
    try {
      secureJsonParse(input);
      return input;
    } catch {
      return stringifyWithBigIntAndCycles(input);
    }
  }
  return stringifyWithBigIntAndCycles(input === undefined ? {} : input);
}

function mapToolCaller(
  caller:
    | { type: 'direct' }
    | { type: 'program'; callerId: string }
    | undefined,
): OpenAIResponsesToolCaller | undefined {
  return caller == null
    ? undefined
    : caller.type === 'program'
      ? { type: 'program', caller_id: caller.callerId }
      : caller;
}

async function convertCodeInterpreterCall({
  call,
  id,
  result,
}: {
  call: LanguageModelV4ToolCallPart;
  id: string;
  result: LanguageModelV4ToolResultPart | undefined;
}): Promise<OpenAIResponsesCodeInterpreterCall | undefined> {
  if (result?.toolName !== call.toolName || result.output.type !== 'json') {
    return undefined;
  }

  const input =
    typeof call.input === 'string'
      ? await safeParseJSON({
          text: call.input,
          schema: codeInterpreterInputSchema,
        })
      : await safeValidateTypes({
          value: call.input,
          schema: codeInterpreterInputSchema,
        });
  const output = await safeValidateTypes({
    value: result.output.value,
    schema: codeInterpreterOutputSchema,
  });

  if (!input.success || !output.success || output.value.outputs === undefined) {
    return undefined;
  }

  return {
    type: 'code_interpreter_call',
    id,
    status: 'completed',
    code: input.value.code ?? null,
    container_id: input.value.containerId,
    outputs: output.value.outputs,
  };
}

async function convertWebSearchToolResultOutput({
  output,
  id,
}: {
  output: LanguageModelV4ToolResultOutput;
  id: string;
}): Promise<OpenAIResponsesWebSearchCall | undefined> {
  if (output.type !== 'json') {
    return undefined;
  }

  const validation = await safeValidateTypes({
    value: output.value,
    schema: webSearchOutputSchema,
  });

  if (
    !validation.success ||
    (validation.value.action == null && validation.value.results == null)
  ) {
    return undefined;
  }

  const { action, results, sources } = validation.value;

  const mappedResults: Array<OpenAIResponsesWebSearchResult> | undefined =
    results?.map(item => {
      switch (item.type) {
        case 'imageResult':
          return {
            type: 'image_result',
            image_url: item.imageUrl,
            source_website_url: item.sourceWebsiteUrl,
            ...(item.thumbnailUrl != null && {
              thumbnail_url: item.thumbnailUrl,
            }),
            ...(item.caption != null && { caption: item.caption }),
            ...(item.imageWidth != null && { image_width: item.imageWidth }),
            ...(item.imageHeight != null && { image_height: item.imageHeight }),
            ...(item.thumbnailWidth != null && {
              thumbnail_width: item.thumbnailWidth,
            }),
            ...(item.thumbnailHeight != null && {
              thumbnail_height: item.thumbnailHeight,
            }),
          };
        case 'textResult':
          return {
            type: 'text_result',
            ...(item.url != null && { url: item.url }),
            ...(item.title != null && { title: item.title }),
            ...(item.snippet != null && { snippet: item.snippet }),
          };
      }
    });

  if (action == null) {
    return {
      type: 'web_search_call',
      id,
      status: 'completed',
      ...(mappedResults != null && { results: mappedResults }),
    };
  }

  switch (action.type) {
    case 'search':
      return {
        type: 'web_search_call',
        id,
        status: 'completed',
        action: {
          type: 'search',
          ...(action.query != null && { query: action.query }),
          ...(action.queries != null && { queries: action.queries }),
          ...(sources != null && { sources }),
        },
        ...(mappedResults != null && { results: mappedResults }),
      };
    case 'openPage':
      return {
        type: 'web_search_call',
        id,
        status: 'completed',
        action: {
          type: 'open_page',
          url: action.url,
        },
        ...(mappedResults != null && { results: mappedResults }),
      };
    case 'findInPage':
      return {
        type: 'web_search_call',
        id,
        status: 'completed',
        action: {
          type: 'find_in_page',
          url: action.url,
          pattern: action.pattern,
        },
        ...(mappedResults != null && { results: mappedResults }),
      };
  }
}

async function convertFunctionToolResultOutput({
  output,
  toolName,
  outputSchemaToolNames,
  promptCacheBreakpoint,
  providerOptionsName,
  warnings,
}: {
  output: LanguageModelV4ToolResultOutput;
  toolName: string;
  outputSchemaToolNames: Set<string> | undefined;
  promptCacheBreakpoint?: OpenAIResponsesPromptCacheBreakpoint;
  providerOptionsName: string;
  warnings: Array<SharedV4Warning>;
}): Promise<OpenAIResponsesFunctionCallOutput['output']> {
  // `output` is always a string, but for functions with output_schema OpenAI
  // parses the contents of that string as JSON. Text-like results therefore
  // need JSON.stringify to become valid JSON string literals.
  const hasOutputSchema = outputSchemaToolNames?.has(toolName);
  const convertScalarOutput = (
    value: string,
  ): OpenAIResponsesFunctionCallOutput['output'] =>
    promptCacheBreakpoint == null
      ? value
      : [
          {
            type: 'input_text',
            text: value,
            prompt_cache_breakpoint: promptCacheBreakpoint,
          },
        ];

  switch (output.type) {
    case 'text':
      return convertScalarOutput(
        hasOutputSchema
          ? stringifyWithBigIntAndCycles(output.value)
          : output.value,
      );
    case 'error-text':
    case 'error-json':
      return convertScalarOutput(
        stringifyWithBigIntAndCycles({ error: output.value }),
      );
    case 'execution-denied': {
      const reason = output.reason ?? 'Tool call execution denied.';
      return convertScalarOutput(
        hasOutputSchema ? stringifyWithBigIntAndCycles(reason) : reason,
      );
    }
    case 'json':
      return convertScalarOutput(stringifyWithBigIntAndCycles(output.value));
    case 'content':
      return output.value
        .map(item => {
          const promptCacheBreakpoint = getPromptCacheBreakpoint(
            item.providerOptions,
            providerOptionsName,
          );
          switch (item.type) {
            case 'text': {
              return {
                type: 'input_text' as const,
                text: item.text,
                ...(promptCacheBreakpoint != null && {
                  prompt_cache_breakpoint: promptCacheBreakpoint,
                }),
              };
            }

            case 'file': {
              const topLevel = getTopLevelMediaType(item.mediaType);
              const imageDetail = getImageDetail(
                item.providerOptions,
                providerOptionsName,
              );

              if (item.data.type === 'reference') {
                const fileId = resolveProviderReference({
                  reference: item.data.reference,
                  provider: providerOptionsName,
                });

                if (topLevel === 'image') {
                  return {
                    type: 'input_image' as const,
                    file_id: fileId,
                    detail: imageDetail,
                    ...(promptCacheBreakpoint != null && {
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    }),
                  };
                }

                return {
                  type: 'input_file' as const,
                  file_id: fileId,
                  ...(promptCacheBreakpoint != null && {
                    prompt_cache_breakpoint: promptCacheBreakpoint,
                  }),
                };
              }

              if (item.data.type === 'data') {
                const fullMediaType = resolveFullMediaType({ part: item });
                if (topLevel === 'image') {
                  return {
                    type: 'input_image' as const,
                    image_url: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                    detail: imageDetail,
                    ...(promptCacheBreakpoint != null && {
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    }),
                  };
                }
                return {
                  type: 'input_file' as const,
                  filename: item.filename ?? 'data',
                  file_data: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                  ...(promptCacheBreakpoint != null && {
                    prompt_cache_breakpoint: promptCacheBreakpoint,
                  }),
                };
              }

              if (item.data.type === 'url') {
                if (topLevel === 'image') {
                  return {
                    type: 'input_image' as const,
                    image_url: item.data.url.toString(),
                    detail: imageDetail,
                    ...(promptCacheBreakpoint != null && {
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    }),
                  };
                }
                return {
                  type: 'input_file' as const,
                  file_url: item.data.url.toString(),
                  ...(promptCacheBreakpoint != null && {
                    prompt_cache_breakpoint: promptCacheBreakpoint,
                  }),
                };
              }

              warnings.push({
                type: 'other',
                message: `unsupported tool content part type: ${item.type} with data type: ${item.data.type}`,
              });
              return;
            }

            default: {
              warnings.push({
                type: 'other',
                message: `unsupported tool content part type: ${item.type}`,
              });
            }
          }
        })
        .filter(isNonNullable);
  }
}

type ParallelToolResultGroup = {
  metadata: ParallelToolCallMetadata & { input: string };
  results: Array<LanguageModelV4ToolResultPart>;
};

function hasSameParallelToolCall(
  first: ParallelToolCallMetadata,
  second: ParallelToolCallMetadata,
): boolean {
  return (
    first.itemId === second.itemId &&
    first.toolCallId === second.toolCallId &&
    first.toolName === second.toolName &&
    (first.input === undefined ||
      second.input === undefined ||
      first.input === second.input) &&
    first.count === second.count
  );
}

function collectCompleteParallelToolResultGroups({
  prompt,
  providerOptionsName,
}: {
  prompt: LanguageModelV4Prompt;
  providerOptionsName: string;
}): Map<string, ParallelToolResultGroup> {
  const pendingGroups = new Map<
    string,
    {
      metadata: ParallelToolCallMetadata;
      results: Map<number, LanguageModelV4ToolResultPart>;
      invalid: boolean;
    }
  >();

  for (const message of prompt) {
    if (message.role !== 'tool') {
      continue;
    }

    for (const part of message.content) {
      if (part.type !== 'tool-result') {
        continue;
      }

      const metadata = getParallelToolCallMetadata({
        providerOptions: part.providerOptions,
        providerOptionsName,
      });

      if (metadata == null) {
        continue;
      }

      const existing = pendingGroups.get(metadata.toolCallId);
      if (existing == null) {
        pendingGroups.set(metadata.toolCallId, {
          metadata,
          results: new Map([[metadata.index, part]]),
          invalid: false,
        });
        continue;
      }

      if (
        !hasSameParallelToolCall(existing.metadata, metadata) ||
        existing.results.has(metadata.index)
      ) {
        existing.invalid = true;
        continue;
      }

      if (
        existing.metadata.input === undefined &&
        metadata.input !== undefined
      ) {
        existing.metadata = metadata;
      }
      existing.results.set(metadata.index, part);
    }
  }

  const completeGroups = new Map<string, ParallelToolResultGroup>();

  for (const [toolCallId, group] of pendingGroups) {
    if (
      group.invalid ||
      group.results.size !== group.metadata.count ||
      group.metadata.input === undefined
    ) {
      continue;
    }

    const results = Array.from({ length: group.metadata.count }, (_, index) =>
      group.results.get(index),
    );

    if (results.every(isNonNullable)) {
      completeGroups.set(toolCallId, {
        metadata: { ...group.metadata, input: group.metadata.input },
        results,
      });
    }
  }

  return completeGroups;
}

async function toOpenAIResponsesVideoCallOutput({
  value,
  callKind,
  callId,
  itemId,
  execution,
}: {
  value: unknown;
  callKind?: 'metadata' | 'read';
  callId: string;
  itemId?: string;
  execution: 'server' | 'client';
}): Promise<
  OpenAIResponsesVideoMetadataCallOutput | OpenAIResponsesVideoReadCallOutput
> {
  const parsedOutput = await validateTypes({
    value: isRecord(value) ? { ...value, execution } : value,
    schema: videoReadOutputSchema,
  });
  if (callKind != null && parsedOutput.type !== callKind) {
    throw new UnsupportedFunctionalityError({
      functionality: 'mismatched video tool result',
      message: `Expected a ${callKind} result for the client video call.`,
    });
  }

  if (parsedOutput.type === 'metadata') {
    const output =
      typeof parsedOutput.output === 'string'
        ? parsedOutput.output
        : {
            duration_seconds: parsedOutput.output.durationSeconds,
            width: parsedOutput.output.width,
            height: parsedOutput.output.height,
            has_audio: parsedOutput.output.hasAudio,
            ...(parsedOutput.output.sourceFps != null && {
              source_fps: parsedOutput.output.sourceFps,
            }),
          };

    return {
      type: 'video_metadata_call_output',
      ...(itemId != null && { id: itemId }),
      call_id: callId,
      execution,
      output,
    };
  }

  const output =
    parsedOutput.output == null
      ? {}
      : typeof parsedOutput.output === 'string'
        ? parsedOutput.output
        : {
            ...(parsedOutput.output.frames != null && {
              frames: parsedOutput.output.frames
                .filter(
                  (
                    frame,
                  ): frame is { timestampSeconds: number; imageUrl: string } =>
                    frame.imageUrl != null,
                )
                .map(frame => ({
                  timestamp_seconds: frame.timestampSeconds,
                  image_url: frame.imageUrl,
                })),
            }),
            ...(parsedOutput.output.audio?.audioUrl != null && {
              audio: {
                start_seconds: parsedOutput.output.audio.startSeconds,
                audio_url: parsedOutput.output.audio.audioUrl,
              },
            }),
          };

  return {
    type: 'video_read_call_output',
    ...(itemId != null && { id: itemId }),
    call_id: callId,
    execution,
    status: 'completed',
    output,
  };
}

type OpenAIResponsesAudioMediaType =
  | 'audio/wav'
  | 'audio/mpeg'
  | 'audio/mp4'
  | 'audio/webm'
  | 'audio/ogg'
  | 'audio/pcm';

function normalizeOpenAIResponsesAudioMediaType(
  mediaType: string,
): OpenAIResponsesAudioMediaType | undefined {
  const baseMediaType = mediaType.split(';')[0].trim().toLowerCase();
  switch (baseMediaType) {
    case 'audio/wav':
    case 'audio/wave':
    case 'audio/x-wav':
      return 'audio/wav';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'audio/mpeg';
    case 'audio/mp4':
    case 'audio/m4a':
    case 'audio/x-m4a':
      return 'audio/mp4';
    case 'audio/webm':
      return 'audio/webm';
    case 'audio/ogg':
      return 'audio/ogg';
    case 'audio/pcm':
      return 'audio/pcm';
    default:
      return undefined;
  }
}

function resolveOpenAIResponsesAudioFormat({
  mediaType,
  audioFormat,
}: {
  mediaType: OpenAIResponsesAudioMediaType | undefined;
  audioFormat:
    | {
        type:
          | 'audio/wav'
          | 'audio/mpeg'
          | 'audio/mp4'
          | 'audio/webm'
          | 'audio/ogg';
      }
    | {
        type: 'audio/pcm';
        sampleRate: number;
      }
    | undefined;
}): OpenAIResponsesInputAudioFormat | undefined {
  const mappedFormat: OpenAIResponsesInputAudioFormat | undefined =
    audioFormat == null
      ? undefined
      : audioFormat.type === 'audio/pcm'
        ? { type: 'audio/pcm', sample_rate: audioFormat.sampleRate }
        : { type: audioFormat.type };

  if (
    mediaType != null &&
    mappedFormat != null &&
    mediaType !== mappedFormat.type
  ) {
    throw new UnsupportedFunctionalityError({
      functionality: 'conflicting audio media type and audioFormat',
      message: `Audio media type "${mediaType}" conflicts with audioFormat type "${mappedFormat.type}".`,
    });
  }

  if (mediaType === 'audio/pcm' && mappedFormat?.type !== 'audio/pcm') {
    throw new UnsupportedFunctionalityError({
      functionality: 'audio/pcm without sampleRate',
      message:
        'Raw PCM audio requires providerOptions.openai.audioFormat with type "audio/pcm" and an integer sampleRate between 8000 and 48000 Hz.',
    });
  }

  return mappedFormat;
}

async function parseFilePartOptions({
  providerOptions,
  providerOptionsName,
}: {
  providerOptions: SharedV4ProviderOptions | undefined;
  providerOptionsName: string;
}) {
  let options = await parseProviderOptions({
    provider: providerOptionsName,
    providerOptions,
    schema: openaiResponsesFilePartOptionsSchema,
  });
  if (options == null && providerOptionsName !== 'openai') {
    options = await parseProviderOptions({
      provider: 'openai',
      providerOptions,
      schema: openaiResponsesFilePartOptionsSchema,
    });
  }
  return options;
}

function getImageDetail(
  providerOptions: SharedV4ProviderOptions | undefined,
  providerOptionsName: string,
) {
  // Azure also accepts OpenAI options under `openai`. `azure` wins for this
  // option alone, so an `imageDetail` under `openai` is still read when the
  // same part has other `azure` options.
  return (
    providerOptions?.[providerOptionsName]?.imageDetail ??
    (providerOptionsName === 'azure'
      ? providerOptions?.openai?.imageDetail
      : undefined)
  );
}

function getPromptCacheBreakpoint(
  providerOptions: SharedV4ProviderOptions | undefined,
  providerOptionsName: string,
): OpenAIResponsesPromptCacheBreakpoint | undefined {
  // Azure also accepts OpenAI options under `openai`. `azure` wins for this
  // option alone, so a breakpoint under `openai` is still read when the same
  // message or part has other `azure` options.
  const promptCacheBreakpoint =
    providerOptions?.[providerOptionsName]?.promptCacheBreakpoint ??
    (providerOptionsName === 'azure'
      ? providerOptions?.openai?.promptCacheBreakpoint
      : undefined);

  return promptCacheBreakpoint as
    | OpenAIResponsesPromptCacheBreakpoint
    | undefined;
}

function getScalarToolResultPromptCacheBreakpoint({
  output,
  toolResultProviderOptions,
  providerOptionsName,
}: {
  output: LanguageModelV4ToolResultOutput;
  toolResultProviderOptions: SharedV4ProviderOptions | undefined;
  providerOptionsName: string;
}): OpenAIResponsesPromptCacheBreakpoint | undefined {
  return output.type === 'content'
    ? undefined
    : (getPromptCacheBreakpoint(output.providerOptions, providerOptionsName) ??
        getPromptCacheBreakpoint(
          toolResultProviderOptions,
          providerOptionsName,
        ));
}

/**
 * This is soft-deprecated. Use provider references instead. Kept for backward compatibility
 * with the `fileIdPrefixes` option.
 *
 * TODO: remove in v8
 */
function isFileId(data: string, prefixes?: readonly string[]): boolean {
  if (!prefixes) return false;
  return prefixes.some(prefix => data.startsWith(prefix));
}

type AdditionalToolResolver = (
  additionalTool: Pick<OpenAIResponsesAdditionalTool, 'type' | 'name'>,
) => Promise<
  | {
      definition: OpenAIResponsesAdditionalTool | undefined;
      warnings: Array<SharedV4Warning>;
    }
  | undefined
>;

export async function convertToOpenAIResponsesInput({
  prompt,
  toolNameMapping,
  systemMessageMode,
  providerOptionsName,
  explicitMessageItemType = false,
  fileIdPrefixes,
  passThroughUnsupportedFiles = false,
  store,
  isReasoningModel = false,
  hasConversation = false,
  hasPreviousResponseId = false,
  hasLocalShellTool = false,
  hasShellTool = false,
  hasApplyPatchTool = false,
  hasComputerTool = false,
  toolSearchToolName,
  videoReadToolName,
  videoReadExecution,
  supportsVideoUnderstanding = false,
  supportsAudioUnderstanding = false,
  customProviderToolNames,
  outputSchemaToolNames,
  findAdditionalToolDefinition,
  configurationUpdateUnsupportedReason,
}: {
  prompt: LanguageModelV4Prompt;
  toolNameMapping: ToolNameMapping;
  systemMessageMode: 'system' | 'developer' | 'remove';
  providerOptionsName: string;
  explicitMessageItemType?: boolean;
  /** @deprecated Use provider references instead. */
  fileIdPrefixes?: readonly string[];
  passThroughUnsupportedFiles?: boolean;
  store: boolean;
  isReasoningModel?: boolean; // when true, stored assistant messages are only referenced together with their reasoning
  hasConversation?: boolean; // when true, skip assistant messages that already have item IDs
  hasPreviousResponseId?: boolean; // when true, skip reasoning and function-call items that already exist in the previous response chain
  hasLocalShellTool?: boolean;
  hasShellTool?: boolean;
  hasApplyPatchTool?: boolean;
  hasComputerTool?: boolean;
  toolSearchToolName?: string;
  videoReadToolName?: string;
  videoReadExecution?: 'server' | 'client';
  supportsVideoUnderstanding?: boolean;
  supportsAudioUnderstanding?: boolean;
  customProviderToolNames?: Set<string>;
  outputSchemaToolNames?: Set<string>;
  /**
   * Resolves an `additionalTools` entry from the prompt to the definition of
   * the tool registered for this request. Entries come from replayable
   * conversation history, so they only select a registered tool: the resolver
   * returns the registered definition, and entries it cannot resolve are
   * dropped.
   */
  findAdditionalToolDefinition?: AdditionalToolResolver;
  configurationUpdateUnsupportedReason?: string;
}): Promise<{
  input: OpenAIResponsesInput;
  warnings: Array<SharedV4Warning>;
}> {
  let input: OpenAIResponsesInput = [];
  const warnings: Array<SharedV4Warning> = [];
  const seenAdditionalToolWarnings = new Set<string>();
  const droppedAdditionalToolNames = new Set<string>();
  const processedApprovalIds = new Set<string>();
  const programmaticToolCallIds = new Set<string>();
  const videoReadCallKinds = new Map<string, 'metadata' | 'read'>();
  const parallelToolResultGroups =
    hasConversation || hasPreviousResponseId
      ? collectCompleteParallelToolResultGroups({
          prompt,
          providerOptionsName,
        })
      : new Map<string, ParallelToolResultGroup>();
  const emittedParallelToolCalls = new Set<string>();
  const emittedParallelToolResults = new Set<string>();

  for (const { role, content, providerOptions } of prompt) {
    switch (role) {
      case 'system': {
        // Keep effort updates at their original positions so they apply to
        // the same parts of the conversation when the history is sent again.
        let options = await parseProviderOptions({
          provider: providerOptionsName,
          providerOptions,
          schema: openaiResponsesSystemMessageOptionsSchema,
        });
        if (options == null && providerOptionsName !== 'openai') {
          options = await parseProviderOptions({
            provider: 'openai',
            providerOptions,
            schema: openaiResponsesSystemMessageOptionsSchema,
          });
        }
        const effort = options?.reasoningEffortUpdate;
        const textFormat = options?.textFormatUpdate;
        const additionalTools = options?.additionalTools;
        if (effort != null || textFormat != null || additionalTools != null) {
          const hasConfigurationUpdate = effort != null || textFormat != null;
          const feature =
            effort != null
              ? 'reasoningEffortUpdate'
              : textFormat != null
                ? 'textFormatUpdate'
                : 'additionalTools';
          const unsupportedReason =
            content !== ''
              ? `Message-level ${feature} requires empty system message content.`
              : hasConfigurationUpdate
                ? configurationUpdateUnsupportedReason
                : undefined;

          if (unsupportedReason != null) {
            throw new UnsupportedFunctionalityError({
              functionality: `Message-level ${feature}`,
              message: unsupportedReason,
            });
          }

          if (hasConfigurationUpdate) {
            input.push({
              type: 'configuration_update',
              ...(effort != null && { reasoning: { effort } }),
              ...(textFormat != null && {
                text: {
                  format: normalizeOpenAIResponsesTextFormat(
                    textFormat,
                    warnings,
                  ),
                },
              }),
            });
          }
          const resolvedAdditionalTools = await filterAdditionalTools({
            additionalTools,
            findAdditionalToolDefinition,
            seenWarnings: seenAdditionalToolWarnings,
            droppedToolNames: droppedAdditionalToolNames,
            warnings,
          });
          if (resolvedAdditionalTools != null) {
            input.push({
              type: 'additional_tools',
              role: 'developer',
              tools: resolvedAdditionalTools,
            });
          }
          // The controls are independent of systemMessageMode's text handling.
          break;
        }

        switch (systemMessageMode) {
          case 'system': {
            const promptCacheBreakpoint = getPromptCacheBreakpoint(
              providerOptions,
              providerOptionsName,
            );
            input.push({
              ...(explicitMessageItemType && { type: 'message' as const }),
              role: 'system',
              content:
                promptCacheBreakpoint == null
                  ? content
                  : [
                      {
                        type: 'input_text',
                        text: content,
                        prompt_cache_breakpoint: promptCacheBreakpoint,
                      },
                    ],
            });
            break;
          }
          case 'developer': {
            const promptCacheBreakpoint = getPromptCacheBreakpoint(
              providerOptions,
              providerOptionsName,
            );
            input.push({
              ...(explicitMessageItemType && { type: 'message' as const }),
              role: 'developer',
              content:
                promptCacheBreakpoint == null
                  ? content
                  : [
                      {
                        type: 'input_text',
                        text: content,
                        prompt_cache_breakpoint: promptCacheBreakpoint,
                      },
                    ],
            });
            break;
          }
          case 'remove': {
            warnings.push({
              type: 'other',
              message: 'system messages are removed for this model',
            });
            break;
          }
          default: {
            const _exhaustiveCheck: never = systemMessageMode;
            throw new Error(
              `Unsupported system message mode: ${_exhaustiveCheck}`,
            );
          }
        }
        break;
      }

      case 'user': {
        input.push({
          ...(explicitMessageItemType && { type: 'message' as const }),
          role: 'user',
          content: await Promise.all(
            content.map(async (part, index) => {
              switch (part.type) {
                case 'text': {
                  const promptCacheBreakpoint = getPromptCacheBreakpoint(
                    part.providerOptions,
                    providerOptionsName,
                  );
                  return {
                    type: 'input_text' as const,
                    text: part.text,
                    ...(promptCacheBreakpoint != null && {
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    }),
                  };
                }
                case 'file': {
                  const promptCacheBreakpoint = getPromptCacheBreakpoint(
                    part.providerOptions,
                    providerOptionsName,
                  );
                  const topLevel = getTopLevelMediaType(part.mediaType);

                  if (topLevel === 'video') {
                    if (!supportsVideoUnderstanding) {
                      throw new UnsupportedFunctionalityError({
                        functionality: 'video understanding',
                        message:
                          'Video understanding is only supported by gpt-6.3-astra in the Responses API.',
                      });
                    }

                    const filePartOptions = await parseFilePartOptions({
                      providerOptions: part.providerOptions,
                      providerOptionsName,
                    });
                    const requestedExecution = filePartOptions?.execution;

                    if (
                      requestedExecution != null &&
                      videoReadExecution != null &&
                      requestedExecution !== videoReadExecution
                    ) {
                      throw new UnsupportedFunctionalityError({
                        functionality: 'video reference execution mismatch',
                        message: `Video reference execution "${requestedExecution}" does not match video_read tool execution "${videoReadExecution}".`,
                      });
                    }

                    const execution =
                      requestedExecution ?? videoReadExecution ?? 'server';

                    if (promptCacheBreakpoint != null) {
                      warnings.push({
                        type: 'unsupported',
                        feature: 'promptCacheBreakpoint on video inputs',
                        details:
                          'OpenAI input_video_reference items do not support prompt_cache_breakpoint.',
                      });
                    }

                    switch (part.data.type) {
                      case 'reference': {
                        const referenceId = resolveProviderReference({
                          reference: part.data.reference,
                          provider: providerOptionsName,
                        });

                        return execution === 'client'
                          ? {
                              type: 'input_video_reference' as const,
                              execution: 'client' as const,
                              video_id: referenceId,
                            }
                          : {
                              type: 'input_video_reference' as const,
                              execution: 'server' as const,
                              file_id: referenceId,
                            };
                      }
                      case 'data': {
                        if (
                          typeof part.data.data === 'string' &&
                          isFileId(part.data.data, fileIdPrefixes)
                        ) {
                          if (execution === 'client') {
                            throw new UnsupportedFunctionalityError({
                              functionality:
                                'client video reference with file ID string',
                              message:
                                'Use a provider reference for client video execution.',
                            });
                          }

                          return {
                            type: 'input_video_reference' as const,
                            execution: 'server' as const,
                            file_id: part.data.data,
                          };
                        }

                        throw new UnsupportedFunctionalityError({
                          functionality: 'inline video file data',
                          message:
                            'OpenAI video understanding requires an uploaded Files API reference (server execution) or a client video ID reference (client execution), not inline video data.',
                        });
                      }
                      case 'url': {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'video file parts with URLs',
                          message:
                            'OpenAI video understanding does not accept remote video URLs. Upload the video with the Files API for server execution or pass a client video ID reference for client execution.',
                        });
                      }
                      case 'text': {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'text file parts',
                        });
                      }
                    }
                  }

                  if (
                    topLevel === 'audio' &&
                    (supportsAudioUnderstanding || !passThroughUnsupportedFiles)
                  ) {
                    if (!supportsAudioUnderstanding) {
                      throw new UnsupportedFunctionalityError({
                        functionality: 'audio understanding',
                        message:
                          'Audio understanding is only supported by gpt-6.3-astra in the Responses API.',
                      });
                    }

                    const filePartOptions = await parseFilePartOptions({
                      providerOptions: part.providerOptions,
                      providerOptionsName,
                    });

                    switch (part.data.type) {
                      case 'reference': {
                        const fileId = resolveProviderReference({
                          reference: part.data.reference,
                          provider: providerOptionsName,
                        });
                        const normalizedMediaType = isFullMediaType(
                          part.mediaType,
                        )
                          ? normalizeOpenAIResponsesAudioMediaType(
                              part.mediaType,
                            )
                          : undefined;

                        if (
                          isFullMediaType(part.mediaType) &&
                          normalizedMediaType == null
                        ) {
                          throw new UnsupportedFunctionalityError({
                            functionality: `audio file part media type ${part.mediaType}`,
                            message:
                              'OpenAI Responses API audio understanding supports audio/wav, audio/mpeg, audio/mp4, audio/webm, audio/ogg, and audio/pcm.',
                          });
                        }

                        const format = resolveOpenAIResponsesAudioFormat({
                          mediaType: normalizedMediaType,
                          audioFormat: filePartOptions?.audioFormat,
                        });

                        return {
                          type: 'input_audio' as const,
                          file_id: fileId,
                          ...(format != null && { format }),
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      }
                      case 'data': {
                        if (
                          typeof part.data.data === 'string' &&
                          isFileId(part.data.data, fileIdPrefixes)
                        ) {
                          const normalizedMediaType = isFullMediaType(
                            part.mediaType,
                          )
                            ? normalizeOpenAIResponsesAudioMediaType(
                                part.mediaType,
                              )
                            : undefined;

                          if (
                            isFullMediaType(part.mediaType) &&
                            normalizedMediaType == null
                          ) {
                            throw new UnsupportedFunctionalityError({
                              functionality: `audio file part media type ${part.mediaType}`,
                              message:
                                'OpenAI Responses API audio understanding supports audio/wav, audio/mpeg, audio/mp4, audio/webm, audio/ogg, and audio/pcm.',
                            });
                          }

                          const format = resolveOpenAIResponsesAudioFormat({
                            mediaType: normalizedMediaType,
                            audioFormat: filePartOptions?.audioFormat,
                          });

                          return {
                            type: 'input_audio' as const,
                            file_id: part.data.data,
                            ...(format != null && { format }),
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }

                        const fullMediaType =
                          !isFullMediaType(part.mediaType) &&
                          filePartOptions?.audioFormat != null
                            ? filePartOptions.audioFormat.type
                            : resolveFullMediaType({ part });
                        const normalizedMediaType =
                          normalizeOpenAIResponsesAudioMediaType(fullMediaType);

                        if (normalizedMediaType == null) {
                          throw new UnsupportedFunctionalityError({
                            functionality: `audio file part media type ${fullMediaType}`,
                            message:
                              'OpenAI Responses API audio understanding supports audio/wav, audio/mpeg, audio/mp4, audio/webm, audio/ogg, and audio/pcm.',
                          });
                        }

                        const format = resolveOpenAIResponsesAudioFormat({
                          mediaType: normalizedMediaType,
                          audioFormat: filePartOptions?.audioFormat,
                        });

                        return {
                          type: 'input_audio' as const,
                          audio_url: `data:${normalizedMediaType};base64,${convertToBase64(part.data.data)}`,
                          ...(format != null && { format }),
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      }
                      case 'url': {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'audio file parts with remote URLs',
                          message:
                            'OpenAI Responses API audio understanding does not accept remote audio URLs. Pass inline audio data or an uploaded Files API reference instead.',
                        });
                      }
                      case 'text': {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'text file parts',
                        });
                      }
                    }
                  }

                  switch (part.data.type) {
                    case 'reference': {
                      const fileId = resolveProviderReference({
                        reference: part.data.reference,
                        provider: providerOptionsName,
                      });

                      if (topLevel === 'image') {
                        return {
                          type: 'input_image' as const,
                          file_id: fileId,
                          detail: getImageDetail(
                            part.providerOptions,
                            providerOptionsName,
                          ),
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      }

                      return {
                        type: 'input_file' as const,
                        file_id: fileId,
                        ...(promptCacheBreakpoint != null && {
                          prompt_cache_breakpoint: promptCacheBreakpoint,
                        }),
                      };
                    }
                    case 'text': {
                      throw new UnsupportedFunctionalityError({
                        functionality: 'text file parts',
                      });
                    }
                    case 'url':
                    case 'data': {
                      if (topLevel === 'image') {
                        return {
                          type: 'input_image' as const,
                          ...(part.data.type === 'url'
                            ? { image_url: part.data.url.toString() }
                            : typeof part.data.data === 'string' &&
                                isFileId(part.data.data, fileIdPrefixes)
                              ? { file_id: part.data.data }
                              : {
                                  image_url: `data:${resolveFullMediaType({ part })};base64,${convertToBase64(part.data.data)}`,
                                }),
                          detail: getImageDetail(
                            part.providerOptions,
                            providerOptionsName,
                          ),
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      } else {
                        if (part.data.type === 'url') {
                          return {
                            type: 'input_file' as const,
                            file_url: part.data.url.toString(),
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }

                        const fullMediaType = resolveFullMediaType({ part });
                        if (
                          fullMediaType !== 'application/pdf' &&
                          !passThroughUnsupportedFiles
                        ) {
                          throw new UnsupportedFunctionalityError({
                            functionality: `file part media type ${fullMediaType}`,
                          });
                        }

                        return {
                          type: 'input_file' as const,
                          ...(typeof part.data.data === 'string' &&
                          isFileId(part.data.data, fileIdPrefixes)
                            ? { file_id: part.data.data }
                            : {
                                filename:
                                  part.filename ??
                                  (fullMediaType === 'application/pdf'
                                    ? `part-${index}.pdf`
                                    : `part-${index}`),
                                file_data: `data:${fullMediaType};base64,${convertToBase64(part.data.data)}`,
                              }),
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      }
                    }
                  }
                }
              }
            }),
          ),
        });

        break;
      }

      case 'assistant': {
        const reasoningMessages: Record<string, OpenAIResponsesReasoning> = {};
        const emittedTextItemIds = new Set<string>();
        let pendingToolResults:
          | Map<string, LanguageModelV4ToolResultPart>
          | undefined;

        // Stored messages of reasoning models are bound to the reasoning item
        // that produced them. When the reasoning has been removed (e.g. with
        // `pruneMessages`), referencing the message fails with "Item 'msg_...'
        // of type 'message' was provided without its required 'reasoning'
        // item", so it is sent with its content instead.
        let hasPrecedingReasoning = false;

        for (const part of content) {
          switch (part.type) {
            case 'text': {
              const providerOptions =
                part.providerOptions?.[providerOptionsName];
              const id = providerOptions?.itemId as string | undefined;
              const phase = providerOptions?.phase as
                | 'commentary'
                | 'final_answer'
                | null
                | undefined;

              // when using conversation, skip items that already exist in the conversation context to avoid "Duplicate item found" errors
              if (hasConversation && id != null) {
                break;
              }

              // item references reduce the payload size
              if (
                store &&
                id != null &&
                (!isReasoningModel || hasPrecedingReasoning)
              ) {
                if (!emittedTextItemIds.has(id)) {
                  emittedTextItemIds.add(id);
                  input.push({ type: 'item_reference', id });
                }
                break;
              }

              input.push({
                ...(explicitMessageItemType && { type: 'message' as const }),
                role: 'assistant',
                content: part.text,
                ...(phase != null && { phase }),
              });

              break;
            }
            case 'tool-call': {
              const parallelToolCallMetadata = getParallelToolCallMetadata({
                providerOptions: part.providerOptions,
                providerOptionsName,
              });
              const parallelToolResultGroup =
                parallelToolCallMetadata == null
                  ? undefined
                  : parallelToolResultGroups.get(
                      parallelToolCallMetadata.toolCallId,
                    );

              if (
                parallelToolCallMetadata != null &&
                parallelToolResultGroup != null &&
                hasSameParallelToolCall(
                  parallelToolResultGroup.metadata,
                  parallelToolCallMetadata,
                )
              ) {
                if (
                  !emittedParallelToolCalls.has(
                    parallelToolResultGroup.metadata.toolCallId,
                  )
                ) {
                  emittedParallelToolCalls.add(
                    parallelToolResultGroup.metadata.toolCallId,
                  );

                  // Conversations already contain the original wrapper item.
                  // previousResponseId chains require plain client function
                  // calls to be reconstructed in full.
                  if (!hasConversation) {
                    input.push({
                      type: 'function_call',
                      call_id: parallelToolResultGroup.metadata.toolCallId,
                      name: parallelToolResultGroup.metadata.toolName,
                      arguments: parallelToolResultGroup.metadata.input,
                    });
                  }
                }
                break;
              }

              const id = (part.providerOptions?.[providerOptionsName]?.itemId ??
                (
                  part as {
                    providerMetadata?: {
                      [providerOptionsName]?: { itemId?: string };
                    };
                  }
                ).providerMetadata?.[providerOptionsName]?.itemId) as
                | string
                | undefined;

              const namespace = (part.providerOptions?.[providerOptionsName]
                ?.namespace ??
                (
                  part as {
                    providerMetadata?: {
                      [providerOptionsName]?: { namespace?: string };
                    };
                  }
                ).providerMetadata?.[providerOptionsName]?.namespace) as
                | string
                | undefined;
              const isAsync = (part.providerOptions?.[providerOptionsName]
                ?.async ??
                (
                  part as {
                    providerMetadata?: {
                      [providerOptionsName]?: { async?: boolean };
                    };
                  }
                ).providerMetadata?.[providerOptionsName]?.async) as
                | boolean
                | undefined;
              const caller = part.providerOptions?.[providerOptionsName]
                ?.caller as
                | { type: 'direct' }
                | { type: 'program'; callerId: string }
                | undefined;

              if (caller?.type === 'program') {
                programmaticToolCallIds.add(part.toolCallId);
              }

              if (hasConversation && id != null) {
                break;
              }

              const resolvedToolName = toolNameMapping.toProviderToolName(
                part.toolName,
              );

              if (part.toolName === toolSearchToolName) {
                if (store && id != null) {
                  input.push({ type: 'item_reference', id });
                  break;
                }

                const parsedInput =
                  typeof part.input === 'string'
                    ? await parseJSON({
                        text: part.input,
                        schema: toolSearchInputSchema,
                      })
                    : await validateTypes({
                        value: part.input,
                        schema: toolSearchInputSchema,
                      });

                const execution =
                  parsedInput.call_id != null ? 'client' : 'server';

                input.push({
                  type: 'tool_search_call',
                  id: id ?? part.toolCallId,
                  execution,
                  call_id: parsedInput.call_id ?? null,
                  status: 'completed',
                  arguments: parsedInput.arguments,
                });
                break;
              }

              if (
                videoReadToolName != null &&
                part.toolName === videoReadToolName
              ) {
                const parsedInput =
                  typeof part.input === 'string'
                    ? await parseJSON({
                        text: part.input,
                        schema: videoReadInputSchema,
                      })
                    : await validateTypes({
                        value: part.input,
                        schema: videoReadInputSchema,
                      });

                videoReadCallKinds.set(part.toolCallId, parsedInput.type);

                if (hasPreviousResponseId && store && id != null) {
                  break;
                }

                if (store && id != null) {
                  input.push({ type: 'item_reference', id });
                  break;
                }

                if (parsedInput.type === 'metadata') {
                  input.push({
                    type: 'video_metadata_call',
                    id: id ?? part.toolCallId,
                    call_id: part.toolCallId,
                    execution: parsedInput.execution,
                    ...(parsedInput.fileId != null && {
                      file_id: parsedInput.fileId,
                    }),
                    ...(parsedInput.videoId != null && {
                      video_id: parsedInput.videoId,
                    }),
                  });
                } else {
                  input.push({
                    type: 'video_read_call',
                    id: id ?? part.toolCallId,
                    call_id: part.toolCallId,
                    execution: parsedInput.execution,
                    status: 'completed',
                    start_seconds: parsedInput.startSeconds,
                    end_seconds: parsedInput.endSeconds,
                    modalities: parsedInput.modalities,
                    ...(parsedInput.fileId != null && {
                      file_id: parsedInput.fileId,
                    }),
                    ...(parsedInput.videoId != null && {
                      video_id: parsedInput.videoId,
                    }),
                    ...(parsedInput.frames != null && {
                      frames: {
                        fps: parsedInput.frames.fps,
                        ...(parsedInput.frames.crop != null && {
                          crop: parsedInput.frames.crop,
                        }),
                        ...(parsedInput.frames.size != null && {
                          size: parsedInput.frames.size,
                        }),
                      },
                    }),
                    ...(parsedInput.compression != null && {
                      compression: parsedInput.compression,
                    }),
                  });
                }
                break;
              }

              if (resolvedToolName === 'programmatic_tool_calling') {
                if (store && id != null) {
                  input.push({ type: 'item_reference', id });
                  break;
                }

                const parsedInput = await validateTypes({
                  value: part.input,
                  schema: programmaticToolCallingInputSchema,
                });

                input.push({
                  type: 'program',
                  id: id ?? part.toolCallId,
                  call_id: part.toolCallId,
                  code: parsedInput.code,
                  fingerprint: parsedInput.fingerprint,
                });
                break;
              }

              if (part.providerExecuted) {
                if (
                  !store &&
                  !hasConversation &&
                  resolvedToolName === 'code_interpreter'
                ) {
                  // Responses combines the call and its outputs into one item
                  // at the call's position, even when other tools ran in between.
                  pendingToolResults ??= new Map(
                    content
                      .filter(item => item.type === 'tool-result')
                      .map(item => [item.toolCallId, item]),
                  );
                  const call = await convertCodeInterpreterCall({
                    call: part,
                    id: id ?? part.toolCallId,
                    result: pendingToolResults.get(part.toolCallId),
                  });
                  if (call != null) {
                    input.push(call);
                    pendingToolResults.delete(part.toolCallId);
                  }
                  break;
                }

                if (store && id != null) {
                  input.push({ type: 'item_reference', id });
                }

                // Without response storage, shell calls must be reconstructed
                // together with their matching shell_call_output.
                if (store || !hasShellTool || resolvedToolName !== 'shell') {
                  break;
                }
              }

              const isProviderDefinedToolCall =
                (hasLocalShellTool && resolvedToolName === 'local_shell') ||
                (hasShellTool && resolvedToolName === 'shell') ||
                (hasApplyPatchTool && resolvedToolName === 'apply_patch') ||
                (hasComputerTool && resolvedToolName === 'computer') ||
                (customProviderToolNames?.has(resolvedToolName) ?? false);

              // When chaining with a previous response id, items already part
              // of that response chain must not be resent.
              if (
                hasPreviousResponseId &&
                store &&
                id != null &&
                isProviderDefinedToolCall
              ) {
                break;
              }

              // Provider-defined tool calls (local_shell, shell, apply_patch,
              // computer, and custom tools) are stored by the API and can be sent as an
              // `item_reference` to reduce payload size. Plain client-executed
              // function calls must NOT be: the matching `function_call_output`
              // can only reference the call by `call_id` (`call_...`), which
              // the API cannot reconcile with an item id (`fc_...`) or an
              // `item_reference`. Sending either breaks call/output pairing and
              // makes follow-up requests fail with "No tool call found for
              // function call output with call_id", most visibly with parallel
              // tool calls across multiple steps.
              if (store && id != null && isProviderDefinedToolCall) {
                input.push({ type: 'item_reference', id });
                break;
              }

              if (hasLocalShellTool && resolvedToolName === 'local_shell') {
                const parsedInput = await validateTypes({
                  value: part.input,
                  schema: localShellInputSchema,
                });
                input.push({
                  type: 'local_shell_call',
                  call_id: part.toolCallId,
                  id: id!,
                  action: {
                    type: 'exec',
                    command: parsedInput.action.command,
                    timeout_ms: parsedInput.action.timeoutMs,
                    user: parsedInput.action.user,
                    working_directory: parsedInput.action.workingDirectory,
                    env: parsedInput.action.env,
                  },
                });

                break;
              }

              if (hasShellTool && resolvedToolName === 'shell') {
                const parsedInput = await validateTypes({
                  value: part.input,
                  schema: shellInputSchema,
                });
                input.push({
                  type: 'shell_call',
                  call_id: part.toolCallId,
                  id: id!,
                  status: 'completed',
                  action: {
                    commands: parsedInput.action.commands,
                    timeout_ms: parsedInput.action.timeoutMs,
                    max_output_length: parsedInput.action.maxOutputLength,
                  },
                });

                break;
              }

              if (hasApplyPatchTool && resolvedToolName === 'apply_patch') {
                const parsedInput = await validateTypes({
                  value: part.input,
                  schema: applyPatchInputSchema,
                });
                input.push({
                  type: 'apply_patch_call',
                  call_id: parsedInput.callId,
                  id: id!,
                  status: 'completed',
                  operation: parsedInput.operation,
                });

                break;
              }

              if (hasComputerTool && resolvedToolName === 'computer') {
                const parsedInput = await validateTypes({
                  value: part.input,
                  schema: computerInputSchema,
                });
                input.push({
                  type: 'computer_call',
                  call_id: part.toolCallId,
                  id: id!,
                  status: parsedInput.status,
                  actions: parsedInput.actions.map(action => {
                    switch (action.type) {
                      case 'click':
                      case 'double_click':
                      case 'move':
                        return {
                          ...action,
                          keys: action.keys,
                        };
                      case 'drag':
                        return {
                          ...action,
                          keys: action.keys,
                        };
                      case 'scroll':
                        return {
                          type: 'scroll' as const,
                          x: action.x,
                          y: action.y,
                          scroll_x: action.scrollX,
                          scroll_y: action.scrollY,
                          keys: action.keys,
                        };
                      default:
                        return action;
                    }
                  }),
                  pending_safety_checks: parsedInput.pendingSafetyChecks.map(
                    safetyCheck => ({
                      id: safetyCheck.id,
                      code: safetyCheck.code,
                      message: safetyCheck.message,
                    }),
                  ),
                });

                break;
              }

              if (customProviderToolNames?.has(resolvedToolName)) {
                input.push({
                  type: 'custom_tool_call',
                  call_id: part.toolCallId,
                  name: resolvedToolName,
                  input:
                    typeof part.input === 'string'
                      ? part.input
                      : stringifyWithBigIntAndCycles(part.input),
                  ...(isAsync != null && { async: isAsync }),
                  id,
                });
                break;
              }

              input.push({
                type: 'function_call',
                call_id: part.toolCallId,
                name: resolvedToolName,
                arguments: serializeToolCallArguments(part.input),
                ...(isAsync != null && { async: isAsync }),
                ...(namespace != null && { namespace }),
                ...(caller != null && {
                  caller: mapToolCaller(caller),
                }),
              });
              break;
            }

            // assistant tool result parts are from provider-executed tools:
            case 'tool-result': {
              // Skip execution-denied results - these are synthetic results from denied
              // approvals and have no corresponding item in OpenAI's store.
              // Check both the direct type and if it was transformed to json with execution-denied inside
              if (
                part.output.type === 'execution-denied' ||
                (part.output.type === 'json' &&
                  typeof part.output.value === 'object' &&
                  part.output.value != null &&
                  'type' in part.output.value &&
                  part.output.value.type === 'execution-denied')
              ) {
                break;
              }

              // Skip results already consumed by their tool call.
              if (
                hasConversation ||
                pendingToolResults?.has(part.toolCallId) === false
              ) {
                break;
              }

              const resolvedResultToolName = toolNameMapping.toProviderToolName(
                part.toolName,
              );

              if (
                resolvedResultToolName === 'web_search' ||
                resolvedResultToolName === 'web_search_preview'
              ) {
                const itemId =
                  (
                    part.providerOptions?.[providerOptionsName] as
                      | { itemId?: string }
                      | undefined
                  )?.itemId ?? part.toolCallId;

                if (store) {
                  input.push({ type: 'item_reference', id: itemId });
                  break;
                }

                const webSearchCall = await convertWebSearchToolResultOutput({
                  output: part.output,
                  id: itemId,
                });

                if (webSearchCall != null) {
                  input.push(webSearchCall);
                  break;
                }
              }

              if (part.toolName === toolSearchToolName) {
                const itemId = (part.providerOptions?.[providerOptionsName]
                  ?.itemId ??
                  (
                    part as {
                      providerMetadata?: {
                        [providerOptionsName]?: { itemId?: string };
                      };
                    }
                  ).providerMetadata?.[providerOptionsName]?.itemId ??
                  part.toolCallId) as string;

                if (store) {
                  input.push({ type: 'item_reference', id: itemId });
                } else if (part.output.type === 'json') {
                  const parsedOutput = await validateTypes({
                    value: part.output.value,
                    schema: toolSearchOutputSchema,
                  });

                  input.push({
                    type: 'tool_search_output',
                    id: itemId,
                    execution: 'server',
                    call_id: null,
                    status: 'completed',
                    tools: parsedOutput.tools,
                  });
                }

                break;
              }

              if (
                videoReadToolName != null &&
                part.toolName === videoReadToolName
              ) {
                const itemId = (part.providerOptions?.[providerOptionsName]
                  ?.itemId ??
                  (
                    part as {
                      providerMetadata?: {
                        [providerOptionsName]?: { itemId?: string };
                      };
                    }
                  ).providerMetadata?.[providerOptionsName]?.itemId ??
                  part.toolCallId) as string;

                if (hasPreviousResponseId && store) {
                  break;
                }

                if (store) {
                  input.push({ type: 'item_reference', id: itemId });
                } else if (part.output.type === 'json') {
                  input.push(
                    await toOpenAIResponsesVideoCallOutput({
                      value: part.output.value,
                      callId: part.toolCallId,
                      itemId,
                      execution: 'server',
                    }),
                  );
                }

                break;
              }

              if (resolvedResultToolName === 'programmatic_tool_calling') {
                const itemId = (part.providerOptions?.[providerOptionsName]
                  ?.itemId ??
                  (
                    part as {
                      providerMetadata?: {
                        [providerOptionsName]?: { itemId?: string };
                      };
                    }
                  ).providerMetadata?.[providerOptionsName]?.itemId ??
                  part.toolCallId) as string;

                if (store) {
                  input.push({ type: 'item_reference', id: itemId });
                } else if (part.output.type === 'json') {
                  const parsedOutput = await validateTypes({
                    value: part.output.value,
                    schema: programmaticToolCallingOutputSchema,
                  });

                  input.push({
                    type: 'program_output',
                    id: itemId,
                    call_id: part.toolCallId,
                    result: parsedOutput.result,
                    status: parsedOutput.status,
                  });
                }
                break;
              }

              /*
               * Shell tool results are separate output items (shell_call_output)
               * with their own item IDs distinct from the shell_call's item ID.
               * Since the pipeline only preserves the shell_call's item ID in
               * callProviderMetadata, we reconstruct the full shell_call_output
               * instead of using an item_reference with the wrong ID.
               */
              if (hasShellTool && resolvedResultToolName === 'shell') {
                if (part.output.type === 'json') {
                  const parsedOutput = await validateTypes({
                    value: part.output.value,
                    schema: shellOutputSchema,
                  });
                  input.push({
                    type: 'shell_call_output',
                    call_id: part.toolCallId,
                    ...(parsedOutput.maxOutputLength != null && {
                      max_output_length: parsedOutput.maxOutputLength,
                    }),
                    output: parsedOutput.output.map(item => ({
                      stdout: item.stdout,
                      stderr: item.stderr,
                      outcome:
                        item.outcome.type === 'timeout'
                          ? { type: 'timeout' as const }
                          : {
                              type: 'exit' as const,
                              exit_code: item.outcome.exitCode,
                            },
                    })),
                  });
                }
                break;
              }

              if (store) {
                const itemId =
                  (
                    part.providerOptions?.[providerOptionsName] as
                      | { itemId?: string }
                      | undefined
                  )?.itemId ?? part.toolCallId;
                input.push({ type: 'item_reference', id: itemId });
              } else {
                warnings.push({
                  type: 'other',
                  message: `Results for OpenAI tool ${part.toolName} are not sent to the API when store is false`,
                });
              }

              break;
            }

            case 'reasoning': {
              hasPrecedingReasoning = true;

              const providerOptions = await parseProviderOptions({
                provider: providerOptionsName,
                providerOptions: part.providerOptions,
                schema: openaiResponsesReasoningProviderOptionsSchema,
              });

              const reasoningId = providerOptions?.itemId;

              if (
                (hasConversation || hasPreviousResponseId) &&
                reasoningId != null
              ) {
                break;
              }

              if (reasoningId != null) {
                const reasoningMessage = reasoningMessages[reasoningId];

                if (store) {
                  // use item references to refer to reasoning (single reference)
                  // when the first part is encountered
                  if (reasoningMessage === undefined) {
                    input.push({ type: 'item_reference', id: reasoningId });

                    // store unused reasoning message to mark id as used
                    reasoningMessages[reasoningId] = {
                      type: 'reasoning',
                      id: reasoningId,
                      summary: [],
                    };
                  }
                } else {
                  const summaryParts: Array<{
                    type: 'summary_text';
                    text: string;
                  }> = [];

                  if (part.text.length > 0) {
                    summaryParts.push({
                      type: 'summary_text',
                      text: part.text,
                    });
                  } else if (reasoningMessage !== undefined) {
                    warnings.push({
                      type: 'other',
                      message: `Cannot append empty reasoning part to existing reasoning sequence. Skipping reasoning part: ${stringifyWithBigIntAndCycles(part)}.`,
                    });
                  }

                  if (reasoningMessage === undefined) {
                    reasoningMessages[reasoningId] = {
                      type: 'reasoning',
                      id: reasoningId,
                      encrypted_content:
                        providerOptions?.reasoningEncryptedContent,
                      summary: summaryParts,
                    };
                    input.push(reasoningMessages[reasoningId]);
                  } else {
                    reasoningMessage.summary.push(...summaryParts);

                    // updated encrypted content to enable setting it in the last summary part:
                    if (providerOptions?.reasoningEncryptedContent != null) {
                      reasoningMessage.encrypted_content =
                        providerOptions.reasoningEncryptedContent;
                    }
                  }
                }
              } else {
                // No itemId — fall back to encrypted_content if available.
                // The OpenAI Responses API accepts reasoning items without an
                // id when encrypted_content is provided, enabling multi-turn
                // reasoning even when server-side item persistence is not used
                // or when itemId has been stripped from providerOptions.
                const encryptedContent =
                  providerOptions?.reasoningEncryptedContent;

                if (encryptedContent != null) {
                  const summaryParts: Array<{
                    type: 'summary_text';
                    text: string;
                  }> = [];
                  if (part.text.length > 0) {
                    summaryParts.push({
                      type: 'summary_text',
                      text: part.text,
                    });
                  }
                  input.push({
                    type: 'reasoning',
                    encrypted_content: encryptedContent,
                    summary: summaryParts,
                  });
                } else {
                  warnings.push({
                    type: 'other',
                    message: `Non-OpenAI reasoning parts are not supported. Skipping reasoning part: ${stringifyWithBigIntAndCycles(part)}.`,
                  });
                }
              }
              break;
            }

            case 'custom': {
              if (part.kind === 'openai.compaction') {
                const providerOptions =
                  part.providerOptions?.[providerOptionsName];
                const id = providerOptions?.itemId as string | undefined;

                if (hasConversation && id != null) {
                  break;
                }

                if (store && id != null) {
                  input.push({ type: 'item_reference', id });
                  break;
                }

                const encryptedContent = providerOptions?.encryptedContent as
                  | string
                  | undefined;

                if (id != null) {
                  input.push({
                    type: 'compaction',
                    id,
                    encrypted_content: encryptedContent!,
                  } satisfies OpenAIResponsesCompactionItem);
                }
              }
              break;
            }
          }
        }

        break;
      }

      case 'tool': {
        for (const part of content) {
          if (part.type === 'tool-approval-response') {
            const approvalResponse = part;

            if (processedApprovalIds.has(approvalResponse.approvalId)) {
              continue;
            }
            processedApprovalIds.add(approvalResponse.approvalId);

            if (store && !hasConversation && !hasPreviousResponseId) {
              input.push({
                type: 'item_reference',
                id: approvalResponse.approvalId,
              });
            }

            input.push({
              type: 'mcp_approval_response',
              approval_request_id: approvalResponse.approvalId,
              approve: approvalResponse.approved,
            });
            continue;
          }

          const parallelToolCallMetadata = getParallelToolCallMetadata({
            providerOptions: part.providerOptions,
            providerOptionsName,
          });
          const parallelToolResultGroup =
            parallelToolCallMetadata == null
              ? undefined
              : parallelToolResultGroups.get(
                  parallelToolCallMetadata.toolCallId,
                );

          if (
            parallelToolCallMetadata != null &&
            parallelToolResultGroup != null &&
            hasSameParallelToolCall(
              parallelToolResultGroup.metadata,
              parallelToolCallMetadata,
            )
          ) {
            if (
              !emittedParallelToolResults.has(
                parallelToolResultGroup.metadata.toolCallId,
              )
            ) {
              emittedParallelToolResults.add(
                parallelToolResultGroup.metadata.toolCallId,
              );

              const toolOutputs = await Promise.all(
                parallelToolResultGroup.results.map(async result => {
                  const promptCacheBreakpoint =
                    getScalarToolResultPromptCacheBreakpoint({
                      output: result.output,
                      toolResultProviderOptions: result.providerOptions,
                      providerOptionsName,
                    });

                  return {
                    output: await convertFunctionToolResultOutput({
                      output: result.output,
                      toolName: result.toolName,
                      outputSchemaToolNames,
                      providerOptionsName,
                      warnings,
                    }),
                    promptCacheBreakpoint,
                  };
                }),
              );
              const serializedToolOutputs = toolOutputs.map(({ output }) =>
                typeof output === 'string'
                  ? output
                  : stringifyWithBigIntAndCycles(output),
              );
              const hasPromptCacheBreakpoint = toolOutputs.some(
                ({ promptCacheBreakpoint }) => promptCacheBreakpoint != null,
              );

              input.push({
                type: 'function_call_output',
                call_id: parallelToolResultGroup.metadata.toolCallId,
                // The internal wrapper returns one output containing the child
                // results in the same order as the original tool_uses array.
                output: hasPromptCacheBreakpoint
                  ? serializedToolOutputs.map((text, index) => ({
                      type: 'input_text',
                      text: index === 0 ? text : `\n${text}`,
                      ...(toolOutputs[index].promptCacheBreakpoint != null && {
                        prompt_cache_breakpoint:
                          toolOutputs[index].promptCacheBreakpoint,
                      }),
                    }))
                  : serializedToolOutputs.join('\n'),
              });

              for (const result of parallelToolResultGroup.results) {
                const additionalTools = await resolveAdditionalTools({
                  providerOptions: result.providerOptions,
                  providerOptionsName,
                  findAdditionalToolDefinition,
                  seenWarnings: seenAdditionalToolWarnings,
                  droppedToolNames: droppedAdditionalToolNames,
                  warnings,
                });
                if (additionalTools != null) {
                  input.push({
                    type: 'additional_tools',
                    role: 'developer',
                    tools: additionalTools,
                  });
                }
              }
            }
            continue;
          }

          const output = part.output;

          // Skip execution-denied with approvalId - already handled via tool-approval-response
          if (output.type === 'execution-denied') {
            const approvalId = (
              output.providerOptions?.openai as { approvalId?: string }
            )?.approvalId;

            if (approvalId) {
              continue;
            }
          }

          const resolvedToolName = toolNameMapping.toProviderToolName(
            part.toolName,
          );

          if (part.toolName === toolSearchToolName && output.type === 'json') {
            const parsedOutput = await validateTypes({
              value: output.value,
              schema: toolSearchOutputSchema,
            });

            input.push({
              type: 'tool_search_output',
              execution: 'client',
              call_id: part.toolCallId,
              status: 'completed',
              tools: parsedOutput.tools,
            });
            continue;
          }

          if (
            videoReadToolName != null &&
            part.toolName === videoReadToolName
          ) {
            const callKind = videoReadCallKinds.get(part.toolCallId);
            const value =
              output.type === 'json'
                ? output.value
                : {
                    type: callKind ?? 'read',
                    output:
                      output.type === 'text'
                        ? output.value
                        : 'The requested video segment is unavailable.',
                  };
            input.push(
              await toOpenAIResponsesVideoCallOutput({
                value,
                execution: 'client',
                callKind,
                callId: part.toolCallId,
              }),
            );
            continue;
          }

          if (
            hasLocalShellTool &&
            resolvedToolName === 'local_shell' &&
            output.type === 'json'
          ) {
            const parsedOutput = await validateTypes({
              value: output.value,
              schema: localShellOutputSchema,
            });

            input.push({
              type: 'local_shell_call_output',
              call_id: part.toolCallId,
              output: parsedOutput.output,
            });
            continue;
          }

          if (
            hasShellTool &&
            resolvedToolName === 'shell' &&
            output.type === 'json'
          ) {
            const parsedOutput = await validateTypes({
              value: output.value,
              schema: shellOutputSchema,
            });

            input.push({
              type: 'shell_call_output',
              call_id: part.toolCallId,
              ...(parsedOutput.maxOutputLength != null && {
                max_output_length: parsedOutput.maxOutputLength,
              }),
              output: parsedOutput.output.map(item => ({
                stdout: item.stdout,
                stderr: item.stderr,
                outcome:
                  item.outcome.type === 'timeout'
                    ? { type: 'timeout' as const }
                    : {
                        type: 'exit' as const,
                        exit_code: item.outcome.exitCode,
                      },
              })),
            });
            continue;
          }

          if (
            hasApplyPatchTool &&
            part.toolName === 'apply_patch' &&
            output.type === 'json'
          ) {
            const parsedOutput = await validateTypes({
              value: output.value,
              schema: applyPatchOutputSchema,
            });

            input.push({
              type: 'apply_patch_call_output',
              call_id: part.toolCallId,
              status: parsedOutput.status,
              output: parsedOutput.output,
            });
            continue;
          }

          if (
            hasComputerTool &&
            resolvedToolName === 'computer' &&
            output.type === 'json'
          ) {
            const parsedOutput = await validateTypes({
              value: output.value,
              schema: computerOutputSchema,
            });

            input.push({
              type: 'computer_call_output',
              call_id: part.toolCallId,
              output: {
                type: 'computer_screenshot',
                image_url: parsedOutput.output.imageUrl,
                file_id: parsedOutput.output.fileId,
                detail: parsedOutput.output.detail,
              },
              acknowledged_safety_checks:
                parsedOutput.acknowledgedSafetyChecks?.map(safetyCheck => ({
                  id: safetyCheck.id,
                  code: safetyCheck.code,
                  message: safetyCheck.message,
                })),
            });
            continue;
          }

          if (customProviderToolNames?.has(resolvedToolName)) {
            const promptCacheBreakpoint =
              getScalarToolResultPromptCacheBreakpoint({
                output,
                toolResultProviderOptions: part.providerOptions,
                providerOptionsName,
              });
            const convertScalarOutput = (
              value: string,
            ): OpenAIResponsesCustomToolCallOutput['output'] =>
              promptCacheBreakpoint == null
                ? value
                : [
                    {
                      type: 'input_text',
                      text: value,
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    },
                  ];
            let outputValue: OpenAIResponsesCustomToolCallOutput['output'];
            switch (output.type) {
              case 'text':
                outputValue = convertScalarOutput(output.value);
                break;
              case 'error-text':
              case 'error-json':
                outputValue = convertScalarOutput(
                  stringifyWithBigIntAndCycles({ error: output.value }),
                );
                break;
              case 'execution-denied':
                outputValue = convertScalarOutput(
                  output.reason ?? 'Tool call execution denied.',
                );
                break;
              case 'json':
                outputValue = convertScalarOutput(
                  stringifyWithBigIntAndCycles(output.value),
                );
                break;
              case 'content':
                outputValue = output.value
                  .map(item => {
                    const promptCacheBreakpoint = getPromptCacheBreakpoint(
                      item.providerOptions,
                      providerOptionsName,
                    );
                    switch (item.type) {
                      case 'text':
                        return {
                          type: 'input_text' as const,
                          text: item.text,
                          ...(promptCacheBreakpoint != null && {
                            prompt_cache_breakpoint: promptCacheBreakpoint,
                          }),
                        };
                      case 'file': {
                        const topLevel = getTopLevelMediaType(item.mediaType);
                        const imageDetail =
                          item.providerOptions?.[providerOptionsName]
                            ?.imageDetail;

                        if (item.data.type === 'data') {
                          const fullMediaType = resolveFullMediaType({
                            part: item,
                          });
                          if (topLevel === 'image') {
                            return {
                              type: 'input_image' as const,
                              image_url: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                              detail: imageDetail,
                              ...(promptCacheBreakpoint != null && {
                                prompt_cache_breakpoint: promptCacheBreakpoint,
                              }),
                            };
                          }
                          return {
                            type: 'input_file' as const,
                            filename: item.filename ?? 'data',
                            file_data: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }

                        if (item.data.type === 'url') {
                          if (topLevel === 'image') {
                            return {
                              type: 'input_image' as const,
                              image_url: item.data.url.toString(),
                              detail: imageDetail,
                              ...(promptCacheBreakpoint != null && {
                                prompt_cache_breakpoint: promptCacheBreakpoint,
                              }),
                            };
                          }
                          return {
                            type: 'input_file' as const,
                            file_url: item.data.url.toString(),
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }

                        warnings.push({
                          type: 'other',
                          message: `unsupported custom tool content part type: ${item.type} with data type: ${item.data.type}`,
                        });
                        return;
                      }
                      default:
                        warnings.push({
                          type: 'other',
                          message: `unsupported custom tool content part type: ${item.type}`,
                        });
                    }
                  })
                  .filter(isNonNullable);
                break;
              default:
                outputValue = '';
            }
            input.push({
              type: 'custom_tool_call_output',
              call_id: part.toolCallId,
              output: outputValue,
            } satisfies OpenAIResponsesCustomToolCallOutput);
            continue;
          }

          const resultCaller = part.providerOptions?.[providerOptionsName]
            ?.caller as
            | { type: 'direct' }
            | { type: 'program'; callerId: string }
            | undefined;

          if (
            output.type === 'execution-denied' &&
            (resultCaller?.type === 'program' ||
              programmaticToolCallIds.has(part.toolCallId))
          ) {
            throw new UnsupportedFunctionalityError({
              functionality:
                'execution-denied results for programmatic tool calls',
            });
          }

          const contentValue = await convertFunctionToolResultOutput({
            output,
            toolName: part.toolName,
            outputSchemaToolNames,
            promptCacheBreakpoint: getScalarToolResultPromptCacheBreakpoint({
              output,
              toolResultProviderOptions: part.providerOptions,
              providerOptionsName,
            }),
            providerOptionsName,
            warnings,
          });

          const caller = mapToolCaller(resultCaller);

          input.push({
            type: 'function_call_output',
            call_id: part.toolCallId,
            output: contentValue,
            ...(caller != null && { caller }),
          });

          const additionalTools = await resolveAdditionalTools({
            providerOptions: part.providerOptions,
            providerOptionsName,
            findAdditionalToolDefinition,
            seenWarnings: seenAdditionalToolWarnings,
            droppedToolNames: droppedAdditionalToolNames,
            warnings,
          });
          if (additionalTools != null) {
            input.push({
              type: 'additional_tools',
              role: 'developer',
              tools: additionalTools,
            });
          }
        }

        break;
      }

      default: {
        const _exhaustiveCheck: never = role;
        throw new Error(`Unsupported role: ${_exhaustiveCheck}`);
      }
    }
  }

  // when store is false, remove reasoning parts without encrypted content
  if (
    !store &&
    input.some(
      item =>
        'type' in item &&
        item.type === 'reasoning' &&
        item.encrypted_content == null,
    )
  ) {
    warnings.push({
      type: 'other',
      message:
        'Reasoning parts without encrypted content are not supported when store is false. Skipping reasoning parts.',
    });
    input = input.filter(
      item =>
        !('type' in item) ||
        item.type !== 'reasoning' ||
        item.encrypted_content != null,
    );
  }

  if (droppedAdditionalToolNames.size > 0) {
    warnings.push({
      type: 'unsupported',
      feature: 'additionalTools',
      details: `additional tool definitions are only sent for tools registered in the request; dropped the definitions of unregistered tools: ${formatDroppedToolNames(droppedAdditionalToolNames)}`,
    });
  }

  return { input, warnings };
}

const openaiResponsesReasoningProviderOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      itemId: z.string().nullish(),
      reasoningEncryptedContent: z.string().nullish(),
    }),
  ),
);

export type OpenAIResponsesReasoningProviderOptions = InferSchema<
  typeof openaiResponsesReasoningProviderOptionsSchema
>;

async function parseToolResultAdditionalTools({
  providerOptions,
  providerOptionsName,
}: {
  providerOptions: SharedV4ProviderOptions | undefined;
  providerOptionsName: string;
}) {
  const options = await parseProviderOptions({
    provider: providerOptionsName,
    providerOptions,
    schema: openaiResponsesToolResultOptionsSchema,
  });
  if (options?.additionalTools != null || providerOptionsName === 'openai') {
    return options?.additionalTools;
  }
  const openaiOptions = await parseProviderOptions({
    provider: 'openai',
    providerOptions,
    schema: openaiResponsesToolResultOptionsSchema,
  });
  return openaiOptions?.additionalTools;
}

/**
 * Replaces `additionalTools` entries from a tool result with the definitions of
 * the tools registered for this request.
 */
async function resolveAdditionalTools({
  providerOptions,
  providerOptionsName,
  findAdditionalToolDefinition,
  seenWarnings,
  droppedToolNames,
  warnings,
}: {
  providerOptions: SharedV4ProviderOptions | undefined;
  providerOptionsName: string;
  findAdditionalToolDefinition: AdditionalToolResolver | undefined;
  seenWarnings: Set<string>;
  droppedToolNames: Set<string>;
  warnings: Array<SharedV4Warning>;
}): Promise<Array<OpenAIResponsesAdditionalTool> | undefined> {
  const additionalTools = await parseToolResultAdditionalTools({
    providerOptions,
    providerOptionsName,
  });

  return filterAdditionalTools({
    additionalTools,
    findAdditionalToolDefinition,
    seenWarnings,
    droppedToolNames,
    warnings,
  });
}

/**
 * Replaces `additionalTools` entries from the prompt with the definitions of
 * the tools registered for this request.
 *
 * Prompts can contain replayed conversation history, so their tool definitions
 * are not trusted. An entry only selects a registered tool: the provider sends
 * the definition derived from the registered tool, and entries for tools that
 * are not registered are dropped.
 */
async function filterAdditionalTools({
  additionalTools,
  findAdditionalToolDefinition,
  seenWarnings,
  droppedToolNames,
  warnings,
}: {
  additionalTools: Array<OpenAIResponsesAdditionalTool> | undefined;
  findAdditionalToolDefinition: AdditionalToolResolver | undefined;
  seenWarnings: Set<string>;
  droppedToolNames: Set<string>;
  warnings: Array<SharedV4Warning>;
}): Promise<Array<OpenAIResponsesAdditionalTool> | undefined> {
  if (additionalTools == null || additionalTools.length === 0) {
    return undefined;
  }

  const resolvedTools: Array<OpenAIResponsesAdditionalTool> = [];
  const seenDefinitions = new Set<string>();

  for (const additionalTool of additionalTools) {
    const resolved = await findAdditionalToolDefinition?.({
      type: additionalTool.type,
      name: additionalTool.name,
    });

    if (resolved == null) {
      droppedToolNames.add(additionalTool.name);
      continue;
    }

    for (const warning of resolved.warnings) {
      const signature = JSON.stringify(warning);

      if (!seenWarnings.has(signature)) {
        seenWarnings.add(signature);
        warnings.push(warning);
      }
    }

    if (resolved.definition == null) {
      continue;
    }

    pushDefinitionMismatchWarning({
      additionalTool,
      definition: resolved.definition,
      seenWarnings,
      warnings,
    });

    const definition = narrowNamespaceDefinition({
      registeredDefinition: resolved.definition,
      additionalTool,
      droppedToolNames,
    });

    if (definition == null) {
      continue;
    }

    // Replayed history can repeat an entry; send each definition once.
    const signature = JSON.stringify(definition);

    if (seenDefinitions.has(signature)) {
      continue;
    }

    seenDefinitions.add(signature);
    resolvedTools.push(definition);
  }

  return resolvedTools.length > 0 ? resolvedTools : undefined;
}

/**
 * A namespace entry names the tools to load. Send only the registered tools of
 * the namespace that the entry names, so an entry cannot load more of a
 * namespace than it asked for.
 */
function narrowNamespaceDefinition({
  registeredDefinition,
  additionalTool,
  droppedToolNames,
}: {
  registeredDefinition: OpenAIResponsesAdditionalTool;
  additionalTool: OpenAIResponsesAdditionalTool;
  droppedToolNames: Set<string>;
}): OpenAIResponsesAdditionalTool | undefined {
  if (
    registeredDefinition.type !== 'namespace' ||
    additionalTool.type !== 'namespace'
  ) {
    return registeredDefinition;
  }

  const requestedToolNames = new Set(
    additionalTool.tools.map(tool => tool.name),
  );
  const registeredToolNames = new Set(
    registeredDefinition.tools.map(tool => tool.name),
  );

  for (const toolName of requestedToolNames) {
    if (!registeredToolNames.has(toolName)) {
      droppedToolNames.add(toolName);
    }
  }

  const tools = registeredDefinition.tools.filter(tool =>
    requestedToolNames.has(tool.name),
  );

  return tools.length > 0 ? { ...registeredDefinition, tools } : undefined;
}

/**
 * The entry in the history is not sent, so a `strict` or `defer_loading` value
 * that differs from the registered tool is ignored. Warn instead of silently
 * changing the behavior the entry asks for.
 */
function pushDefinitionMismatchWarning({
  additionalTool,
  definition,
  seenWarnings,
  warnings,
}: {
  additionalTool: OpenAIResponsesAdditionalTool;
  definition: OpenAIResponsesAdditionalTool;
  seenWarnings: Set<string>;
  warnings: Array<SharedV4Warning>;
}) {
  if (additionalTool.type !== 'function' || definition.type !== 'function') {
    return;
  }

  const mismatchedFields: Array<string> = [];

  if (
    additionalTool.strict != null &&
    additionalTool.strict !== definition.strict
  ) {
    mismatchedFields.push('strict');
  }

  if (
    additionalTool.defer_loading != null &&
    additionalTool.defer_loading !== (definition.defer_loading ?? false)
  ) {
    mismatchedFields.push('defer_loading');
  }

  if (mismatchedFields.length === 0) {
    return;
  }

  const warning: SharedV4Warning = {
    type: 'unsupported',
    feature: `additionalTools entry "${definition.name}"`,
    details: `the history entry sets ${mismatchedFields.join(' and ')} differently from the registered tool; the registered definition is sent`,
  };
  const signature = JSON.stringify(warning);

  if (!seenWarnings.has(signature)) {
    seenWarnings.add(signature);
    warnings.push(warning);
  }
}

function formatDroppedToolNames(names: Set<string>): string {
  const maxNames = 5;
  const maxNameLength = 80;
  const formattedNames = [...names]
    .slice(0, maxNames)
    .map(name =>
      JSON.stringify(
        name.length > maxNameLength
          ? `${name.slice(0, maxNameLength)}...`
          : name,
      ),
    );

  return names.size > maxNames
    ? `${formattedNames.join(', ')} and ${names.size - maxNames} more`
    : formattedNames.join(', ');
}
