import {
  isNonNullable,
  type ToolSet,
  type AssistantContent,
  type CustomPart,
  type FilePart,
  type ModelMessage,
  type ProviderOptions,
  type TextPart,
  type ToolApprovalResponse,
  type ToolResultPart,
} from '@ai-sdk/provider-utils';
import { createToolModelOutput } from '../prompt/create-tool-model-output';
import { MessageConversionError } from '../prompt/message-conversion-error';
import { getOwn } from '../util/get-own';
import {
  getToolName,
  isCustomContentUIPart,
  isDataUIPart,
  isFileUIPart,
  isReasoningFileUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type CustomContentUIPart,
  type DataUIPart,
  type DynamicToolUIPart,
  type FileUIPart,
  type InferUIMessageData,
  type InferUIMessageTools,
  type ReasoningFileUIPart,
  type ReasoningUIPart,
  type StepStartUIPart,
  type TextUIPart,
  type ToolUIPart,
  type UIMessage,
} from './ui-messages';
import { isToolPartFromUnavailableTool } from './unavailable-tool';
import { warnIfUIMessageHasDeprecatedRawInput } from './warn-if-ui-message-has-deprecated-raw-input';
/**
 * Converts an array of UI messages from useChat into an array of ModelMessages that can be used
 * with the AI functions (e.g. `streamText`, `generateText`).
 *
 * @param messages - The UI messages to convert.
 * @param options.tools - The tools to use.
 * @param options.ignoreIncompleteToolCalls - Whether to ignore incomplete tool calls. Default is `false`.
 * @param options.convertDataPart - Optional function to convert data parts to text or file model message parts. Returns `undefined` if the part should be ignored.
 *
 * @returns An array of ModelMessages.
 */
export async function convertToModelMessages<UI_MESSAGE extends UIMessage>(
  messages: Array<Omit<UI_MESSAGE, 'id'>>,
  options?: {
    tools?: ToolSet;
    ignoreIncompleteToolCalls?: boolean;
    convertDataPart?: (
      part: DataUIPart<InferUIMessageData<UI_MESSAGE>>,
    ) => TextPart | FilePart | undefined;
  },
): Promise<ModelMessage[]> {
  const modelMessages: ModelMessage[] = [];

  warnIfUIMessageHasDeprecatedRawInput(messages);

  // A later user message supersedes unresolved approval requests. Keeping
  // those requests (or sibling approved-but-unexecuted tool calls from the
  // same incomplete step) would leave unmatched tool calls at the user boundary.
  const lastUserMessageIndex = messages.reduce(
    (lastIndex, message, index) =>
      message.role === 'user' ? index : lastIndex,
    -1,
  );

  const ignoreIncompleteToolCalls = Boolean(options?.ignoreIncompleteToolCalls);

  if (ignoreIncompleteToolCalls || lastUserMessageIndex > 0) {
    messages = messages.map((message, messageIndex) => {
      const isBeforeLastUserMessage = messageIndex < lastUserMessageIndex;

      if (!ignoreIncompleteToolCalls && !isBeforeLastUserMessage) {
        return message;
      }

      let stepIndex = 0;
      const incompleteStepsBeforeLastUserMessage = new Set<number>();

      if (isBeforeLastUserMessage) {
        for (const part of message.parts) {
          if (part.type === 'step-start' || part.type === 'steering-message') {
            stepIndex++;
          } else if (
            isToolUIPart(part) &&
            (part.state === 'approval-requested' ||
              (ignoreIncompleteToolCalls && !isCompletedToolUIPart(part)))
          ) {
            incompleteStepsBeforeLastUserMessage.add(stepIndex);
          }
        }
      }

      stepIndex = 0;
      return {
        ...message,
        parts: message.parts.filter(part => {
          if (part.type === 'step-start' || part.type === 'steering-message') {
            stepIndex++;
            return true;
          }

          if (!isToolUIPart(part)) {
            return true;
          }

          if (isBeforeLastUserMessage) {
            if (part.state === 'approval-requested') {
              return false;
            }

            const { approval } = part;
            if (
              incompleteStepsBeforeLastUserMessage.has(stepIndex) &&
              part.state === 'approval-responded' &&
              approval?.approved !== false
            ) {
              return false;
            }
          }

          return !ignoreIncompleteToolCalls || isCompletedToolUIPart(part);
        }),
      };
    });
  }

  type ToolPart =
    | ToolUIPart<InferUIMessageTools<UI_MESSAGE>>
    | DynamicToolUIPart;

  async function createModelOutput(
    toolPart: ToolPart,
    toolName: string,
    errorMode: 'text' | 'json',
  ) {
    const tool = getOwn(options?.tools, toolName);

    if (
      toolPart.state === 'output-available' &&
      tool == null &&
      isToolPartFromUnavailableTool(toolPart)
    ) {
      return {
        type: 'text' as const,
        value: 'Tool output omitted because the tool is no longer available.',
      };
    }

    return createToolModelOutput({
      toolCallId: toolPart.toolCallId,
      input: toolPart.input,
      output:
        toolPart.state === 'output-error'
          ? toolPart.errorText
          : toolPart.output,
      tool,
      errorMode: toolPart.state === 'output-error' ? errorMode : 'none',
    });
  }

  for (const message of messages) {
    switch (message.role) {
      case 'system': {
        const textParts = message.parts.filter(
          (part): part is TextUIPart => part.type === 'text',
        );

        const providerMetadata: ProviderOptions = {};
        for (const part of textParts) {
          if (part.providerMetadata != null) {
            Object.assign(providerMetadata, part.providerMetadata);
          }
        }

        modelMessages.push({
          role: 'system',
          content: textParts.map(part => part.text).join(''),
          ...(Object.keys(providerMetadata).length > 0
            ? { providerOptions: providerMetadata }
            : {}),
        });
        break;
      }

      case 'user': {
        modelMessages.push({
          role: 'user',
          content: message.parts
            .map((part): TextPart | FilePart | undefined => {
              if (isTextUIPart(part) || isFileUIPart(part)) {
                return convertUserContentUIPart(part);
              }

              // Process data parts with converter if provided
              if (isDataUIPart(part)) {
                return options?.convertDataPart?.(
                  part as DataUIPart<InferUIMessageData<UI_MESSAGE>>,
                );
              }
            })
            .filter(isNonNullable),
        });

        break;
      }

      case 'assistant': {
        if (message.parts != null) {
          let block: Array<
            | CustomContentUIPart
            | TextUIPart
            | ToolUIPart<InferUIMessageTools<UI_MESSAGE>>
            | ReasoningUIPart
            | FileUIPart
            | ReasoningFileUIPart
            | DynamicToolUIPart
            | DataUIPart<InferUIMessageData<UI_MESSAGE>>
          > = [];

          const pending = new Map<string, ToolPart>();
          let step: StepStartUIPart | undefined;

          async function processBlock(last = false) {
            const currentStep = step;
            step = undefined;
            if (block.length === 0 && pending.size === 0) {
              return;
            }

            const content: AssistantContent = [];

            for (const part of block) {
              if (isTextUIPart(part)) {
                content.push({
                  type: 'text' as const,
                  text: part.text,
                  ...(part.providerMetadata != null
                    ? { providerOptions: part.providerMetadata }
                    : {}),
                });
              } else if (isCustomContentUIPart(part)) {
                content.push({
                  type: 'custom' as const,
                  kind: part.kind,
                  ...(part.providerMetadata != null
                    ? { providerOptions: part.providerMetadata }
                    : {}),
                } satisfies CustomPart);
              } else if (isFileUIPart(part)) {
                content.push({
                  type: 'file' as const,
                  mediaType: part.mediaType,
                  filename: part.filename,
                  data:
                    part.providerReference != null
                      ? {
                          type: 'reference' as const,
                          reference: part.providerReference,
                        }
                      : { type: 'url' as const, url: new URL(part.url) },
                  ...(part.providerMetadata != null
                    ? { providerOptions: part.providerMetadata }
                    : {}),
                });
              } else if (isReasoningFileUIPart(part)) {
                content.push({
                  type: 'reasoning-file' as const,
                  data: { type: 'url' as const, url: new URL(part.url) },
                  mediaType: part.mediaType,
                  providerOptions: part.providerMetadata,
                });
              } else if (isReasoningUIPart(part)) {
                content.push({
                  type: 'reasoning' as const,
                  text: part.text,
                  providerOptions: part.providerMetadata,
                });
              } else if (isToolUIPart(part)) {
                const toolName = getToolName(part);

                if (part.state !== 'input-streaming') {
                  const callProviderMetadata =
                    part.callProviderMetadata ??
                    (part.state === 'output-error'
                      ? part.resultProviderMetadata
                      : undefined);

                  content.push({
                    type: 'tool-call' as const,
                    toolCallId: part.toolCallId,
                    toolName,
                    input:
                      part.state === 'output-error'
                        ? (part.input ??
                          ('rawInput' in part ? part.rawInput : undefined))
                        : part.input,
                    providerExecuted: part.providerExecuted,
                    ...(callProviderMetadata != null
                      ? { providerOptions: callProviderMetadata }
                      : {}),
                  });

                  if (part.approval != null) {
                    content.push({
                      type: 'tool-approval-request' as const,
                      approvalId: part.approval.id,
                      toolCallId: part.toolCallId,
                      isAutomatic: part.approval.isAutomatic,
                      ...(part.approval.requestReason != null
                        ? { reason: part.approval.requestReason }
                        : {}),
                      ...(Object.prototype.hasOwnProperty.call(
                        part.approval,
                        'inputSchemaInput',
                      )
                        ? {
                            inputSchemaInput: part.approval.inputSchemaInput,
                          }
                        : {}),
                      ...(part.approval.signature != null
                        ? { signature: part.approval.signature }
                        : {}),
                    });
                  }

                  if (
                    part.providerExecuted === true &&
                    part.state !== 'approval-responded' &&
                    (part.state === 'output-available' ||
                      part.state === 'output-error')
                  ) {
                    const resultProviderMetadata =
                      part.resultProviderMetadata ?? part.callProviderMetadata;

                    content.push({
                      type: 'tool-result',
                      toolCallId: part.toolCallId,
                      toolName,
                      output: await createModelOutput(part, toolName, 'json'),
                      ...(resultProviderMetadata != null
                        ? { providerOptions: resultProviderMetadata }
                        : {}),
                    });
                  }
                }
              } else if (isDataUIPart(part)) {
                const dataPart = options?.convertDataPart?.(part);

                if (dataPart != null) {
                  content.push(dataPart);
                }
              } else {
                const _exhaustiveCheck: never = part;
                throw new Error(`Unsupported part: ${_exhaustiveCheck}`);
              }
            }

            if (content.length > 0) {
              modelMessages.push({
                role: 'assistant',
                content,
              });
            }

            // check if there are tool invocations with results in the block
            // Include non-provider-executed tools, OR provider-executed tools with approval responses
            const toolParts = block.filter(
              part =>
                isToolUIPart(part) &&
                (part.providerExecuted !== true ||
                  part.approval?.approved != null),
            ) as ToolPart[];

            // Replay late outputs alongside this step's results without repeating
            // the original assistant call or its approval.
            const currentToolCount = toolParts.length;
            for (const id of currentStep?.lateToolCallIds ?? []) {
              const part = pending.get(id);
              if (part != null) {
                toolParts.push(part);
                pending.delete(id);
              }
            }

            // A disconnect can lose finish-step even if the message is later
            // continued. Recover final outputs not covered by any recorded ID.
            if (last) {
              for (const part of pending.values()) toolParts.push(part);
            }

            // tool message with tool results
            if (toolParts.length > 0) {
              {
                const content: Array<ToolResultPart | ToolApprovalResponse> =
                  [];
                const acknowledgements =
                  currentStep?.runningToolResults &&
                  new Map(
                    currentStep.runningToolResults.map(result => [
                      result.toolCallId,
                      result,
                    ]),
                  );
                for (const [index, toolPart] of toolParts.entries()) {
                  const { toolCallId, approval, callProviderMetadata } =
                    toolPart;
                  const toolName = getToolName(toolPart);
                  const metadata =
                    callProviderMetadata == null
                      ? {}
                      : { providerOptions: callProviderMetadata };
                  const isCurrent = index < currentToolCount;
                  // add approval response for approved tool calls:
                  if (isCurrent && approval?.approved != null) {
                    content.push({
                      type: 'tool-approval-response' as const,
                      approvalId: approval.id,
                      approved: approval.approved,
                      reason: approval.reason,
                      providerExecuted: toolPart.providerExecuted,
                    });
                  }

                  // add synthetic execution-denied result for denied tool approvals
                  if (
                    toolPart.state === 'approval-responded' &&
                    approval?.approved === false
                  ) {
                    content.push({
                      type: 'tool-result',
                      toolCallId,
                      toolName,
                      output: {
                        type: 'execution-denied' as const,
                        reason: approval.reason,
                      },
                      ...metadata,
                    });
                  }

                  // For provider-executed tools, the tool result is already in the
                  // assistant content. Skip adding to tool message to avoid duplicates
                  // (which would create orphaned function_call_output entries).
                  if (toolPart.providerExecuted === true) {
                    continue;
                  }

                  // Consume each acknowledgement once, even if persisted
                  // tool parts repeat an ID. Never requeue a late output.
                  const running = isCurrent
                    ? acknowledgements?.get(toolCallId)
                    : undefined;
                  if (running && running.toolName === toolName) {
                    acknowledgements?.delete(toolCallId);
                    const completed =
                      toolPart.state === 'output-error' ||
                      (toolPart.state === 'output-available' &&
                        !toolPart.preliminary);
                    // An in-place update (e.g. addToolOutput) may be the last
                    // event. With no later step, replay just the final result.
                    if (!last || !completed) {
                      content.push(running);
                      if (completed) pending.set(toolCallId, toolPart);
                      continue;
                    }
                  }

                  switch (toolPart.state) {
                    case 'output-denied': {
                      content.push({
                        type: 'tool-result',
                        toolCallId,
                        toolName,
                        output: {
                          type: 'error-text' as const,
                          value:
                            approval?.reason ?? 'Tool call execution denied.',
                        },
                        ...metadata,
                      });
                      break;
                    }

                    case 'output-error':
                    case 'output-available': {
                      content.push({
                        type: 'tool-result',
                        toolCallId,
                        toolName,
                        output: await createModelOutput(
                          toolPart,
                          toolName,
                          'text',
                        ),
                        ...metadata,
                      });
                      break;
                    }
                  }
                }

                if (content.length > 0) {
                  modelMessages.push({
                    role: 'tool',
                    content,
                  });
                }
              }
            }

            // updates for next block
            block = [];
          }

          for (const part of message.parts) {
            if (
              isCustomContentUIPart(part) ||
              isTextUIPart(part) ||
              isReasoningUIPart(part) ||
              isReasoningFileUIPart(part) ||
              isFileUIPart(part) ||
              isToolUIPart(part) ||
              isDataUIPart(part)
            ) {
              block.push(part as (typeof block)[number]);
            } else if (part.type === 'step-start') {
              await processBlock();
              step = part;
            } else if (part.type === 'steering-message') {
              // steering messages were added to the run between two steps:
              await processBlock();
              modelMessages.push({
                role: 'user',
                content: part.parts.map(convertUserContentUIPart),
              });
            }
          }

          await processBlock(true);

          break;
        }

        break;
      }

      default: {
        const _exhaustiveCheck: never = message.role;
        throw new MessageConversionError({
          originalMessage: message,
          message: `Unsupported role: ${_exhaustiveCheck}`,
        });
      }
    }
  }

  return modelMessages;
}

function isCompletedToolUIPart(part: ToolUIPart | DynamicToolUIPart): boolean {
  return (
    part.state === 'approval-responded' ||
    (part.state === 'output-available' && part.preliminary !== true) ||
    part.state === 'output-error' ||
    part.state === 'output-denied'
  );
}

function convertUserContentUIPart(
  part: TextUIPart | FileUIPart,
): TextPart | FilePart {
  if (part.type === 'text') {
    return {
      type: 'text',
      text: part.text,
      ...(part.providerMetadata != null
        ? { providerOptions: part.providerMetadata }
        : {}),
    };
  }

  return {
    type: 'file',
    mediaType: part.mediaType,
    filename: part.filename,
    data:
      part.providerReference != null
        ? { type: 'reference', reference: part.providerReference }
        : { type: 'url', url: new URL(part.url) },
    ...(part.providerMetadata != null
      ? { providerOptions: part.providerMetadata }
      : {}),
  };
}
