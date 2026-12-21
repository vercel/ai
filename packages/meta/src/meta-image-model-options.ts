import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { MetaModelIds } from './meta-model-catalog';

export type MetaImageModelId = MetaModelIds['image'] | (string & {});

export const metaImageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * File type of the generated images. Defaults to `webp`.
       */
      outputFormat: z.enum(['png', 'jpeg', 'webp']).optional(),

      /**
       * How much the image generator refines its output. `low` returns after a
       * single pass, `high` (the default) refines over several passes.
       */
      reasoningStrength: z.enum(['low', 'high']).optional(),

      /**
       * Moderation level. Only supported by models that enable it.
       */
      moderation: z.enum(['auto', 'low']).optional(),

      /**
       * Sampling temperature for the planning step (prompt writing and
       * refinement), between 0 and 2. It does not change how the image itself
       * is sampled.
       */
      temperature: z.number().min(0).max(2).optional(),

      /**
       * A stable end-user identifier that helps detect and mitigate abuse.
       */
      user: z.string().optional(),

      /**
       * Controls the tools the image generator may use before it renders.
       * All tools are available by default; set a tool to `false` to turn it
       * off.
       */
      toolEnablement: z
        .object({
          /** Search the web for visual references. */
          enableImageSearch: z.boolean().optional(),
          /** Search the web for facts. */
          enableWebSearch: z.boolean().optional(),
          /** Run code to build layouts and charts. */
          enableShell: z.boolean().optional(),
        })
        .optional(),
    }),
  ),
);

export type MetaImageModelOptions = InferSchema<typeof metaImageModelOptions>;
