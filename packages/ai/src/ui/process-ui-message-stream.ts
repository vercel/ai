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

type IndexedToolPart = {
  part: ToolUIPart | DynamicToolUIPart;
  position: number;
  stepPosition: number;
};

/**
 * Index of the tool parts in a message, so that processing a chunk does not
 * require scanning all message parts.
 */
class ToolPartIndex {
  /** First static and first dynamic part per tool call ID in the current step. */
  readonly currentStep = new Map<string, IndexedToolPart[]>();
  /** Last part per tool call ID across all steps. */
  readonly latest = new Map<string, IndexedToolPart>();
  /** First part per approval ID across all steps. */
  readonly byApprovalId = new Map<string, IndexedToolPart>();
  indexedLength = 0;
  private stepPosition = -1;

  constructor(readonly parts: UIMessage['parts']) {
    this.indexNewParts();
  }

  indexNewParts() {
    for (; this.indexedLength < this.parts.length; this.indexedLength++) {
      const part = this.parts[this.indexedLength];

      if (isStepStart(part)) {
        this.currentStep.clear();
        this.stepPosition = this.indexedLength;
      } else if (isToolUIPart(part)) {
        const toolPart = {
          part,
          position: this.indexedLength,
          stepPosition: this.stepPosition,
        };
        const stepParts = this.currentStep.get(part.toolCallId) ?? [];

        if (
          !stepParts.some(
            other =>
              isDynamicToolUIPart(other.part) === isDynamicToolUIPart(part),
          )
        ) {
          this.currentStep.set(part.toolCallId, [...stepParts, toolPart]);
        }
        this.latest.set(part.toolCallId, toolPart);
        this.indexApproval(toolPart);
      }
    }
  }

  /** Call after removing the parts of the current step from the message. */
  discardCurrentStep() {
    this.currentStep.clear();
    this.indexedLength = Math.min(this.indexedLength, this.parts.length);
  }

  indexApproval(toolPart: IndexedToolPart) {
    const approvalId = toolPart.part.approval?.id;
    if (approvalId == null) return;

    const existing = this.byApprovalId.get(approvalId);
    if (existing == null || toolPart.position < existing.position) {
      this.byApprovalId.set(approvalId, toolPart);
    }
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

  for (const part of message.parts.slice(lastStepStartIndex + 1)) {
    if (!isToolUIPart(part) || part.state !== 'input-streaming') {
      continue;
    }

    partialToolCalls[part.toolCallId] = {
      text: part.rawInput ?? '',
      inputEncoding: part.inputEncoding,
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
  onError: _onError,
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
  let toolPartIndex = new ToolPartIndex([]);

  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, InferUIMessageChunk<UI_MESSAGE>>({
      async transform(chunk, controller) {
        await runUpdateMessageJob(async ({ state, write }) => {
          function findToolPart(
            select: (index: ToolPartIndex) => IndexedToolPart | undefined,
            matches: (part: IndexedToolPart['part']) => boolean = () => true,
          ) {
            const parts = state.message.parts;

            if (
              toolPartIndex.parts !== parts ||
              toolPartIndex.indexedLength > parts.length
            ) {
              toolPartIndex = new ToolPartIndex(parts);
            }
            toolPartIndex.indexNewParts();

            const toolPart = select(toolPartIndex);
            if (
              toolPart == null ||
              (parts[toolPart.position] === toolPart.part &&
                matches(toolPart.part))
            ) {
              return toolPart;
            }

            // The part was replaced, moved, or changed since it was indexed.
            toolPartIndex = new ToolPartIndex(parts);
            return select(toolPartIndex);
          }

          function getToolInvocation(toolCallId: string) {
            const toolInvocation = findToolPart(
              index =>
                index.currentStep.get(toolCallId)?.[0] ??
                index.latest.get(toolCallId),
            );

            if (toolInvocation == null) {
              throw new UIMessageStreamError({
                chunkType: 'tool-invocation',
                chunkId: toolCallId,
                message: `No tool invocation found for tool call ID "${toolCallId}".`,
              });
            }

            return toolInvocation;
          }

          function getToolInvocationByApprovalId(approvalId: string) {
            const toolInvocation = findToolPart(
              index => index.byApprovalId.get(approvalId),
              part => part.approval?.id === approvalId,
            );

            if (toolInvocation == null) {
              throw new UIMessageStreamError({
                chunkType: 'tool-approval-response',
                chunkId: approvalId,
                message: `No tool invocation found for approval ID "${approvalId}".`,
              });
            }

            return toolInvocation.part;
          }

          function updateToolPart(
            options: {
              dynamic: boolean | undefined;
              toolName: string;
              toolCallId: string;
              providerExecuted?: boolean;
              title?: string;
              toolMetadata?: JSONObject;
              providerMetadata?: ProviderMetadata;
            } & (
              | {
                  state: 'input-streaming';
                  input: unknown;
                  rawInput?: string;
                  inputEncoding?: 'json' | 'text';
                }
              | {
                  state: 'input-available';
                  input: unknown;
                }
              | {
                  state: 'output-available';
                  input: unknown;
                  output: unknown;
                  preliminary?: boolean;
                }
              | {
                  state: 'output-error';
                  input: unknown;
                  rawInput?: unknown;
                  errorText: string;
                }
            ),
            existingPart?: ToolUIPart | DynamicToolUIPart,
          ) {
            const part =
              existingPart ??
              findToolPart(index =>
                index.currentStep
                  .get(options.toolCallId)
                  ?.find(
                    ({ part }) =>
                      isDynamicToolUIPart(part) === !!options.dynamic,
                  ),
              )?.part;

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
              toolPartIndex.indexNewParts();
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
              const existingPart = findToolPart(
                index => index.currentStep.get(chunk.toolCallId)?.[0],
              )?.part;
              const isDynamic =
                existingPart != null
                  ? existingPart.type === 'dynamic-tool'
                  : !!chunk.dynamic;

              updateToolPart({
                dynamic: isDynamic,
                toolCallId: chunk.toolCallId,
                toolName: chunk.toolName,
                state: 'output-error',
                input: chunk.input,
                errorText: chunk.errorText,
                providerExecuted: chunk.providerExecuted,
                providerMetadata: chunk.providerMetadata,
                toolMetadata: chunk.toolMetadata,
              });

              write();
              break;
            }

            case 'tool-approval-request': {
              const toolInvocation = getToolInvocation(chunk.toolCallId);
              toolInvocation.part.state = 'approval-requested';
              toolInvocation.part.approval = {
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
              };
              toolPartIndex.indexApproval(toolInvocation);
              write();
              break;
            }

            case 'tool-approval-response': {
              const toolInvocation = getToolInvocationByApprovalId(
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
              getToolInvocation(chunk.toolCallId).part.state = 'output-denied';
              write();
              break;
            }

            case 'tool-output-available':
            case 'tool-output-error': {
              // Late results update the original invocation, even across steps.
              const { part: invocation } = getToolInvocation(chunk.toolCallId);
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
                  const toolPart = findToolPart(index =>
                    index.latest.get(result.toolCallId),
                  );
                  const step = toolPart && parts[toolPart.stepPosition];
                  if (step && isStepStart(step)) {
                    (step.runningToolResults ??= []).push(result);
                  }
                }
                if (lateToolCallIds) {
                  const step = parts.findLast(isStepStart);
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
              const parts = state.message.parts;
              const currentStepStart = parts.findLastIndex(isStepStart) + 1;

              state.activeTextParts = createIdMap();
              state.activeReasoningParts = createIdMap();
              state.partialToolCalls = createIdMap();

              if (currentStepStart < parts.length) {
                parts.splice(currentStepStart);
                toolPartIndex.discardCurrentStep();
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
              // Error callback already invoked in stream-text.ts formatter stage
              // with the original error. The errorText here is the formatted result.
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
