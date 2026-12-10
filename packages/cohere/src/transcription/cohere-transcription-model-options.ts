import {
  lazySchema,
  zodSchema,
  type FlexibleSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { CohereModelIds } from '../cohere-model-catalog';

// https://docs.cohere.com/docs/transcribe
export type CohereTranscriptionModelId =
  | CohereModelIds['transcription']
  | (string & {});

export type CohereTranscriptionModelOptions = {
  /**
   * The language of the audio as an ISO-639-1 code, e.g. `en`, or `auto` to
   * let the model detect it.
   *
   * Cohere requires a language for every request. Transcribe 2 models default
   * to `auto`. Earlier models do not detect the language, so this option is
   * required for them.
   */
  language?: string;

  /**
   * The sampling temperature, between 0 and 1.
   */
  temperature?: number;

  /**
   * `verbatim` keeps the transcript as spoken. `clean` removes disfluencies
   * such as filler words and repetitions. Only Transcribe 2 models support
   * `clean`.
   *
   * @default 'verbatim'
   */
  transcriptMode?: 'verbatim' | 'clean';
};

export const cohereTranscriptionModelOptionsSchema: FlexibleSchema<CohereTranscriptionModelOptions> =
  lazySchema(() =>
    zodSchema(
      z.object({
        language: z.string().optional(),
        temperature: z.number().min(0).max(1).optional(),
        transcriptMode: z.enum(['verbatim', 'clean']).optional(),
      }),
    ),
  );
