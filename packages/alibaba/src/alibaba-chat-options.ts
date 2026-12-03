import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://www.alibabacloud.com/help/en/model-studio/models
export type AlibabaChatModelId =
  // commercial edition - hybrid-thinking mode (disabled by default)
  | 'qwen4-max'
  | 'qwen3.7-max'
  | 'qwen3-max'
  | 'qwen3-max-preview'
  | 'qwen-plus'
  | 'qwen-plus-latest'
  | 'qwen-flash'
  | 'qwen-turbo'
  | 'qwen-turbo-latest'
  // open-source edition - hybrid-thinking mode (enabled by default)
  | 'qwen3-235b-a22b'
  | 'qwen3-32b'
  | 'qwen3-30b-a3b'
  | 'qwen3-14b'
  // thinking-only mode
  | 'qwen3-next-80b-a3b-thinking'
  | 'qwen3-235b-a22b-thinking-2507'
  | 'qwen3-30b-a3b-thinking-2507'
  | 'qwq-plus'
  | 'qwq-plus-latest'
  | 'qwq-32b'
  // code models
  | 'qwen-coder'
  | 'qwen3-coder-plus'
  | 'qwen3-coder-flash'
  | (string & {});

export const alibabaLanguageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Enable thinking/reasoning mode for supported models.
       * When enabled, the model generates reasoning content before the response.
       *
       * @default false
       */
      enableThinking: z.boolean().optional(),

      /**
       * Maximum number of reasoning tokens to generate.
       */
      thinkingBudget: z.number().positive().optional(),

      /**
       * Reasoning effort level, sent as `reasoning_effort` as given. Some
       * models reject values they do not support (for example, `glm-5.3`
       * accepts only `low`, `high`, and `max`), and some reject
       * `reasoning_effort` together with `thinkingBudget`. `none` disables
       * thinking on models that can turn it off.
       */
      reasoningEffort: z
        .enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
        .optional(),

      /**
       * Request-level prompt cache settings, sent as `prompt_cache_options`.
       *
       * `mode: 'implicit'` places an automatic cache breakpoint at the end of
       * the input; `mode: 'explicit'` caches only at `cacheControl`
       * breakpoints. `ttl` sets the cache lifetime for every breakpoint in the
       * request (`5m` by default).
       */
      promptCacheOptions: z
        .object({
          mode: z.enum(['implicit', 'explicit']).optional(),
          ttl: z.enum(['5m', '1h']).optional(),
        })
        .optional(),

      /**
       * Whether to preserve reasoning from previous assistant messages.
       *
       * When enabled, historical reasoning is sent separately as
       * `reasoning_content` and Alibaba receives `preserve_thinking: true`.
       * Defaults to `true` for models that support preserved thinking; set to
       * `false` to opt out.
       */
      preserveThinking: z.boolean().optional(),

      /**
       * Whether to enable parallel function calling during tool use.
       *
       * @default true
       */
      parallelToolCalls: z.boolean().optional(),
    }),
  ),
);

export type AlibabaLanguageModelOptions = InferSchema<
  typeof alibabaLanguageModelOptions
>;
