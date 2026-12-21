import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { GoogleModelIds } from './google-model-catalog';

export type GoogleDecisionModelId = GoogleModelIds['decision'] | (string & {});

const resolutionSchema = z.enum(['low', 'medium', 'high', 'ultra_high']);

export const googleDecisionModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Default visual resolution for image, PDF, and video state. A file's
       * own `resolution` takes precedence. Audio is not affected.
       */
      mediaResolution: resolutionSchema.optional(),
    }),
  ),
);

/** Call-level options for Gemini decision models. */
export type GoogleDecisionModelOptions = {
  mediaResolution?: z.infer<typeof resolutionSchema>;
};

export const googleDecisionFileOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Visual resolution for this image, PDF, or video. `ultra_high` is
       * supported for images only.
       */
      resolution: resolutionSchema.optional(),
    }),
  ),
);

/** Per-file options for Gemini decision model state. */
export type GoogleDecisionFileOptions = {
  resolution?: z.infer<typeof resolutionSchema>;
};
