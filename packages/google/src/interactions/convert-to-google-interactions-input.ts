import {
  UnsupportedFunctionalityError,
  type LanguageModelV4CallOptions,
  type LanguageModelV4FilePart,
  type LanguageModelV4Prompt,
  type LanguageModelV4ToolResultOutput,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  convertToBase64,
  getTopLevelMediaType,
  isFullMediaType,
  resolveFullMediaType,
  resolveProviderReference,
  secureJsonParse,
} from '@ai-sdk/provider-utils';
import type {
  GoogleInteractionsBuiltinToolCallStep,
  GoogleInteractionsBuiltinToolResultStep,
  GoogleInteractionsContent,
  GoogleInteractionsContentBlock,
  GoogleInteractionsFileProcessing,
  GoogleInteractionsFunctionResultContent,
  GoogleInteractionsFunctionResultPart,
  GoogleInteractionsGoogleMapsResultEntry,
  GoogleInteractionsGoogleSearchResultEntry,
  GoogleInteractionsInput,
  GoogleInteractionsStep,
  GoogleInteractionsSystemInputStep,
  GoogleInteractionsTextContent,
  GoogleInteractionsURLContextResultEntry,
} from './google-interactions-prompt';
import { googleInteractionsSystemMessageOptionsSchema } from './google-interactions-system-message-options';
import {
  googleInteractionsFileOptionsSchema,
  type GoogleInteractionsFileOptions,
} from './google-interactions-file-options';

export type GoogleInteractionsMediaResolution =
  | 'low'
  | 'medium'
  | 'high'
  | 'ultra_high';

export type ConvertToGoogleInteractionsInputResult = {
  input: GoogleInteractionsInput;
  systemInstruction: string | undefined;
  warnings: Array<SharedV4Warning>;
};

/**
 * Converts an AI SDK `LanguageModelV4Prompt` into the Gemini Interactions
 * request shape (`{ input: Array<Step>, system_instruction }`).
 *
 * Prior assistant content round-trips as discrete steps:
 *   - text / image content → `model_output` step with a single `content` array
 *   - reasoning → `thought` step (`signature` + `summary`)
 *   - tool-call → `function_call` step
 * User turns are sent as `user_input` steps whose `content[]` holds the
 * user's text and files. Tool results are top-level `function_result` inputs.
 * Leading system messages form the baseline `system_instruction`. Later system
 * messages (or explicit `systemInput` / tool updates) become `system_input`
 * steps directly before their user turn, with added tools resolved from the
 * registered SDK function definitions.
 *
 * Handles text parts, file parts (image / audio / document / video, all four
 * `data.type` shapes), tool-call/tool-result round-tripping, per-step
 * `signature` round-tripping, and statefulness compaction (drop assistant/tool
 * turns whose `providerOptions.google.interactionId === previousInteractionId`).
 */
export function convertToGoogleInteractionsInput({
  prompt,
  previousInteractionId,
  store,
  mediaResolution,
  tools,
}: {
  prompt: LanguageModelV4Prompt;
  previousInteractionId?: string;
  store?: boolean;
  mediaResolution?: GoogleInteractionsMediaResolution;
  tools?: LanguageModelV4CallOptions['tools'];
}): ConvertToGoogleInteractionsInputResult {
  const warnings: Array<SharedV4Warning> = [];

  /*
   * Behavior matrix for compaction:
   *
   * - `previousInteractionId` set + `store !== false` → compact history (drop
   *   assistant/tool turns whose `providerMetadata.google.interactionId`
   *   matches), emit `previous_interaction_id`.
   * - `previousInteractionId` set + `store === false` → emit warning
   *   (incoherent combo), still send full history (NO compaction).
   * - `store === false`, no `previousInteractionId` → no compaction.
   * - Default → no compaction.
   */
  const incoherentCombo = previousInteractionId != null && store === false;
  const shouldCompact = previousInteractionId != null && store !== false;
  if (incoherentCombo) {
    warnings.push({
      type: 'other',
      message:
        'google.interactions: providerOptions.google.previousInteractionId was set together with store: false. These are incoherent (the prior interaction cannot be referenced when nothing was stored on the server); the full history will be sent and previous_interaction_id will still be emitted.',
    });
  }

  const compactedPrompt = shouldCompact
    ? compactPromptForPreviousInteraction({
        prompt,
        previousInteractionId,
      })
    : prompt;

  const systemTexts: Array<string> = [];
  const steps: Array<GoogleInteractionsStep> = [];
  const mcpCallIds = new Set<string>();
  const mcpServerNamesByCallId = new Map<string, string>();
  // Determine the baseline before compaction so dropping a stored assistant
  // message cannot promote a later instruction into the top-level instruction.
  const leadingSystemMessages = new Set<LanguageModelV4Prompt[number]>();
  for (const message of prompt) {
    if (message.role !== 'system') break;
    leadingSystemMessages.add(message);
  }
  let pendingSystemInput: GoogleInteractionsSystemInputStep | undefined;

  const getFunctionTool = (name: string) => {
    const tool = tools?.find(tool => tool.name === name);
    if (tool?.type !== 'function') {
      throw new UnsupportedFunctionalityError({
        functionality: `google.interactions system_input tool "${name}": only registered, active function tools can be added or removed`,
      });
    }
    return tool;
  };

  for (const message of compactedPrompt) {
    if (
      pendingSystemInput != null &&
      message.role !== 'system' &&
      message.role !== 'user'
    ) {
      throw new UnsupportedFunctionalityError({
        functionality:
          'google.interactions system_input must be followed directly by a user message',
      });
    }
    switch (message.role) {
      case 'system': {
        const options = googleInteractionsSystemMessageOptionsSchema.parse(
          message.providerOptions?.google ?? {},
        );
        if (
          leadingSystemMessages.has(message) &&
          pendingSystemInput == null &&
          options.systemInput !== true &&
          !options.addedTools?.length &&
          !options.removedTools?.length
        ) {
          systemTexts.push(message.content);
          break;
        }

        pendingSystemInput ??= { type: 'system_input', content: [] };
        if (message.content.length > 0) {
          pendingSystemInput.content.push({
            type: 'text',
            text: message.content,
          });
        }
        for (const name of options.addedTools ?? []) {
          const tool = getFunctionTool(name);
          (pendingSystemInput.added_tools ??= []).push({
            type: 'function',
            name: tool.name,
            description: tool.description ?? '',
            parameters: tool.inputSchema,
          });
        }
        for (const name of options.removedTools ?? []) {
          getFunctionTool(name);
          (pendingSystemInput.removed_tools ??= []).push({
            type: 'function',
            name,
          });
        }
        break;
      }
      case 'user': {
        const content: Array<GoogleInteractionsContentBlock> = [];
        for (const part of message.content) {
          if (part.type === 'text') {
            content.push({ type: 'text', text: part.text });
          } else if (part.type === 'file') {
            const fileBlock = convertFilePartToContent({
              part,
              warnings,
              mediaResolution,
            });
            if (fileBlock != null) {
              content.push(fileBlock);
            }
          }
        }
        const merged = mergeAdjacentTextContent(content);
        if (pendingSystemInput != null) {
          if (
            merged.length === 0 ||
            (pendingSystemInput.content.length === 0 &&
              !pendingSystemInput.added_tools?.length &&
              !pendingSystemInput.removed_tools?.length)
          ) {
            throw new UnsupportedFunctionalityError({
              functionality:
                'google.interactions system_input requires text or tool updates and a non-empty following user message',
            });
          }
          steps.push(pendingSystemInput);
          pendingSystemInput = undefined;
        }
        if (merged.length > 0) {
          steps.push({ type: 'user_input', content: merged });
        }
        break;
      }
      case 'assistant': {
        /*
         * Prior assistant content fans out into one step per logical block.
         * Adjacent text/image content blocks are coalesced into a single
         * `model_output` step (matching how the API emits them on output);
         * reasoning and tool-calls each become their own step.
         */
        let pendingModelOutput: Array<GoogleInteractionsContentBlock> = [];
        const flushModelOutput = () => {
          if (pendingModelOutput.length > 0) {
            steps.push({ type: 'model_output', content: pendingModelOutput });
            pendingModelOutput = [];
          }
        };

        for (const part of message.content) {
          if (part.type === 'text') {
            pendingModelOutput.push({ type: 'text', text: part.text });
          } else if (part.type === 'reasoning') {
            flushModelOutput();
            const signature = part.providerOptions?.google?.signature as
              | string
              | undefined;
            steps.push({
              type: 'thought',
              ...(signature != null ? { signature } : {}),
              summary:
                part.text.length > 0
                  ? [{ type: 'text', text: part.text }]
                  : undefined,
            });
          } else if (part.type === 'file') {
            const fileBlock = convertFilePartToContent({
              part,
              warnings,
              mediaResolution,
            });
            if (fileBlock != null) {
              pendingModelOutput.push(fileBlock);
            }
          } else if (part.type === 'custom') {
            flushModelOutput();
            const google = part.providerOptions?.google as
              | {
                  processingId?: unknown;
                  processingCallId?: unknown;
                  signature?: unknown;
                }
              | undefined;
            const signature =
              typeof google?.signature === 'string'
                ? google.signature
                : undefined;

            if (
              part.kind === 'google.processing_call' &&
              typeof google?.processingId === 'string'
            ) {
              steps.push({
                type: 'processing_call',
                id: google.processingId,
                ...(signature != null ? { signature } : {}),
              });
            } else if (
              part.kind === 'google.processing_result' &&
              typeof google?.processingCallId === 'string'
            ) {
              steps.push({
                type: 'processing_result',
                call_id: google.processingCallId,
                ...(signature != null ? { signature } : {}),
              });
            } else {
              warnings.push({
                type: 'other',
                message: `google.interactions: unsupported or invalid custom assistant content part "${part.kind}"; part dropped.`,
              });
            }
          } else if (part.type === 'tool-call') {
            flushModelOutput();
            const google = part.providerOptions?.google as
              | {
                  signature?: unknown;
                  searchType?: unknown;
                  serverName?: unknown;
                }
              | undefined;
            const signature =
              typeof google?.signature === 'string' &&
              google.signature.length > 0
                ? google.signature
                : undefined;
            const args =
              typeof part.input === 'string'
                ? safeParseToolArgs(part.input)
                : ((part.input ?? {}) as Record<string, unknown>);

            if (part.providerExecuted === true) {
              const searchType =
                typeof google?.searchType === 'string' &&
                google.searchType.length > 0
                  ? google.searchType
                  : undefined;
              const serverName =
                typeof google?.serverName === 'string' &&
                google.serverName.length > 0
                  ? google.serverName
                  : undefined;
              const builtinStep = convertBuiltinToolCallPart({
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                args,
                signature,
                searchType,
                serverName,
                mcpCallIds,
                mcpServerNamesByCallId,
                warnings,
              });
              if (builtinStep != null) {
                steps.push(builtinStep);
              }
            } else {
              steps.push({
                type: 'function_call',
                id: part.toolCallId,
                name: part.toolName,
                arguments: args,
                ...(signature != null ? { signature } : {}),
              });
            }
          } else if (part.type === 'tool-result') {
            flushModelOutput();
            const google = part.providerOptions?.google as
              | {
                  signature?: unknown;
                  serverName?: unknown;
                }
              | undefined;
            const signature =
              typeof google?.signature === 'string' &&
              google.signature.length > 0
                ? google.signature
                : undefined;
            const serverName =
              typeof google?.serverName === 'string' &&
              google.serverName.length > 0
                ? google.serverName
                : mcpServerNamesByCallId.get(part.toolCallId);
            const builtinResultStep = convertBuiltinToolResultPart({
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              output: part.output,
              signature,
              serverName,
              mcpCallIds,
              warnings,
            });
            if (builtinResultStep != null) {
              steps.push(builtinResultStep);
            }
          } else {
            warnings.push({
              type: 'other',
              message: `google.interactions: unsupported assistant content part type "${part.type}"; part dropped.`,
            });
          }
        }
        flushModelOutput();
        break;
      }
      case 'tool': {
        // The EAP accepts document/audio results in top-level function_result
        // inputs, but rejects them when nested inside user_input.content.
        for (const part of message.content) {
          if (part.type !== 'tool-result') {
            warnings.push({
              type: 'other',
              message: `google.interactions: unsupported tool message part type "${part.type}"; part dropped.`,
            });
            continue;
          }
          steps.push(
            convertToolResultPart({
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              output: part.output,
              signature: part.providerOptions?.google?.signature as
                | string
                | undefined,
              warnings,
              mediaResolution,
            }),
          );
        }
        break;
      }
    }
  }

  if (pendingSystemInput != null) {
    throw new UnsupportedFunctionalityError({
      functionality:
        'google.interactions system_input must be followed directly by a user message',
    });
  }

  const systemInstruction =
    systemTexts.length > 0 ? systemTexts.join('\n\n') : undefined;

  return { input: steps, systemInstruction, warnings };
}

/**
 * Maps a single AI SDK `LanguageModelV4FilePart` to a Gemini Interactions
 * content block (`image` / `audio` / `document` / `video`).
 */
function convertFilePartToContent({
  part,
  warnings,
  mediaResolution,
}: {
  part: LanguageModelV4FilePart;
  warnings: Array<SharedV4Warning>;
  mediaResolution?: GoogleInteractionsMediaResolution;
}): GoogleInteractionsContent | undefined {
  if (part.data.type === 'text') {
    return {
      type: 'text',
      text: part.data.text,
    };
  }

  const topLevel = getTopLevelMediaType(part.mediaType);
  let kind: 'image' | 'audio' | 'video' | 'document' | undefined;
  switch (topLevel) {
    case 'image':
      kind = 'image';
      break;
    case 'audio':
      kind = 'audio';
      break;
    case 'video':
      kind = 'video';
      break;
    case 'application':
    case 'text':
      kind = 'document';
      break;
    default:
      kind = undefined;
  }

  if (kind == null) {
    warnings.push({
      type: 'other',
      message: `google.interactions: unsupported file media type "${part.mediaType}"; part dropped.`,
    });
    return undefined;
  }

  const fileOptions = googleInteractionsFileOptionsSchema.parse(
    Object.fromEntries(
      Object.entries(part.providerOptions?.google ?? {}).filter(
        ([, value]) => value != null,
      ),
    ),
  );
  const resolution = fileOptions.resolution ?? mediaResolution;
  const resolutionField =
    resolution != null && kind !== 'audio' ? { resolution } : {};
  const processingField =
    kind !== 'image' ? getFileProcessingField(fileOptions.processing) : {};
  if (fileOptions.referenceType != null && kind !== 'image') {
    warnings.push({
      type: 'other',
      message: `google.interactions: referenceType applies to image parts only; ignored for "${part.mediaType}".`,
    });
  }
  const annotationsField =
    fileOptions.referenceType != null && kind === 'image'
      ? {
          annotations: [
            {
              type: 'image_metadata' as const,
              reference_type: fileOptions.referenceType,
            },
          ],
        }
      : {};

  switch (part.data.type) {
    case 'data': {
      const mimeType = resolveFullMediaType({ part });
      return {
        type: kind,
        data: convertToBase64(part.data.data),
        mime_type: mimeType,
        ...resolutionField,
        ...processingField,
        ...annotationsField,
      };
    }
    case 'url': {
      return {
        type: kind,
        uri: part.data.url.toString(),
        ...(isFullMediaType(part.mediaType)
          ? { mime_type: part.mediaType }
          : {}),
        ...resolutionField,
        ...processingField,
        ...annotationsField,
      };
    }
    case 'reference': {
      const uri = resolveProviderReference({
        reference: part.data.reference,
        provider: 'google',
      });
      return {
        type: kind,
        uri,
        ...(isFullMediaType(part.mediaType)
          ? { mime_type: part.mediaType }
          : {}),
        ...resolutionField,
        ...processingField,
        ...annotationsField,
      };
    }
  }
}

function getFileProcessingField(
  processing: GoogleInteractionsFileOptions['processing'],
): { processing?: GoogleInteractionsFileProcessing } {
  if (processing == null) {
    return {};
  }

  if (processing === 'agentic' || processing === 'static') {
    return { processing };
  }

  if (processing.type === 'static') {
    return {
      processing: {
        type: 'static',
        ...(processing.startOffset != null
          ? { start_offset: `${processing.startOffset}s` }
          : {}),
        ...(processing.endOffset != null
          ? { end_offset: `${processing.endOffset}s` }
          : {}),
        ...(processing.fps != null ? { fps: processing.fps } : {}),
        ...(processing.contentLayers != null
          ? { content_layers: processing.contentLayers }
          : {}),
        ...(processing.pageOptions != null
          ? {
              page_options: {
                ...(processing.pageOptions.startPage != null
                  ? { start_page: processing.pageOptions.startPage }
                  : {}),
                ...(processing.pageOptions.endPage != null
                  ? { end_page: processing.pageOptions.endPage }
                  : {}),
                ...(processing.pageOptions.contentLayers != null
                  ? { content_layers: processing.pageOptions.contentLayers }
                  : {}),
              },
            }
          : {}),
        ...(processing.spreadsheetOptions != null
          ? {
              spreadsheet_options: {
                ...(processing.spreadsheetOptions.sheetIndex != null
                  ? { sheet_index: processing.spreadsheetOptions.sheetIndex }
                  : {}),
                ...(processing.spreadsheetOptions.visibleCells != null
                  ? {
                      visible_cells: processing.spreadsheetOptions.visibleCells,
                    }
                  : {}),
                ...(processing.spreadsheetOptions.contentLayers != null
                  ? {
                      content_layers:
                        processing.spreadsheetOptions.contentLayers,
                    }
                  : {}),
              },
            }
          : {}),
      },
    };
  }

  return {};
}

/*
 * Drops assistant messages that were part of the linked interaction
 * (`previousInteractionId`). Tool-result turns whose tool-call counterpart
 * was dropped are also pruned to keep the message stream well-formed.
 */
function compactPromptForPreviousInteraction({
  prompt,
  previousInteractionId,
}: {
  prompt: LanguageModelV4Prompt;
  previousInteractionId: string;
}): LanguageModelV4Prompt {
  const out: LanguageModelV4Prompt = [];
  const droppedToolCallIds = new Set<string>();

  for (const message of prompt) {
    if (message.role === 'assistant') {
      const matchesLinkedInteraction = message.content.some(part => {
        const partInteractionId = (
          part as { providerOptions?: { google?: { interactionId?: string } } }
        ).providerOptions?.google?.interactionId;
        return partInteractionId === previousInteractionId;
      });
      if (matchesLinkedInteraction) {
        for (const part of message.content) {
          if (part.type === 'tool-call') {
            droppedToolCallIds.add(part.toolCallId);
          }
        }
        continue;
      }
      out.push(message);
      continue;
    }
    if (message.role === 'tool') {
      const remaining = message.content.filter(part => {
        if (part.type !== 'tool-result') {
          return true;
        }
        return !droppedToolCallIds.has(part.toolCallId);
      });
      if (remaining.length === 0) {
        continue;
      }
      out.push({
        ...message,
        content: remaining,
      });
      continue;
    }
    out.push(message);
  }

  return out;
}

function convertBuiltinToolCallPart({
  toolCallId,
  toolName,
  args,
  signature,
  searchType,
  serverName,
  mcpCallIds,
  mcpServerNamesByCallId,
  warnings,
}: {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  signature: string | undefined;
  searchType: string | undefined;
  serverName: string | undefined;
  mcpCallIds: Set<string>;
  mcpServerNamesByCallId: Map<string, string>;
  warnings: Array<SharedV4Warning>;
}): GoogleInteractionsBuiltinToolCallStep | undefined {
  const sigField = signature != null ? { signature } : {};

  switch (toolName) {
    case 'google_search':
      return {
        type: 'google_search_call',
        id: toolCallId,
        arguments: args,
        ...(searchType != null
          ? {
              search_type: searchType as
                | 'web_search'
                | 'image_search'
                | 'enterprise_web_search',
            }
          : {}),
        ...sigField,
      };
    case 'code_execution':
      return {
        type: 'code_execution_call',
        id: toolCallId,
        arguments: args,
        ...sigField,
      };
    case 'url_context':
      return {
        type: 'url_context_call',
        id: toolCallId,
        arguments: args,
        ...sigField,
      };
    case 'file_search':
      return {
        type: 'file_search_call',
        id: toolCallId,
        ...sigField,
      };
    case 'google_maps':
      return {
        type: 'google_maps_call',
        id: toolCallId,
        arguments: args,
        ...sigField,
      };
    default: {
      if (serverName != null || toolName === 'mcp_server_tool') {
        mcpCallIds.add(toolCallId);
        if (serverName != null) {
          mcpServerNamesByCallId.set(toolCallId, serverName);
        }
        return {
          type: 'mcp_server_tool_call',
          id: toolCallId,
          name: toolName,
          ...(serverName != null ? { server_name: serverName } : {}),
          arguments: args,
          ...sigField,
        };
      }
      warnings.push({
        type: 'other',
        message: `google.interactions: unsupported provider-executed tool call "${toolName}"; part dropped.`,
      });
      return undefined;
    }
  }
}

function unwrapBuiltinToolResultOutput(
  output: LanguageModelV4ToolResultOutput,
): { value: unknown; isError: boolean } {
  switch (output.type) {
    case 'json':
      return { value: output.value, isError: false };
    case 'text':
      return { value: output.value, isError: false };
    case 'error-json':
      return { value: output.value, isError: true };
    case 'error-text':
      return { value: output.value, isError: true };
    case 'execution-denied':
      return {
        value: output.reason ?? 'Tool execution denied by user.',
        isError: true,
      };
    case 'content':
      return { value: output.value, isError: false };
  }
}

function convertBuiltinToolResultPart({
  toolCallId,
  toolName,
  output,
  signature,
  serverName,
  mcpCallIds,
  warnings,
}: {
  toolCallId: string;
  toolName: string;
  output: LanguageModelV4ToolResultOutput;
  signature: string | undefined;
  serverName: string | undefined;
  mcpCallIds: Set<string>;
  warnings: Array<SharedV4Warning>;
}): GoogleInteractionsBuiltinToolResultStep | undefined {
  const { value, isError } = unwrapBuiltinToolResultOutput(output);
  const sigField = signature != null ? { signature } : {};
  const errorField = isError ? { is_error: true } : {};

  switch (toolName) {
    case 'google_search':
      return {
        type: 'google_search_result',
        call_id: toolCallId,
        ...(value != null
          ? {
              result: value as Array<GoogleInteractionsGoogleSearchResultEntry>,
            }
          : {}),
        ...errorField,
        ...sigField,
      };
    case 'code_execution':
      return {
        type: 'code_execution_result',
        call_id: toolCallId,
        ...(value != null
          ? {
              result: typeof value === 'string' ? value : JSON.stringify(value),
            }
          : {}),
        ...errorField,
        ...sigField,
      };
    case 'url_context':
      return {
        type: 'url_context_result',
        call_id: toolCallId,
        ...(value != null
          ? {
              result: value as Array<GoogleInteractionsURLContextResultEntry>,
            }
          : {}),
        ...errorField,
        ...sigField,
      };
    case 'file_search':
      return {
        type: 'file_search_result',
        call_id: toolCallId,
        ...(value != null ? { result: value as Array<unknown> } : {}),
        ...errorField,
        ...sigField,
      };
    case 'google_maps':
      return {
        type: 'google_maps_result',
        call_id: toolCallId,
        ...(value != null
          ? {
              result: value as Array<GoogleInteractionsGoogleMapsResultEntry>,
            }
          : {}),
        ...errorField,
        ...sigField,
      };
    default: {
      if (
        serverName != null ||
        mcpCallIds.has(toolCallId) ||
        toolName === 'mcp_server_tool'
      ) {
        return {
          type: 'mcp_server_tool_result',
          call_id: toolCallId,
          name: toolName,
          ...(serverName != null ? { server_name: serverName } : {}),
          ...(value !== undefined ? { result: value } : {}),
          ...errorField,
          ...sigField,
        };
      }
      warnings.push({
        type: 'other',
        message: `google.interactions: unsupported assistant tool-result "${toolName}"; part dropped.`,
      });
      return undefined;
    }
  }
}

function safeParseToolArgs(input: string): Record<string, unknown> {
  try {
    const parsed = secureJsonParse(input);
    if (
      parsed != null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { value: input };
  }
}

function convertToolResultPart({
  toolCallId,
  toolName,
  output,
  signature,
  warnings,
  mediaResolution,
}: {
  toolCallId: string;
  toolName: string;
  output: LanguageModelV4ToolResultOutput;
  signature: string | undefined;
  warnings: Array<SharedV4Warning>;
  mediaResolution?: GoogleInteractionsMediaResolution;
}): GoogleInteractionsFunctionResultContent {
  const base = {
    type: 'function_result' as const,
    call_id: toolCallId,
    name: toolName,
    ...(signature != null ? { signature } : {}),
  };

  switch (output.type) {
    case 'text':
      return { ...base, result: output.value };
    case 'json':
      return { ...base, result: JSON.stringify(output.value) };
    case 'error-text':
      return { ...base, is_error: true, result: output.value };
    case 'error-json':
      return { ...base, is_error: true, result: JSON.stringify(output.value) };
    case 'execution-denied':
      return {
        ...base,
        is_error: true,
        result: output.reason ?? 'Tool execution denied by user.',
      };
    case 'content': {
      const blocks: Array<GoogleInteractionsFunctionResultPart> = [];
      for (const item of output.value) {
        if (item.type === 'text') {
          blocks.push({ type: 'text', text: item.text });
        } else if (item.type === 'file') {
          if (
            getTopLevelMediaType(item.mediaType) === 'image' &&
            item.data.type === 'text'
          ) {
            warnings.push({
              type: 'other',
              message:
                'google.interactions: tool-result image part with `data.type === "text"` is not representable as an image; part dropped.',
            });
            continue;
          }
          const fileBlock = convertFilePartToContent({
            part: item,
            warnings,
            mediaResolution,
          });
          if (fileBlock != null) {
            blocks.push(fileBlock);
          }
        } else {
          warnings.push({
            type: 'other',
            message: `google.interactions: tool-result content part type "${(item as { type: string }).type}" is not supported; part dropped.`,
          });
        }
      }
      return { ...base, result: blocks };
    }
  }
}

/*
 * Collapses runs of adjacent text content blocks within a single user step
 * into one combined text block, separated by a blank line. Text blocks
 * carrying `annotations` are left untouched (annotations are tied to specific
 * text spans).
 */
function mergeAdjacentTextContent(
  content: Array<GoogleInteractionsContentBlock>,
): Array<GoogleInteractionsContentBlock> {
  if (content.length < 2) {
    return content;
  }
  const result: Array<GoogleInteractionsContentBlock> = [];
  for (const block of content) {
    const last = result[result.length - 1];
    if (
      block.type === 'text' &&
      last != null &&
      last.type === 'text' &&
      (last as GoogleInteractionsTextContent).annotations == null &&
      (block as GoogleInteractionsTextContent).annotations == null
    ) {
      const merged: GoogleInteractionsTextContent = {
        type: 'text',
        text: `${(last as GoogleInteractionsTextContent).text}\n\n${(block as GoogleInteractionsTextContent).text}`,
      };
      result[result.length - 1] = merged;
      continue;
    }
    result.push(block);
  }
  return result;
}
