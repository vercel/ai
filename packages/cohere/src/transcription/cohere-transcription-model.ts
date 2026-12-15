import {
  InvalidArgumentError,
  type SharedV4Warning,
  type TranscriptionModelV4,
} from '@ai-sdk/provider';
import {
  resolve,
  type Resolvable,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  mediaTypeToExtension,
  parseProviderOptions,
  postFormDataToApi,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { cohereFailedResponseHandler } from '../cohere-error';
import { getCohereTranscriptionModelEntry } from '../cohere-model-catalog';
import { cohereTranscriptionResponseSchema } from './cohere-transcription-api';
import {
  cohereTranscriptionModelOptionsSchema,
  type CohereTranscriptionModelId,
} from './cohere-transcription-model-options';

type CohereTranscriptionConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
};

export class CohereTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';
  readonly modelId: CohereTranscriptionModelId;

  private readonly config: CohereTranscriptionConfig;

  static [WORKFLOW_SERIALIZE](model: CohereTranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: CohereTranscriptionModelId;
    config: CohereTranscriptionConfig;
  }) {
    return new CohereTranscriptionModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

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
    timestampGranularities,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    const cohereOptions = await parseProviderOptions({
      provider: 'cohere',
      providerOptions,
      schema: cohereTranscriptionModelOptionsSchema,
    });

    const {
      capabilities: { transcription: capabilities },
      requestConfig: { transcription: requestConfig },
    } = getCohereTranscriptionModelEntry(this.modelId);

    const language = cohereOptions?.language ?? requestConfig.language;

    if (language == null) {
      throw new InvalidArgumentError({
        argument: 'providerOptions',
        message: `providerOptions.cohere.language is required for ${this.modelId}, which does not detect the language of the audio.`,
      });
    }

    if (timestampGranularities?.includes('segment')) {
      warnings.push({
        type: 'unsupported',
        feature: 'timestampGranularities',
        details: 'Cohere transcription does not provide segment timestamps.',
      });
    }

    const wordTimestamps =
      timestampGranularities?.includes('word') === true &&
      capabilities.wordTimestamps !== false;

    if (timestampGranularities?.includes('word') && !wordTimestamps) {
      warnings.push({
        type: 'unsupported',
        feature: 'timestampGranularities',
        details: `${this.modelId} does not support word timestamps.`,
      });
    }

    // Word timestamps are only returned in the verbose response format.
    const responseFormat = wordTimestamps
      ? 'verbose_json'
      : requestConfig.responseFormat;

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
        ? new Blob([audio as Uint8Array<ArrayBuffer>])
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
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { formData, warnings } = await this.getArgs(options);

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postFormDataToApi({
      url: `${this.config.baseURL}/audio/transcriptions`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      formData,
      failedResponseHandler: cohereFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        cohereTranscriptionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const words = response.words?.map(word => ({
      text: word.word,
      startSecond: word.start,
      endSecond: word.end,
    }));

    return {
      text: response.text,
      segments: [],
      ...(words != null && words.length > 0 ? { words } : {}),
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
