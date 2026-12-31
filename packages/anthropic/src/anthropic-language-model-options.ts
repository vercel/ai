import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { AnthropicModelIds } from './anthropic-model-catalog';

export const anthropicToolResultProviderOptions = lazySchema(() =>
  zodSchema(
    z.object({
      status: z.enum(['running', 'completed', 'failed']).optional(),
    }),
  ),
);

export type AnthropicToolResultProviderOptions = InferSchema<
  typeof anthropicToolResultProviderOptions
>;

// https://docs.claude.com/en/docs/about-claude/models/overview
export type AnthropicModelId = AnthropicModelIds['language'] | (string & {});

/**
 * Anthropic file part provider options for document-specific features.
 * These options apply to individual file parts (documents).
 */
export const anthropicFilePartProviderOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Upload this file into the code execution container instead of sending it as
       * a normal document or image content block.
       */
      containerUpload: z.boolean().optional(),

      /**
       * Citation configuration for this document.
       * When enabled, this document will generate citations in the response.
       */
      citations: z
        .object({
          /**
           * Enable citations for this document
           */
          enabled: z.boolean(),
        })
        .optional(),

      /**
       * Custom title for the document.
       * If not provided, the filename will be used.
       */
      title: z.string().optional(),

      /**
       * Context about the document that will be passed to the model
       * but not used towards cited content.
       * Useful for storing document metadata as text or stringified JSON.
       */
      context: z.string().optional(),
    }),
  ),
);

export type AnthropicFilePartProviderOptions = InferSchema<
  typeof anthropicFilePartProviderOptions
>;

/**
 * Anthropic provider options for system messages.
 */
export const anthropicSystemMessageProviderOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Controls when an ephemeral mid-conversation system message is cleared.
       *
       * Only supported on system messages that appear mid-conversation.
       * The required `mid-conversation-system-clear-at-2026-08-21` beta is
       * added automatically.
       */
      clearAt: z.literal('next_user_message').optional(),

      /**
       * Sets the model effort from the next user turn until a later message
       * changes it. An effort-only system message with empty content can appear
       * first. The required `mid-conversation-output-config-2026-07-01` beta is
       * added automatically.
       */
      effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),

      /**
       * Mid-conversation tool changes. Adds or removes tools from the
       * conversation's tool set between turns without invalidating the prompt
       * cache.
       *
       * Only supported on system messages that appear mid-conversation (not the
       * initial system prompt). A system message carrying tool changes must come
       * right before an assistant message or at the end of the messages.
       *
       * A `tool_addition` either references a tool by `toolName` or defines it
       * by value with `tool`:
       * - By reference: the tool must be declared in the `tools` option
       *   (typically with `deferLoading: true` so it is not loaded until the
       *   addition surfaces it). The required
       *   `mid-conversation-tool-changes-2026-07-01` beta is added
       *   automatically.
       * - By value: `tool` is a function or provider tool, in the same shape as
       *   an entry of the `tools` option. The tool does not need to be declared
       *   in `tools`, and defining a tool under an existing name replaces it
       *   from that point on. The required `inline-tools-2026-09-15` beta is
       *   added automatically.
       *
       * A `tool_removal` always references the tool by `toolName`.
       */
      toolChanges: z
        .array(
          z.union([
            z.object({
              type: z.literal('tool_addition'),
              toolName: z.string(),
            }),
            z.object({
              type: z.literal('tool_addition'),
              tool: z.union([
                z.looseObject({
                  type: z.literal('function'),
                  name: z.string(),
                  inputSchema: z.record(z.string(), z.unknown()),
                }),
                z.looseObject({
                  type: z.literal('provider'),
                  id: z.string(),
                  name: z.string(),
                  args: z.record(z.string(), z.unknown()),
                }),
              ]),
            }),
            z.object({
              type: z.literal('tool_removal'),
              toolName: z.string(),
            }),
          ]),
        )
        .optional(),
    }),
  ),
);

export type AnthropicSystemMessageProviderOptions = InferSchema<
  typeof anthropicSystemMessageProviderOptions
>;

export const anthropicLanguageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Create or continue a short-lived server-side message thread.
       * On continuation, messages must contain only new messages. Keep the full
       * conversation locally so it can be replayed when the thread expires.
       */
      thread: z
        .discriminatedUnion('type', [
          z.object({ type: z.literal('create') }),
          z.object({
            type: z.literal('continue'),
            previousMessageId: z.string().min(1),
          }),
        ])
        .optional(),

      /**
       * Whether to send reasoning to the model.
       *
       * This allows you to deactivate reasoning inputs for models that do not support them.
       */
      sendReasoning: z.boolean().optional(),

      /**
       * Determines how structured outputs are generated.
       *
       * - `outputFormat`: Use the `output_config.format` parameter to specify the structured output format.
       * - `jsonTool`: Use a special 'json' tool to specify the structured output format.
       * - `auto`: Use 'outputFormat' when supported, otherwise use 'jsonTool' (default).
       */
      structuredOutputMode: z
        .enum(['outputFormat', 'jsonTool', 'auto'])
        .optional(),

      /** Emit typed streaming heartbeat parts. Disabled by default. */
      includePings: z.boolean().optional(),

      /**
       * Keep a system message that follows user or assistant messages in the
       * `messages` array, even when no system message comes before it. By
       * default the first system message becomes the top-level `system`
       * prompt wherever it appears, which models without mid-conversation
       * system message support require. Enable this only for models that
       * support mid-conversation system messages.
       */
      midConversationSystemMessages: z.boolean().optional(),

      /**
       * Configuration for enabling Claude's extended thinking.
       *
       * When enabled, responses include thinking content blocks showing Claude's thinking process before the final answer.
       * Requires a minimum budget of 1,024 tokens and counts towards the `max_tokens` limit.
       *
       * Models that always use adaptive thinking (e.g. `claude-opus-5-5`,
       * `claude-fable-5-1`) reject `enabled` and `disabled`. For those models the
       * provider drops the unsupported setting, emits a warning, and sends an
       * adaptive thinking request. Use `effort` to control how much they think.
       *
       * `claude-sonnet-5-5` supports `between_tools`, its lowest thinking setting,
       * and the provider uses it in place of `disabled` for that model.
       */
      thinking: z
        .union([
          z.discriminatedUnion('type', [
            z.object({
              /** for Sonnet 4.6, Opus 4.6, and newer models */
              type: z.literal('adaptive'),
              /**
               * Controls whether thinking content is included in the response.
               * - `"omitted"`: Thinking blocks are present but text is empty (default for Opus 4.7+).
               * - `"summarized"`: Opus and Sonnet 5.6 return each summary at the end of its block.
               * - `"titles"`: Stream short titles and estimated token counts on Opus and Sonnet 5.6.
               * - `"updates"`: Thinking updates are returned between tool calls.
               */
              display: z
                .enum(['omitted', 'summarized', 'updates', 'titles'])
                .optional(),
              /**
               * Controls how thinking blocks are bound to an existing thinking
               * prefix. Defaults to `drop_block` on Opus and Sonnet 5.6.
               * The provider adds the required beta automatically.
               */
              blockBinding: z
                .object({
                  prefixMismatchBehavior: z.enum(['error', 'drop_block']),
                })
                .optional(),
            }),
            z.object({
              /** for models before Opus 4.6, except Sonnet 4.6 still supports it */
              type: z.literal('enabled'),
              budgetTokens: z.number().optional(),
            }),
            z.object({
              type: z.literal('disabled'),
            }),
            z.object({
              /**
               * for `claude-sonnet-5-5`: no upfront thinking, but progress notes
               * between tool calls are returned as summarized thinking blocks.
               * Only supported at `low`, `medium`, and `high` effort.
               */
              type: z.literal('between_tools'),
            }),
          ]),
          z.object({
            type: z.never().optional(),
            blockBinding: z.object({
              prefixMismatchBehavior: z.enum(['error', 'drop_block']),
            }),
          }),
        ])
        .optional(),

      /**
       * Whether to disable parallel function calling during tool use. Default is false.
       * When set to true, Claude will use at most one tool per response.
       */
      disableParallelToolUse: z.boolean().optional(),

      /**
       * Cache control settings for this message.
       * See https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
       */
      cacheControl: z
        .object({
          type: z.literal('ephemeral'),
          ttl: z.union([z.literal('5m'), z.literal('1h')]).optional(),
        })
        .optional(),

      /**
       * Metadata to include with the request.
       *
       * See https://platform.claude.com/docs/en/api/messages/create for details.
       */
      metadata: z
        .object({
          /**
           * An external identifier for the user associated with the request.
           *
           * Should be a UUID, hash value, or other opaque identifier.
           * Must not contain PII (name, email, phone number, etc.).
           */
          userId: z.string().optional(),
        })
        .optional(),

      /**
       * MCP servers to be utilized in this request.
       */
      mcpServers: z
        .array(
          z.object({
            type: z.literal('url'),
            name: z.string(),
            url: z.string(),
            authorizationToken: z.string().nullish(),
            toolConfiguration: z
              .object({
                enabled: z.boolean().nullish(),
                allowedTools: z.array(z.string()).nullish(),
              })
              .nullish(),
          }),
        )
        .optional(),

      /**
       * Agent Skills configuration. Skills enable Claude to perform specialized tasks
       * like document processing (PPTX, DOCX, PDF, XLSX) and data analysis.
       * Requires code execution tool to be enabled.
       */
      container: z
        .object({
          id: z.string().optional(),
          skills: z
            .array(
              z.discriminatedUnion('type', [
                z.object({
                  type: z.literal('anthropic'),
                  skillId: z.string(),
                  version: z.string().optional(),
                }),
                z.object({
                  type: z.literal('custom'),
                  providerReference: z.record(z.string(), z.string()),
                  version: z.string().optional(),
                }),
              ]),
            )
            .optional(),
        })
        .optional(),

      /**
       * Whether to enable fine-grained (eager) streaming of tool call inputs
       * and structured outputs for every function tool in the request. When
       * true (the default), each function tool receives a default of
       * `eager_input_streaming: true` unless it explicitly sets
       * `providerOptions.anthropic.eagerInputStreaming`.
       *
       * @default true
       */
      toolStreaming: z.boolean().optional(),

      /**
       * Controls how much effort the model spends on thinking, text responses,
       * and tool calls. On models that always use adaptive thinking
       * (e.g. `claude-opus-5-5`), effort is the main lever for latency and cost.
       *
       * The API default is `high` for most models and `medium` for
       * `claude-opus-5-5` and `claude-sonnet-5-6`.
       */
      effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),

      /**
       * Task budget for agentic turns. Informs the model of the total token budget
       * available for the current task, allowing it to prioritize work and wind down
       * gracefully as the budget is consumed.
       *
       * Advisory only — does not enforce a hard token limit.
       */
      taskBudget: z
        .object({
          type: z.literal('tokens'),
          total: z.number().int().min(20000),
          remaining: z.number().int().min(0).optional(),
        })
        .optional(),

      /**
       * Enable fast mode for faster inference.
       * Supported with claude-opus-4-6, claude-opus-4-8, claude-opus-5, claude-opus-5-5,
       * claude-opus-5-6, and claude-fable-5-2.
       */
      speed: z.enum(['fast', 'standard']).optional(),

      /**
       * Request admission tier. Anthropic accepts `auto` and `standard_only`;
       * MiniMax accepts `standard` and `priority`. Values for another known
       * provider are omitted with an unsupported-setting warning.
       */
      serviceTier: z
        .enum(['auto', 'standard_only', 'standard', 'priority'])
        .optional(),

      /**
       * Controls where model inference runs for this request.
       *
       * - `"global"`: Inference may run in any available geography (default).
       * - `"us"`: Inference runs only in US-based infrastructure.
       *
       * See https://platform.claude.com/docs/en/build-with-claude/data-residency
       */
      inferenceGeo: z.enum(['us', 'global']).optional(),

      /**
       * Server-side fallback configuration.
       *
       * When the primary model's safety classifiers block a turn, the API
       * automatically retries it server-side on a fallback model. A
       * `content-filter` finish reason means the fallback(s) refused as well.
       *
       * - `'default'` (recommended): the API routes the retry to Anthropic's
       *   recommended fallback model based on the refusal category. Requires the
       *   `server-side-fallback-2026-07-01` beta, which is added automatically.
       * - Array form: an explicit fallback chain. Each entry is merged into the
       *   request as a direct request to that entry's model, so it must be
       *   formatted accordingly: `model` is required, and an entry may
       *   additionally override `max_tokens`, `thinking`, `output_config`, and
       *   `speed` for that attempt only (`speed` additionally requires the speed
       *   beta). The value is passed through to the API as-is, and the
       *   `server-side-fallback-2026-06-01` beta is added automatically.
       */
      fallbacks: z
        .union([
          z.literal('default'),
          z.array(
            z.object({
              model: z.string(),
              max_tokens: z.number().int().optional(),
              thinking: z.record(z.string(), z.unknown()).optional(),
              output_config: z.record(z.string(), z.unknown()).optional(),
              speed: z.enum(['fast', 'standard']).optional(),
            }),
          ),
        ])
        .optional(),

      /**
       * A set of beta features to enable.
       * Allow a provider to receive the full `betas` set if it needs it.
       */
      anthropicBeta: z.array(z.string()).optional(),

      /**
       * Server-side safeguards to run as part of the request.
       *
       * `dangerous_tool_use` asks the API to classify every `tool_use` block in
       * the response for dangerous actions (the check Claude Code's auto mode
       * relies on). The per-call verdicts are returned in
       * `providerMetadata.anthropic.safeguardResults`, keyed by tool call id.
       * `classifierContext` is passed through to the API as `classifier_context`.
       * The `dangerous-tool-use-2026-09-03` beta is added automatically.
       */
      safeguards: z
        .array(
          z.object({
            type: z.literal('dangerous_tool_use'),
            classifierContext: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .optional(),

      /**
       * Requests an on-demand summary of the supplied conversation.
       *
       * The required `compact-2026-09-04` beta is added automatically.
       * Cannot be combined with `contextManagement`.
       */
      compaction: z
        .object({
          type: z.literal('summarize'),
          instructions: z.string().optional(),
        })
        .optional(),

      contextManagement: z
        .object({
          edits: z.array(
            z.discriminatedUnion('type', [
              z.object({
                type: z.literal('clear_tool_uses_20250919'),
                trigger: z
                  .discriminatedUnion('type', [
                    z.object({
                      type: z.literal('input_tokens'),
                      value: z.number(),
                    }),
                    z.object({
                      type: z.literal('tool_uses'),
                      value: z.number(),
                    }),
                  ])
                  .optional(),
                keep: z
                  .object({
                    type: z.literal('tool_uses'),
                    value: z.number(),
                  })
                  .optional(),
                clearAtLeast: z
                  .object({
                    type: z.literal('input_tokens'),
                    value: z.number(),
                  })
                  .optional(),
                clearToolInputs: z.boolean().optional(),
                excludeTools: z.array(z.string()).optional(),
              }),
              z.object({
                type: z.literal('clear_thinking_20251015'),
                keep: z
                  .union([
                    z.literal('all'),
                    z.object({
                      type: z.literal('thinking_turns'),
                      value: z.number(),
                    }),
                  ])
                  .optional(),
              }),
              z.object({
                type: z.literal('compact_20260112'),
                trigger: z
                  .object({
                    type: z.literal('input_tokens'),
                    value: z.number(),
                  })
                  .optional(),
                pauseAfterCompaction: z.boolean().optional(),
                instructions: z.string().optional(),
              }),
            ]),
          ),
        })
        .optional(),
    }),
  ),
);

export type AnthropicLanguageModelOptions = InferSchema<
  typeof anthropicLanguageModelOptions
>;
