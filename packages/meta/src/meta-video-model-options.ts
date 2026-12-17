import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export type MetaVideoModelId = 'muse-video-2.0' | (string & {});

export const metaVideoRatios = [
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '1:1',
  '21:9',
] as const;

export type MetaVideoRatio = (typeof metaVideoRatios)[number];

export const metaVideoResolutions = ['720p'] as const;

export type MetaVideoResolution = (typeof metaVideoResolutions)[number];

export type MetaVideoImageReference = { fileId: string } | { imageUrl: string };

export type MetaVideoVideoReference =
  | { fileId: string }
  | { videoUrl: string }
  | { videoId: string };

export type MetaVideoAudioReference = { fileId: string } | { audioUrl: string };

const metaVideoImageReferenceSchema = () =>
  z.union([
    z.strictObject({ fileId: z.string().min(1) }),
    z.strictObject({ imageUrl: z.string().min(1) }),
  ]);

const metaVideoVideoReferenceSchema = () =>
  z.union([
    z.strictObject({ fileId: z.string().min(1) }),
    z.strictObject({ videoUrl: z.string().min(1) }),
    z.strictObject({ videoId: z.string().min(1) }),
  ]);

const metaVideoAudioReferenceSchema = () =>
  z.union([
    z.strictObject({ fileId: z.string().min(1) }),
    z.strictObject({ audioUrl: z.string().min(1) }),
  ]);

export const metaVideoModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Up to 20 reference images (`fileId` or `imageUrl`). Name them
       * `@Image1`, `@Image2`, ... in the prompt. Appended after any standard
       * `image`, `frameImages`, or `inputReferences` images.
       */
      referenceImages: z.array(metaVideoImageReferenceSchema()).optional(),

      /**
       * Up to 5 reference videos (`videoUrl`, `fileId`, or `videoId`). Name
       * them `@Video1`, `@Video2`, ... in the prompt. Appended after any
       * standard `inputReferences` videos.
       */
      referenceVideos: z.array(metaVideoVideoReferenceSchema()).optional(),

      /**
       * Up to 5 reference voice or music clips (`audioUrl` or `fileId`). Name
       * them `@Audio1`, `@Audio2`, ... in the prompt. Appended after any
       * standard `inputReferences` audio clips.
       */
      referenceAudios: z.array(metaVideoAudioReferenceSchema()).optional(),

      /**
       * A clip to continue from its final frame (`videoUrl`, `fileId`, or
       * `videoId`). Refer to it as "the previous video" in the prompt.
       */
      previousVideo: metaVideoVideoReferenceSchema().optional(),

      /**
       * Output aspect ratio (`16:9`, `9:16`, `4:3`, `3:4`, `1:1`, or `21:9`).
       * Takes precedence over `aspectRatio`. Defaults to `16:9`.
       */
      ratio: z.enum(metaVideoRatios).optional(),

      /**
       * Output resolution tier (`720p`). Takes precedence over `resolution`.
       * Defaults to `720p`.
       */
      resolution: z.enum(metaVideoResolutions).optional(),

      /**
       * A stable end-user identifier, up to 64 characters, for abuse detection.
       */
      safetyIdentifier: z.string().max(64).optional(),

      /**
       * Interval in milliseconds between job status polls. Defaults to `10000`.
       */
      pollIntervalMs: z.number().positive().optional(),

      /**
       * Maximum time in milliseconds to wait for job completion. Defaults to
       * `600000` (10 minutes).
       */
      pollTimeoutMs: z.number().positive().optional(),
    }),
  ),
);

export type MetaVideoModelOptions = InferSchema<typeof metaVideoModelOptions>;
