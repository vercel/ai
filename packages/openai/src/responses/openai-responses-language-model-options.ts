import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { OpenAIModelIds } from '../openai-model-catalog';
import { openaiResponsesTextFormatSchema } from './openai-responses-text-format';

/**
 * `top_logprobs` request body argument can be set to an integer between
 * 0 and 20 specifying the number of most likely tokens to return at each
 * token position, each with an associated log probability.
 *
 * @see https://platform.openai.com/docs/api-reference/responses/create#responses_create-top_logprobs
 */
export const TOP_LOGPROBS_MAX = 20;

export type OpenAIResponsesModelId =
  | OpenAIModelIds['responses']
  | (string & {});

// TODO AI SDK 6: use optional here instead of nullish
export const openaiLanguageModelResponsesOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Selects OpenAI access programs for the request, sent as `access_programs`.
       * Keys are program categories and values are program names, passed through
       * unchanged so new programs work without an SDK update. For example,
       * `{ cyber: 'daybreak_blue' }` selects Daybreak Blue (Trusted Access for Cyber).
       * OpenAI validates the names and rejects unknown ones.
       * The programs the API applied are returned in `providerMetadata.openai.accessPrograms`.
       *
       * @see https://developers.openai.com/api/docs/guides/daybreak
       */
      accessPrograms: z.record(z.string(), z.string()).optional(),

      /**
       * The ID of the OpenAI Conversation to continue.
       * You must create a conversation first via the OpenAI API.
       * Cannot be used in conjunction with `previousResponseId`.
       * Defaults to `undefined`.
       * @see https://platform.openai.com/docs/api-reference/conversations/create
       */
      conversation: z.string().nullish(),

      /**
       * The set of extra fields to include in the response (advanced, usually not needed).
       * Example values: 'reasoning.encrypted_content', 'file_search_call.results', 'web_search_call.results', 'message.output_text.logprobs'.
       */
      include: z
        .array(
          z.enum([
            'reasoning.encrypted_content', // handled internally by default, only needed for unknown reasoning models
            'file_search_call.results',
            'web_search_call.results',
            'message.output_text.logprobs',
          ]),
        )
        .nullish(),

      /**
       * Whether to automatically include web search action sources in the
       * response. Disable this for OpenAI-compatible providers that do not
       * support the `web_search_call.action.sources` include value.
       *
       * Defaults to `true`.
       */
      includeWebSearchSources: z.boolean().optional(),

      /**
       * Instructions for the model.
       * They can be used to change the system or developer message when continuing a conversation using the `previousResponseId` option.
       * Defaults to `undefined`.
       */
      instructions: z.string().nullish(),

      /**
       * Return the log probabilities of the tokens. Including logprobs will increase
       * the response size and can slow down response times. However, it can
       * be useful to better understand how the model is behaving.
       *
       * Setting to true will return the log probabilities of the tokens that
       * were generated.
       *
       * Setting to a number will return the log probabilities of the top n
       * tokens that were generated.
       *
       * @see https://platform.openai.com/docs/api-reference/responses/create
       * @see https://cookbook.openai.com/examples/using_logprobs
       */
      logprobs: z
        .union([z.boolean(), z.number().min(1).max(TOP_LOGPROBS_MAX)])
        .optional(),

      /**
       * The maximum number of total calls to built-in tools that can be processed in a response.
       * This maximum number applies across all built-in tool calls, not per individual tool.
       * Any further attempts to call a tool by the model will be ignored.
       */
      maxToolCalls: z.number().nullish(),

      /**
       * Additional metadata to store with the generation.
       */
      metadata: z.any().nullish(),

      /**
       * Whether to use parallel tool calls. Defaults to `true`.
       */
      parallelToolCalls: z.boolean().nullish(),

      /**
       * The ID of the previous response. You can use it to continue a conversation.
       * Defaults to `undefined`.
       */
      previousResponseId: z.string().nullish(),

      /**
       * Sets a cache key to tie this prompt to cached prefixes for better caching performance.
       */
      promptCacheKey: z.string().nullish(),

      /**
       * Prompt cache behavior for GPT-5.6 and later models.
       * `mode` controls whether OpenAI also places an implicit breakpoint.
       * `ttl` sets the minimum cache lifetime: `'30m'` (default) or `'12h'`.
       * `prewarm` writes the prompt to the cache without generating output.
       */
      promptCacheOptions: z
        .object({
          mode: z.enum(['implicit', 'explicit']).optional(),
          ttl: z.enum(['30m', '12h']).optional(),
          prewarm: z.boolean().optional(),
          comparisonResponseId: z.string().optional(),
        })
        .optional(),

      /**
       * The retention policy for the prompt cache.
       * - 'in_memory': Default. Standard prompt caching behavior.
       * - '24h': Extended prompt caching that keeps cached prefixes active for up to 24 hours.
       *          GPT-5.5 and GPT-5.6 models accept only this value.
       *
       * @deprecated Prefer `promptCacheOptions.ttl` for GPT-5.6 and later models.
       *
       * @default 'in_memory'
       */
      promptCacheRetention: z.enum(['in_memory', '24h']).nullish(),

      /**
       * Reasoning effort for reasoning models. Defaults to `medium`. If you use
       * `providerOptions` to set the `reasoningEffort` option, this model setting will be ignored.
       * GPT-5.6 supports 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'.
       * Supported values vary by model.
       */
      reasoningEffort: z.string().nullish(),

      /**
       * Updates the reasoning effort for GPT-6 and later models starting with this response
       * without changing the request-level reasoning effort. This preserves the
       * request prefix for prompt caching.
       *
       * Only supported by GPT-6 and later models in standard, single-agent mode. Cannot be
       * combined with automatic compaction or automatic truncation.
       * Supported efforts vary by model; 'none' is supported by GPT-6 Sol and Luna.
       */
      reasoningEffortUpdate: z
        .enum(['none', 'low', 'medium', 'high', 'xhigh', 'max'])
        .optional(),

      /**
       * Controls how much model work GPT-5.6 performs before returning a final answer.
       * `standard` is the default. `pro` increases quality, latency, and token usage.
       */
      reasoningMode: z.enum(['standard', 'pro']).optional(),

      /**
       * Controls which available reasoning items GPT-5.6 can use.
       * `auto` uses the model default, `current_turn` excludes reasoning from earlier
       * turns, and `all_turns` makes compatible earlier reasoning available.
       */
      reasoningContext: z
        .enum(['auto', 'current_turn', 'all_turns'])
        .optional(),

      /**
       * Controls reasoning summary output from the model.
       * Set to "auto" to automatically receive the richest level available,
       * or "detailed" for comprehensive summaries.
       */
      reasoningSummary: z.string().nullish(),

      /**
       * The identifier for safety monitoring and tracking.
       */
      safetyIdentifier: z.string().nullish(),

      /**
       * Service tier for the request.
       * Set to 'flex' for 50% cheaper processing at the cost of increased latency (available for o3, o4-mini, and gpt-5 models).
       * Set to 'priority' for faster processing with Enterprise access (available for gpt-4, gpt-5, gpt-5-mini, o3, o4-mini; gpt-5-nano is not supported).
       * Set to 'fast' for the same tier as 'priority' (OpenAI's newer name for it).
       * Set to 'ultrafast' for access-controlled Ultrafast processing on gpt-6-astra, gpt-6.1-sol, gpt-6.2-astra, and gpt-6.2-sol.
       * GPT-6.3 Astra supports fast processing and does not support ultrafast.
       *
       * Defaults to 'auto'.
       */
      serviceTier: z
        .enum(['auto', 'flex', 'priority', 'fast', 'ultrafast', 'default'])
        .nullish(),

      /**
       * Whether to store the generation. Defaults to `true`.
       */
      store: z.boolean().nullish(),

      /**
       * Whether to pass through non-image file types as generic input files.
       *
       * By default, inline file inputs are restricted to images and PDFs.
       * Enable this when the target OpenAI Responses model supports additional
       * file media types, such as text/csv.
       */
      passThroughUnsupportedFiles: z.boolean().optional(),

      /**
       * Whether to use strict JSON schema validation.
       * Defaults to `true`.
       */
      strictJsonSchema: z.boolean().nullish(),

      /**
       * Controls the verbosity of the model's responses. Lower values ('low') will result
       * in more concise responses, while higher values ('high') will result in more verbose responses.
       * Valid values: 'low', 'medium', 'high'.
       */
      textVerbosity: z.enum(['low', 'medium', 'high']).nullish(),

      /**
       * Override the request-level text format without changing Output parsing.
       * Keep this initial format stable when replaying textFormatUpdate messages.
       */
      textFormat: openaiResponsesTextFormatSchema().optional(),

      /**
       * Controls output truncation. 'auto' (default) performs truncation automatically;
       * 'disabled' turns truncation off.
       */
      truncation: z.enum(['auto', 'disabled']).nullish(),

      /**
       * A unique identifier representing your end-user, which can help OpenAI to
       * monitor and detect abuse.
       * Defaults to `undefined`.
       * @see https://platform.openai.com/docs/guides/safety-best-practices/end-user-ids
       */
      user: z.string().nullish(),

      /**
       * Override the system message mode for this model.
       * - 'system': Use the 'system' role for system messages (default for most models)
       * - 'developer': Use the 'developer' role for system messages (used by reasoning models)
       * - 'remove': Remove system messages entirely
       *
       * If not specified, the mode is automatically determined based on the model.
       */
      systemMessageMode: z.enum(['system', 'developer', 'remove']).optional(),

      /**
       * Force treating this model as a reasoning model.
       *
       * This is useful for "stealth" reasoning models (e.g. via a custom baseURL)
       * where the model ID is not recognized by the SDK's allowlist.
       *
       * When enabled, the SDK applies reasoning-model parameter compatibility rules
       * and defaults `systemMessageMode` to `developer` unless overridden.
       */
      forceReasoning: z.boolean().optional(),

      /**
       * Enable server-side context management (compaction).
       */
      contextManagement: z
        .array(
          z.object({
            type: z.literal('compaction'),
            compactThreshold: z.number(),
          }),
        )
        .nullish(),

      /**
       * Request explicit server-side compaction by appending a
       * `compaction_trigger` item to the Responses input.
       */
      compactionTrigger: z.boolean().optional(),

      /**
       * Restrict the callable tools to a subset while keeping the full tools
       * list intact, so prompt caching is preserved across requests with
       * different allowlists.
       *
       * When set, this overrides the request-level `toolChoice` and emits
       * `tool_choice: { type: "allowed_tools", mode, tools }` on the wire.
       *
       * @see https://developers.openai.com/api/reference/resources/responses/methods/create#(resource)%20responses%20%3E%20(model)%20tool_choice_allowed%20%3E%20(schema)
       */
      allowedTools: z
        .object({
          toolNames: z.array(z.string()).min(1),
          mode: z.enum(['auto', 'required']).optional(),
        })
        .optional(),
    }),
  ),
);

export type OpenAILanguageModelResponsesOptions = InferSchema<
  typeof openaiLanguageModelResponsesOptionsSchema
>;

export const openaiResponsesSystemMessageOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Emit a configuration update at this position in Responses history.
       * Requires empty system message content and the same supported
       * configuration as the request-level reasoningEffortUpdate option.
       * Unsupported historical updates throw instead of being omitted.
       *
       * @see https://developers.openai.com/api/docs/guides/reasoning#change-reasoning-mid-conversation
       */
      reasoningEffortUpdate: z
        .enum(['none', 'low', 'medium', 'high', 'xhigh', 'max'])
        .optional(),
      /**
       * Replace the response format at this position in history. Requires empty
       * system message content and the same compatibility as reasoning updates.
       */
      textFormatUpdate: openaiResponsesTextFormatSchema().optional(),
      /** Tool definitions to load at this position in history. Requires empty system message content. */
      additionalTools: z
        .array(openaiResponsesAdditionalToolSchema())
        .optional(),
    }),
  ),
);

export type OpenAIResponsesSystemMessageOptions = InferSchema<
  typeof openaiResponsesSystemMessageOptionsSchema
>;

export const openaiResponsesFilePartOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Video read execution mode for `video/*` file references in the Responses API.
       * Must match the `execution` mode configured on `openai.tools.videoRead`.
       * Defaults to the `video_read` tool's `execution` mode, or `'server'`.
       */
      execution: z.enum(['server', 'client']).optional(),

      /**
       * Audio format metadata for `audio/*` inputs in the Responses API.
       * Optional for container formats (`audio/wav`, `audio/mpeg`, `audio/mp4`,
       * `audio/webm`, `audio/ogg`); required for raw mono signed 16-bit
       * little-endian PCM (`audio/pcm`) with an integer `sampleRate` from
       * 8,000 to 48,000 Hz.
       */
      audioFormat: z
        .discriminatedUnion('type', [
          z.object({
            type: z.enum([
              'audio/wav',
              'audio/mpeg',
              'audio/mp4',
              'audio/webm',
              'audio/ogg',
            ]),
          }),
          z.object({
            type: z.literal('audio/pcm'),
            sampleRate: z.number().int().min(8000).max(48000),
          }),
        ])
        .optional(),

      /**
       * Marks the exact end of a reusable prompt prefix on supported file parts.
       * When `ttl` is omitted, the breakpoint inherits the request's
       * `promptCacheOptions.ttl`.
       */
      promptCacheBreakpoint: z
        .object({
          mode: z.literal('explicit'),
          ttl: z.enum(['30m', '12h']).optional(),
        })
        .optional(),
    }),
  ),
);

export type OpenAIResponsesFilePartOptions = InferSchema<
  typeof openaiResponsesFilePartOptionsSchema
>;

export type OpenAIResponsesAudioFormat = NonNullable<
  OpenAIResponsesFilePartOptions['audioFormat']
>;

export const openaiResponsesToolResultOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /** Tool definitions to load immediately after this ordinary tool result. */
      additionalTools: z
        .array(openaiResponsesAdditionalToolSchema())
        .optional(),
    }),
  ),
);

export type OpenAIResponsesToolResultOptions = InferSchema<
  typeof openaiResponsesToolResultOptionsSchema
>;

/**
 * A single OpenAI-format tool definition that can be loaded at a position in
 * the conversation. Conversation history is replayable, so these definitions
 * are treated as references to tools registered for the current request: the
 * provider sends its own definition for the registered tool instead of the
 * text supplied in the history.
 */
export type OpenAIResponsesAdditionalTool = NonNullable<
  OpenAIResponsesToolResultOptions['additionalTools']
>[number];

function openaiResponsesFunctionToolDefinitionSchema() {
  return z.strictObject({
    type: z.literal('function'),
    name: z.string().min(1),
    description: z.string().optional(),
    parameters: z.record(z.string(), z.json()),
    strict: z.boolean().optional(),
    defer_loading: z.boolean().optional(),
  });
}

function openaiResponsesAdditionalToolSchema() {
  return z.discriminatedUnion('type', [
    openaiResponsesFunctionToolDefinitionSchema(),
    z.strictObject({
      type: z.literal('custom'),
      name: z.string().min(1),
      description: z.string().optional(),
      format: z
        .discriminatedUnion('type', [
          z.strictObject({ type: z.literal('text') }),
          z.strictObject({
            type: z.literal('grammar'),
            syntax: z.enum(['regex', 'lark']),
            definition: z.string(),
          }),
        ])
        .optional(),
    }),
    z.strictObject({
      type: z.literal('namespace'),
      name: z.string().min(1),
      description: z.string(),
      tools: z.array(openaiResponsesFunctionToolDefinitionSchema()).min(1),
    }),
  ]);
}
