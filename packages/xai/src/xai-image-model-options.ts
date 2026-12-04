import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

const expiresAfterSchema = () => z.number().int().min(3_600).max(2_592_000);

export const xaiImageModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      aspect_ratio: z.string().optional(),
      output_format: z.string().optional(),
      sync_mode: z.boolean().optional(),
      resolution: z.enum(['1k', '1.5k', '2k']).optional(),
      quality: z.enum(['low', 'medium', 'high', 'auto']).optional(),
      user: z.string().optional(),
      responseFormat: z.enum(['url', 'b64_json']).optional(),
      storageOptions: z
        .object({
          filename: z.string().min(1),
          expiresAfter: expiresAfterSchema().optional(),
          publicUrl: z
            .union([
              z.boolean(),
              z.object({ expiresAfter: expiresAfterSchema().optional() }),
            ])
            .optional(),
        })
        .optional(),
    }),
  ),
);

export type XaiImageModelOptions = InferSchema<typeof xaiImageModelOptions>;
