import {
  UnsupportedFunctionalityError,
  type LanguageModelV4FilePart,
  type LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import {
  convertToBase64,
  getTopLevelMediaType,
  resolveFullMediaType,
} from '@ai-sdk/provider-utils';
import type { AlibabaChatPrompt } from './alibaba-chat-prompt';
import type { CacheControlValidator } from './get-cache-control';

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

function getAlibabaAudioFormat(mediaType: string): string {
  switch (mediaType) {
    case 'audio/mp3':
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/vnd.wave':
    case 'audio/wave':
    case 'audio/x-wav':
      return 'wav';
    default:
      return mediaType.slice('audio/'.length);
  }
}

export function convertToAlibabaChatMessages({
  prompt,
  cacheControlValidator,
  preserveThinking = false,
}: {
  prompt: LanguageModelV4Prompt;
  cacheControlValidator?: CacheControlValidator;
  preserveThinking?: boolean;
}): AlibabaChatPrompt {
  const messages: AlibabaChatPrompt = [];

  // TODO use findLastIndex once we use ES2023
  let lastUserMessageIndex = -1;
  for (let i = prompt.length - 1; i >= 0; i--) {
    if (prompt[i].role === 'user') {
      lastUserMessageIndex = i;
      break;
    }
  }

  let index = -1;
  for (const { role, content, ...message } of prompt) {
    index++;
    const messageCacheControl = cacheControlValidator?.getCacheControl(
      message.providerOptions,
    );

    switch (role) {
      case 'system': {
        if (messageCacheControl) {
          messages.push({
            role: 'system',
            content: [
              {
                type: 'text',
                text: content,
                cache_control: messageCacheControl,
              },
            ],
          });
        } else {
          messages.push({ role: 'system', content });
        }
        break;
      }

      case 'user': {
        messages.push({
          role: 'user',
          content: content.map((part, index) => {
            const isLastPart = index === content.length - 1;
            const partCacheControl =
              cacheControlValidator?.getCacheControl(part.providerOptions) ??
              (isLastPart ? messageCacheControl : undefined);

            switch (part.type) {
              case 'text': {
                return {
                  type: 'text',
                  text: part.text,
                  ...(partCacheControl
                    ? { cache_control: partCacheControl }
                    : {}),
                };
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
                    const topLevelMediaType = getTopLevelMediaType(
                      part.mediaType,
                    );

                    if (topLevelMediaType === 'image') {
                      return {
                        type: 'image_url',
                        image_url: {
                          url: formatFileUrl({ part }),
                        },
                        ...(partCacheControl
                          ? { cache_control: partCacheControl }
                          : {}),
                      };
                    }

                    if (topLevelMediaType === 'audio') {
                      return {
                        type: 'input_audio',
                        input_audio: {
                          // Model Studio expects inline audio as a data URL
                          // with an empty media type; `format` carries it.
                          data:
                            part.data.type === 'url'
                              ? part.data.url.toString()
                              : `data:;base64,${convertToBase64(part.data.data)}`,
                          format: getAlibabaAudioFormat(
                            resolveFullMediaType({ part }),
                          ),
                        },
                        ...(partCacheControl
                          ? { cache_control: partCacheControl }
                          : {}),
                      };
                    }

                    if (topLevelMediaType === 'video') {
                      return {
                        type: 'video_url',
                        video_url: {
                          url: formatFileUrl({ part }),
                        },
                        ...(partCacheControl
                          ? { cache_control: partCacheControl }
                          : {}),
                      };
                    }

                    throw new UnsupportedFunctionalityError({
                      functionality:
                        'Only image, audio, and video file parts are supported',
                    });
                  }
                }
              }
            }
          }),
        });
        break;
      }

      case 'assistant': {
        let text = '';
        let reasoningContent = '';
        const toolCalls: Array<{
          id: string;
          type: 'function';
          function: { name: string; arguments: string };
        }> = [];

        for (const part of content) {
          switch (part.type) {
            case 'text': {
              text += part.text;
              break;
            }
            case 'tool-call': {
              toolCalls.push({
                id: part.toolCallId,
                type: 'function',
                function: {
                  name: part.toolName,
                  arguments: JSON.stringify(part.input),
                },
              });
              break;
            }
            case 'reasoning': {
              // Reasoning from the current round (after the last user
              // message) always accompanies tool calls. Earlier rounds are
              // replayed only when preserved thinking is enabled.
              if (preserveThinking || index > lastUserMessageIndex) {
                reasoningContent += part.text;
              }
              break;
            }
          }
        }

        if (
          text.length === 0 &&
          toolCalls.length === 0 &&
          reasoningContent.length === 0
        ) {
          break;
        }

        messages.push({
          role: 'assistant',
          content:
            text.length === 0 &&
            toolCalls.length === 0 &&
            reasoningContent.length > 0
              ? null
              : messageCacheControl
                ? [{ type: 'text', text, cache_control: messageCacheControl }]
                : text || null,
          ...(reasoningContent.length > 0
            ? { reasoning_content: reasoningContent }
            : {}),
          tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
        });

        break;
      }

      case 'tool': {
        const toolResponses = content.filter(
          r => r.type !== 'tool-approval-response',
        );

        for (let i = 0; i < toolResponses.length; i++) {
          const toolResponse = toolResponses[i];
          const output = toolResponse.output;
          const isLastPart = i === toolResponses.length - 1;

          const partCacheControl =
            cacheControlValidator?.getCacheControl(
              toolResponse.providerOptions,
            ) ?? (isLastPart ? messageCacheControl : undefined);

          let contentValue: string;
          switch (output.type) {
            case 'text':
            case 'error-text':
              contentValue = output.value;
              break;
            case 'execution-denied':
              contentValue = output.reason ?? 'Tool call execution denied.';
              break;
            case 'content':
            case 'json':
            case 'error-json':
              contentValue = JSON.stringify(output.value);
              break;
          }

          messages.push({
            role: 'tool',
            tool_call_id: toolResponse.toolCallId,
            content: partCacheControl
              ? [
                  {
                    type: 'text',
                    text: contentValue,
                    cache_control: partCacheControl,
                  },
                ]
              : contentValue,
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

  return messages;
}
