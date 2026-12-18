import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from '../zod';

export const openResponsesLanguageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Provider-native reasoning effort. The value is passed through to the
       * endpoint and takes precedence over the top-level `reasoning` setting.
       */
      reasoningEffort: z.string().nullish(),

      /**
       * Controls reasoning summary output from the model.
       * Valid values: 'concise', 'detailed', 'auto'.
       */
      reasoningSummary: z.enum(['concise', 'detailed', 'auto']).nullish(),

      /**
       * Additional instructions to guide the model for this request.
       */
      instructions: z.string().nullish(),

      /**
       * How system messages from the prompt are sent to the endpoint.
       * - `'system'`: sent as `role: 'system'` message items in `input`.
       * - `'developer'`: sent as `role: 'developer'` message items in `input`.
       * - `'remove'`: omitted with a warning.
       * When omitted, system messages are joined into the top-level `instructions` field.
       */
      systemMessageMode: z.enum(['system', 'developer', 'remove']).optional(),

      /**
       * Whether to store the response so it can be retrieved later.
       */
      store: z.boolean().optional(),

      /**
       * Extra values to include in the response, such as encrypted reasoning
       * content or output token logprobs.
       */
      include: z
        .array(
          z.enum([
            'reasoning.encrypted_content',
            'message.output_text.logprobs',
          ]),
        )
        .optional(),

      /**
       * The ID of the response to use as the prior turn for this request.
       */
      previousResponseId: z.string().optional(),

      /**
       * Developer-defined key-value pairs to associate with the response.
       */
      metadata: z.record(z.string(), z.string()).optional(),

      /**
       * Whether the model may call multiple tools in parallel.
       */
      parallelToolCalls: z.boolean().optional(),

      /**
       * Maximum number of tool calls the model may make while generating the response.
       */
      maxToolCalls: z.number().int().min(1).optional(),

      /**
       * A stable identifier used for safety monitoring and abuse detection.
       */
      safetyIdentifier: z.string().optional(),

      /**
       * A key to use when reading from or writing to the prompt cache.
       */
      promptCacheKey: z.string().optional(),

      /**
       * Controls how the service truncates input when it exceeds the context window.
       */
      truncation: z.enum(['auto', 'disabled']).optional(),

      /**
       * The service tier to use for this request.
       */
      serviceTier: z.enum(['auto', 'default', 'flex', 'priority']).optional(),

      /**
       * Whether to run the request in the background and return immediately.
       */
      background: z.boolean().optional(),

      /**
       * Number of most likely tokens to return at each position (0 to 20).
       */
      topLogprobs: z.number().int().min(0).max(20).optional(),

      /**
       * Controls the verbosity of generated text output.
       */
      textVerbosity: z.enum(['low', 'medium', 'high']).optional(),

      /**
       * Whether to use strict JSON schema validation for structured outputs
       * and function tools without an explicit `strict` flag.
       * Defaults to `true` for structured outputs.
       */
      strictJsonSchema: z.boolean().optional(),

      /**
       * Options that control streamed response behavior.
       */
      streamOptions: z
        .object({
          /**
           * Whether to obfuscate sensitive information in streamed output.
           */
          includeObfuscation: z.boolean().optional(),
        })
        .optional(),
    }),
  ),
);

export type OpenResponsesLanguageModelOptions = InferSchema<
  typeof openResponsesLanguageModelOptions
>;
