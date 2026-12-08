import {
  InvalidArgumentError,
  type SharedV3Warning,
  type TranscriptionModelV3,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  mediaTypeToExtension,
  parseProviderOptions,
  postFormDataToApi,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { cohereFailedResponseHandler } from '../cohere-error';
import { cohereTranscriptionResponseSchema } from './cohere-transcription-api';
import {
  cohereTranscriptionModelOptionsSchema,
  type CohereTranscriptionModelId,
} from './cohere-transcription-options';

type CohereTranscriptionConfig = {
  provider: string;
  baseURL: string;
  headers: () => Record<string, string | undefined>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
};

type CohereTranscriptionRequestConfig = {
  /**
   * Sent when the `language` provider option is omitted. The API requires a
   * language for every request, so a model without a default needs the option.
   */
  language: 'auto' | undefined;

  /**
   * `true`: the verbose response format is requested with every call, so the
   * audio duration is reported. `false`: the model rejects the format.
   * `undefined`: the format is only requested for word timestamps.
   */
  verboseJson: boolean | undefined;
};

const cohereTranscriptionRequestConfigs: Record<
  string,
  CohereTranscriptionRequestConfig
> = {
  'cohere-transcribe-2.0': { language: 'auto', verboseJson: true },
  'cohere-transcribe-2.0-nano': { language: 'auto', verboseJson: true },
  // The first generation of models does not detect the language and rejects
  // the verbose response format:
  'cohere-transcribe-03-2026': { language: undefined, verboseJson: false },
  'cohere-transcribe-arabic-07-2026': {
    language: undefined,
    verboseJson: false,
  },
};

// New and custom model IDs detect the language by default and only use the
// verbose response format when a call asks for word timestamps.
const unlistedModelRequestConfig: CohereTranscriptionRequestConfig = {
  language: 'auto',
  verboseJson: undefined,
};

function getRequestConfig(modelId: string): CohereTranscriptionRequestConfig {
  return Object.prototype.hasOwnProperty.call(
    cohereTranscriptionRequestConfigs,
    modelId,
  )
    ? cohereTranscriptionRequestConfigs[modelId]
    : unlistedModelRequestConfig;
}

export class CohereTranscriptionModel implements TranscriptionModelV3 {
  readonly specificationVersion = 'v3';
  readonly modelId: CohereTranscriptionModelId;

  private readonly config: CohereTranscriptionConfig;

  constructor(
    modelId: CohereTranscriptionModelId,
    config: CohereTranscriptionConfig,
  ) {
    this.modelId = modelId;
    this.config = config;
  }

  get provider(): string {
    return this.config.provider;
  }

  private async getArgs({
    audio,
    mediaType,
    providerOptions,
  }: Parameters<TranscriptionModelV3['doGenerate']>[0]) {
    const warnings: SharedV3Warning[] = [];

    const cohereOptions = await parseProviderOptions({
      provider: 'cohere',
      providerOptions,
      schema: cohereTranscriptionModelOptionsSchema,
    });

    const requestConfig = getRequestConfig(this.modelId);

    const language = cohereOptions?.language ?? requestConfig.language;

    if (language == null) {
      throw new InvalidArgumentError({
        argument: 'providerOptions',
        message: `providerOptions.cohere.language is required for ${this.modelId}, which does not detect the language of the audio.`,
      });
    }

    const wordTimestampsRequested =
      cohereOptions?.timestampGranularities?.includes('word') === true;
    const wordTimestamps =
      wordTimestampsRequested && requestConfig.verboseJson !== false;

    if (wordTimestampsRequested && !wordTimestamps) {
      warnings.push({
        type: 'unsupported',
        feature: 'timestampGranularities',
        details: `${this.modelId} does not support word timestamps.`,
      });
    }

    // Word timestamps are only returned in the verbose response format.
    const responseFormat =
      wordTimestamps || requestConfig.verboseJson === true
        ? 'verbose_json'
        : undefined;

    const formData = new FormData();
    formData.append('model', this.modelId);
    formData.append('language', language);

    if (cohereOptions?.temperature != null) {
      formData.append('temperature', String(cohereOptions.temperature));
    }

    if (cohereOptions?.transcriptMode != null) {
      formData.append('transcript_mode', cohereOptions.transcriptMode);
    }

    if (responseFormat != null) {
      formData.append('response_format', responseFormat);
    }

    if (wordTimestamps) {
      formData.append('timestamp_granularities[]', 'word');
    }

    const blob =
      audio instanceof Uint8Array
        ? new Blob([audio])
        : new Blob([convertBase64ToUint8Array(audio)]);

    // Cohere rejects requests that have form fields after the file part, so
    // `file` has to be the final multipart field.
    formData.append(
      'file',
      new File([blob], 'audio', { type: mediaType }),
      `audio.${mediaTypeToExtension(mediaType)}`,
    );

    return { formData, warnings };
  }

  // https://docs.cohere.com/reference/create-audio-transcription
  async doGenerate(
    options: Parameters<TranscriptionModelV3['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV3['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { formData, warnings } = await this.getArgs(options);

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postFormDataToApi({
      url: `${this.config.baseURL}/audio/transcriptions`,
      headers: combineHeaders(this.config.headers(), options.headers),
      formData,
      failedResponseHandler: cohereFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        cohereTranscriptionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    return {
      text: response.text,
      // Cohere does not provide segment timestamps. When word timestamps are
      // requested, each word is returned as a segment.
      segments:
        response.words?.map(word => ({
          text: word.word,
          startSecond: word.start,
          endSecond: word.end,
        })) ?? [],
      // The response repeats the requested language. `auto` is not a language
      // code, and the language that the model detected is not reported.
      language:
        response.language != null && response.language !== 'auto'
          ? response.language
          : undefined,
      durationInSeconds: response.duration ?? undefined,
      warnings,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
    };
  }
}
