import { getAssemblyAITranscriptionModelEntry } from './assemblyai-model-catalog';
import {
  type SharedV4ProviderMetadata,
  type SharedV4Warning,
  type TranscriptionModelV4,
  type TranscriptionModelV4StreamOptions,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import {
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  getFromApi,
  parseProviderOptions,
  postFormDataToApi,
  postJsonToApi,
  postToApi,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { AssemblyAIConfig } from './assemblyai-config';
import { assemblyaiFailedResponseHandler } from './assemblyai-error';
import { assemblyaiTranscriptionModelOptionsSchema } from './assemblyai-transcription-model-options';
import {
  assemblyaiDictationResponseSchema,
  buildDictationConfig,
  buildDictationFormData,
  buildDictationProviderMetadata,
} from './assemblyai-transcription-dictation';
import {
  buildAssemblyAIStreamingUrl,
  createAssemblyAIStreamingTranscriptionStream,
  getAssemblyAIStreamingAudioFormat,
} from './assemblyai-transcription-stream';
import type { AssemblyAITranscriptionModelId } from './assemblyai-transcription-settings';
import type { AssemblyAITranscriptionAPITypes } from './assemblyai-api-types';

function isStreamingTranscriptionModelId(modelId: string): boolean {
  return getAssemblyAITranscriptionModelEntry(modelId).capabilities
    .transcription.streaming;
}

function isDictationTranscriptionModelId(modelId: string): boolean {
  return getAssemblyAITranscriptionModelEntry(modelId).requestConfig
    .transcription.dictation;
}

interface AssemblyAITranscriptionModelConfig extends AssemblyAIConfig {
  _internal?: {
    currentDate?: () => Date;
  };
  /**
   * The polling interval for checking transcript status in milliseconds.
   */
  pollingInterval?: number;
}

export class AssemblyAITranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';
  private readonly POLLING_INTERVAL_MS = 3000;

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: AssemblyAITranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: AssemblyAITranscriptionModelId;
    config: AssemblyAITranscriptionModelConfig;
  }) {
    return new AssemblyAITranscriptionModel(options.modelId, options.config);
  }

  constructor(
    readonly modelId: AssemblyAITranscriptionModelId,
    private readonly config: AssemblyAITranscriptionModelConfig,
  ) {}

  private async getArgs({
    providerOptions,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    // Parse provider options
    const assemblyaiOptions = await parseProviderOptions({
      provider: 'assemblyai',
      providerOptions,
      schema: assemblyaiTranscriptionModelOptionsSchema,
    });

    const body: Omit<AssemblyAITranscriptionAPITypes, 'audio_url'> = {};

    // AssemblyAI selects models only through the `speech_models` array; the
    // singular `speech_model` parameter is rejected.
    // See https://www.assemblyai.com/docs/pre-recorded-audio/select-the-speech-model
    body.speech_models = [this.modelId];

    const { requestConfig } = getAssemblyAITranscriptionModelEntry(
      this.modelId,
    );
    if (requestConfig.transcription.deprecated) {
      warnings.push({
        type: 'deprecated',
        setting: `model '${this.modelId}'`,
        message: `AssemblyAI has deprecated '${this.modelId}'. Use 'assemblyai-stt-3-7' instead. See documentation: https://www.assemblyai.com/docs/pre-recorded-audio/select-the-speech-model`,
      });
    }

    if (requestConfig.transcription.replacementWarning != null) {
      warnings.push({
        type: 'other',
        message: `${requestConfig.transcription.replacementWarning} See https://www.assemblyai.com/docs/pre-recorded-audio/select-the-speech-model`,
      });
    }

    if (assemblyaiOptions?.streaming != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.assemblyai.streaming',
        details:
          'AssemblyAI pre-recorded transcription does not support streaming options.',
      });
    }

    if (assemblyaiOptions?.dictation != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.assemblyai.dictation',
        details:
          'AssemblyAI pre-recorded transcription does not support dictation options.',
      });
    }

    // Add provider-specific options
    if (assemblyaiOptions) {
      body.audio_end_at = assemblyaiOptions.audioEndAt ?? undefined;
      body.audio_start_from = assemblyaiOptions.audioStartFrom ?? undefined;
      body.auto_chapters = assemblyaiOptions.autoChapters ?? undefined;
      body.auto_highlights = assemblyaiOptions.autoHighlights ?? undefined;
      body.boost_param = (assemblyaiOptions.boostParam as never) ?? undefined;
      body.content_safety = assemblyaiOptions.contentSafety ?? undefined;
      body.content_safety_confidence =
        assemblyaiOptions.contentSafetyConfidence ?? undefined;
      body.custom_spelling =
        (assemblyaiOptions.customSpelling as never) ?? undefined;
      body.disfluencies = assemblyaiOptions.disfluencies ?? undefined;
      body.entity_detection = assemblyaiOptions.entityDetection ?? undefined;
      body.filter_profanity = assemblyaiOptions.filterProfanity ?? undefined;
      body.format_text = assemblyaiOptions.formatText ?? undefined;
      body.iab_categories = assemblyaiOptions.iabCategories ?? undefined;
      body.language_code =
        (assemblyaiOptions.languageCode as never) ?? undefined;
      body.language_confidence_threshold =
        assemblyaiOptions.languageConfidenceThreshold ?? undefined;
      body.language_detection =
        assemblyaiOptions.languageDetection ?? undefined;
      body.multichannel = assemblyaiOptions.multichannel ?? undefined;
      body.punctuate = assemblyaiOptions.punctuate ?? undefined;
      body.redact_pii = assemblyaiOptions.redactPii ?? undefined;
      body.redact_pii_audio = assemblyaiOptions.redactPiiAudio ?? undefined;
      body.redact_pii_audio_quality =
        (assemblyaiOptions.redactPiiAudioQuality as never) ?? undefined;
      body.redact_pii_policies =
        (assemblyaiOptions.redactPiiPolicies as never) ?? undefined;
      body.redact_pii_sub =
        (assemblyaiOptions.redactPiiSub as never) ?? undefined;
      body.sentiment_analysis =
        assemblyaiOptions.sentimentAnalysis ?? undefined;
      body.speaker_labels = assemblyaiOptions.speakerLabels ?? undefined;
      body.speakers_expected = assemblyaiOptions.speakersExpected ?? undefined;
      body.speech_threshold = assemblyaiOptions.speechThreshold ?? undefined;
      body.summarization = assemblyaiOptions.summarization ?? undefined;
      body.summary_model =
        (assemblyaiOptions.summaryModel as never) ?? undefined;
      body.summary_type = (assemblyaiOptions.summaryType as never) ?? undefined;
      body.webhook_auth_header_name =
        assemblyaiOptions.webhookAuthHeaderName ?? undefined;
      body.webhook_auth_header_value =
        assemblyaiOptions.webhookAuthHeaderValue ?? undefined;
      body.webhook_url = assemblyaiOptions.webhookUrl ?? undefined;
      body.word_boost = assemblyaiOptions.wordBoost ?? undefined;
      body.keyterms_prompt = assemblyaiOptions.keytermsPrompt ?? undefined;
      body.prompt = assemblyaiOptions.prompt ?? undefined;
      body.temperature = assemblyaiOptions.temperature ?? undefined;
      body.remove_audio_tags = assemblyaiOptions.removeAudioTags ?? undefined;
      body.domain = assemblyaiOptions.domain ?? undefined;
      body.redact_pii_return_unredacted =
        assemblyaiOptions.redactPiiReturnUnredacted ?? undefined;
      body.redact_static_entities =
        assemblyaiOptions.redactStaticEntities ?? undefined;

      if (assemblyaiOptions.speakerOptions) {
        body.speaker_options = {
          min_speakers_expected:
            assemblyaiOptions.speakerOptions.minSpeakersExpected ?? undefined,
          max_speakers_expected:
            assemblyaiOptions.speakerOptions.maxSpeakersExpected ?? undefined,
        };
      }

      if (assemblyaiOptions.languageDetectionOptions) {
        body.language_detection_options = {
          expected_languages:
            assemblyaiOptions.languageDetectionOptions.expectedLanguages ??
            undefined,
          fallback_language:
            assemblyaiOptions.languageDetectionOptions.fallbackLanguage ??
            undefined,
          code_switching:
            assemblyaiOptions.languageDetectionOptions.codeSwitching ??
            undefined,
          code_switching_confidence_threshold:
            assemblyaiOptions.languageDetectionOptions
              .codeSwitchingConfidenceThreshold ?? undefined,
        };
      }

      if (assemblyaiOptions.redactPiiAudioOptions) {
        body.redact_pii_audio_options = {
          return_redacted_no_speech_audio:
            assemblyaiOptions.redactPiiAudioOptions
              .returnRedactedNoSpeechAudio ?? undefined,
          override_audio_redaction_method:
            assemblyaiOptions.redactPiiAudioOptions
              .overrideAudioRedactionMethod ?? undefined,
        };
      }

      const deprecatedBoostOptions: string[] = [];
      if (assemblyaiOptions.wordBoost != null) {
        deprecatedBoostOptions.push('wordBoost');
      }
      if (assemblyaiOptions.boostParam != null) {
        deprecatedBoostOptions.push('boostParam');
      }
      if (deprecatedBoostOptions.length > 0) {
        warnings.push({
          type: 'deprecated',
          setting: deprecatedBoostOptions.join(', '),
          message:
            "'wordBoost' and 'boostParam' are deprecated and are rejected by 'assemblyai-stt-3-7' and 'universal-3-5-pro'. Use 'keytermsPrompt' instead.",
        });
      }

      // The following options only take effect alongside a prerequisite
      // option; without it AssemblyAI either rejects the request (400) or
      // silently ignores the option. Warn rather than mutate user input.
      if (
        (assemblyaiOptions.redactPiiReturnUnredacted != null ||
          assemblyaiOptions.redactStaticEntities != null) &&
        !assemblyaiOptions.redactPii
      ) {
        warnings.push({
          type: 'other',
          message:
            "'redactPiiReturnUnredacted' and 'redactStaticEntities' require 'redactPii' to be enabled; AssemblyAI rejects the request otherwise.",
        });
      }
      if (
        assemblyaiOptions.redactPiiAudioOptions != null &&
        !assemblyaiOptions.redactPiiAudio
      ) {
        warnings.push({
          type: 'other',
          message:
            "'redactPiiAudioOptions' only applies when 'redactPiiAudio' is enabled; it is otherwise ignored.",
        });
      }
      if (
        assemblyaiOptions.languageCode != null &&
        assemblyaiOptions.languageDetection
      ) {
        warnings.push({
          type: 'other',
          message:
            "'languageDetection' cannot be combined with an explicit 'languageCode'; AssemblyAI rejects requests that set both.",
        });
      }
    }

    return {
      body,
      warnings,
    };
  }

  /**
   * Polls the given transcript until we have a status other than `processing` or `queued`.
   *
   * @see https://www.assemblyai.com/docs/getting-started/transcribe-an-audio-file#step-33
   */
  private async waitForCompletion(
    transcriptId: string,
    headers: Record<string, string | undefined> | undefined,
    abortSignal?: AbortSignal,
  ): Promise<{
    transcript: z.infer<typeof assemblyaiTranscriptionResponseSchema>;
    rawTranscript: unknown;
    responseHeaders: Record<string, string> | undefined;
  }> {
    const pollingInterval =
      this.config.pollingInterval ?? this.POLLING_INTERVAL_MS;

    while (true) {
      if (abortSignal?.aborted) {
        throw new Error('Transcription request was aborted');
      }

      const {
        value: transcript,
        rawValue: rawTranscript,
        responseHeaders,
      } = await getFromApi({
        url: this.config.url({
          path: `/v2/transcript/${transcriptId}`,
          modelId: this.modelId,
        }),
        validateUrl: false,
        headers: combineHeaders(await resolve(this.config.headers), headers),
        failedResponseHandler: assemblyaiFailedResponseHandler,
        successfulResponseHandler: createJsonResponseHandler(
          assemblyaiTranscriptionResponseSchema,
        ),
        abortSignal,
        fetch: this.config.fetch,
      });

      if (transcript.status === 'completed') {
        return {
          transcript,
          rawTranscript,
          responseHeaders,
        };
      }

      if (transcript.status === 'error') {
        throw new Error(
          `Transcription failed: ${transcript.error ?? 'Unknown error'}`,
        );
      }

      await new Promise(resolve => setTimeout(resolve, pollingInterval));
    }
  }

  private async doDictationGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const assemblyaiOptions = await parseProviderOptions({
      provider: 'assemblyai',
      providerOptions: options.providerOptions,
      schema: assemblyaiTranscriptionModelOptionsSchema,
    });
    const warnings: SharedV4Warning[] = [];

    // Iterate the parsed options instead of the raw input so caller-invented
    // option names never reach warning text that the AI SDK logs verbatim.
    for (const [option, value] of Object.entries(assemblyaiOptions ?? {})) {
      if (option !== 'dictation' && value != null) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.assemblyai.${option}`,
          details: `AssemblyAI dictation transcription does not support ${option}; use providerOptions.assemblyai.dictation.`,
        });
      }
    }

    const config = buildDictationConfig(
      assemblyaiOptions?.dictation ?? undefined,
    );
    const formData = buildDictationFormData({
      audio: options.audio,
      mediaType: options.mediaType,
      config,
    });

    const {
      value: dictationResponse,
      rawValue: rawResponse,
      responseHeaders,
    } = await postFormDataToApi({
      url: this.config.url({
        path: '/v1/transcribe/live',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      formData,
      failedResponseHandler: assemblyaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        assemblyaiDictationResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    return {
      text: dictationResponse.llm_response ?? dictationResponse.text,
      segments: [],
      language: undefined,
      durationInSeconds:
        dictationResponse.audio_duration_ms != null
          ? dictationResponse.audio_duration_ms / 1000
          : undefined,
      warnings,
      providerMetadata: buildDictationProviderMetadata(
        dictationResponse,
        rawResponse,
      ),
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
    };
  }

  async doGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    if (isStreamingTranscriptionModelId(this.modelId)) {
      throw new UnsupportedFunctionalityError({
        functionality: `non-streaming transcription with ${this.modelId}`,
      });
    }

    if (isDictationTranscriptionModelId(this.modelId)) {
      return this.doDictationGenerate(options);
    }

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    // The upload endpoint takes the raw file, so a base64 string is decoded.
    const audio =
      typeof options.audio === 'string'
        ? convertBase64ToUint8Array(options.audio)
        : options.audio;

    const { value: uploadResponse } = await postToApi({
      url: this.config.url({
        path: '/v2/upload',
        modelId: '',
      }),
      headers: {
        'Content-Type': 'application/octet-stream',
        ...combineHeaders(await resolve(this.config.headers), options.headers),
      },
      body: {
        content: audio,
        values: audio,
      },
      failedResponseHandler: assemblyaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        assemblyaiUploadResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const { body, warnings } = await this.getArgs(options);

    const { value: submitResponse } = await postJsonToApi({
      url: this.config.url({
        path: '/v2/transcript',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: {
        ...body,
        audio_url: uploadResponse.upload_url,
      },
      failedResponseHandler: assemblyaiFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        assemblyaiSubmitResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const { transcript, rawTranscript, responseHeaders } =
      await this.waitForCompletion(
        submitResponse.id,
        options.headers,
        options.abortSignal,
      );

    // Surface diarization and audio-intelligence results that the AI SDK's
    // `segments` shape can't represent, keyed under `assemblyai`. Presence is
    // gated on the parsed transcript, but values are taken from the raw
    // response so no fields are stripped by the schema.
    //
    // NOTE: timings inside these objects (e.g. `utterances[].start`) are in
    // milliseconds, matching the AssemblyAI API — unlike the top-level
    // `segments`, whose `startSecond`/`endSecond` are in seconds.
    const raw = (rawTranscript ?? {}) as Record<string, unknown>;
    const assemblyaiMetadata: Record<string, unknown> = {};
    if (transcript.utterances != null) {
      assemblyaiMetadata.utterances = raw.utterances;
    }
    if (transcript.sentiment_analysis_results != null) {
      assemblyaiMetadata.sentimentAnalysisResults =
        raw.sentiment_analysis_results;
    }
    if (transcript.entities != null) {
      assemblyaiMetadata.entities = raw.entities;
    }
    if (transcript.content_safety_labels != null) {
      assemblyaiMetadata.contentSafetyLabels = raw.content_safety_labels;
    }
    if (transcript.iab_categories_result != null) {
      assemblyaiMetadata.iabCategoriesResult = raw.iab_categories_result;
    }
    if (transcript.auto_highlights_result != null) {
      assemblyaiMetadata.autoHighlightsResult = raw.auto_highlights_result;
    }

    const lastWordEndMs = transcript.words?.at(-1)?.end;

    return {
      text: transcript.text ?? '',
      // AssemblyAI returns word timings in milliseconds; the AI SDK reports
      // segment timings in seconds.
      segments:
        transcript.words?.map(word => ({
          text: word.text,
          startSecond: word.start / 1000,
          endSecond: word.end / 1000,
        })) ?? [],
      language: transcript.language_code ?? undefined,
      durationInSeconds:
        transcript.audio_duration ??
        (lastWordEndMs != null ? lastWordEndMs / 1000 : undefined),
      warnings,
      ...(Object.keys(assemblyaiMetadata).length > 0 && {
        providerMetadata: {
          assemblyai: assemblyaiMetadata,
        } as SharedV4ProviderMetadata,
      }),
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders, // Headers from final GET request
        body: rawTranscript, // Full raw response from final GET request
      },
    };
  }

  async doStream(
    options: TranscriptionModelV4StreamOptions,
  ): Promise<
    Awaited<ReturnType<NonNullable<TranscriptionModelV4['doStream']>>>
  > {
    if (!isStreamingTranscriptionModelId(this.modelId)) {
      throw new UnsupportedFunctionalityError({
        functionality: `streaming transcription with ${this.modelId}`,
      });
    }

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const assemblyaiOptions = await parseProviderOptions({
      provider: 'assemblyai',
      providerOptions: options.providerOptions,
      schema: assemblyaiTranscriptionModelOptionsSchema,
    });
    const warnings: SharedV4Warning[] = [];

    // Iterate the parsed options instead of the raw input: `parseProviderOptions`
    // drops unknown keys, so caller-invented option names (which may contain
    // control characters) never reach warning text that the AI SDK logs
    // verbatim.
    for (const [option, value] of Object.entries(assemblyaiOptions ?? {})) {
      if (option !== 'streaming' && value != null) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.assemblyai.${option}`,
          details: `AssemblyAI streaming transcription does not support ${option}; use providerOptions.assemblyai.streaming.`,
        });
      }
    }

    const { requestConfig } = getAssemblyAITranscriptionModelEntry(
      this.modelId,
    );
    if (requestConfig.transcription.replacementWarning != null) {
      warnings.push({
        type: 'other',
        message: `${requestConfig.transcription.replacementWarning} See https://www.assemblyai.com/docs/streaming/select-the-speech-model`,
      });
    }

    const audioFormat = getAssemblyAIStreamingAudioFormat(
      options.inputAudioFormat,
    );
    const url = buildAssemblyAIStreamingUrl({
      baseUrl: this.config.url({ path: '/v3/ws', modelId: this.modelId }),
      modelId: this.modelId,
      audioFormat,
      streamingOptions: assemblyaiOptions?.streaming ?? undefined,
    });

    return {
      request: { body: url.toString() },
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
      },
      stream: createAssemblyAIStreamingTranscriptionStream({
        abortSignal: options.abortSignal,
        audio: options.audio,
        audioFormat,
        headers: combineHeaders(
          await resolve(this.config.headers),
          options.headers,
        ),
        includeRawChunks: options.includeRawChunks,
        url,
        warnings,
        webSocket: this.config.webSocket,
      }),
    };
  }
}

const assemblyaiUploadResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      upload_url: z.string(),
    }),
  ),
);

const assemblyaiSubmitResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string(),
      status: z.enum(['queued', 'processing', 'completed', 'error']),
    }),
  ),
);

const assemblyaiWordSchema = z.object({
  start: z.number(),
  end: z.number(),
  text: z.string(),
  confidence: z.number().nullish(),
  // Speaker label (e.g. 'A', 'B') when speaker diarization is enabled, else null.
  speaker: z.string().nullish(),
  channel: z.string().nullish(),
});

const assemblyaiTranscriptionResponseSchema = z.object({
  id: z.string(),
  status: z.enum(['queued', 'processing', 'completed', 'error']),
  text: z.string().nullish(),
  language_code: z.string().nullish(),
  speech_model_used: z.string().nullish(),
  words: z.array(assemblyaiWordSchema).nullish(),
  // Speaker-diarized utterances (present when `speaker_labels` is enabled).
  utterances: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        text: z.string(),
        confidence: z.number().nullish(),
        speaker: z.string().nullish(),
        channel: z.string().nullish(),
        words: z.array(assemblyaiWordSchema).nullish(),
      }),
    )
    .nullish(),
  // Audio-intelligence results, present only when the matching feature is
  // enabled. Kept intentionally permissive (the full structures are also
  // available on the raw `response.body`).
  sentiment_analysis_results: z
    .array(
      z.object({
        text: z.string(),
        start: z.number().nullish(),
        end: z.number().nullish(),
        sentiment: z.string(),
        confidence: z.number().nullish(),
        speaker: z.string().nullish(),
      }),
    )
    .nullish(),
  entities: z
    .array(
      z.object({
        entity_type: z.string(),
        text: z.string(),
        start: z.number().nullish(),
        end: z.number().nullish(),
      }),
    )
    .nullish(),
  content_safety_labels: z.record(z.string(), z.any()).nullish(),
  iab_categories_result: z.record(z.string(), z.any()).nullish(),
  auto_highlights_result: z.record(z.string(), z.any()).nullish(),
  audio_duration: z.number().nullish(),
  error: z.string().nullish(),
});
