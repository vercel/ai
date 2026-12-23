import {
  UnsupportedFunctionalityError,
  type LanguageModelV4CallOptions,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import type { AnthropicTool, AnthropicToolChoice } from './anthropic-api';
import { CacheControlValidator } from './get-cache-control';
import { sanitizeJsonSchema } from './sanitize-json-schema';
import { wait_20261101ArgsSchema } from './tool/wait_20261101';
import { advisor_20260301ArgsSchema } from './tool/advisor_20260301';
import { computerToolset_20260801ArgsSchema } from './tool/computer-toolset_20260801';
import { textEditor_20250728ArgsSchema } from './tool/text-editor_20250728';
import { webSearch_20260318ArgsSchema } from './tool/web-search_20260318';
import { webSearch_20260209ArgsSchema } from './tool/web-search_20260209';
import { webSearch_20250305ArgsSchema } from './tool/web-search_20250305';
import { webFetch_20260318ArgsSchema } from './tool/web-fetch-20260318';
import { webFetch_20260209ArgsSchema } from './tool/web-fetch-20260209';
import { webFetch_20250910ArgsSchema } from './tool/web-fetch-20250910';
import { validateTypes } from '@ai-sdk/provider-utils';

export interface AnthropicToolOptions {
  /** Run this custom tool in the background when the wait tool is available. */
  async?: boolean;
  deferLoading?: boolean;
  allowedCallers?: Array<
    'direct' | 'code_execution_20250825' | 'code_execution_20260120'
  >;
  eagerInputStreaming?: boolean;
}

export async function prepareTools({
  tools,
  toolChoice,
  hasInlineTools = false,
  disableParallelToolUse,
  cacheControlValidator,
  supportsStructuredOutput,
  supportsStrictTools,
  strictSchemaEnforcement,
  defaultEagerInputStreaming = false,
  rejectsForcedToolUse = false,
}: {
  tools: LanguageModelV4CallOptions['tools'];
  toolChoice: LanguageModelV4CallOptions['toolChoice'] | undefined;

  /**
   * Whether tools are added by value in the prompt (mid-conversation tool
   * changes). The model has tools even when `tools` is empty, so the tool
   * choice and parallel tool use settings still need to be sent.
   */
  hasInlineTools?: boolean;
  disableParallelToolUse?: boolean;
  cacheControlValidator?: CacheControlValidator;

  /**
   * Whether the model supports native structured output response format.
   */
  supportsStructuredOutput: boolean;

  /**
   * Whether the model supports strict mode on tool definitions.
   */
  supportsStrictTools: boolean;
  /** Apply the same schema restrictions to strict tools as to native output. */
  strictSchemaEnforcement?: boolean;

  /**
   * Default for `eager_input_streaming` on function tools that do not set
   * it explicitly. Driven by the model-level `toolStreaming` option.
   */
  defaultEagerInputStreaming?: boolean;

  /**
   * Whether the model or thinking configuration rejects forced tool use
   * (`tool_choice` `any` or a named tool). When true, `required` and `tool`
   * tool choices fall back to `auto` with a warning.
   */
  rejectsForcedToolUse?: boolean;
}): Promise<{
  tools: Array<AnthropicTool> | undefined;
  toolChoice: AnthropicToolChoice | undefined;
  toolWarnings: SharedV4Warning[];
  betas: Set<string>;
}> {
  // when the tools array is empty, change it to undefined to prevent errors:
  tools = tools?.length ? tools : undefined;

  const toolWarnings: SharedV4Warning[] = [];
  const betas = new Set<string>();
  const validator = cacheControlValidator || new CacheControlValidator();

  if (tools == null && !hasInlineTools) {
    return { tools: undefined, toolChoice: undefined, toolWarnings, betas };
  }

  const anthropicTools: AnthropicTool[] = [];

  for (const tool of tools ?? []) {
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
        // eager_input_streaming is only supported on custom (function) tools.
        // Fall back to the model-level default when the tool doesn't set it.
        const eagerInputStreaming =
          anthropicOptions?.eagerInputStreaming ?? defaultEagerInputStreaming;
        const deferLoading = anthropicOptions?.deferLoading;
        const allowedCallers = anthropicOptions?.allowedCallers;

        if (!supportsStrictTools && tool.strict === true) {
          toolWarnings.push({
            type: 'unsupported',
            feature: 'strict',
            details: `Tool '${tool.name}' has strict: ${tool.strict}, but strict mode is not supported by this provider. The strict property will be ignored.`,
          });
        }

        anthropicTools.push({
          name: tool.name,
          description: tool.description,
          input_schema:
            strictSchemaEnforcement && supportsStrictTools && tool.strict
              ? sanitizeJsonSchema(tool.inputSchema)
              : tool.inputSchema,
          // the API rejects cache control on deferred tools:
          cache_control: deferLoading ? undefined : cacheControl,
          ...(eagerInputStreaming ? { eager_input_streaming: true } : {}),
          ...(supportsStrictTools === true && tool.strict != null
            ? { strict: tool.strict }
            : {}),
          ...(deferLoading != null ? { defer_loading: deferLoading } : {}),
          ...(allowedCallers != null
            ? { allowed_callers: allowedCallers }
            : {}),
          ...(tool.inputExamples != null
            ? {
                input_examples: tool.inputExamples.map(
                  example => example.input,
                ),
              }
            : {}),
        });

        // Native final output does not require this beta. Only send it for
        // providers that also support strict tools.
        if (supportsStructuredOutput === true && supportsStrictTools === true) {
          betas.add('structured-outputs-2025-11-13');
        }

        if (tool.inputExamples != null || allowedCallers != null) {
          betas.add('advanced-tool-use-2025-11-20');
        }

        break;
      }

      case 'provider': {
        // Note: Provider-defined tools don't currently support providerOptions in the SDK,
        // so cache_control cannot be set on them. The Anthropic API supports caching all tools,
        // but the SDK would need to be updated to expose providerOptions on provider-defined tools.
        switch (tool.id) {
          case 'anthropic.wait_20261101': {
            const args = await validateTypes({
              value: tool.args,
              schema: wait_20261101ArgsSchema,
            });
            anthropicTools.push({
              type: 'wait_20261101',
              name: 'wait',
              max_wait_seconds: args.maxWaitSeconds,
            });
            break;
          }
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
          case 'anthropic.computer_20251124': {
            betas.add('computer-use-2025-11-24');
            anthropicTools.push({
              name: 'computer',
              type: 'computer_20251124',
              display_width_px: tool.args.displayWidthPx as number,
              display_height_px: tool.args.displayHeightPx as number,
              display_number: tool.args.displayNumber as number,
              enable_zoom: tool.args.enableZoom as boolean,
              cache_control: undefined,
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
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              citations: args.citations,
              max_content_tokens: args.maxContentTokens,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.web_fetch_20260209': {
            betas.add('code-execution-web-tools-2026-02-09');
            const args = await validateTypes({
              value: tool.args,
              schema: webFetch_20260209ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_fetch_20260209',
              name: 'web_fetch',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              citations: args.citations,
              max_content_tokens: args.maxContentTokens,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.web_fetch_20260318': {
            const args = await validateTypes({
              value: tool.args,
              schema: webFetch_20260318ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_fetch_20260318',
              name: 'web_fetch',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              citations: args.citations,
              max_content_tokens: args.maxContentTokens,
              use_cache: args.useCache,
              response_inclusion: args.responseInclusion,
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
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              user_location: args.userLocation,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.web_search_20260209': {
            betas.add('code-execution-web-tools-2026-02-09');
            const args = await validateTypes({
              value: tool.args,
              schema: webSearch_20260209ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_search_20260209',
              name: 'web_search',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              user_location: args.userLocation,
              cache_control: undefined,
            });
            break;
          }
          case 'anthropic.web_search_20260318': {
            const args = await validateTypes({
              value: tool.args,
              schema: webSearch_20260318ArgsSchema,
            });
            anthropicTools.push({
              type: 'web_search_20260318',
              name: 'web_search',
              max_uses: args.maxUses,
              allowed_domains: args.allowedDomains,
              blocked_domains: args.blockedDomains,
              ...(args.allowedCallers !== undefined && {
                allowed_callers: args.allowedCallers,
              }),
              user_location: args.userLocation,
              response_inclusion: args.responseInclusion,
              cache_control: undefined,
            });
            break;
          }

          case 'anthropic.tool_search_regex_20251119': {
            anthropicTools.push({
              type: 'tool_search_tool_regex_20251119',
              name: 'tool_search_tool_regex',
            });
            break;
          }

          case 'anthropic.tool_search_bm25_20251119': {
            anthropicTools.push({
              type: 'tool_search_tool_bm25_20251119',
              name: 'tool_search_tool_bm25',
            });
            break;
          }

          case 'anthropic.advisor_20260301': {
            betas.add('advisor-tool-2026-03-01');
            const args = await validateTypes({
              value: tool.args,
              schema: advisor_20260301ArgsSchema,
            });
            anthropicTools.push({
              type: 'advisor_20260301',
              name: 'advisor',
              model: args.model,
              ...(args.maxUses !== undefined && { max_uses: args.maxUses }),
              ...(args.maxTokens !== undefined && {
                max_tokens: args.maxTokens,
              }),
              ...(args.caching !== undefined && { caching: args.caching }),
            });
            break;
          }

          default: {
            toolWarnings.push({
              type: 'unsupported',
              feature: `provider-defined tool ${tool.id}`,
            });
            break;
          }
        }
        break;
      }

      default: {
        toolWarnings.push({
          type: 'unsupported',
          feature: `tool ${tool}`,
        });
        break;
      }
    }
  }

  // when the user passed no tools (they exist only in tool changes inside the
  // messages), omit `tools` instead of sending an empty array
  const declaredTools = tools == null ? undefined : anthropicTools;

  if (toolChoice == null) {
    return {
      tools: declaredTools,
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
        tools: declaredTools,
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
          type: 'unsupported',
          feature: 'toolChoice',
          details:
            `toolChoice 'required' is not supported with this model or thinking configuration. ` +
            `Using 'auto' instead. Instruct the model to use a tool in the prompt and verify that a tool call was made.`,
        });
        return {
          tools: declaredTools,
          toolChoice: {
            type: 'auto',
            disable_parallel_tool_use: disableParallelToolUse,
          },
          toolWarnings,
          betas,
        };
      }
      return {
        tools: declaredTools,
        toolChoice: {
          type: 'any',
          disable_parallel_tool_use: disableParallelToolUse,
        },
        toolWarnings,
        betas,
      };
    case 'none':
      return {
        tools: declaredTools,
        toolChoice: { type: 'none' },
        toolWarnings,
        betas,
      };
    case 'tool':
      if (rejectsForcedToolUse) {
        // The wait tool is part of the async protocol, even when the model
        // cannot be forced to call the selected function.
        const selected = declaredTools?.filter(
          tool =>
            ('name' in tool && tool.name === toolChoice.toolName) ||
            ('type' in tool && tool.type === 'wait_20261101'),
        );
        toolWarnings.push({
          type: 'unsupported',
          feature: 'toolChoice',
          details:
            `toolChoice 'tool' is not supported with this model or thinking configuration. ` +
            (selected && selected.length > 1
              ? `The '${toolChoice.toolName}' and wait tools are sent with 'auto' tool choice. `
              : `Only the '${toolChoice.toolName}' tool is sent with 'auto' tool choice. `) +
            `Instruct the model to use the tool in the prompt and verify that a tool call was made.`,
        });
        return {
          tools: selected,
          toolChoice: {
            type: 'auto',
            disable_parallel_tool_use: disableParallelToolUse,
          },
          toolWarnings,
          betas,
        };
      }
      return {
        tools: declaredTools,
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
