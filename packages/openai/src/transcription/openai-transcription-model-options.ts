import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { OpenAIModelIds } from '../openai-model-catalog';

export type OpenAITranscriptionModelId =
  | OpenAIModelIds['transcription']
  | (string & {});

// https://platform.openai.com/docs/api-reference/audio/createTranscription
/**
 * Shape of the OpenAI transcription model options. Exported so that routers
 * that also call the OpenAI transcription API (e.g. Azure) can accept these
 * options under their own providerOptions key.
 */
export const openAITranscriptionModelOptionsShape = () => ({
  /**
   * Additional information to include in the transcription response.
   */

  include: z.array(z.string()).optional(),

  /**
   * The language of the input audio in ISO-639-1 format.
   */
  language: z.string().optional(),

  /**
   * Expected languages for REST transcription, e.g. with gpt-transcribe.
   * Use this instead of language. The API validates model support.
   */
  languages: z.array(z.string()).optional(),

  /**
   * Vocabulary hints for REST transcription, e.g. names or technical terms.
   * The API validates model support.
   */
  keywords: z.array(z.string()).optional(),

  /**
   * An optional text to guide the model's style or continue a previous audio segment.
   */
  prompt: z.string().optional(),

  /**
   * The sampling temperature, between 0 and 1.
   * @default 0
   */
  temperature: z.number().min(0).max(1).default(0).optional(),

  /**
   * The timestamp granularities to populate for this transcription.
   * Defaults to ['segment'] when the response format is verbose_json.
   */
  timestampGranularities: z.array(z.enum(['word', 'segment'])).optional(),

  /**
   * The format of the transcription response.
   */
  responseFormat: z.enum(['json', 'verbose_json', 'diarized_json']).optional(),

  /**
   * Controls how the audio is split into chunks before transcription.
   */
  chunkingStrategy: z
    .union([
      z.literal('auto'),
      z.object({
        type: z.literal('server_vad'),
        threshold: z.number().min(0).max(1).optional(),
        prefixPaddingMs: z.number().int().min(0).optional(),
        silenceDurationMs: z.number().int().min(0).optional(),
      }),
    ])
    .optional(),

  /**
   * Options for streaming transcription models such as `gpt-live-transcribe`.
   */
  streaming: z
    .object({
      /**
       * Latency/accuracy tradeoff for realtime transcription.
       */
      delay: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh']).optional(),

      /**
       * Additional fields to include in realtime transcription events.
       */
      include: z.array(z.string()).optional(),
    })
    .optional(),
});

/** @deprecated Use the `OpenAITranscriptionModelOptions` type instead. */
export const openAITranscriptionModelOptions = lazySchema(() =>
  zodSchema(z.object(openAITranscriptionModelOptionsShape())),
);

export type OpenAITranscriptionModelOptions = InferSchema<
  typeof openAITranscriptionModelOptions
>;
