import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.cohere.com/reference/create-audio-transcription
export const cohereTranscriptionResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      text: z.string(),

      // The following properties are returned when `response_format` is
      // `verbose_json`:
      duration: z.number().nullish(),
      language: z.string().nullish(),
      words: z
        .array(
          z.object({
            word: z.string(),
            start: z.number(),
            end: z.number(),
          }),
        )
        .nullish(),
    }),
  ),
);
