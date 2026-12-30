import {
  InvalidArgumentError,
  type SharedV4ProviderMetadata,
} from '@ai-sdk/provider';
import {
  convertBase64ToUint8Array,
  lazySchema,
  mediaTypeToExtension,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { AssemblyAITranscriptionModelOptions } from './assemblyai-transcription-model-options';

type AssemblyAIDictationOptions = NonNullable<
  AssemblyAITranscriptionModelOptions['dictation']
>;

const MAX_KEYTERMS_COUNT = 100;
const MAX_KEYTERMS_LENGTH = 8000;

export const assemblyaiDictationResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      text: z.string(),
      words: z
        .array(
          z.object({
            text: z.string(),
            confidence: z.number(),
          }),
        )
        .nullish(),
      confidence: z.number().nullish(),
      llm_response: z.string().nullish(),
      llm_error: z.string().nullish(),
      audio_duration_ms: z.number().nullish(),
      session_id: z.string().nullish(),
      request_time_ms: z.number().nullish(),
      sync_time_ms: z.number().nullish(),
      auth_time_ms: z.number().nullish(),
    }),
  ),
);

export type AssemblyAIDictationResponse = InferSchema<
  typeof assemblyaiDictationResponseSchema
>;

function normalizeDictationKeyterms(
  keytermsPrompt: string[],
): string[] | undefined {
  const terms = keytermsPrompt
    .map(term => term.trim())
    .filter(term => term.length > 0);
  if (terms.length > MAX_KEYTERMS_COUNT) {
    throw new InvalidArgumentError({
      argument: 'providerOptions.assemblyai.dictation.keytermsPrompt',
      message: `AssemblyAI dictation keytermsPrompt supports at most ${MAX_KEYTERMS_COUNT} terms (got ${terms.length}).`,
    });
  }
  const totalLength = terms.reduce((sum, term) => sum + term.length, 0);
  if (totalLength > MAX_KEYTERMS_LENGTH) {
    throw new InvalidArgumentError({
      argument: 'providerOptions.assemblyai.dictation.keytermsPrompt',
      message: `AssemblyAI dictation keytermsPrompt supports at most ${MAX_KEYTERMS_LENGTH} characters total (got ${totalLength}).`,
    });
  }
  return terms.length > 0 ? terms : undefined;
}

export function buildDictationConfig(
  dictationOptions: AssemblyAIDictationOptions | undefined,
): Record<string, unknown> {
  if (!dictationOptions) {
    return {};
  }

  const hasSampleRate = dictationOptions.sampleRate != null;
  const hasChannels = dictationOptions.channels != null;
  if (hasSampleRate !== hasChannels) {
    throw new InvalidArgumentError({
      argument: 'providerOptions.assemblyai.dictation',
      message:
        'AssemblyAI dictation requires both sampleRate and channels when configuring raw PCM audio.',
    });
  }

  const config: Record<string, unknown> = {};
  if (dictationOptions.sampleRate != null) {
    config.sample_rate = dictationOptions.sampleRate;
  }
  if (dictationOptions.channels != null) {
    config.channels = dictationOptions.channels;
  }
  if (dictationOptions.languageCodes != null) {
    config.language_codes = dictationOptions.languageCodes;
  }
  if (dictationOptions.sttPrompt != null) {
    config.stt_prompt = dictationOptions.sttPrompt;
  }
  if (dictationOptions.keytermsPrompt != null) {
    const terms = normalizeDictationKeyterms(dictationOptions.keytermsPrompt);
    if (terms) {
      config.keyterms_prompt = terms;
    }
  }
  if (dictationOptions.llmInstruction !== undefined) {
    config.llm_instruction = dictationOptions.llmInstruction;
  }
  if (dictationOptions.rewriteMode != null) {
    config.rewrite_mode = dictationOptions.rewriteMode;
  }
  return config;
}

export function buildDictationFormData({
  audio,
  mediaType,
  config,
}: {
  audio: Uint8Array | string;
  mediaType: string;
  config: Record<string, unknown>;
}): FormData {
  const audioBytes =
    typeof audio === 'string' ? convertBase64ToUint8Array(audio) : audio;
  const hasPcmConfig = config.sample_rate != null && config.channels != null;
  const audioMediaType =
    mediaType || (hasPcmConfig ? 'audio/pcm' : 'audio/wav');
  const baseMediaType = audioMediaType.split(';')[0]?.trim() || 'audio/wav';
  const extension = mediaTypeToExtension(baseMediaType) || 'wav';

  const formData = new FormData();
  // The Dictation API requires `config` as the first multipart part so it can
  // initialize decoding before streaming the audio part.
  formData.append(
    'config',
    new Blob([JSON.stringify(config)], { type: 'application/json' }),
  );
  formData.append(
    'audio',
    new Blob([audioBytes as Uint8Array<ArrayBuffer>], {
      type: audioMediaType,
    }),
    `audio.${extension}`,
  );
  return formData;
}

export function buildDictationProviderMetadata(
  response: AssemblyAIDictationResponse,
  rawResponse: unknown,
): SharedV4ProviderMetadata {
  const raw = (rawResponse ?? {}) as Record<string, unknown>;
  const assemblyaiMetadata: Record<string, unknown> = {
    text: response.text,
  };
  if (response.words != null) {
    assemblyaiMetadata.words = raw.words;
  }
  if (response.confidence != null) {
    assemblyaiMetadata.confidence = response.confidence;
  }
  if (response.llm_response != null) {
    assemblyaiMetadata.llmResponse = response.llm_response;
  }
  if (response.llm_error != null) {
    assemblyaiMetadata.llmError = response.llm_error;
  }
  if (response.session_id != null) {
    assemblyaiMetadata.sessionId = response.session_id;
  }
  if (response.audio_duration_ms != null) {
    assemblyaiMetadata.audioDurationMs = response.audio_duration_ms;
  }
  if (response.request_time_ms != null) {
    assemblyaiMetadata.requestTimeMs = response.request_time_ms;
  }
  if (response.sync_time_ms != null) {
    assemblyaiMetadata.syncTimeMs = response.sync_time_ms;
  }
  if (response.auth_time_ms != null) {
    assemblyaiMetadata.authTimeMs = response.auth_time_ms;
  }
  return {
    assemblyai: assemblyaiMetadata,
  } as SharedV4ProviderMetadata;
}
