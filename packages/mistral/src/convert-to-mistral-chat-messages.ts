import {
  UnsupportedFunctionalityError,
  type LanguageModelV4FilePart,
  type LanguageModelV4Prompt,
  type LanguageModelV4ToolResultOutput,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import type {
  MistralAssistantMessageContent,
  MistralPrompt,
  MistralUserMessageContent,
} from './mistral-chat-prompt';
import {
  secureJsonParse,
  stringifyWithBigIntAndCycles,
  convertToBase64,
  getTopLevelMediaType,
  resolveFullMediaType,
} from '@ai-sdk/provider-utils';

function formatFileUrl({ part }: { part: LanguageModelV4FilePart }): string {
  if (part.data.type === 'url') {
    return part.data.url.toString();
  }

  if (part.data.type === 'data') {
    return `data:${resolveFullMediaType({ part })};base64,${convertToBase64(part.data.data)}`;
  }

  throw new UnsupportedFunctionalityError({
    functionality: `file part data type ${part.data.type}`,
  });
}

function convertFilePart(
  part: LanguageModelV4FilePart,
): MistralUserMessageContent {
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
        return {
          type: 'image_url',
          image_url: formatFileUrl({ part }),
        };
      }

      const mediaType =
        part.data.type === 'data'
          ? resolveFullMediaType({ part })
          : part.mediaType;

      if (mediaType !== 'application/pdf') {
        throw new UnsupportedFunctionalityError({
          functionality: 'Only images and PDF file parts are supported',
        });
      }

      return {
        type: 'document_url',
        document_url: formatFileUrl({ part }),
      };
    }
  }
}

function convertToolResultContentPart(
  part: Extract<
    LanguageModelV4ToolResultOutput,
    { type: 'content' }
  >['value'][number],
  warnings: SharedV4Warning[],
): MistralUserMessageContent | undefined {
  switch (part.type) {
    case 'text': {
      return { type: 'text', text: part.text };
    }
    case 'file': {
      try {
        return convertFilePart(part);
      } catch (error) {
        if (!UnsupportedFunctionalityError.isInstance(error)) {
          throw error;
        }
        warnings.push({
          type: 'other',
          message:
            part.data.type !== 'url' && part.data.type !== 'data'
              ? `unsupported tool content part type: ${part.type} with data type: ${part.data.type}`
              : `unsupported tool content part type: ${part.type} with media type: ${part.mediaType}`,
        });
        return undefined;
      }
    }
    case 'custom': {
      warnings.push({
        type: 'other',
        message: 'unsupported custom tool content part',
      });
      return undefined;
    }
    default: {
      const _exhaustiveCheck: never = part;
      warnings.push({
        type: 'other',
        message: `unsupported tool content part type: ${(_exhaustiveCheck as { type: string }).type}`,
      });
      return undefined;
    }
  }
}

export function serializeMistralToolCallArguments(input: unknown): string {
  if (typeof input === 'string') {
    try {
      secureJsonParse(input);
      return input;
    } catch {
      return JSON.stringify(input);
    }
  }
  return stringifyWithBigIntAndCycles(input);
}

export function convertToMistralChatMessages(prompt: LanguageModelV4Prompt): {
  messages: MistralPrompt;
  warnings: SharedV4Warning[];
} {
  const messages: MistralPrompt = [];
  const warnings: SharedV4Warning[] = [];

  for (let i = 0; i < prompt.length; i++) {
    const { role, content } = prompt[i];
    const isLastMessage = i === prompt.length - 1;

    switch (role) {
      case 'system': {
        messages.push({ role: 'system', content });
        break;
      }

      case 'user': {
        messages.push({
          role: 'user',
          content: content.map(part => {
            switch (part.type) {
              case 'text': {
                return { type: 'text', text: part.text };
              }

              case 'file': {
                return convertFilePart(part);
              }
            }
          }),
        });
        break;
      }

      case 'assistant': {
        let text = '';
        let hasReasoning = false;
        const contentParts: Array<MistralAssistantMessageContent> = [];
        const toolCalls: Array<{
          id: string;
          type: 'function';
          function: { name: string; arguments: string };
        }> = [];

        for (const part of content) {
          switch (part.type) {
            case 'text': {
              text += part.text;
              contentParts.push({ type: 'text', text: part.text });
              break;
            }
            case 'tool-call': {
              toolCalls.push({
                id: part.toolCallId,
                type: 'function',
                function: {
                  name: part.toolName,
                  arguments: serializeMistralToolCallArguments(part.input),
                },
              });
              break;
            }
            case 'reasoning': {
              hasReasoning = true;
              contentParts.push({
                type: 'thinking',
                thinking: [{ type: 'text', text: part.text }],
                closed: true,
              });
              break;
            }
            default: {
              throw new Error(
                `Unsupported content type in assistant message: ${part.type}`,
              );
            }
          }
        }

        messages.push({
          role: 'assistant',
          content: hasReasoning ? contentParts : text,
          prefix: isLastMessage ? true : undefined,
          tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
        });

        break;
      }
      case 'tool': {
        for (const toolResponse of content) {
          if (toolResponse.type === 'tool-approval-response') {
            continue;
          }
          const output = toolResponse.output;

          let contentValue: string | Array<MistralUserMessageContent>;
          switch (output.type) {
            case 'text':
            case 'error-text':
              contentValue = output.value;
              break;
            case 'execution-denied':
              contentValue = output.reason ?? 'Tool call execution denied.';
              break;
            case 'content':
              contentValue = output.value
                .map(part => convertToolResultContentPart(part, warnings))
                .filter(
                  (part): part is MistralUserMessageContent => part != null,
                );
              break;
            case 'json':
            case 'error-json':
              contentValue = stringifyWithBigIntAndCycles(output.value);
              break;
          }

          messages.push({
            role: 'tool',
            name: toolResponse.toolName,
            tool_call_id: toolResponse.toolCallId,
            content: contentValue,
          });
        }
        break;
      }
      default: {
        const _exhaustiveCheck: never = role;
        throw new Error(`Unsupported role: ${_exhaustiveCheck}`);
      }
    }
  }

  return { messages, warnings };
}
