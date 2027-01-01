import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { GoogleModelIds } from '../google-model-catalog';

export type GoogleTranscriptionModelId =
  | GoogleModelIds['transcription']
  | (string & {});

/**
 * Speech recognition options shared by unary (`gemini-3.5-transcribe`) and
 * live (`gemini-3.5-transcribe-live`) transcription. Maps onto Google's
 * `AudioTranscriptionConfig`.
 */
export const googleTranscriptionModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * BCP-47 language codes providing hints about the languages present in the
       * audio. If omitted or empty, defaults to automatic language detection.
       */
      languageCodes: z.array(z.string()).optional(),

      /**
       * Custom vocabulary phrases, which bias the speech recognition model
       * toward recognizing specific terms.
       */
      customVocabulary: z.array(z.string()).optional(),

      /**
       * Enables word-level timestamp generation.
       */
      wordTimestamp: z.boolean().optional(),

      /**
       * Enables speaker diarization.
       */
      diarization: z.boolean().optional(),

      /**
       * Transcription output formatting mode.
       *
       * - `VERBATIM` (default): exact literal transcript preserving filler
       *   words, repetitions, and false starts.
       * - `SMART`: cleans up and structures the transcript in real time —
       *   disfluency removal, inline self-corrections, structured formatting
       *   (lists, numbers, dates, paragraph breaks), and grammar/casing polish.
       */
      mode: z.enum(['SMART', 'VERBATIM']).optional(),

      /**
       * Whether the server should persist the interaction. Defaults to `true`
       * on the server. Not used by live transcription models.
       */
      store: z.boolean().optional(),

      /**
       * Options for live transcription models such as
       * `gemini-3.5-transcribe-live`.
       */
      streaming: z
        .object({
          /**
           * Server-side voice activity detection, which splits the audio into
           * segments at pauses (enabled by default).
           *
           * Set `disabled: true` for push-to-talk input: the whole audio
           * stream is then transcribed as a single turn, without splitting at
           * pauses, and the transcript is finalized as soon as the audio
           * stream ends.
           */
          automaticActivityDetection: z
            .object({
              disabled: z.boolean().optional(),
            })
            .optional(),
        })
        .optional(),
    }),
  ),
);

export type GoogleTranscriptionModelOptions = InferSchema<
  typeof googleTranscriptionModelOptions
>;
