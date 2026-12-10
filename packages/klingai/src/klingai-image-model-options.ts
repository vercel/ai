import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const klingaiImageModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Output image resolution tier.
       * Defaults to `'2k'`.
       */
      resolution: z.enum(['2k', '4k', '8k']).nullish(),

      /**
       * Aspect ratio of the generated images. Overrides the top-level
       * `aspectRatio` option and additionally supports `'auto'`.
       */
      aspectRatio: z
        .enum([
          '16:9',
          '9:16',
          '1:1',
          '4:3',
          '3:4',
          '3:2',
          '2:3',
          '21:9',
          'auto',
        ])
        .nullish(),

      /**
       * Output generation mode.
       * - `'single'`: Independent images controlled by `n` (1-9). Default.
       * - `'series'`: Coordinated image series controlled by `seriesAmount`.
       */
      resultType: z.enum(['single', 'series']).nullish(),

      /**
       * Number of images to generate in `'series'` mode: an integer from 2 to
       * 10, or `'auto'` to let the model choose. Only applies when `resultType`
       * is `'series'`.
       */
      seriesAmount: z
        .union([z.number().int().min(2).max(10), z.literal('auto')])
        .nullish(),

      /**
       * Multi-image reference elements to include alongside reference images.
       * Reference images and elements combined must not exceed 10.
       */
      elements: z
        .array(
          z.object({
            elementId: z.string(),
            id: z.string(),
          }),
        )
        .nullish(),

      /**
       * Custom reference IDs corresponding by index to the top-level `files`
       * array, used to reference images via `@id` in the prompt. Defaults to
       * `'image_1'`, `'image_2'`, etc.
       */
      fileIds: z.array(z.string()).nullish(),

      /**
       * Whether to generate watermarked results simultaneously.
       */
      watermarkEnabled: z.boolean().nullish(),

      /**
       * User-defined external task ID.
       */
      externalTaskId: z.string().nullish(),

      /**
       * Callback URL for asynchronous task status notifications.
       */
      callbackUrl: z.string().nullish(),

      /**
       * Polling interval in milliseconds for checking task status.
       * Default: 2000 (2 seconds).
       */
      pollIntervalMs: z.number().positive().nullish(),

      /**
       * Maximum time in milliseconds to wait for image generation.
       * Default: 300000 (5 minutes).
       */
      pollTimeoutMs: z.number().positive().nullish(),
    }),
  ),
);

export type KlingAIImageModelOptions = InferSchema<
  typeof klingaiImageModelOptionsSchema
>;
