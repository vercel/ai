import { getGladiaTranscriptionModelEntry } from './gladia-model-catalog';
import {
  AISDKError,
  type JSONObject,
  type TranscriptionModelV4,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  mediaTypeToExtension,
  delay,
  getFromApi,
  parseProviderOptions,
  postFormDataToApi,
  postJsonToApi,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { GladiaConfig } from './gladia-config';
import { gladiaFailedResponseHandler } from './gladia-error';
import { gladiaTranscriptionModelOptionsSchema } from './gladia-transcription-model-options';
import type { GladiaTranscriptionInitiateAPITypes } from './gladia-api-types';
import type { GladiaTranscriptionModelId } from './gladia-transcription-options';
import {
  resolveCustomVocabulary,
  resolveLanguageConfig,
} from './gladia-transcription-options-resolution';

interface GladiaTranscriptionModelConfig extends GladiaConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

// Async pre-recorded jobs can take several minutes for long audio files or
// when audio intelligence add-ons are enabled, so the default is generous.
const DEFAULT_POLL_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_POLL_INTERVAL_MS = 1000; // 1 second

export class GladiaTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: GladiaTranscriptionModel) {
    const serialized = serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
    return {
      ...serialized,
      config: { ...serialized.config, provider: model.provider },
    };
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: GladiaTranscriptionModelId;
    config: Omit<GladiaTranscriptionModelConfig, 'url'> &
      Partial<Pick<GladiaTranscriptionModelConfig, 'url'>>;
  }) {
    const config = deserializeModelOptions(options.config);
    return new GladiaTranscriptionModel(options.modelId, {
      ...config,
      // The provider's fixed endpoint callback is omitted by serialization.
      url: config.url ?? (({ path }) => `https://api.gladia.io${path}`),
    });
  }

  constructor(
    readonly modelId: GladiaTranscriptionModelId,
    private readonly config: GladiaTranscriptionModelConfig,
  ) {}

  private async getArgs({
    providerOptions,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    // Parse provider options
    const gladiaOptions = await parseProviderOptions({
      provider: 'gladia',
      providerOptions,
      schema: gladiaTranscriptionModelOptionsSchema,
    });

    const body: Omit<GladiaTranscriptionInitiateAPITypes, 'audio_url'> = {};

    // Select the transcription model. `default` is the placeholder used when no
    // model id is passed to `gladia.transcription()`; in that case we omit the
    // field and let the Gladia API fall back to its own default (`solaria-1`).
    if (
      !getGladiaTranscriptionModelEntry(this.modelId).requestConfig
        .transcription.omitModel
    ) {
      body.model = this.modelId;
    }

    // Add provider-specific options
    if (gladiaOptions) {
      const unsupportedOptions = {
        contextPrompt: gladiaOptions.contextPrompt,
        moderation: gladiaOptions.moderation,
        chapterization: gladiaOptions.chapterization,
        nameConsistency: gladiaOptions.nameConsistency,
        structuredDataExtraction: gladiaOptions.structuredDataExtraction,
        structuredDataExtractionConfig:
          gladiaOptions.structuredDataExtractionConfig,
        displayMode: gladiaOptions.displayMode,
        'diarizationConfig.enhanced': gladiaOptions.diarizationConfig?.enhanced,
      };
      for (const [feature, value] of Object.entries(unsupportedOptions)) {
        if (value != null)
          warnings.push({
            type: 'unsupported',
            feature,
            details:
              'No longer supported by the Gladia v2 pre-recorded API; ignored.',
          });
      }
      for (const setting of [
        'language',
        'detectLanguage',
        'enableCodeSwitching',
        'codeSwitchingConfig',
      ] as const) {
        if (gladiaOptions[setting] != null)
          warnings.push({
            type: 'deprecated',
            setting,
            message:
              gladiaOptions.languageConfig != null
                ? 'Ignored because languageConfig is provided; remove this deprecated option.'
                : 'Use languageConfig instead.',
          });
      }
      const { customVocabulary, vocabulary: customVocabularyFromArray } =
        resolveCustomVocabulary(gladiaOptions, warnings);

      body.custom_vocabulary = customVocabulary ?? undefined;
      body.callback = gladiaOptions.callback ?? undefined;
      body.subtitles = gladiaOptions.subtitles ?? undefined;
      body.diarization = gladiaOptions.diarization ?? undefined;
      body.translation = gladiaOptions.translation ?? undefined;
      body.summarization = gladiaOptions.summarization ?? undefined;
      body.named_entity_recognition =
        gladiaOptions.namedEntityRecognition ?? undefined;
      body.custom_spelling = gladiaOptions.customSpelling ?? undefined;
      body.sentiment_analysis = gladiaOptions.sentimentAnalysis ?? undefined;
      body.audio_to_llm = gladiaOptions.audioToLlm ?? undefined;
      body.pii_redaction = gladiaOptions.piiRedaction ?? undefined;
      body.custom_metadata = gladiaOptions.customMetadata ?? undefined;
      body.sentences = gladiaOptions.sentences ?? undefined;
      body.punctuation_enhanced =
        gladiaOptions.punctuationEnhanced ?? undefined;

      const customVocabularyConfig = gladiaOptions.customVocabularyConfig;
      const vocabulary =
        customVocabularyConfig?.vocabulary ?? customVocabularyFromArray;

      if (vocabulary) {
        body.custom_vocabulary_config = {
          vocabulary: vocabulary.map(item => {
            if (typeof item === 'string') return item;
            return {
              value: item.value,
              intensity: item.intensity ?? undefined,
              pronunciations: item.pronunciations ?? undefined,
              language: item.language ?? undefined,
            };
          }),
          default_intensity:
            customVocabularyConfig?.defaultIntensity ?? undefined,
        };
      }

      const languageConfig = resolveLanguageConfig(gladiaOptions);

      if (languageConfig) {
        body.language_config = {
          languages: languageConfig.languages ?? undefined,
          code_switching: languageConfig.codeSwitching ?? undefined,
        };
      }

      if (gladiaOptions.callbackConfig) {
        body.callback_config = {
          url: gladiaOptions.callbackConfig.url,
          method: gladiaOptions.callbackConfig.method ?? undefined,
        };
      }

      if (gladiaOptions.subtitlesConfig) {
        body.subtitles_config = {
          formats: gladiaOptions.subtitlesConfig.formats ?? undefined,
          minimum_duration:
            gladiaOptions.subtitlesConfig.minimumDuration ?? undefined,
          maximum_duration:
            gladiaOptions.subtitlesConfig.maximumDuration ?? undefined,
          maximum_characters_per_row:
            gladiaOptions.subtitlesConfig.maximumCharactersPerRow ?? undefined,
          maximum_rows_per_caption:
            gladiaOptions.subtitlesConfig.maximumRowsPerCaption ?? undefined,
          style: gladiaOptions.subtitlesConfig.style ?? undefined,
        };
      }

      if (gladiaOptions.diarizationConfig) {
        body.diarization_config = {
          number_of_speakers:
            gladiaOptions.diarizationConfig.numberOfSpeakers ?? undefined,
          min_speakers:
            gladiaOptions.diarizationConfig.minSpeakers ?? undefined,
          max_speakers:
            gladiaOptions.diarizationConfig.maxSpeakers ?? undefined,
        };
      }

      if (gladiaOptions.translationConfig) {
        body.translation_config = {
          target_languages: gladiaOptions.translationConfig.targetLanguages,
          model: gladiaOptions.translationConfig.model ?? undefined,
          match_original_utterances:
            gladiaOptions.translationConfig.matchOriginalUtterances ??
            undefined,
          lipsync: gladiaOptions.translationConfig.lipsync ?? undefined,
          context_adaptation:
            gladiaOptions.translationConfig.contextAdaptation ?? undefined,
          context: gladiaOptions.translationConfig.context ?? undefined,
          informal: gladiaOptions.translationConfig.informal ?? undefined,
        };
      }

      if (gladiaOptions.summarizationConfig) {
        body.summarization_config = {
          type: gladiaOptions.summarizationConfig.type ?? undefined,
        };
      }

      if (gladiaOptions.customSpellingConfig) {
        body.custom_spelling_config = {
          spelling_dictionary:
            gladiaOptions.customSpellingConfig.spellingDictionary,
        };
      }

      if (gladiaOptions.audioToLlmConfig) {
        body.audio_to_llm_config = {
          prompts: gladiaOptions.audioToLlmConfig.prompts,
          model: gladiaOptions.audioToLlmConfig.model ?? undefined,
        };
      }

      if (gladiaOptions.piiRedactionConfig) {
        if (gladiaOptions.piiRedaction !== true)
          warnings.push({
            type: 'other',
            message:
              'piiRedactionConfig has no effect unless piiRedaction is true.',
          });
        body.pii_redaction_config = {
          entity_types:
            gladiaOptions.piiRedactionConfig.entityTypes ?? undefined,
          processed_text_type:
            gladiaOptions.piiRedactionConfig.processedTextType ?? undefined,
        };
      }
    }

    if (
      getGladiaTranscriptionModelEntry(this.modelId).requestConfig.transcription
        .singleLanguage
    ) {
      if (body.language_config?.languages?.length !== 1)
        warnings.push({
          type: 'other',
          message:
            'The "solaria-3" model supports a single language only. Pass exactly one language in languageConfig.languages; Gladia may reject the request.',
        });
      if (body.language_config?.code_switching)
        warnings.push({
          type: 'other',
          message:
            'The "solaria-3" model does not support code switching; Gladia may reject the request.',
        });
    }

    return {
      body,
      warnings,
      pollIntervalMs: gladiaOptions?.pollIntervalMs ?? undefined,
      pollTimeoutMs: gladiaOptions?.pollTimeoutMs ?? undefined,
    };
  }

  async doGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { body, warnings, pollIntervalMs, pollTimeoutMs } =
      await this.getArgs(options);

    // Create form data with base fields
    const formData = new FormData();
    const blob =
      options.audio instanceof Uint8Array
        ? new Blob([options.audio as Uint8Array<ArrayBuffer>])
        : new Blob([convertBase64ToUint8Array(options.audio)]);

    const fileExtension = mediaTypeToExtension(options.mediaType);
    formData.append(
      'audio',
      new File([blob], 'audio', { type: options.mediaType }),
      `audio.${fileExtension}`,
    );

    const { value: uploadResponse } = await postFormDataToApi({
      url: this.config.url({
        path: '/v2/upload',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      formData,
      failedResponseHandler: gladiaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        gladiaUploadResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const { value: transcriptionInitResponse } = await postJsonToApi({
      url: this.config.url({
        path: '/v2/pre-recorded',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: {
        ...body,
        audio_url: uploadResponse.audio_url,
      },
      failedResponseHandler: gladiaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        gladiaTranscriptionInitializeResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // Poll the result URL until the transcription is done or an error occurs.
    // The result URL comes from the provider response; only send credentials
    // when it stays on the provider's own origin.
    const resultUrl = transcriptionInitResponse.result_url;
    const apiOrigin = this.config.url({ modelId: this.modelId, path: '' });
    let transcriptionResult;
    let transcriptionResultHeaders;
    const timeoutMs =
      pollTimeoutMs ?? this.config.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;
    const pollingInterval =
      pollIntervalMs ?? this.config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const startTime = Date.now();

    while (true) {
      // Stop before polling again when the caller aborted the request. Use
      // `throwIfAborted` so a custom abort reason, such as the `TimeoutError`
      // from `AbortSignal.timeout`, is preserved.
      options.abortSignal?.throwIfAborted();

      // Check if we've exceeded the timeout
      if (Date.now() - startTime > timeoutMs) {
        throw new AISDKError({
          message: `Transcription job polling timed out after ${timeoutMs} ms`,
          name: 'TranscriptionJobPollingTimedOut',
          cause: transcriptionResult,
        });
      }

      const response = await getFromApi({
        url: resultUrl,
        // resultUrl comes from the provider response body.
        validateUrl: true,
        credentialedOrigin: apiOrigin,
        trustedOrigin: apiOrigin,
        headers: combineHeaders(
          await resolve(this.config.headers),
          options.headers,
        ),
        failedResponseHandler: gladiaFailedResponseHandler,
        successfulResponseHandler: createJsonResponseHandler(
          gladiaTranscriptionResultResponseSchema,
        ),
        abortSignal: options.abortSignal,
        fetch: this.config.fetch,
      });

      transcriptionResult = response.value;
      transcriptionResultHeaders = response.responseHeaders;

      if (transcriptionResult.status === 'done') {
        break;
      }

      if (transcriptionResult.status === 'error') {
        throw new AISDKError({
          message:
            transcriptionResult.error_code == null
              ? 'Transcription job failed'
              : `Transcription job failed with error code ${transcriptionResult.error_code}`,
          name: 'TranscriptionJobFailed',
          cause: transcriptionResult,
        });
      }

      // Wait for the configured polling interval before checking again. The
      // wait is cancellable; prefer the caller's abort reason over the generic
      // error that `delay` throws when the signal aborts.
      try {
        await delay(pollingInterval, { abortSignal: options.abortSignal });
      } catch (error) {
        if (options.abortSignal?.aborted) {
          options.abortSignal.throwIfAborted();
        }
        throw error;
      }
    }

    if (!transcriptionResult.result) {
      throw new AISDKError({
        message: 'Transcription result is empty',
        name: 'TranscriptionResultEmpty',
        cause: transcriptionResult,
      });
    }

    // Process the successful result
    return {
      text: transcriptionResult.result.transcription.full_transcript,
      durationInSeconds: transcriptionResult.result.metadata.audio_duration,
      language: transcriptionResult.result.transcription.languages.at(0),
      segments: transcriptionResult.result.transcription.utterances.map(
        utterance => ({
          text: utterance.text,
          startSecond: utterance.start,
          endSecond: utterance.end,
        }),
      ),
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: transcriptionResultHeaders,
      },
      providerMetadata: {
        // The result comes from parsed JSON; loose objects pass provider
        // add-ons through without validating them.
        gladia: transcriptionResult as JSONObject,
      },
      warnings,
    };
  }
}

const gladiaUploadResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      audio_url: z.string(),
    }),
  ),
);

const gladiaTranscriptionInitializeResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      result_url: z.string(),
    }),
  ),
);

const gladiaTranscriptionResultResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      status: z.enum(['queued', 'processing', 'done', 'error']),
      // HTTP status code of the failed request, reported for `status: 'error'`.
      error_code: z.number().nullish(),
      // Validate only the fields that `doGenerate` reads. The audio-intelligence
      // add-ons (translation, summarization, named entity recognition, sentiment
      // analysis, audio-to-LLM, sentences, subtitles, ...) are passed through as
      // returned, so an unexpected add-on payload cannot fail the transcription.
      result: z
        .looseObject({
          metadata: z.looseObject({
            audio_duration: z.number(),
          }),
          transcription: z.looseObject({
            full_transcript: z.string(),
            languages: z.array(z.string()),
            utterances: z.array(
              z.looseObject({
                start: z.number(),
                end: z.number(),
                text: z.string(),
              }),
            ),
          }),
        })
        .nullish(),
    }),
  ),
);
