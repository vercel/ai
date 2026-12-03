import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

const flux3ImageResolutions = ['768sq', '1k', '1.5k', '2k', '4k'] as const;
const flux31ImageOnlyResolutions = [
  '1MP',
  '2MP',
  '4MP',
  '8MP',
  '12MP',
  '16MP',
  'hd',
  'fhd',
  'qhd',
  'uhd',
  'match_first_image',
  'auto',
] as const;
const flux31ImageResolutions = [
  '1k',
  '2k',
  '4k',
  ...flux31ImageOnlyResolutions,
] as const;

const blackForestLabsImageProviderOptions = () =>
  z.object({
    resolution: z
      .enum([...flux3ImageResolutions, ...flux31ImageOnlyResolutions])
      .optional(),
    grounding: z.boolean().optional(),
    version: z.literal('latest').optional(),
    mode: z.enum(['fast', 'quality']).optional(),
    imagePrompt: z.string().optional(),
    imagePromptStrength: z.number().min(0).max(1).optional(),
    /** @deprecated use prompt.images instead */
    inputImage: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage2: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage3: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage4: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage5: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage6: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage7: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage8: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage9: z.string().optional(),
    /** @deprecated use prompt.images instead */
    inputImage10: z.string().optional(),
    steps: z.number().int().positive().optional(),
    guidance: z.number().min(0).optional(),
    width: z.number().int().min(256).max(1920).optional(),
    height: z.number().int().min(256).max(1920).optional(),
    outputFormat: z.enum(['jpeg', 'png']).optional(),
    promptUpsampling: z.boolean().optional(),
    raw: z.boolean().optional(),
    safetyTolerance: z.number().int().min(0).max(6).optional(),
    webhookSecret: z.string().optional(),
    webhookUrl: z.url().optional(),
    pollIntervalMillis: z.number().int().positive().optional(),
    pollTimeoutMillis: z.number().int().positive().optional(),
  });

export const blackForestLabsImageModelOptionsSchema = lazySchema(() =>
  zodSchema(blackForestLabsImageProviderOptions()),
);

export const blackForestLabsFlux3ImageModelOptionsSchema = lazySchema(() =>
  zodSchema(
    blackForestLabsImageProviderOptions().extend({
      resolution: z.enum(flux3ImageResolutions).optional(),
      safetyTolerance: z.number().int().min(0).max(7).optional(),
    }),
  ),
);

export const blackForestLabsFlux31ImageModelOptionsSchema = lazySchema(() =>
  zodSchema(
    blackForestLabsImageProviderOptions()
      .extend({
        resolution: z.enum(flux31ImageResolutions).optional(),
        width: z.number().int().min(64).max(6256).optional(),
        height: z.number().int().min(64).max(6256).optional(),
        safetyTolerance: z.number().int().min(0).max(7).optional(),
      })
      .refine(({ width, height }) => (width == null) === (height == null), {
        message: 'width and height must be provided together',
      })
      .refine(
        ({ width, height }) =>
          width == null ||
          height == null ||
          (width * height >= 250000 && width * height <= 16822272),
        {
          message: 'width × height must be between 250000 and 16822272 pixels',
        },
      ),
  ),
);

export const blackForestLabsLatestImageModelOptionsSchema = lazySchema(() =>
  zodSchema(
    blackForestLabsImageProviderOptions()
      .extend({
        resolution: z.enum(flux3ImageResolutions).optional(),
        width: z.number().int().min(64).max(6256).optional(),
        height: z.number().int().min(64).max(6256).optional(),
        steps: z.number().int().min(1).max(16).optional(),
        safetyTolerance: z.number().int().min(0).max(7).optional(),
      })
      .refine(({ width, height }) => (width == null) === (height == null), {
        message: 'width and height must be provided together',
      })
      .refine(
        ({ width, height }) =>
          width == null || height == null || width * height <= 16822272,
        { message: 'width × height must not exceed 16822272 pixels' },
      ),
  ),
);

export type BlackForestLabsImageModelOptions = InferSchema<
  typeof blackForestLabsImageModelOptionsSchema
>;
