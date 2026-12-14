import type { JSONValue } from '@ai-sdk/provider';
import type { OpenAIModelIds } from '../openai-model-catalog';
import type { OpenAIResponsesPromptCacheBreakpoint } from './openai-responses-api';
import type { ResponsesToolCallProviderMetadata } from './openai-responses-provider-metadata';
import type { OpenAIResponsesTextFormat } from './openai-responses-text-format';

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

export type OpenAILanguageModelResponsesOptions = {
  /**
   * The ID of the OpenAI Conversation to continue.
   * You must create a conversation first via the OpenAI API.
   * Cannot be used in conjunction with `previousResponseId`.
   * Defaults to `undefined`.
   * @see https://platform.openai.com/docs/api-reference/conversations/create
   */
  conversation?: string | null;

  /**
   * The set of extra fields to include in the response (advanced, usually not needed).
   * Example values: 'reasoning.encrypted_content', 'file_search_call.results', 'web_search_call.results', 'message.output_text.logprobs'.
   */
  include?:
    | (
        | 'reasoning.encrypted_content'
        | 'file_search_call.results'
        | 'web_search_call.results'
        | 'message.output_text.logprobs'
      )[]
    | null;

  /**
   * Whether to automatically include web search action sources in the
   * response. Disable this for OpenAI-compatible providers that do not
   * support the `web_search_call.action.sources` include value.
   *
   * Defaults to `true`.
   */
  includeWebSearchSources?: boolean;

  /**
   * Instructions for the model.
   * They can be used to change the system or developer message when continuing a conversation using the `previousResponseId` option.
   * Defaults to `undefined`.
   */
  instructions?: string | null;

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
  logprobs?: boolean | number;

  /**
   * The maximum number of total calls to built-in tools that can be processed in a response.
   * This maximum number applies across all built-in tool calls, not per individual tool.
   * Any further attempts to call a tool by the model will be ignored.
   */
  maxToolCalls?: number | null;

  /**
   * Additional metadata to store with the generation.
   */
  metadata?: any;

  /**
   * Whether to use parallel tool calls. Defaults to `true`.
   */
  parallelToolCalls?: boolean | null;

  /**
   * The ID of the previous response. You can use it to continue a conversation.
   * Defaults to `undefined`.
   */
  previousResponseId?: string | null;

  /**
   * Sets a cache key to tie this prompt to cached prefixes for better caching performance.
   */
  promptCacheKey?: string | null;

  /**
   * Prompt cache behavior for GPT-5.6 and later models.
   * `mode` controls whether OpenAI also places an implicit breakpoint.
   * `ttl` sets the minimum cache lifetime: `'30m'` (default) or `'12h'`.
   * `prewarm` writes the prompt to the cache without generating output.
   */
  promptCacheOptions?: {
    mode?: 'implicit' | 'explicit';
    ttl?: '30m' | '12h';
    prewarm?: boolean;
    comparisonResponseId?: string;
  };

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
  promptCacheRetention?: 'in_memory' | '24h' | null;

  /**
   * Reasoning effort for reasoning models. Defaults to `medium`. If you use
   * `providerOptions` to set the `reasoningEffort` option, this model setting will be ignored.
   * GPT-5.6 supports 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'.
   * Supported values vary by model.
   */
  reasoningEffort?: string | null;

  /**
   * Updates the reasoning effort for GPT-6 and later models starting with this response
   * without changing the request-level reasoning effort. This preserves the
   * request prefix for prompt caching.
   *
   * Only supported by GPT-6 and later models in standard, single-agent mode. Cannot be
   * combined with automatic compaction or automatic truncation.
   * Supported efforts vary by model; 'none' is supported by GPT-6 Sol and Luna.
   */
  reasoningEffortUpdate?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

  /**
   * Controls how much model work GPT-5.6 performs before returning a final answer.
   * `standard` is the default. `pro` increases quality, latency, and token usage.
   */
  reasoningMode?: 'standard' | 'pro';

  /**
   * Controls which available reasoning items GPT-5.6 can use.
   * `auto` uses the model default, `current_turn` excludes reasoning from earlier
   * turns, and `all_turns` makes compatible earlier reasoning available.
   */
  reasoningContext?: 'auto' | 'current_turn' | 'all_turns';

  /**
   * Controls reasoning summary output from the model.
   * Set to "auto" to automatically receive the richest level available,
   * or "detailed" for comprehensive summaries.
   */
  reasoningSummary?: string | null;

  /**
   * The identifier for safety monitoring and tracking.
   */
  safetyIdentifier?: string | null;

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
  serviceTier?:
    | 'auto'
    | 'flex'
    | 'priority'
    | 'fast'
    | 'ultrafast'
    | 'default'
    | null;

  /**
   * Whether to store the generation. Defaults to `true`.
   */
  store?: boolean | null;

  /**
   * Whether to pass through non-image file types as generic input files.
   *
   * By default, inline file inputs are restricted to images and PDFs.
   * Enable this when the target OpenAI Responses model supports additional
   * file media types, such as text/csv.
   */
  passThroughUnsupportedFiles?: boolean;

  /**
   * Whether to use strict JSON schema validation.
   * Defaults to `true`.
   */
  strictJsonSchema?: boolean | null;

  /**
   * Controls the verbosity of the model's responses. Lower values ('low') will result
   * in more concise responses, while higher values ('high') will result in more verbose responses.
   * Valid values: 'low', 'medium', 'high'.
   */
  textVerbosity?: 'low' | 'medium' | 'high' | null;

  /**
   * Override the request-level text format without changing Output parsing.
   * Keep this initial format stable when replaying textFormatUpdate messages.
   */
  textFormat?: OpenAIResponsesTextFormat;

  /**
   * Controls output truncation. 'auto' (default) performs truncation automatically;
   * 'disabled' turns truncation off.
   */
  truncation?: 'auto' | 'disabled' | null;

  /**
   * A unique identifier representing your end-user, which can help OpenAI to
   * monitor and detect abuse.
   * Defaults to `undefined`.
   * @see https://platform.openai.com/docs/guides/safety-best-practices/end-user-ids
   */
  user?: string | null;

  /**
   * Override the system message mode for this model.
   * - 'system': Use the 'system' role for system messages (default for most models)
   * - 'developer': Use the 'developer' role for system messages (used by reasoning models)
   * - 'remove': Remove system messages entirely
   *
   * If not specified, the mode is automatically determined based on the model.
   */
  systemMessageMode?: 'system' | 'developer' | 'remove';

  /**
   * Force treating this model as a reasoning model.
   *
   * This is useful for "stealth" reasoning models (e.g. via a custom baseURL)
   * where the model ID is not recognized by the SDK's allowlist.
   *
   * When enabled, the SDK applies reasoning-model parameter compatibility rules
   * and defaults `systemMessageMode` to `developer` unless overridden.
   */
  forceReasoning?: boolean;

  /**
   * Enable server-side context management (compaction).
   */
  contextManagement?:
    | {
        type: 'compaction';
        compactThreshold: number;
      }[]
    | null;

  /**
   * Request explicit server-side compaction by appending a
   * `compaction_trigger` item to the Responses input.
   */
  compactionTrigger?: boolean;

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
  allowedTools?: {
    toolNames: string[];
    mode?: 'auto' | 'required';
  };
};

export type OpenAIResponsesSystemMessageOptions = {
  promptCacheBreakpoint?: OpenAIResponsesPromptCacheBreakpoint;
  /**
   * Emit a configuration update at this position in Responses history.
   * Requires empty system message content and the same supported
   * configuration as the request-level reasoningEffortUpdate option.
   * Unsupported historical updates throw instead of being omitted.
   *
   * @see https://developers.openai.com/api/docs/guides/reasoning#change-reasoning-mid-conversation
   */
  reasoningEffortUpdate?: OpenAILanguageModelResponsesOptions['reasoningEffortUpdate'];
  /**
   * Replace the response format at this position in history. Requires empty
   * system message content and the same compatibility as reasoning updates.
   */
  textFormatUpdate?: OpenAIResponsesTextFormat;
  /** Tool definitions to load at this position in history. Requires empty system message content. */
  additionalTools?: OpenAIResponsesAdditionalTool[];
};

export type OpenAIResponsesContentPartOptions = {
  imageDetail?: 'auto' | 'low' | 'high' | 'original';
  promptCacheBreakpoint?: OpenAIResponsesPromptCacheBreakpoint;
};

export type OpenAIResponsesToolCallOptions =
  Partial<ResponsesToolCallProviderMetadata> & {
    approvalRequestId?: string;
    parallelToolCall?: JSONValue;
  };

export type OpenAIResponsesFilePartOptions = {
  /**
   * Video read execution mode for `video/*` file references in the Responses API.
   * Must match the `execution` mode configured on `openai.tools.videoRead`.
   * Defaults to the `video_read` tool's `execution` mode, or `'server'`.
   */
  execution?: 'server' | 'client';
  /**
   * Audio format metadata for `audio/*` inputs in the Responses API.
   * Optional for container formats (`audio/wav`, `audio/mpeg`, `audio/mp4`,
   * `audio/webm`, `audio/ogg`); required for raw mono signed 16-bit
   * little-endian PCM (`audio/pcm`) with an integer `sampleRate` from
   * 8,000 to 48,000 Hz.
   */
  audioFormat?:
    | {
        type:
          | 'audio/wav'
          | 'audio/mpeg'
          | 'audio/mp4'
          | 'audio/webm'
          | 'audio/ogg';
      }
    | { type: 'audio/pcm'; sampleRate: number };
  /**
   * Marks the exact end of a reusable prompt prefix on supported file parts.
   * When `ttl` is omitted, the breakpoint inherits the request's
   * `promptCacheOptions.ttl`.
   */
  promptCacheBreakpoint?: OpenAIResponsesPromptCacheBreakpoint;
};

export type OpenAIResponsesAudioFormat = NonNullable<
  OpenAIResponsesFilePartOptions['audioFormat']
>;

export type OpenAIResponsesToolResultOptions = {
  promptCacheBreakpoint?: OpenAIResponsesPromptCacheBreakpoint;
  /** Tool definitions to load immediately after this ordinary tool result. */
  additionalTools?: OpenAIResponsesAdditionalTool[];
};

export type OpenAIResponsesToolResultPartOptions =
  OpenAIResponsesToolResultOptions & {
    itemId?: string;
    caller?: ResponsesToolCallProviderMetadata['caller'];
    parallelToolCall?: JSONValue;
  };

type OpenAIResponsesFunctionToolDefinition = {
  type: 'function';
  name: string;
  description?: string;
  parameters: Record<string, JSONValue>;
  strict?: boolean;
  defer_loading?: boolean;
};

/**
 * A single OpenAI-format tool definition that can be loaded at a position in
 * the conversation. Conversation history is replayable, so these definitions
 * are treated as references to tools registered for the current request: the
 * provider sends its own definition for the registered tool instead of the
 * text supplied in the history.
 */
export type OpenAIResponsesAdditionalTool =
  | OpenAIResponsesFunctionToolDefinition
  | {
      type: 'custom';
      name: string;
      description?: string;
      format?:
        | { type: 'text' }
        | { type: 'grammar'; syntax: 'regex' | 'lark'; definition: string };
    }
  | {
      type: 'namespace';
      name: string;
      description: string;
      tools: OpenAIResponsesFunctionToolDefinition[];
    };
