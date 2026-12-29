import type { JSONObject } from '@ai-sdk/provider';
import { validateTypes, type FlexibleSchema } from '@ai-sdk/provider-utils';
import { UIMessageStreamError } from '../error/ui-message-stream-error';
import type { ProviderMetadata } from '../types';
import type { FinishReason } from '../types/language-model';
import {
  isDataUIMessageChunk,
  type DataUIMessageChunk,
  type InferUIMessageChunk,
  type UIMessageChunk,
} from '../ui-message-stream/ui-message-chunks';
import { createIdMap } from '../util/create-id-map';
import type { ErrorHandler } from '../util/error-handler';
import { mergeObjects } from '../util/merge-objects';
import { parsePartialJson } from '../util/parse-partial-json';
import type { UIDataTypesToSchemas } from './chat';
import {
  getStaticToolName,
  getToolName,
  isDynamicToolUIPart,
  isStaticToolUIPart,
  isToolUIPart,
  type CustomContentUIPart,
  type DataUIPart,
  type DynamicToolUIPart,
  type InferUIMessageData,
  type InferUIMessageToolCall,
  type InferUIMessageTools,
  type ReasoningUIPart,
  type StepStartUIPart,
  type TextUIPart,
  type ToolUIPart,
  type UIMessage,
  type UIMessagePart,
} from './ui-messages';

function isStepStart(
  part: UIMessage['parts'][number],
): part is StepStartUIPart {
  return part.type === 'step-start';
}

type ToolPart = ToolUIPart | DynamicToolUIPart;

type ToolCallEntry = {
  latest: number;
  step: number;
  firstStatic?: number;
  firstDynamic?: number;
};

/**
 * Lazily-maintained index over `state.message.parts` for O(1) tool and step
 * lookups. Assumes parts are normally append-only (or replaced/truncated as a
 * whole); detectable stale hits from in-place external edits rebuild once.
 */
class ToolPartIndex {
  private parts: UIMessage['parts'] | undefined;
  private indexedLength = 0;
  private lastStepStart = -1;
  private currentStepStaticToolCount = 0;
  private byCallId = new Map<string, ToolCallEntry>();
  private byApprovalId: Map<string, number> | undefined = new Map();

  reset() {
    this.parts = undefined;
    this.indexedLength = 0;
    this.lastStepStart = -1;
    this.currentStepStaticToolCount = 0;
    this.byCallId.clear();
    this.byApprovalId = new Map();
  }

  private rebuild(parts: UIMessage['parts']) {
    this.parts = parts;
    this.indexedLength = 0;
    this.lastStepStart = -1;
    this.currentStepStaticToolCount = 0;
    this.byCallId.clear();
    this.byApprovalId = new Map();
    this.indexRange(parts, 0);
  }

  private sync(parts: UIMessage['parts']) {
    if (this.parts !== parts || parts.length < this.indexedLength) {
      this.rebuild(parts);
      return;
    }

    if (this.indexedLength < parts.length) {
      this.indexRange(parts, this.indexedLength);
    }
  }

  private indexRange(parts: UIMessage['parts'], start: number) {
    for (let i = start; i < parts.length; i++) {
      const part = parts[i];

      if (isStepStart(part)) {
        this.lastStepStart = i;
        this.currentStepStaticToolCount = 0;
        continue;
      }

      if (!isToolUIPart(part)) {
        continue;
      }

      const isDynamic = isDynamicToolUIPart(part);
      if (!isDynamic) {
        this.currentStepStaticToolCount++;
      }

      const entry = this.byCallId.get(part.toolCallId);
      if (entry == null) {
        this.byCallId.set(part.toolCallId, {
          latest: i,
          step: this.lastStepStart,
          ...(isDynamic ? { firstDynamic: i } : { firstStatic: i }),
        });
      } else {
        entry.latest = i;
        if (entry.step !== this.lastStepStart) {
          entry.step = this.lastStepStart;
          entry.firstStatic = isDynamic ? undefined : i;
          entry.firstDynamic = isDynamic ? i : undefined;
        } else if (isDynamic) {
          entry.firstDynamic ??= i;
        } else {
          entry.firstStatic ??= i;
        }
      }

      if (
        this.byApprovalId != null &&
        part.approval?.id != null &&
        !this.byApprovalId.has(part.approval.id)
      ) {
        this.byApprovalId.set(part.approval.id, i);
      }
    }

    this.indexedLength = parts.length;
  }

  private getCurrentStepPosition(
    entry: ToolCallEntry | undefined,
  ): number | undefined {
    if (entry == null || entry.step !== this.lastStepStart) {
      return undefined;
    }
    if (entry.firstStatic != null && entry.firstDynamic != null) {
      return Math.min(entry.firstStatic, entry.firstDynamic);
    }
    return entry.firstStatic ?? entry.firstDynamic;
  }

  private getApprovalMap(parts: UIMessage['parts']): Map<string, number> {
    if (this.byApprovalId == null) {
      const byApprovalId = new Map<string, number>();
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (
          isToolUIPart(part) &&
          part.approval?.id != null &&
          !byApprovalId.has(part.approval.id)
        ) {
          byApprovalId.set(part.approval.id, i);
        }
      }
      this.byApprovalId = byApprovalId;
    }
    return this.byApprovalId;
  }

  private findToolInvocation(
    parts: UIMessage['parts'],
    toolCallId: string,
    allowRebuild = true,
  ): { part: ToolPart; position: number } | undefined {
    this.sync(parts);
    const entry = this.byCallId.get(toolCallId);
    const position = this.getCurrentStepPosition(entry) ?? entry?.latest;

    if (position == null) {
      return undefined;
    }

    const part = parts[position];
    if (part != null && isToolUIPart(part) && part.toolCallId === toolCallId) {
      return { part, position };
    }

    if (allowRebuild) {
      this.rebuild(parts);
      return this.findToolInvocation(parts, toolCallId, false);
    }

    return undefined;
  }

  getToolInvocation(parts: UIMessage['parts'], toolCallId: string): ToolPart {
    const match = this.findToolInvocation(parts, toolCallId);
    if (match == null) {
      throw new UIMessageStreamError({
        chunkType: 'tool-invocation',
        chunkId: toolCallId,
        message: `No tool invocation found for tool call ID "${toolCallId}".`,
      });
    }
    return match.part;
  }

  getToolInvocationByApprovalId(
    parts: UIMessage['parts'],
    approvalId: string,
    allowRebuild = true,
  ): ToolPart {
    this.sync(parts);
    const position = this.getApprovalMap(parts).get(approvalId);

    if (position != null) {
      const part = parts[position];
      if (
        part != null &&
        isToolUIPart(part) &&
        part.approval?.id === approvalId
      ) {
        return part;
      }

      if (allowRebuild) {
        this.rebuild(parts);
        return this.getToolInvocationByApprovalId(parts, approvalId, false);
      }
    }

    throw new UIMessageStreamError({
      chunkType: 'tool-approval-response',
      chunkId: approvalId,
      message: `No tool invocation found for approval ID "${approvalId}".`,
    });
  }

  getCurrentStepTool(
    parts: UIMessage['parts'],
    toolCallId: string,
    dynamic?: boolean,
    allowRebuild = true,
  ): ToolPart | undefined {
    this.sync(parts);
    const entry = this.byCallId.get(toolCallId);
    if (entry == null || entry.step !== this.lastStepStart) {
      return undefined;
    }

    const position =
      dynamic === undefined
        ? this.getCurrentStepPosition(entry)
        : dynamic
          ? entry.firstDynamic
          : entry.firstStatic;

    if (position == null) {
      return undefined;
    }

    const part = parts[position];
    const matchesKind =
      part != null &&
      isToolUIPart(part) &&
      part.toolCallId === toolCallId &&
      (dynamic === undefined || isDynamicToolUIPart(part) === dynamic);

    if (matchesKind) {
      return part;
    }

    if (allowRebuild) {
      this.rebuild(parts);
      return this.getCurrentStepTool(parts, toolCallId, dynamic, false);
    }

    return undefined;
  }

  setApproval(
    parts: UIMessage['parts'],
    toolCallId: string,
    approval: NonNullable<ToolPart['approval']>,
  ): ToolPart {
    const match = this.findToolInvocation(parts, toolCallId);
    if (match == null) {
      throw new UIMessageStreamError({
        chunkType: 'tool-invocation',
        chunkId: toolCallId,
        message: `No tool invocation found for tool call ID "${toolCallId}".`,
      });
    }

    const { part, position } = match;
    const previousApprovalId = part.approval?.id;
    part.state = 'approval-requested';
    part.approval = approval;

    if (this.byApprovalId != null) {
      const existingPosition = this.byApprovalId.get(approval.id);
      if (
        (previousApprovalId != null &&
          previousApprovalId !== approval.id &&
          this.byApprovalId.get(previousApprovalId) === position) ||
        (existingPosition != null && existingPosition !== position)
      ) {
        this.byApprovalId = undefined;
      } else {
        this.byApprovalId.set(approval.id, position);
      }
    }

    return part;
  }

  getToolStep(
    parts: UIMessage['parts'],
    toolCallId: string,
    allowRebuild = true,
  ): StepStartUIPart | undefined {
    this.sync(parts);
    const entry = this.byCallId.get(toolCallId);
    if (entry == null) {
      return undefined;
    }

    const toolPart = parts[entry.latest];
    const stepPart = entry.step >= 0 ? parts[entry.step] : undefined;
    const isConsistent =
      toolPart != null &&
      isToolUIPart(toolPart) &&
      toolPart.toolCallId === toolCallId &&
      (entry.step < 0 || (stepPart != null && isStepStart(stepPart)));

    if (isConsistent) {
      return stepPart != null && isStepStart(stepPart) ? stepPart : undefined;
    }

    if (allowRebuild) {
      this.rebuild(parts);
      return this.getToolStep(parts, toolCallId, false);
    }

    return undefined;
  }

  getCurrentStep(
    parts: UIMessage['parts'],
    allowRebuild = true,
  ): StepStartUIPart | undefined {
    this.sync(parts);
    if (this.lastStepStart < 0) {
      return undefined;
    }

    const part = parts[this.lastStepStart];
    if (part != null && isStepStart(part)) {
      return part;
    }

    if (allowRebuild) {
      this.rebuild(parts);
      return this.getCurrentStep(parts, false);
    }

    return undefined;
  }

  getCurrentStepStartIndex(parts: UIMessage['parts']): number {
    this.sync(parts);
    if (this.lastStepStart >= 0) {
      const part = parts[this.lastStepStart];
      if (part == null || !isStepStart(part)) {
        this.rebuild(parts);
      }
    }
    return this.lastStepStart + 1;
  }

  getCurrentStepStaticToolCount(parts: UIMessage['parts']): number {
    this.sync(parts);
    return this.currentStepStaticToolCount;
  }
}

export type StreamingUIMessageState<UI_MESSAGE extends UIMessage> = {
  message: UI_MESSAGE;
  activeTextParts: Record<string, TextUIPart>;
  activeReasoningParts: Record<string, ReasoningUIPart>;
  partialToolCalls: Record<
    string,
    {
      text: string;
      inputEncoding?: 'json' | 'text';
      index: number;
      toolName: string;
      dynamic?: boolean;
      title?: string;
      toolMetadata?: JSONObject;
    }
  >;
  finishReason?: FinishReason;
};

export type UIMessageStreamWriteOptions = {
  updateStatus?: boolean;
};

export function createStreamingUIMessageState<UI_MESSAGE extends UIMessage>({
  lastMessage,
  messageId,
}: {
  lastMessage: UI_MESSAGE | undefined;
  messageId: string;
}): StreamingUIMessageState<UI_MESSAGE> {
  const message =
    lastMessage?.role === 'assistant'
      ? lastMessage
      : ({
          id: messageId,
          metadata: undefined,
          role: 'assistant',
          parts: [] as UIMessagePart<
            InferUIMessageData<UI_MESSAGE>,
            InferUIMessageTools<UI_MESSAGE>
          >[],
        } as UI_MESSAGE);
  const partialToolCalls: StreamingUIMessageState<UI_MESSAGE>['partialToolCalls'] =
    createIdMap();
  const lastStepStartIndex = message.parts.findLastIndex(isStepStart);
  let staticToolIndex = 0;

  for (const part of message.parts.slice(lastStepStartIndex + 1)) {
    if (!isToolUIPart(part)) {
      continue;
    }

    const index = staticToolIndex;
    if (isStaticToolUIPart(part)) {
      staticToolIndex++;
    }

    if (part.state !== 'input-streaming') {
      continue;
    }

    partialToolCalls[part.toolCallId] = {
      text: part.rawInput ?? '',
      inputEncoding: part.inputEncoding,
      index,
      toolName:
        part.type === 'dynamic-tool' ? part.toolName : getStaticToolName(part),
      dynamic: part.type === 'dynamic-tool',
      title: part.title,
      toolMetadata: part.toolMetadata,
    };
  }

  return {
    message,
    activeTextParts: createIdMap(),
    activeReasoningParts: createIdMap(),
    partialToolCalls,
  };
}

export function processUIMessageStream<UI_MESSAGE extends UIMessage>({
  stream,
  messageMetadataSchema,
  dataPartSchemas,
  runUpdateMessageJob,
  onError,
  onToolCall,
  onData,
  resetStateOnMessageIdChange = false,
  resetStateOnFirstMessageStart = false,
}: {
  // input stream is not fully typed yet:
  stream: ReadableStream<UIMessageChunk>;
  messageMetadataSchema?: FlexibleSchema<UI_MESSAGE['metadata']>;
  dataPartSchemas?: UIDataTypesToSchemas<InferUIMessageData<UI_MESSAGE>>;
  onToolCall?: (options: {
    toolCall: InferUIMessageToolCall<UI_MESSAGE>;
  }) => void | PromiseLike<void>;
  onData?: (dataPart: DataUIPart<InferUIMessageData<UI_MESSAGE>>) => void;
  runUpdateMessageJob: (
    job: (options: {
      state: StreamingUIMessageState<UI_MESSAGE>;
      write: (options?: UIMessageStreamWriteOptions) => void;
    }) => Promise<void>,
  ) => Promise<void>;
  onError: ErrorHandler;
  // During resume, a different message ID identifies a separate response.
  resetStateOnMessageIdChange?: boolean;
  // A transport can replay a response from the beginning using the same ID.
  resetStateOnFirstMessageStart?: boolean;
}): ReadableStream<InferUIMessageChunk<UI_MESSAGE>> {
  let isFirstMessageStart = true;
  const toolPartIndex = new ToolPartIndex();

  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, InferUIMessageChunk<UI_MESSAGE>>({
      async transform(chunk, controller) {
        await runUpdateMessageJob(async ({ state, write }) => {
          function updateToolPart(
            options: {
              dynamic: boolean | undefined;
              toolName: string;
              toolCallId: string;
              providerExecuted?: boolean;
              title?: string;
              toolMetadata?: JSONObject;
            } & (
              | {
                  state: 'input-streaming';
                  input: unknown;
                  rawInput?: string;
                  inputEncoding?: 'json' | 'text';
                  providerExecuted?: boolean;
                  providerMetadata?: ProviderMetadata;
                }
              | {
                  state: 'input-available';
                  input: unknown;
                  providerExecuted?: boolean;
                  providerMetadata?: ProviderMetadata;
                }
              | {
                  state: 'output-available';
                  input: unknown;
                  output: unknown;
                  providerExecuted?: boolean;
                  preliminary?: boolean;
                  providerMetadata?: ProviderMetadata;
                }
              | {
                  state: 'output-error';
                  input: unknown;
                  rawInput?: unknown;
                  errorText: string;
                  providerExecuted?: boolean;
                  providerMetadata?: ProviderMetadata;
                }
            ),
            existingPart?: ToolUIPart | DynamicToolUIPart,
          ) {
            const part =
              existingPart ??
              toolPartIndex.getCurrentStepTool(
                state.message.parts,
                options.toolCallId,
                !!options.dynamic,
              );

            const anyOptions = options as any;
            const anyPart = part as any;

            if (part != null) {
              part.state = options.state;
              if (options.dynamic) {
                anyPart.toolName = options.toolName;
              } else {
                anyPart.type = `tool-${options.toolName}`;
              }
              anyPart.input = anyOptions.input;
              anyPart.output = anyOptions.output;
              anyPart.errorText = anyOptions.errorText;
              anyPart.rawInput = anyOptions.rawInput;
              if (anyOptions.inputEncoding != null) {
                anyPart.inputEncoding = anyOptions.inputEncoding;
              } else {
                delete anyPart.inputEncoding;
              }
              anyPart.preliminary = anyOptions.preliminary;
              if (options.title !== undefined) {
                anyPart.title = options.title;
              }
              if (options.toolMetadata !== undefined) {
                anyPart.toolMetadata = options.toolMetadata;
              }
              // once providerExecuted is set, it stays for streaming
              anyPart.providerExecuted =
                anyOptions.providerExecuted ?? part.providerExecuted;

              const providerMetadata = anyOptions.providerMetadata;

              if (providerMetadata != null) {
                if (
                  options.state === 'output-available' ||
                  options.state === 'output-error'
                ) {
                  const resultPart = part as Extract<
                    ToolUIPart | DynamicToolUIPart,
                    { state: 'output-available' | 'output-error' }
                  >;

                  resultPart.resultProviderMetadata = providerMetadata;
                } else {
                  part.callProviderMetadata = providerMetadata;
                }
              }
            } else {
              state.message.parts.push({
                ...(options.dynamic
                  ? { type: 'dynamic-tool', toolName: options.toolName }
                  : { type: `tool-${options.toolName}` }),
                toolCallId: options.toolCallId,
                state: options.state,
                title: options.title,
                ...(options.toolMetadata !== undefined
                  ? { toolMetadata: options.toolMetadata }
                  : {}),
                input: anyOptions.input,
                ...(anyOptions.inputEncoding != null
                  ? { inputEncoding: anyOptions.inputEncoding }
                  : {}),
                output: anyOptions.output,
                rawInput: anyOptions.rawInput,
                errorText: anyOptions.errorText,
                providerExecuted: anyOptions.providerExecuted,
                preliminary: anyOptions.preliminary,
                ...(anyOptions.providerMetadata != null &&
                (options.state === 'output-available' ||
                  options.state === 'output-error')
                  ? { resultProviderMetadata: anyOptions.providerMetadata }
                  : {}),
                ...(anyOptions.providerMetadata != null &&
                !(
                  options.state === 'output-available' ||
                  options.state === 'output-error'
                )
                  ? { callProviderMetadata: anyOptions.providerMetadata }
                  : {}),
              });
            }
          }

          async function updateMessageMetadata(metadata: unknown) {
            if (metadata != null) {
              const mergedMetadata =
                state.message.metadata != null
                  ? mergeObjects(state.message.metadata, metadata)
                  : metadata;

              if (messageMetadataSchema != null) {
                await validateTypes({
                  value: mergedMetadata,
                  schema: messageMetadataSchema,
                  context: {
                    field: 'message.metadata',
                    entityId: state.message.id,
                  },
                });
              }

              state.message.metadata = mergedMetadata;
            }
          }

          switch (chunk.type) {
            case 'text-start': {
              const textPart: TextUIPart = {
                type: 'text',
                text: '',
                providerMetadata: chunk.providerMetadata,
                state: 'streaming',
              };
              state.activeTextParts[chunk.id] = textPart;
              state.message.parts.push(textPart);
              write();
              break;
            }

            case 'text-delta': {
              const textPart = state.activeTextParts[chunk.id];
              if (textPart == null) {
                throw new UIMessageStreamError({
                  chunkType: 'text-delta',
                  chunkId: chunk.id,
                  message:
                    `Received text-delta for missing text part with ID "${chunk.id}". ` +
                    `Ensure a "text-start" chunk is sent before any "text-delta" chunks.`,
                });
              }
              textPart.text += chunk.delta;
              textPart.providerMetadata =
                chunk.providerMetadata ?? textPart.providerMetadata;
              write();
              break;
            }

            case 'text-end': {
              const textPart = state.activeTextParts[chunk.id];
              if (textPart == null) {
                throw new UIMessageStreamError({
                  chunkType: 'text-end',
                  chunkId: chunk.id,
                  message:
                    `Received text-end for missing text part with ID "${chunk.id}". ` +
                    `Ensure a "text-start" chunk is sent before any "text-end" chunks.`,
                });
              }
              textPart.state = 'done';
              if (chunk.citations != null) {
                textPart.citations = chunk.citations;
              }
              textPart.providerMetadata =
                chunk.providerMetadata ?? textPart.providerMetadata;
              delete state.activeTextParts[chunk.id];
              write();
              break;
            }

            case 'custom': {
              const customPart: CustomContentUIPart = {
                type: 'custom',
                kind: chunk.kind,
                providerMetadata: chunk.providerMetadata,
              };
              state.message.parts.push(customPart);
              write();
              break;
            }

            case 'reasoning-start': {
              const reasoningPart: ReasoningUIPart = {
                type: 'reasoning',
                id: chunk.id,
                text: '',
                providerMetadata: chunk.providerMetadata,
                state: 'streaming',
              };
              state.activeReasoningParts[chunk.id] = reasoningPart;
              state.message.parts.push(reasoningPart);
              write();
              break;
            }

            case 'reasoning-delta': {
              const reasoningPart = state.activeReasoningParts[chunk.id];
              if (reasoningPart == null) {
                throw new UIMessageStreamError({
                  chunkType: 'reasoning-delta',
                  chunkId: chunk.id,
                  message:
                    `Received reasoning-delta for missing reasoning part with ID "${chunk.id}". ` +
                    `Ensure a "reasoning-start" chunk is sent before any "reasoning-delta" chunks.`,
                });
              }
              reasoningPart.text += chunk.delta;
              reasoningPart.providerMetadata =
                chunk.providerMetadata ?? reasoningPart.providerMetadata;
              write();
              break;
            }

            case 'reasoning-end': {
              const reasoningPart = state.activeReasoningParts[chunk.id];
              if (reasoningPart == null) {
                throw new UIMessageStreamError({
                  chunkType: 'reasoning-end',
                  chunkId: chunk.id,
                  message:
                    `Received reasoning-end for missing reasoning part with ID "${chunk.id}". ` +
                    `Ensure a "reasoning-start" chunk is sent before any "reasoning-end" chunks.`,
                });
              }
              reasoningPart.providerMetadata =
                chunk.providerMetadata ?? reasoningPart.providerMetadata;
              reasoningPart.state = 'done';
              delete state.activeReasoningParts[chunk.id];

              write();
              break;
            }

            case 'file':
            case 'reasoning-file': {
              state.message.parts.push({
                type: chunk.type,
                mediaType: chunk.mediaType,
                url: chunk.url,
                ...(chunk.type === 'file' && chunk.filename != null
                  ? { filename: chunk.filename }
                  : {}),
                ...(chunk.providerMetadata != null
                  ? { providerMetadata: chunk.providerMetadata }
                  : {}),
              });

              write();
              break;
            }

            case 'source-url': {
              state.message.parts.push({
                type: 'source-url',
                sourceId: chunk.sourceId,
                url: chunk.url,
                title: chunk.title,
                providerMetadata: chunk.providerMetadata,
              });

              write();
              break;
            }

            case 'source-document': {
              state.message.parts.push({
                type: 'source-document',
                sourceId: chunk.sourceId,
                mediaType: chunk.mediaType,
                title: chunk.title,
                filename: chunk.filename,
                providerMetadata: chunk.providerMetadata,
              });

              write();
              break;
            }

            case 'tool-input-start': {
              // add the partial tool call to the map
              state.partialToolCalls[chunk.toolCallId] = {
                text: '',
                inputEncoding: chunk.inputEncoding,
                toolName: chunk.toolName,
                index: toolPartIndex.getCurrentStepStaticToolCount(
                  state.message.parts,
                ),
                dynamic: chunk.dynamic,
                title: chunk.title,
                toolMetadata: chunk.toolMetadata,
              };

              updateToolPart({
                dynamic: chunk.dynamic,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                state: 'input-streaming',
                inputEncoding: chunk.inputEncoding,
                input: undefined,
                providerExecuted: chunk.providerExecuted,
                title: chunk.title,
                toolMetadata: chunk.toolMetadata,
                providerMetadata: chunk.providerMetadata,
              });

              write();
              break;
            }

            case 'tool-input-delta': {
              const partialToolCall = state.partialToolCalls[chunk.toolCallId];
              if (partialToolCall == null) {
                throw new UIMessageStreamError({
                  chunkType: 'tool-input-delta',
                  chunkId: chunk.toolCallId,
                  message:
                    `Received tool-input-delta for missing tool call with ID "${chunk.toolCallId}". ` +
                    `Ensure a "tool-input-start" chunk is sent before any "tool-input-delta" chunks.`,
                });
              }

              partialToolCall.text += chunk.inputTextDelta;

              const partialArgs =
                partialToolCall.inputEncoding === 'text'
                  ? partialToolCall.text
                  : (await parsePartialJson(partialToolCall.text)).value;

              updateToolPart({
                dynamic: partialToolCall.dynamic,
                toolCallId: chunk.toolCallId,
                toolName: partialToolCall.toolName,
                state: 'input-streaming',
                inputEncoding: partialToolCall.inputEncoding,
                input: partialArgs,
                rawInput: partialToolCall.text,
                title: partialToolCall.title,
                toolMetadata: partialToolCall.toolMetadata,
              });

              write();
              break;
            }

            case 'tool-input-available': {
              updateToolPart({
                dynamic: chunk.dynamic,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                state: 'input-available',
                input: chunk.input,
                providerExecuted: chunk.providerExecuted,
                providerMetadata: chunk.providerMetadata,
                title: chunk.title,
                toolMetadata: chunk.toolMetadata,
              });

              write();

              // invoke the onToolCall callback if it exists. This is blocking.
              // In the future we should make this non-blocking, which
              // requires additional state management for error handling etc.
              // Skip calling onToolCall for provider-executed tools since they are already executed
              if (onToolCall && !chunk.providerExecuted) {
                await onToolCall({
                  toolCall: chunk as InferUIMessageToolCall<UI_MESSAGE>,
                });
              }
              break;
            }

            case 'tool-input-error': {
              // When a part already exists for this toolCallId (e.g. from
              // tool-input-start), honour its type so we update in place
              // instead of creating a duplicate with a mismatched type.
              const existingPart = toolPartIndex.getCurrentStepTool(
                state.message.parts,
                chunk.toolCallId,
              );
              const isDynamic =
                existingPart != null
                  ? existingPart.type === 'dynamic-tool'
                  : !!chunk.dynamic;

              updateToolPart(
                {
                  dynamic: isDynamic,
                  toolCallId: chunk.toolCallId,
                  toolName: chunk.toolName,
                  state: 'output-error',
                  input: chunk.input,
                  errorText: chunk.errorText,
                  providerExecuted: chunk.providerExecuted,
                  providerMetadata: chunk.providerMetadata,
                  toolMetadata: chunk.toolMetadata,
                },
                existingPart,
              );

              write();
              break;
            }

            case 'tool-approval-request': {
              toolPartIndex.setApproval(state.message.parts, chunk.toolCallId, {
                id: chunk.approvalId,
                ...(chunk.approvalDescriptor != null
                  ? { descriptor: chunk.approvalDescriptor }
                  : {}),
                ...(Object.prototype.hasOwnProperty.call(
                  chunk,
                  'inputSchemaInput',
                )
                  ? { inputSchemaInput: chunk.inputSchemaInput }
                  : {}),
                ...(chunk.reason != null
                  ? { requestReason: chunk.reason }
                  : {}),
                ...(chunk.isAutomatic === true ? { isAutomatic: true } : {}),
                ...(chunk.signature != null
                  ? { signature: chunk.signature }
                  : {}),
              });
              write();
              break;
            }

            case 'tool-approval-response': {
              const toolInvocation =
                toolPartIndex.getToolInvocationByApprovalId(
                  state.message.parts,
                  chunk.approvalId,
                );
              const approval =
                toolInvocation.approval == null
                  ? { id: chunk.approvalId }
                  : toolInvocation.approval;

              toolInvocation.state = 'approval-responded';
              toolInvocation.approval = {
                ...approval,
                id: chunk.approvalId,
                approved: chunk.approved,
                ...(chunk.reason != null ? { reason: chunk.reason } : {}),
              };
              if (chunk.providerExecuted != null) {
                toolInvocation.providerExecuted = chunk.providerExecuted;
              }
              if (chunk.providerMetadata != null) {
                toolInvocation.callProviderMetadata = chunk.providerMetadata;
              }
              write();
              break;
            }

            case 'tool-output-denied': {
              const toolInvocation = toolPartIndex.getToolInvocation(
                state.message.parts,
                chunk.toolCallId,
              );
              toolInvocation.state = 'output-denied';
              write();
              break;
            }

            case 'tool-output-available':
            case 'tool-output-error': {
              // Late results update the original invocation, even across steps.
              const invocation = toolPartIndex.getToolInvocation(
                state.message.parts,
                chunk.toolCallId,
              );
              const isDynamic = isDynamicToolUIPart(invocation);
              updateToolPart(
                {
                  dynamic: isDynamic,
                  toolName: getToolName(invocation),
                  toolCallId: chunk.toolCallId,
                  input: invocation.input,
                  providerExecuted: chunk.providerExecuted,
                  providerMetadata: chunk.providerMetadata,
                  title: invocation.title,
                  toolMetadata: chunk.toolMetadata ?? invocation.toolMetadata,
                  ...(chunk.type === 'tool-output-available'
                    ? {
                        state: 'output-available' as const,
                        output: chunk.output,
                        preliminary: chunk.preliminary,
                      }
                    : {
                        state: 'output-error' as const,
                        errorText: chunk.errorText,
                        ...(!isDynamic && 'rawInput' in invocation
                          ? { rawInput: invocation.rawInput }
                          : {}),
                      }),
                },
                invocation,
              );
              write();
              break;
            }

            case 'steering-message': {
              state.message.parts.push({
                type: 'steering-message',
                id: chunk.id,
                parts: chunk.parts,
              });
              write();
              break;
            }

            case 'start-step': {
              // add a step boundary part to the message
              state.message.parts.push({ type: 'step-start' });
              break;
            }

            case 'finish-step': {
              const { runningToolResults, lateToolCallIds } = chunk;
              if (runningToolResults || lateToolCallIds) {
                // Merged streams can start another step before this one
                // finishes. Keep each acknowledgement with its own call.
                const parts = state.message.parts;

                for (const result of runningToolResults ?? []) {
                  const step = toolPartIndex.getToolStep(
                    parts,
                    result.toolCallId,
                  );
                  if (step) (step.runningToolResults ??= []).push(result);
                }
                if (lateToolCallIds) {
                  const step = toolPartIndex.getCurrentStep(parts);
                  if (step)
                    (step.lateToolCallIds ??= []).push(...lateToolCallIds);
                }
                write();
              }
              // Active parts are closed by their explicit end chunks. A merged
              // stream's step can finish while another stream's part is active.
              break;
            }

            case 'reset-step': {
              const currentStepStartIndex =
                toolPartIndex.getCurrentStepStartIndex(state.message.parts);
              const currentStepPartCount =
                state.message.parts.length - currentStepStartIndex;

              state.activeTextParts = createIdMap();
              state.activeReasoningParts = createIdMap();
              state.partialToolCalls = createIdMap();

              if (currentStepPartCount > 0) {
                state.message.parts.splice(
                  currentStepStartIndex,
                  currentStepPartCount,
                );
                toolPartIndex.reset();
                write();
              }
              break;
            }

            case 'start': {
              const shouldReset =
                (resetStateOnFirstMessageStart && isFirstMessageStart) ||
                (resetStateOnMessageIdChange &&
                  chunk.messageId != null &&
                  chunk.messageId !== state.message.id);
              isFirstMessageStart = false;

              if (shouldReset) {
                // Rebuild a replay or separate response from empty state. Only
                // reset a replay once: merged streams can emit more starts.
                // Keep the state object for its callers and preserve the ID
                // when the replay does not include one.
                Object.assign(
                  state,
                  createStreamingUIMessageState({
                    lastMessage: undefined,
                    messageId: chunk.messageId ?? state.message.id,
                  }),
                  { finishReason: undefined },
                );
                toolPartIndex.reset();
              }

              if (chunk.messageId != null) {
                state.message.id = chunk.messageId;
              }

              await updateMessageMetadata(chunk.messageMetadata);

              if (
                shouldReset ||
                chunk.messageId != null ||
                chunk.messageMetadata != null
              ) {
                write({ updateStatus: false });
              }
              break;
            }

            case 'finish': {
              if (chunk.finishReason != null) {
                state.finishReason = chunk.finishReason;
              }
              await updateMessageMetadata(chunk.messageMetadata);
              if (chunk.messageMetadata != null) {
                write();
              }
              break;
            }

            case 'message-metadata': {
              await updateMessageMetadata(chunk.messageMetadata);
              if (chunk.messageMetadata != null) {
                write();
              }
              break;
            }

            case 'error': {
              onError?.(new Error(chunk.errorText));
              break;
            }

            default: {
              if (isDataUIMessageChunk(chunk)) {
                // validate data chunk if dataPartSchemas is provided
                // (schemas are keyed by the part name without the 'data-' prefix)
                const dataPartSchema = dataPartSchemas?.[chunk.type.slice(5)];
                if (dataPartSchema != null) {
                  const partIdx = state.message.parts.findIndex(
                    p =>
                      'id' in p &&
                      'data' in p &&
                      p.id === chunk.id &&
                      p.type === chunk.type,
                  );
                  const actualPartIdx =
                    partIdx >= 0 ? partIdx : state.message.parts.length;

                  await validateTypes({
                    value: chunk.data,
                    schema: dataPartSchema,
                    context: {
                      field: `message.parts[${actualPartIdx}].data`,
                      entityName: chunk.type,
                      entityId: chunk.id,
                    },
                  });
                }

                // cast, validation is done above
                const dataChunk = chunk as DataUIMessageChunk<
                  InferUIMessageData<UI_MESSAGE>
                >;

                // transient parts are not added to the message state
                if (dataChunk.transient) {
                  onData?.(dataChunk);
                  break;
                }

                const existingUIPart =
                  dataChunk.id != null
                    ? (state.message.parts.find(
                        chunkArg =>
                          dataChunk.type === chunkArg.type &&
                          dataChunk.id === chunkArg.id,
                      ) as
                        | DataUIPart<InferUIMessageData<UI_MESSAGE>>
                        | undefined)
                    : undefined;

                if (existingUIPart != null) {
                  existingUIPart.data = dataChunk.data;
                } else {
                  state.message.parts.push(dataChunk);
                }

                onData?.(dataChunk);

                write();
              }
            }
          }

          controller.enqueue(chunk as InferUIMessageChunk<UI_MESSAGE>);
        });
      },
    }),
  );
}
