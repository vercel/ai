import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.inworld.ai/api-reference/ttsAPI/texttospeech/synthesize-speech
export const inworldSpeechModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * Synthesis sample rate in Hz (8000 to 48000). Mapped to
       * `audioConfig.sampleRateHertz`.
       */
      sampleRate: z.number().int().min(8000).max(48000).optional(),

      /**
       * Bitrate in bits per second for compressed audio formats (`MP3`,
       * `OGG_OPUS`). Defaults to 128000 on the API. Mapped to
       * `audioConfig.bitRate`.
       */
      bitRate: z.number().int().positive().optional(),

      /**
       * Controls how varied the output is (`STABLE`, `BALANCED`, or `CREATIVE`).
       * Only supported by `inworld-tts-2`; ignored on other models.
       */
      deliveryMode: z.enum(['STABLE', 'BALANCED', 'CREATIVE']).optional(),

      /**
       * Sampling temperature between 0 and 2 (default 1.0). Ignored on
       * `inworld-tts-2` (use `deliveryMode` instead).
       */
      temperature: z.number().min(0).max(2).optional(),

      /**
       * Controls timestamp alignment metadata returned with the audio (`WORD`
       * or `CHARACTER`).
       */
      timestampType: z.enum(['WORD', 'CHARACTER']).optional(),

      /**
       * Controls automatic text normalization for numbers, dates, times, and
       * abbreviations (`ON` or `OFF`).
       */
      applyTextNormalization: z.enum(['ON', 'OFF']).optional(),

      /**
       * Applies denoising to the synthesized audio to reduce background noise
       * and artifacts.
       */
      enhanceGeneration: z.boolean().optional(),

      /**
       * Context from earlier requests in the session and optional reasoning
       * configuration for `inworld-tts-2`.
       */
      synthesisContext: z
        .object({
          /**
           * Previous requests from the same session in synthesis order (up to
           * 5 requests, combined max 2000 characters).
           */
          previousRequests: z
            .array(
              z.object({
                text: z.string(),
              }),
            )
            .optional(),

          /**
           * Enables steering reasoning before synthesis (`REASONING_ON`).
           * Supported by `inworld-tts-2`.
           */
          reasoning: z.enum(['REASONING_ON']).optional(),

          /**
           * Additional scene or character notes for reasoning (up to 600
           * characters). Read only when reasoning runs.
           */
          reasoningContext: z.string().optional(),
        })
        .optional(),

      /**
       * Applies workspace pronunciations saved on the Portal Custom
       * Pronunciations page. Requires `inworld-tts-2` and a matching
       * `language`. Do not combine with `pronunciationDictionarySettings`.
       */
      enableCustomPronunciation: z.boolean().optional(),

      /**
       * Selects saved pronunciation dictionaries by resource name in priority
       * order. Requires `inworld-tts-2` and an explicit `language`. Do not
       * combine with `enableCustomPronunciation`.
       */
      pronunciationDictionarySettings: z
        .object({
          dictionaries: z.array(
            z.object({
              dictionary: z.string(),
            }),
          ),
        })
        .optional(),

      /**
       * Requests viseme timing for lip-sync in `timestampInfo.lipsyncAlignment`.
       * Passing an empty object enables lip-sync with the default `OPENXR`
       * viseme set.
       */
      lipsyncConfig: z
        .object({
          visemeSet: z.enum(['OPENXR']).optional(),
        })
        .optional(),
    }),
  ),
);

export type InworldSpeechModelOptions = InferSchema<
  typeof inworldSpeechModelOptionsSchema
>;
