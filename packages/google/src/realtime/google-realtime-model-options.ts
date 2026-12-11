import { InvalidArgumentError } from '@ai-sdk/provider';
import { z } from 'zod/v4';

export type GoogleRealtimeModelId = string;

export type GoogleRealtimeModelOptions = {
  /**
   * Gemini Live Translation configuration.
   *
   * Required for `gemini-3.5-live-translate-preview` when translating speech
   * to a target language.
   */
  translationConfig?: {
    /**
     * BCP-47 language code of the language to translate into.
     * Defaults to `en` in the Gemini API.
     */
    targetLanguageCode?: string;

    /**
     * Whether input audio already in the target language should be echoed
     * instead of producing silence.
     */
    echoTargetLanguage?: boolean;
  };

  /**
   * Gemini Live thinking configuration.
   *
   * Supported by Live models with background reasoning (e.g.
   * `gemini-3.8-live-extended-thinking`), which can process multi-step
   * reasoning and function calls while streaming audio responses. Not
   * supported by latency-optimized models (e.g. `gemini-3.8-live`).
   */
  thinkingConfig?: {
    /**
     * Thinking effort level. Background-reasoning Live models require exactly
     * one of `thinkingLevel` or `thinkingBudget`; when neither is set, the
     * provider sends `thinkingLevel: 'low'` on those models.
     */
    thinkingLevel?: 'low' | 'medium' | 'high';

    /**
     * Token budget for background thinking. Mutually exclusive with
     * `thinkingLevel`; setting it suppresses the default level.
     */
    thinkingBudget?: number;

    /**
     * Whether thought summaries should be included in the response.
     */
    includeThoughts?: boolean;
  };

  /**
   * Default `behavior` stamped onto every function declaration in the
   * session setup.
   *
   * Gemini 3.8 Live models default to `NON_BLOCKING` (asynchronous) function
   * calling. Set to `BLOCKING` for synchronous calls on models that support it
   * (e.g. `gemini-3.8-live`); background-reasoning models accept only
   * `NON_BLOCKING`.
   */
  defaultToolBehavior?: 'BLOCKING' | 'NON_BLOCKING';
};

let cachedProviderOptionsSchema:
  | ReturnType<typeof createGoogleRealtimeProviderOptionsSchema>
  | undefined;

function createGoogleRealtimeProviderOptionsSchema() {
  const googleOptionsSchema: z.ZodType<GoogleRealtimeModelOptions> = z.object({
    translationConfig: z
      .object({
        targetLanguageCode: z.string().optional(),
        echoTargetLanguage: z.boolean().optional(),
      })
      .optional(),
    thinkingConfig: z
      .object({
        thinkingLevel: z.enum(['low', 'medium', 'high']).optional(),
        thinkingBudget: z.number().optional(),
        includeThoughts: z.boolean().optional(),
      })
      .optional(),
    defaultToolBehavior: z.enum(['BLOCKING', 'NON_BLOCKING']).optional(),
  });

  return z.looseObject({
    google: googleOptionsSchema.optional(),
    generationConfig: z
      .looseObject({
        thinkingConfig: z
          .looseObject({
            thinkingLevel: z.unknown().optional(),
            thinkingBudget: z.unknown().optional(),
          })
          .optional(),
      })
      .optional(),
  });
}

function getGoogleRealtimeProviderOptionsSchema() {
  return (cachedProviderOptionsSchema ??=
    createGoogleRealtimeProviderOptionsSchema());
}

export type ParsedGoogleRealtimeProviderOptions = z.infer<
  ReturnType<typeof createGoogleRealtimeProviderOptionsSchema>
>;

export function parseGoogleRealtimeProviderOptions(
  value: unknown,
): ParsedGoogleRealtimeProviderOptions {
  if (value == null) {
    return {};
  }

  const parsed = getGoogleRealtimeProviderOptionsSchema().safeParse(value);
  if (!parsed.success) {
    throw new InvalidArgumentError({
      argument: 'providerOptions',
      message: `Invalid Google realtime provider options: ${parsed.error.message}`,
      cause: parsed.error,
    });
  }

  return parsed.data;
}
