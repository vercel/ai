import {
  UnsupportedFunctionalityError,
  type SharedV4Warning,
  type LanguageModelV4Prompt,
  type SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import type { OpenAIChatPrompt } from './openai-chat-prompt';
import {
  parseProviderOptions,
  secureJsonParse,
  stringifyWithBigIntAndCycles,
  convertToBase64,
  getTopLevelMediaType,
  resolveFullMediaType,
  resolveProviderReference,
} from '@ai-sdk/provider-utils';

import { openaiChatMessageProviderOptions } from './openai-chat-language-model-options';

function serializeToolCallArguments(input: unknown): string {
  if (typeof input === 'string') {
    try {
      const parsed = secureJsonParse(input);
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        return '{}';
      }
      return input;
    } catch {
      return '{}';
    }
  }
  return stringifyWithBigIntAndCycles(
    typeof input === 'object' && input !== null && !Array.isArray(input)
      ? input
      : {},
  );
}

type OpenAIPromptCacheBreakpoint = { mode: 'explicit' };

function getProviderOption(
  providerOptions: SharedV4ProviderOptions | undefined,
  namespaces: readonly string[],
  key: string,
) {
  // Later namespaces win, like the request options that are merged in the
  // same order.
  let value: SharedV4ProviderOptions[string][string];
  for (const namespace of namespaces) {
    value = providerOptions?.[namespace]?.[key] ?? value;
  }

  return value;
}

function getPromptCacheBreakpoint(
  providerOptions: SharedV4ProviderOptions | undefined,
  namespaces: readonly string[],
): OpenAIPromptCacheBreakpoint | undefined {
  return getProviderOption(
    providerOptions,
    namespaces,
    'promptCacheBreakpoint',
  ) as OpenAIPromptCacheBreakpoint | undefined;
}

export async function convertToOpenAIChatMessages({
  prompt,
  systemMessageMode = 'system',
  providerOptionsNames = ['openai'],
}: {
  prompt: LanguageModelV4Prompt;
  systemMessageMode?: 'system' | 'developer' | 'remove';
  /**
   * `providerOptions` keys that message and part options (`promptCacheBreakpoint`,
   * `imageDetail`) are read from. Later keys win.
   */
  providerOptionsNames?: readonly string[];
}): Promise<{
  messages: OpenAIChatPrompt;
  warnings: Array<SharedV4Warning>;
}> {
  const messages: OpenAIChatPrompt = [];
  const warnings: Array<SharedV4Warning> = [];

  for (const { role, content, providerOptions } of prompt) {
    const messageOptions = await parseProviderOptions({
      provider: 'openai',
      providerOptions,
      schema: openaiChatMessageProviderOptions,
    });
    const name = messageOptions?.name;

    switch (role) {
      case 'system': {
        switch (systemMessageMode) {
          case 'system': {
            const promptCacheBreakpoint = getPromptCacheBreakpoint(
              providerOptions,
              providerOptionsNames,
            );
            messages.push({
              role: 'system',
              ...(name != null && { name }),
              content:
                promptCacheBreakpoint == null
                  ? content
                  : [
                      {
                        type: 'text',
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
              providerOptionsNames,
            );
            messages.push({
              role: 'developer',
              ...(name != null && { name }),
              content:
                promptCacheBreakpoint == null
                  ? content
                  : [
                      {
                        type: 'text',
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
        if (
          content.length === 1 &&
          content[0].type === 'text' &&
          getPromptCacheBreakpoint(
            content[0].providerOptions,
            providerOptionsNames,
          ) == null
        ) {
          messages.push({
            role: 'user',
            content: content[0].text,
            ...(name != null && { name }),
          });
          break;
        }

        messages.push({
          role: 'user',
          ...(name != null && { name }),
          content: content.map((part, index) => {
            switch (part.type) {
              case 'text': {
                const promptCacheBreakpoint = getPromptCacheBreakpoint(
                  part.providerOptions,
                  providerOptionsNames,
                );
                return {
                  type: 'text',
                  text: part.text,
                  ...(promptCacheBreakpoint != null && {
                    prompt_cache_breakpoint: promptCacheBreakpoint,
                  }),
                };
              }
              case 'file': {
                const promptCacheBreakpoint = getPromptCacheBreakpoint(
                  part.providerOptions,
                  providerOptionsNames,
                );
                switch (part.data.type) {
                  case 'reference': {
                    return {
                      type: 'file',
                      file: {
                        file_id: resolveProviderReference({
                          reference: part.data.reference,
                          provider: 'openai',
                        }),
                      },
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
                    const topLevel = getTopLevelMediaType(part.mediaType);

                    if (topLevel === 'image') {
                      return {
                        type: 'image_url',
                        image_url: {
                          url:
                            part.data.type === 'url'
                              ? part.data.url.toString()
                              : `data:${resolveFullMediaType({ part })};base64,${convertToBase64(part.data.data)}`,

                          detail: getProviderOption(
                            part.providerOptions,
                            providerOptionsNames,
                            'imageDetail',
                          ),
                        },
                        ...(promptCacheBreakpoint != null && {
                          prompt_cache_breakpoint: promptCacheBreakpoint,
                        }),
                      };
                    } else if (topLevel === 'audio') {
                      if (part.data.type === 'url') {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'audio file parts with URLs',
                        });
                      }

                      const fullMediaType = resolveFullMediaType({ part });

                      switch (fullMediaType) {
                        case 'audio/wav': {
                          return {
                            type: 'input_audio',
                            input_audio: {
                              data: convertToBase64(part.data.data),
                              format: 'wav',
                            },
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }
                        case 'audio/mp3':
                        case 'audio/mpeg': {
                          return {
                            type: 'input_audio',
                            input_audio: {
                              data: convertToBase64(part.data.data),
                              format: 'mp3',
                            },
                            ...(promptCacheBreakpoint != null && {
                              prompt_cache_breakpoint: promptCacheBreakpoint,
                            }),
                          };
                        }

                        default: {
                          throw new UnsupportedFunctionalityError({
                            functionality: `audio content parts with media type ${fullMediaType}`,
                          });
                        }
                      }
                    }
                    {
                      const fullMediaType = resolveFullMediaType({ part });
                      if (fullMediaType !== 'application/pdf') {
                        throw new UnsupportedFunctionalityError({
                          functionality: `file part media type ${fullMediaType}`,
                        });
                      }

                      if (part.data.type === 'url') {
                        throw new UnsupportedFunctionalityError({
                          functionality: 'PDF file parts with URLs',
                        });
                      }

                      return {
                        type: 'file',
                        file: {
                          filename: part.filename ?? `part-${index}.pdf`,
                          file_data: `data:application/pdf;base64,${convertToBase64(part.data.data)}`,
                        },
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
        });

        break;
      }

      case 'assistant': {
        let text = '';
        const textParts: Array<{
          type: 'text';
          text: string;
          prompt_cache_breakpoint?: OpenAIPromptCacheBreakpoint;
        }> = [];
        let hasPromptCacheBreakpoint = false;
        const toolCalls: Array<{
          id: string;
          type: 'function';
          function: { name: string; arguments: string };
        }> = [];

        for (const part of content) {
          switch (part.type) {
            case 'text': {
              const promptCacheBreakpoint = getPromptCacheBreakpoint(
                part.providerOptions,
                providerOptionsNames,
              );
              text += part.text;
              textParts.push({
                type: 'text',
                text: part.text,
                ...(promptCacheBreakpoint != null && {
                  prompt_cache_breakpoint: promptCacheBreakpoint,
                }),
              });
              hasPromptCacheBreakpoint ||= promptCacheBreakpoint != null;
              break;
            }
            case 'tool-call': {
              toolCalls.push({
                id: part.toolCallId,
                type: 'function',
                function: {
                  name: part.toolName,
                  arguments: serializeToolCallArguments(part.input),
                },
              });
              break;
            }
          }
        }

        messages.push({
          role: 'assistant',
          ...(name != null && { name }),
          content: hasPromptCacheBreakpoint
            ? textParts
            : toolCalls.length > 0
              ? text || null
              : text,
          tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
        });

        break;
      }

      case 'tool': {
        if (name != null) {
          warnings.push({
            type: 'unsupported',
            feature: 'message name on tool messages',
          });
        }

        for (const toolResponse of content) {
          if (toolResponse.type === 'tool-approval-response') {
            continue;
          }
          const output = toolResponse.output;
          const promptCacheBreakpoint =
            (output.type === 'content'
              ? output.value
                  .map(part =>
                    getPromptCacheBreakpoint(
                      part.providerOptions,
                      providerOptionsNames,
                    ),
                  )
                  .find(breakpoint => breakpoint != null)
              : getPromptCacheBreakpoint(
                  output.providerOptions,
                  providerOptionsNames,
                )) ??
            getPromptCacheBreakpoint(
              toolResponse.providerOptions,
              providerOptionsNames,
            );

          let contentValue: string;
          switch (output.type) {
            case 'text':
              contentValue = output.value;
              break;
            case 'error-text':
            case 'error-json':
              contentValue = stringifyWithBigIntAndCycles({
                error: output.value,
              });
              break;
            case 'execution-denied':
              contentValue = output.reason ?? 'Tool call execution denied.';
              break;
            case 'content':
            case 'json':
              contentValue = stringifyWithBigIntAndCycles(output.value);
              break;
          }

          messages.push({
            role: 'tool',
            tool_call_id: toolResponse.toolCallId,
            content:
              promptCacheBreakpoint == null
                ? contentValue
                : [
                    {
                      type: 'text',
                      text: contentValue,
                      prompt_cache_breakpoint: promptCacheBreakpoint,
                    },
                  ],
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
