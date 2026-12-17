import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.mistral.ai/getting-started/models/models_overview/
export type MistralChatModelId =
  | 'ministral-3b-latest'
  | 'ministral-8b-latest'
  | 'ministral-14b-latest'
  | 'mistral-5-flash'
  | 'mistral-5-nano'
  | 'mistral-5-0-flash'
  | 'mistral-5-0-nano'
  | 'mistral-large-latest'
  | 'mistral-medium-latest'
  | 'mistral-medium-3'
  | 'mistral-large-2512'
  | 'mistral-medium-2508'
  | 'mistral-medium-2505'
  | 'mistral-small-2506'
  | 'pixtral-large-latest'
  // reasoning config support models
  | 'mistral-medium-3.5'
  | 'mistral-small-latest'
  | 'mistral-small-2603'
  // reasoning models
  | 'magistral-medium-latest'
  | 'magistral-small-latest'
  | 'magistral-medium-2509'
  | 'magistral-small-2509'
  // low, high, and max reasoning effort models
  | 'zai-glm-5'
  | 'zai-glm-5-3'
  | 'zai-glm-5-3-flash'
  | 'zai-glm-latest'
  | (string & {});

export const mistralLanguageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Whether to inject a safety prompt before all conversations.
       *
       * Defaults to `false`.
       */
      safePrompt: z.boolean().optional(),

      documentImageLimit: z.number().optional(),
      documentPageLimit: z.number().optional(),

      /**
       * Whether to use structured outputs.
       *
       * @default true
       */
      structuredOutputs: z.boolean().optional(),

      /**
       * Whether to use strict JSON schema validation.
       *
       * @default false
       */
      strictJsonSchema: z.boolean().optional(),

      /**
       * Whether to enable parallel function calling during tool use.
       * When set to false, the model will use at most one tool per response.
       *
       * @default true
       */
      parallelToolCalls: z.boolean().optional(),

      /**
       * Controls the reasoning effort for models that support adjustable reasoning.
       *
       * - `'high'`: Enable reasoning
       * - `'none'`: Disable reasoning
       * - `'low'`, `'max'`: Lowest and highest reasoning effort for models that
       *   support them, e.g. `zai-glm-5-3`, which accepts `'low'`, `'high'`, and
       *   `'max'` but not `'none'`
       */
      reasoningEffort: z.enum(['high', 'none', 'low', 'max']).optional(),
    }),
  ),
);

export type MistralLanguageModelOptions = InferSchema<
  typeof mistralLanguageModelOptions
>;
