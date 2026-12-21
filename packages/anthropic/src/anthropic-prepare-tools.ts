import {
  type LanguageModelV2CallOptions,
  type LanguageModelV2CallWarning,
  type LanguageModelV2FunctionTool,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import type {
  AnthropicTool,
  AnthropicToolChoice,
} from './anthropic-messages-api';
import { CacheControlValidator } from './get-cache-control';
import { sanitizeJsonSchema } from './sanitize-json-schema';
import { getStrictSchemaFallbackReason } from './supports-native-structured-output-schema';
import { computerToolset_20260801ArgsSchema } from './tool/computer-toolset_20260801';
import { textEditor_20250728ArgsSchema } from './tool/text-editor_20250728';
import { webSearch_20250305ArgsSchema } from './tool/web-search_20250305';
import { webFetch_20250910ArgsSchema } from './tool/web-fetch-20250910';
import { validateTypes } from '@ai-sdk/provider-utils';

export interface AnthropicToolOptions {
  eagerInputStreaming?: boolean;
  strict?: boolean;
}

export function prepareStrictToolSchema(
  tool: LanguageModelV2FunctionTool,
  warnings: LanguageModelV2CallWarning[],
) {
  const fallbackReason = getStrictSchemaFallbackReason(tool.inputSchema);
  if (fallbackReason != null) {
    warnings.push({
      type: 'unsupported-setting',
      setting: `tools.${tool.name}.strict`,
      details: `${fallbackReason} Using the original schema without strict mode.`,
    });
    return undefined;
  }

  return sanitizeJsonSchema(tool.inputSchema);
}

export async function prepareTools({
  tools,
  toolChoice,
  disableParallelToolUse,
  cacheControlValidator,
  rejectsForcedToolUse = false,
  strictSchemaEnforcement,
}: {
  tools: LanguageModelV2CallOptions['tools'];
  toolChoice?: LanguageModelV2CallOptions['toolChoice'];
  disableParallelToolUse?: boolean;
  cacheControlValidator?: CacheControlValidator;

  /**
   * Whether the model rejects forced tool use (`tool_choice` `any` or a
   * named tool). When true, `required` and `tool` tool choices fall back to
   * `auto` with a warning.
   */
  rejectsForcedToolUse?: boolean;
  strictSchemaEnforcement?: boolean;
}): Promise<{
  tools: Array<AnthropicTool> | undefined;
  toolChoice: AnthropicToolChoice | undefined;
  toolWarnings: LanguageModelV2CallWarning[];
  betas: Set<string>;
}> {
  // when the tools array is empty, change it to undefined to prevent errors:
  tools = tools?.length ? tools : undefined;

  const toolWarnings: LanguageModelV2CallWarning[] = [];
  const betas = new Set<string>();
  const validator = cacheControlValidator || new CacheControlValidator();

  if (tools == null) {
    return { tools: undefined, toolChoice: undefined, toolWarnings, betas };
  }

  const anthropicTools: AnthropicTool[] = [];

  for (const tool of tools) {
    switch (tool.type) {
      case 'function': {
        const cacheControl = validator.getCacheControl(tool.providerOptions, {
          type: 'tool definition',
          canCache: true,
        });

        // Read Anthropic-specific provider options
        const anthropicOptions = tool.providerOptions?.anthropic as
          | AnthropicToolOptions
          | undefined;
        // eager_input_streaming is only supported on custom (function) tools
        const eagerInputStreaming = anthropicOptions?.eagerInputStreaming;

        const strictSchema =
          strictSchemaEnforcement &&
          (anthropicOptions?.strict ?? ('strict' in tool && tool.strict)) ===
            true
            ? prepareStrictToolSchema(tool, toolWarnings)
            : undefined;
        anthropicTools.push({
          name: tool.name,
          description: tool.description,
          ...(strictSchema != null && { strict: true }),
          input_schema: strictSchema ?? tool.inputSchema,
          cache_control: cacheControl,
          ...(eagerInputStreaming ? { eager_input_streaming: true } : {}),
        });
        break;
      }

      case 'provider-defined': {
        // Note: Provider-defined tools don't currently support providerOptions in the SDK,
        // so cache_control cannot be set on them. The Anthropic API supports caching all tools,
        // but the SDK would need to be updated to expose providerOptions on provider-defined tools.
        switch (tool.id) {
          case 'anthropic.code_execution_20250522': {
            betas.add('code-execution-2025-05-22');
            anthropicTools.push({
              type: 'code_execution_20250522',
              name: 'code_execution',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.code_execution_20250825': {
            betas.add('code-execution-2025-08-25');
            anthropicTools.push({
              type: 'code_execution_20250825',
              name: 'code_execution',
            });
            break;
          }
          case 'anthropic.code_execution_20260120': {
            anthropicTools.push({
              type: 'code_execution_20260120',
              name: 'code_execution',
            });
            break;
          }
          case 'anthropic.computer_toolset_20260801': {
            const args = await validateTypes({
              value: tool.args,
              schema: computerToolset_20260801ArgsSchema,
            });
            const configs =
              args.configs != null
                ? Object.fromEntries(
                    Object.entries(args.configs).map(([member, config]) => [
                      member,
                      {
                        ...(config?.enabled != null && {
                          enabled: config.enabled,
                        }),
                        ...(config?.deferLoading != null && {
                          defer_loading: config.deferLoading,
                        }),
                      },
                    ]),
                  )
                : undefined;
            anthropicTools.push({
              type: 'computer_toolset_20260801',
              ...(configs != null && { configs }),
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.computer_20250124': {
            betas.add('computer-use-2025-01-24');
            anthropicTools.push({
              name: 'computer',
              type: 'computer_20250124',
              display_width_px: tool.args.displayWidthPx as number,
              display_height_px: tool.args.displayHeightPx as number,
              display_number: tool.args.displayNumber as number,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.computer_20241022': {
            betas.add('computer-use-2024-10-22');
            anthropicTools.push({
              name: 'computer',
              type: 'computer_20241022',
              display_width_px: tool.args.displayWidthPx as number,
              display_height_px: tool.args.displayHeightPx as number,
              display_number: tool.args.displayNumber as number,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.text_editor_20250124': {
            betas.add('computer-use-2025-01-24');
            anthropicTools.push({
              name: 'str_replace_editor',
              type: 'text_editor_20250124',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.text_editor_20241022': {
            betas.add('computer-use-2024-10-22');
            anthropicTools.push({
              name: 'str_replace_editor',
              type: 'text_editor_20241022',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.text_editor_20250429': {
            betas.add('computer-use-2025-01-24');
            anthropicTools.push({
              name: 'str_replace_based_edit_tool',
              type: 'text_editor_20250429',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.text_editor_20250728': {
            const args = await validateTypes({
              value: tool.args,
              schema: textEditor_20250728ArgsSchema,
            });
            anthropicTools.push({
              name: 'str_replace_based_edit_tool',
              type: 'text_editor_20250728',
              max_characters: args.maxCharacters,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.bash_20250124': {
            betas.add('computer-use-2025-01-24');
            anthropicTools.push({
              name: 'bash',
              type: 'bash_20250124',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.bash_20241022': {
            betas.add('computer-use-2024-10-22');
            anthropicTools.push({
              name: 'bash',
              type: 'bash_20241022',
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.memory_20250818': {
            betas.add('context-management-2025-06-27');
            anthropicTools.push({
              name: 'memory',
              type: 'memory_20250818',
            });
            break;
          }
          case 'anthropic.web_fetch_20250910': {
            betas.add('web-fetch-2025-09-10');
            const args = await validateTypes({
              value: tool.args,
              schema: webFetch_20250910ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_fetch_20250910',
              name: 'web_fetch',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              citations: args.citations,
              max_content_tokens: args.maxContentTokens,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.web_search_20250305': {
            const args = await validateTypes({
              value: tool.args,
              schema: webSearch_20250305ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_search_20250305',
              name: 'web_search',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              user_location: args.userLocation,
              cache_control: undefined,
            });
            break;
          }

          default: {
            toolWarnings.push({ type: 'unsupported-tool', tool });
            break;
          }
        }
        break;
      }

      default: {
        toolWarnings.push({ type: 'unsupported-tool', tool });
        break;
      }
    }
  }

  if (toolChoice == null) {
    return {
      tools: anthropicTools,
      toolChoice: disableParallelToolUse
        ? { type: 'auto', disable_parallel_tool_use: disableParallelToolUse }
        : undefined,
      toolWarnings,
      betas,
    };
  }

  const type = toolChoice.type;

  switch (type) {
    case 'auto':
      return {
        tools: anthropicTools,
        toolChoice: {
          type: 'auto',
          disable_parallel_tool_use: disableParallelToolUse,
        },
        toolWarnings,
        betas,
      };
    case 'required':
      if (rejectsForcedToolUse) {
        toolWarnings.push({
          type: 'unsupported-setting',
          setting: 'toolChoice',
          details:
            `toolChoice 'required' is not supported by this model because it rejects forced tool use. ` +
            `Using 'auto' instead. Instruct the model to use a tool in the prompt and verify that a tool call was made.`,
        });
        return {
          tools: anthropicTools,
          toolChoice: {
            type: 'auto',
            disable_parallel_tool_use: disableParallelToolUse,
          },
          toolWarnings,
          betas,
        };
      }
      return {
        tools: anthropicTools,
        toolChoice: {
          type: 'any',
          disable_parallel_tool_use: disableParallelToolUse,
        },
        toolWarnings,
        betas,
      };
    case 'none':
      // Anthropic does not support 'none' tool choice, so we remove the tools:
      return { tools: undefined, toolChoice: undefined, toolWarnings, betas };
    case 'tool':
      if (rejectsForcedToolUse) {
        toolWarnings.push({
          type: 'unsupported-setting',
          setting: 'toolChoice',
          details:
            `toolChoice 'tool' is not supported by this model because it rejects forced tool use. ` +
            `Only the '${toolChoice.toolName}' tool is sent with 'auto' tool choice. ` +
            `Instruct the model to use the tool in the prompt and verify that a tool call was made.`,
        });
        return {
          tools: anthropicTools.filter(
            tool => 'name' in tool && tool.name === toolChoice.toolName,
          ),
          toolChoice: {
            type: 'auto',
            disable_parallel_tool_use: disableParallelToolUse,
          },
          toolWarnings,
          betas,
        };
      }
      return {
        tools: anthropicTools,
        toolChoice: {
          type: 'tool',
          name: toolChoice.toolName,
          disable_parallel_tool_use: disableParallelToolUse,
        },
        toolWarnings,
        betas,
      };
    default: {
      const _exhaustiveCheck: never = type;
      throw new UnsupportedFunctionalityError({
        functionality: `tool choice type: ${_exhaustiveCheck}`,
      });
    }
  }
}
