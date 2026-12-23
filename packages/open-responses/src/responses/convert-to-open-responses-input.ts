import {
  UnsupportedFunctionalityError,
  type LanguageModelV4ProviderTool,
  type LanguageModelV4Prompt,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  convertToBase64,
  getTopLevelMediaType,
  resolveFullMediaType,
} from '@ai-sdk/provider-utils';
import {
  asOpenResponsesExtensionRecord,
  getOpenResponsesExtensionItemTypes,
  isOpenResponsesExtensionItem,
  type OpenResponsesExtensionInputPart,
  type OpenResponsesExtensionItem,
  type OpenResponsesExtensionRegistry,
} from '../open-responses-extension';
import type {
  FunctionCallOutputItemParam,
  InputFileContentParam,
  InputImageContentParam,
  InputTextContentParam,
  MessagePhase,
  OpenResponsesRequestBody,
  OutputTextContentParam,
  ReasoningItemParam,
  RefusalContentParam,
} from './open-responses-api';

export async function convertToOpenResponsesInput({
  prompt,
  providerOptionsName = 'open-responses',
  extensionRegistry,
  providerToolsByName = new Map(),
  strictResponseInput = false,
  customToolId,
  systemMessageMode,
  store,
}: {
  prompt: LanguageModelV4Prompt;
  providerOptionsName?: string;
  extensionRegistry?: OpenResponsesExtensionRegistry;
  providerToolsByName?: Map<string, LanguageModelV4ProviderTool>;
  strictResponseInput?: boolean;
  customToolId?: `${string}.${string}`;
  systemMessageMode?: 'system' | 'developer' | 'remove';
  store?: boolean;
}): Promise<{
  input: OpenResponsesRequestBody['input'];
  instructions: string | undefined;
  warnings: Array<SharedV4Warning>;
}> {
  const input: OpenResponsesRequestBody['input'] = [];
  const warnings: Array<SharedV4Warning> = [];
  const systemMessages: string[] = [];
  const replayedExtensionItems = new Set<string>();

  for (const { role, content } of prompt) {
    switch (role) {
      case 'system': {
        switch (systemMessageMode) {
          case 'system': {
            input.push({ type: 'message', role: 'system', content });
            break;
          }
          case 'developer': {
            input.push({ type: 'message', role: 'developer', content });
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
            systemMessages.push(content);
            break;
          }
        }
        break;
      }

      case 'user': {
        const userContent: Array<
          InputTextContentParam | InputImageContentParam | InputFileContentParam
        > = [];

        for (const part of content) {
          switch (part.type) {
            case 'text': {
              userContent.push({ type: 'input_text', text: part.text });
              break;
            }
            case 'file': {
              switch (part.data.type) {
                case 'reference': {
                  throw new UnsupportedFunctionalityError({
                    functionality: 'file parts with provider references',
                  });
                }
                case 'text': {
                  throw new UnsupportedFunctionalityError({
                    functionality: 'text file parts',
                  });
                }
                case 'url':
                case 'data': {
                  const topLevel = getTopLevelMediaType(part.mediaType);

                  if (topLevel === 'image') {
                    userContent.push({
                      type: 'input_image',
                      ...(part.data.type === 'url'
                        ? { image_url: part.data.url.toString() }
                        : {
                            image_url: `data:${resolveFullMediaType({ part })};base64,${convertToBase64(part.data.data)}`,
                          }),
                      detail: getImageDetail(part, providerOptionsName),
                    });
                  } else if (part.data.type === 'url') {
                    userContent.push({
                      type: 'input_file',
                      file_url: part.data.url.toString(),
                    });
                  } else {
                    const fullMediaType = resolveFullMediaType({ part });
                    userContent.push({
                      type: 'input_file',
                      filename: part.filename ?? 'data',
                      file_data: `data:${fullMediaType};base64,${convertToBase64(part.data.data)}`,
                    });
                  }

                  break;
                }
              }
              break;
            }
          }
        }

        input.push({ type: 'message', role: 'user', content: userContent });
        break;
      }

      case 'assistant': {
        let assistantContent: Array<
          OutputTextContentParam | RefusalContentParam
        > = [];
        let assistantMessageId: string | undefined;
        let assistantPhase: MessagePhase | undefined;

        const flushAssistantContent = () => {
          if (assistantContent.length === 0) {
            return;
          }

          if (strictResponseInput && assistantMessageId == null) {
            input.push({
              type: 'message',
              role: 'assistant',
              content: assistantContent
                .map(part =>
                  part.type === 'output_text' ? part.text : part.refusal,
                )
                .join(''),
              ...(assistantPhase != null && { phase: assistantPhase }),
            });
          } else if (strictResponseInput) {
            input.push({
              id: assistantMessageId,
              type: 'message',
              status: 'completed',
              role: 'assistant',
              content: assistantContent.map(part =>
                part.type === 'output_text'
                  ? {
                      ...part,
                      annotations: part.annotations ?? [],
                      logprobs: part.logprobs ?? [],
                    }
                  : part,
              ),
              ...(assistantPhase != null && { phase: assistantPhase }),
            });
          } else {
            input.push({
              type: 'message',
              role: 'assistant',
              content: assistantContent,
              ...(assistantMessageId != null && { id: assistantMessageId }),
              ...(assistantPhase != null && { phase: assistantPhase }),
            });
          }
          assistantContent = [];
          assistantMessageId = undefined;
          assistantPhase = undefined;
        };

        for (const part of content) {
          const extensionReplay = getExtensionReplay({
            part,
            providerOptionsName,
            extensionRegistry,
          });

          if (extensionReplay != null) {
            flushAssistantContent();
            const replayItem = extensionReplay.item;
            if (replayItem != null) {
              const replayKey = `${replayItem.type}:${replayItem.id}`;
              if (!replayedExtensionItems.has(replayKey)) {
                input.push(asOpenResponsesExtensionRecord(replayItem));
                replayedExtensionItems.add(replayKey);
              }
            }
            continue;
          }

          if (part.type === 'tool-call' || part.type === 'tool-result') {
            const providerTool = providerToolsByName.get(part.toolName);
            const extension =
              providerTool == null
                ? undefined
                : extensionRegistry?.byProviderToolId.get(providerTool.id);

            if (providerTool != null && extension != null) {
              flushAssistantContent();
              const encoded = await encodeExtensionInputPart({
                extensionRegistry,
                part,
                providerTool,
              });

              if (encoded == null) {
                warnings.push({
                  type: 'unsupported',
                  feature: `provider-defined tool ${providerTool.id} ${part.type} history`,
                });
              } else {
                input.push(...encoded.map(asOpenResponsesExtensionRecord));
              }
              continue;
            }
          }

          switch (part.type) {
            case 'reasoning': {
              flushAssistantContent();

              const providerData = getProviderData(part, providerOptionsName);
              const itemId =
                typeof providerData?.itemId === 'string'
                  ? providerData.itemId
                  : undefined;
              const summary = parseReasoningSummary(
                providerData?.reasoningSummary,
              );
              const reasoningContent = parseReasoningContent(
                providerData?.reasoningContent,
              );
              const hasReasoningContent =
                providerData != null && 'reasoningContent' in providerData;
              const encryptedContent =
                typeof providerData?.reasoningEncryptedContent === 'string'
                  ? providerData.reasoningEncryptedContent
                  : undefined;

              const reasoningItem: ReasoningItemParam = {
                type: 'reasoning',
                summary:
                  summary ??
                  (encryptedContent != null && part.text.length > 0
                    ? [{ type: 'summary_text' as const, text: part.text }]
                    : []),
                ...(itemId != null && { id: itemId }),
                ...(reasoningContent != null
                  ? { content: reasoningContent }
                  : !hasReasoningContent &&
                      encryptedContent == null &&
                      part.text.length > 0
                    ? {
                        content: [
                          {
                            type: 'reasoning_text' as const,
                            text: part.text,
                          },
                        ],
                      }
                    : {}),
                ...(encryptedContent != null && {
                  encrypted_content: encryptedContent,
                }),
              };
              const previousItem = input[input.length - 1];

              if (
                reasoningItem.id != null &&
                previousItem?.type === 'reasoning' &&
                previousItem.id === reasoningItem.id
              ) {
                if (
                  reasoningItem.summary.length > 0 &&
                  (reasoningItem.content == null ||
                    previousItem.summary.length === 0)
                ) {
                  previousItem.summary = [
                    ...previousItem.summary,
                    ...reasoningItem.summary,
                  ];
                }
                if (reasoningItem.content != null) {
                  previousItem.content = [
                    ...(previousItem.content ?? []),
                    ...reasoningItem.content,
                  ];
                }
                if (reasoningItem.encrypted_content != null) {
                  previousItem.encrypted_content =
                    reasoningItem.encrypted_content;
                }
              } else {
                input.push(reasoningItem);
              }
              break;
            }
            case 'text': {
              const providerData = getProviderData(part, providerOptionsName);
              const itemId =
                typeof providerData?.itemId === 'string'
                  ? providerData.itemId
                  : undefined;
              const phase = getMessagePhase(providerData?.phase);
              const annotations = parseOutputTextAnnotations(
                providerData?.annotations,
              );

              if (
                assistantContent.length > 0 &&
                (assistantMessageId !== itemId || assistantPhase !== phase)
              ) {
                flushAssistantContent();
              }

              assistantMessageId = itemId;
              assistantPhase = phase;
              assistantContent.push({
                type: 'output_text',
                text: part.text,
                ...(annotations != null && { annotations }),
              });
              break;
            }
            case 'tool-call': {
              flushAssistantContent();

              const argumentsValue =
                typeof part.input === 'string'
                  ? part.input
                  : JSON.stringify(part.input);
              const providerData = getProviderData(part, providerOptionsName);
              const itemId =
                typeof providerData?.itemId === 'string'
                  ? providerData.itemId
                  : undefined;

              const providerTool = providerToolsByName.get(part.toolName);
              if (customToolId != null && providerTool?.id === customToolId) {
                input.push({
                  type: 'custom_tool_call',
                  ...(itemId != null && { id: itemId }),
                  call_id: part.toolCallId,
                  name: part.toolName,
                  input: argumentsValue,
                });
              } else {
                input.push({
                  type: 'function_call',
                  ...(itemId != null && { id: itemId }),
                  call_id: part.toolCallId,
                  name: part.toolName,
                  arguments: argumentsValue,
                });
              }
              break;
            }
          }
        }

        flushAssistantContent();

        break;
      }

      case 'tool': {
        for (const part of content) {
          if (part.type === 'tool-result') {
            const extensionReplay = getExtensionReplay({
              part,
              providerOptionsName,
              extensionRegistry,
            });

            if (extensionReplay != null) {
              const replayItem = extensionReplay.item;
              if (replayItem != null) {
                const replayKey = `${replayItem.type}:${replayItem.id}`;
                if (!replayedExtensionItems.has(replayKey)) {
                  input.push(asOpenResponsesExtensionRecord(replayItem));
                  replayedExtensionItems.add(replayKey);
                }
              }
              continue;
            }

            const providerTool = providerToolsByName.get(part.toolName);
            const extension =
              providerTool == null
                ? undefined
                : extensionRegistry?.byProviderToolId.get(providerTool.id);

            if (providerTool != null && extension != null) {
              const encoded = await encodeExtensionInputPart({
                extensionRegistry,
                part,
                providerTool,
              });

              if (encoded == null) {
                warnings.push({
                  type: 'unsupported',
                  feature: `provider-defined tool ${providerTool.id} tool-result history`,
                });
              } else {
                input.push(...encoded.map(asOpenResponsesExtensionRecord));
              }
              continue;
            }

            const output = part.output;
            let contentValue: FunctionCallOutputItemParam['output'];

            switch (output.type) {
              case 'text':
              case 'error-text':
                contentValue = output.value;
                break;
              case 'execution-denied':
                contentValue = output.reason ?? 'Tool call execution denied.';
                break;
              case 'json':
              case 'error-json':
                contentValue = JSON.stringify(output.value);
                break;
              case 'content': {
                const contentParts: Array<
                  | InputTextContentParam
                  | InputImageContentParam
                  | InputFileContentParam
                > = [];
                for (const item of output.value) {
                  switch (item.type) {
                    case 'text': {
                      contentParts.push({
                        type: 'input_text',
                        text: item.text,
                      });
                      break;
                    }
                    case 'file': {
                      const topLevel = getTopLevelMediaType(item.mediaType);

                      if (item.data.type === 'data') {
                        const fullMediaType = resolveFullMediaType({
                          part: item,
                        });
                        if (topLevel === 'image') {
                          contentParts.push({
                            type: 'input_image',
                            image_url: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                            detail: getImageDetail(item, providerOptionsName),
                          });
                        } else {
                          contentParts.push({
                            type: 'input_file',
                            filename: item.filename ?? 'data',
                            file_data: `data:${fullMediaType};base64,${convertToBase64(item.data.data)}`,
                          });
                        }
                      } else if (item.data.type === 'url') {
                        if (topLevel === 'image') {
                          contentParts.push({
                            type: 'input_image',
                            image_url: item.data.url.toString(),
                            detail: getImageDetail(item, providerOptionsName),
                          });
                        } else {
                          contentParts.push({
                            type: 'input_file',
                            file_url: item.data.url.toString(),
                          });
                        }
                      } else {
                        warnings.push({
                          type: 'other',
                          message: `unsupported tool content part type: ${item.type} with data type: ${item.data.type}`,
                        });
                      }
                      break;
                    }
                    default: {
                      warnings.push({
                        type: 'other',
                        message: `unsupported tool content part type: ${(item as { type: string }).type}`,
                      });
                      break;
                    }
                  }
                }
                contentValue = contentParts;
                break;
              }
            }

            input.push({
              type:
                customToolId != null && providerTool?.id === customToolId
                  ? 'custom_tool_call_output'
                  : 'function_call_output',
              call_id: part.toolCallId,
              output: contentValue,
            });
          }
        }
        break;
      }
    }
  }

  // When storage is disabled, summary-only reasoning items (without encrypted
  // content or non-empty plaintext reasoning_text content) cannot be replayed
  // because their server-assigned IDs were not persisted.
  const finalInput =
    store === false &&
    Array.isArray(input) &&
    input.some(
      item =>
        item.type === 'reasoning' &&
        item.encrypted_content == null &&
        (item.content?.length ?? 0) === 0,
    )
      ? (() => {
          warnings.push({
            type: 'other',
            message:
              'Reasoning parts without encrypted content are not supported when store is false. Skipping reasoning parts.',
          });
          return input.filter(
            item =>
              item.type !== 'reasoning' ||
              item.encrypted_content != null ||
              (item.content?.length ?? 0) > 0,
          );
        })()
      : input;

  return {
    input: finalInput,
    instructions:
      systemMessages.length > 0 ? systemMessages.join('\n') : undefined,
    warnings,
  };
}

async function encodeExtensionInputPart({
  extensionRegistry,
  part,
  providerTool,
}: {
  extensionRegistry: OpenResponsesExtensionRegistry | undefined;
  part: OpenResponsesExtensionInputPart;
  providerTool: LanguageModelV4ProviderTool;
}): Promise<OpenResponsesExtensionItem<string>[] | undefined> {
  const extension = extensionRegistry?.byProviderToolId.get(providerTool.id);
  const encodeInputItem = extension?.encodeInputItem;
  const itemTypes =
    extension == null ? [] : getOpenResponsesExtensionItemTypes(extension);
  if (encodeInputItem == null || itemTypes.length === 0) {
    return undefined;
  }

  try {
    const value = await encodeInputItem({
      part,
      tool: providerTool,
    });
    const items =
      value == null ? undefined : Array.isArray(value) ? value : [value];

    if (
      items == null ||
      !items.every(
        item =>
          isOpenResponsesExtensionItem(item) && itemTypes.includes(item.type),
      )
    ) {
      return undefined;
    }

    return items;
  } catch {
    return undefined;
  }
}

function getExtensionReplay({
  part,
  providerOptionsName,
  extensionRegistry,
}: {
  part: {
    providerOptions?: Record<string, unknown>;
  };
  providerOptionsName: string;
  extensionRegistry: OpenResponsesExtensionRegistry | undefined;
}): { item?: OpenResponsesExtensionItem<string> } | undefined {
  const extensionData = getProviderData(
    part,
    providerOptionsName,
  )?.openResponsesExtension;

  if (
    extensionData == null ||
    typeof extensionData !== 'object' ||
    Array.isArray(extensionData)
  ) {
    return undefined;
  }

  const { id, item, itemId } = extensionData as {
    id?: unknown;
    item?: unknown;
    itemId?: unknown;
  };

  if (typeof id !== 'string') {
    return undefined;
  }

  const extension = extensionRegistry?.byExtensionId.get(
    id as LanguageModelV4ProviderTool['id'],
  );

  if (extension == null) {
    return undefined;
  }

  if (
    isOpenResponsesExtensionItem(item) &&
    getOpenResponsesExtensionItemTypes(extension).includes(item.type)
  ) {
    return { item };
  }

  return typeof itemId === 'string' ? {} : undefined;
}

function getProviderData(
  part: {
    providerOptions?: Record<string, unknown>;
  },
  providerOptionsName: string,
): Record<string, unknown> | undefined {
  const providerData =
    part.providerOptions?.[providerOptionsName] ??
    (
      part as {
        providerMetadata?: Record<string, unknown>;
      }
    ).providerMetadata?.[providerOptionsName];

  return providerData != null &&
    typeof providerData === 'object' &&
    !Array.isArray(providerData)
    ? (providerData as Record<string, unknown>)
    : undefined;
}

function getMessagePhase(value: unknown): MessagePhase | undefined {
  return value === 'commentary' || value === 'final_answer' ? value : undefined;
}

function getImageDetail(
  part: {
    providerOptions?: Record<string, unknown>;
  },
  providerOptionsName: string,
): InputImageContentParam['detail'] {
  const imageDetail = getProviderData(part, providerOptionsName)?.imageDetail;

  return imageDetail === 'low' ||
    imageDetail === 'high' ||
    imageDetail === 'auto'
    ? imageDetail
    : 'auto';
}

function parseReasoningSummary(
  value: unknown,
): ReasoningItemParam['summary'] | undefined {
  if (
    !Array.isArray(value) ||
    !value.every(
      part =>
        part != null &&
        typeof part === 'object' &&
        (part as { type?: unknown }).type === 'summary_text' &&
        typeof (part as { text?: unknown }).text === 'string',
    )
  ) {
    return undefined;
  }

  return value.map(part => ({
    type: 'summary_text',
    text: (part as { text: string }).text,
  }));
}

function parseReasoningContent(
  value: unknown,
): ReasoningItemParam['content'] | undefined {
  if (
    !Array.isArray(value) ||
    !value.every(
      part =>
        part != null &&
        typeof part === 'object' &&
        (part as { type?: unknown }).type === 'reasoning_text' &&
        typeof (part as { text?: unknown }).text === 'string',
    )
  ) {
    return undefined;
  }

  return value.map(part => ({
    type: 'reasoning_text',
    text: (part as { text: string }).text,
  }));
}

function parseOutputTextAnnotations(
  value: unknown,
): OutputTextContentParam['annotations'] | undefined {
  if (
    !Array.isArray(value) ||
    !value.every(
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
    return undefined;
  }

  return value.map(annotation => ({
    type: 'url_citation',
    start_index: (annotation as { start_index: number }).start_index,
    end_index: (annotation as { end_index: number }).end_index,
    url: (annotation as { url: string }).url,
    title: (annotation as { title: string }).title,
  }));
}
