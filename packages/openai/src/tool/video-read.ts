import {
  createProviderDefinedToolFactoryWithOutputSchema,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

const videoReadExecutionSchema = () => z.enum(['server', 'client']);

const videoFrameCropSchema = () =>
  z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  });

const videoFrameSizeSchema = () =>
  z.object({
    width: z.number(),
    height: z.number(),
  });

const videoFrameOptionsSchema = () =>
  z.object({
    fps: z.number(),
    crop: videoFrameCropSchema().optional(),
    size: videoFrameSizeSchema().optional(),
  });

export const videoReadArgsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Where to read the video source.
       * - `'server'` (default): OpenAI reads an uploaded Files API video.
       * - `'client'`: The model emits `video_metadata_call` and `video_read_call`
       *   tool calls that your `execute` function fulfills locally.
       */
      execution: videoReadExecutionSchema().optional(),
    }),
  ),
);

export const videoReadInputSchema = lazySchema(() =>
  zodSchema(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('metadata'),
        execution: videoReadExecutionSchema(),
        fileId: z.string().optional(),
        videoId: z.string().optional(),
      }),
      z.object({
        type: z.literal('read'),
        execution: videoReadExecutionSchema(),
        status: z.literal('completed').optional(),
        fileId: z.string().optional(),
        videoId: z.string().optional(),
        startSeconds: z.number(),
        endSeconds: z.number(),
        modalities: z.array(z.enum(['frames', 'audio'])),
        frames: videoFrameOptionsSchema().optional(),
        compression: z.number().optional(),
      }),
    ]),
  ),
);

const videoMetadataSchema = () =>
  z.object({
    durationSeconds: z.number(),
    width: z.number(),
    height: z.number(),
    sourceFps: z.number(),
    hasAudio: z.boolean(),
  });

export const videoReadOutputSchema = lazySchema(() =>
  zodSchema(
    z.union([
      z.object({
        type: z.literal('metadata'),
        execution: z.literal('client').optional(),
        output: videoMetadataSchema(),
      }),
      z.object({
        type: z.literal('metadata'),
        execution: z.literal('server'),
        output: z.union([
          z.string(),
          videoMetadataSchema().partial({ sourceFps: true }),
        ]),
      }),
      z.object({
        type: z.literal('read'),
        execution: videoReadExecutionSchema().optional(),
        status: z.literal('completed').optional(),
        output: z
          .union([
            z.string(),
            z.object({
              frames: z
                .array(
                  z.object({
                    timestampSeconds: z.number(),
                    imageUrl: z.string().optional(),
                  }),
                )
                .optional(),
              audio: z
                .object({
                  startSeconds: z.number(),
                  audioUrl: z.string().optional(),
                })
                .optional(),
            }),
          ])
          .optional(),
      }),
    ]),
  ),
);

export type OpenAIVideoReadArgs = InferSchema<typeof videoReadArgsSchema>;
export type OpenAIVideoReadInput = InferSchema<typeof videoReadInputSchema>;
export type OpenAIVideoReadOutput = InferSchema<typeof videoReadOutputSchema>;

const videoReadToolFactory = createProviderDefinedToolFactoryWithOutputSchema<
  OpenAIVideoReadInput,
  OpenAIVideoReadOutput,
  OpenAIVideoReadArgs
>({
  id: 'openai.video_read',
  inputSchema: videoReadInputSchema,
  outputSchema: videoReadOutputSchema,
});

export const videoRead = (
  args: Parameters<typeof videoReadToolFactory>[0] = {},
) => videoReadToolFactory(args);
