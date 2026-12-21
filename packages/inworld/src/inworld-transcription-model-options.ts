import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.inworld.ai/api-reference/sttAPI/speechtotext/transcribe
export const inworldTranscriptionModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Audio encoding sent in `transcribeConfig.audioEncoding`. Defaults to
       * `AUTO_DETECT`. The synchronous endpoint requires a container format
       * (WAV, MP3, OGG, FLAC, M4A, or WebM); wrap headerless PCM in a WAV
       * header.
       */
      audioEncoding: z
        .enum([
          'AUTO_DETECT',
          'LINEAR16',
          'MP3',
          'OGG_OPUS',
          'FLAC',
          'MP4',
          'MXF',
          'WEBM',
        ])
        .optional(),

      /**
       * Language hint in ISO 639-1 or BCP-47 format (e.g. `'en'`, `'en-US'`).
       * Biases recognition and constrains the output script for supported
       * languages.
       */
      language: z.string().optional(),

      /**
       * Sample rate of the audio in Hz. Mapped to
       * `transcribeConfig.sampleRateHertz`. Optional for container formats
       * where the sample rate is read from the file header.
       */
      sampleRate: z.number().int().positive().optional(),

      /**
       * Number of audio channels. Optional for container formats where the
       * channel count is read from the file header.
       */
      numberOfChannels: z.number().int().positive().optional(),

      /**
       * Custom vocabulary terms (names, jargon, acronyms) that softly bias
       * recognition (up to 100 prompts per request).
       */
      prompts: z.array(z.string()).optional(),

      /**
       * Whether to include per-word timing information in the response.
       * Defaults to `true` in this provider so that `result.segments` is
       * populated; set to `false` to disable.
       */
      includeWordTimestamps: z.boolean().optional(),

      /**
       * Voice profile detection configuration. Mapped to
       * `transcribeConfig.voiceProfileConfig`.
       */
      voiceProfile: z
        .object({
          enableVoiceProfile: z.boolean().optional(),
          topN: z.number().int().positive().optional(),
          allowedLabels: z
            .object({
              age: z.array(z.string()).optional(),
              gender: z.array(z.string()).optional(),
              emotion: z.array(z.string()).optional(),
              vocalStyle: z.array(z.string()).optional(),
              accent: z.array(z.string()).optional(),
            })
            .optional(),
        })
        .optional(),
    }),
  ),
);

export type InworldTranscriptionModelOptions = InferSchema<
  typeof inworldTranscriptionModelOptionsSchema
>;
