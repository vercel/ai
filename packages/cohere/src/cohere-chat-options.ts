import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.cohere.com/docs/models
export type CohereChatModelId =
  | 'command-a-plus-05-2026'
  | 'command-a-03-2025'
  | 'command-a-reasoning-08-2025'
  | 'command-a-vision-07-2025'
  | 'command-a-translate-08-2025'
  | 'command-r7b-12-2024'
  | 'command-r7b-arabic-02-2025'
  | 'command-r-plus-08-2024'
  | 'command-r-08-2024'
  | 'command-nightly'
  | 'north-mini-code-1.0'
  | 'north-small-translate-1.0'
  | 'c4ai-aya-expanse-32b'
  | 'c4ai-aya-vision-32b'
  | 'tiny-aya-global'
  | 'tiny-aya-earth'
  | 'tiny-aya-fire'
  | 'tiny-aya-water'
  | (string & {});

export const cohereLanguageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Configuration for reasoning features (optional)
       *
       * Can be set to an object with the two properties `type` and `tokenBudget`. `type` can be set to `'enabled'` or `'disabled'` (defaults to `'enabled'`).
       * `tokenBudget` is the maximum number of tokens the model can use for thinking, which must be set to a positive integer. The model will stop thinking if it reaches the thinking token budget and will proceed with the response
       *
       * @see https://docs.cohere.com/reference/chat#request.body.thinking
       */
      thinking: z
        .object({
          type: z.enum(['enabled', 'disabled']).optional(),
          tokenBudget: z.number().optional(),
        })
        .optional(),

      /**
       * The safety instruction that Cohere inserts into the prompt.
       *
       * `CONTEXTUAL` (the default) keeps core protections with fewer
       * constraints on the output. `STRICT` avoids all sensitive topics.
       * `OFF` omits the safety instruction and is not supported by every model.
       * Cohere uses `CONTEXTUAL` whenever tools or documents are sent.
       *
       * @see https://docs.cohere.com/docs/safety-modes
       */
      safetyMode: z.enum(['CONTEXTUAL', 'STRICT', 'OFF']).optional(),

      /**
       * Options for the citations that the model generates for documents.
       *
       * `mode` can be `ENABLED` or `DISABLED`. The `FAST`, `ACCURATE` and
       * `OFF` modes are available for the models that support them.
       *
       * @see https://docs.cohere.com/docs/rag-citations
       */
      citationOptions: z
        .object({
          mode: z
            .enum(['ENABLED', 'DISABLED', 'FAST', 'ACCURATE', 'OFF'])
            .optional(),
        })
        .optional(),

      /**
       * Force tool calls to follow the tool definitions strictly.
       * Can only be used when tools are sent.
       *
       * @see https://docs.cohere.com/docs/structured-outputs-json#structured-outputs-tools
       */
      strictTools: z.boolean().optional(),

      /**
       * Return the log probabilities of the generated tokens. They are
       * available in `providerMetadata.cohere.logprobs`.
       */
      logprobs: z.boolean().optional(),

      /**
       * The priority of the request, between 0 and 999. Lower numbers are
       * handled earlier when the system is under load.
       *
       * @default 0
       */
      priority: z.number().optional(),
    }),
  ),
);

export type CohereLanguageModelOptions = InferSchema<
  typeof cohereLanguageModelOptions
>;

export const cohereImagePartProviderOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Image fidelity level passed through as `image_url.detail` on the Cohere chat API.
       *
       * @see https://docs.cohere.com/docs/image-inputs
       */
      detail: z.enum(['auto', 'low', 'high']).optional(),
    }),
  ),
);

export type CohereImagePartProviderOptions = InferSchema<
  typeof cohereImagePartProviderOptions
>;
