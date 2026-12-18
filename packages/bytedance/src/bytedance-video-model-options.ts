import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export type ByteDanceVideoModelOptions = {
  watermark?: boolean | null;
  generateAudio?: boolean | null;
  cameraFixed?: boolean | null;
  returnLastFrame?: boolean | null;
  serviceTier?: 'default' | 'flex' | null;
  draft?: boolean | null;
  /**
   * Guides how Seedance 2.5 and later interpret an omni reference task, and
   * validates its constraints when the task is created.
   */
  omniReferenceTaskType?: 'auto' | 'reference' | 'edit' | 'extend' | null;
  /**
   * Container format of the generated video. Seedance 2.5 and later support `mov`.
   */
  outputFormat?: 'mp4' | 'mov' | null;
  lastFrameImage?: string | null;
  referenceImages?: string[] | null;
  referenceVideos?: string[] | null;
  referenceAudio?: string[] | null;
  /**
   * @deprecated Ignored. Pass `poll: { intervalMs }` to `generateVideo` instead.
   */
  pollIntervalMs?: number | null;
  /**
   * @deprecated Ignored. Pass `poll: { timeoutMs }` to `generateVideo` instead.
   */
  pollTimeoutMs?: number | null;
  [key: string]: unknown;
};

export const byteDanceVideoModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.looseObject({
      watermark: z.boolean().nullish(),
      generateAudio: z.boolean().nullish(),
      cameraFixed: z.boolean().nullish(),
      returnLastFrame: z.boolean().nullish(),
      serviceTier: z.enum(['default', 'flex']).nullish(),
      draft: z.boolean().nullish(),
      omniReferenceTaskType: z
        .enum(['auto', 'reference', 'edit', 'extend'])
        .nullish(),
      outputFormat: z.enum(['mp4', 'mov']).nullish(),
      lastFrameImage: z.string().nullish(),
      referenceImages: z.array(z.string()).nullish(),
      referenceVideos: z.array(z.string()).nullish(),
      referenceAudio: z.array(z.string()).nullish(),
      pollIntervalMs: z.number().positive().nullish(),
      pollTimeoutMs: z.number().positive().nullish(),
    }),
  ),
);
