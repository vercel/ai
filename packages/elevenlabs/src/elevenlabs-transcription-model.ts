import { getElevenLabsTranscriptionModelEntry } from './elevenlabs-model-catalog';
import {
  APICallError,
  InvalidArgumentError,
  type JSONObject,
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
  convertToBase64,
  connectToWebSocket,
  createJsonResponseHandler,
  mediaTypeToExtension,
  parseProviderOptions,
  postFormDataToApi,
  safeParseJSON,
  serializeModelOptions,
  toWebSocketUrl,
  waitForWebSocketBufferDrain,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type WebSocketConnection,
  type WebSocketLike,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { ElevenLabsConfig } from './elevenlabs-config';
import { elevenlabsFailedResponseHandler } from './elevenlabs-error';
import {
  elevenLabsTranscriptionModelOptionsSchema,
  type ElevenLabsTranscriptionModelOptions,
} from './elevenlabs-transcription-model-options';
import type { ElevenLabsTranscriptionModelId } from './elevenlabs-transcription-options';
import type { ElevenLabsTranscriptionAPITypes } from './elevenlabs-api-types';
import type {
  ElevenLabsRealtimeTranscriptionWord,
  ElevenLabsStreamingTranscriptionProviderMetadata,
} from './elevenlabs-transcription-provider-metadata';

// A realtime word as received; `characters` (null on diarized words) is
// dropped before it is stored.
type ElevenLabsRealtimeTranscriptionEventWord =
  ElevenLabsRealtimeTranscriptionWord & { characters?: unknown };

type ElevenLabsRealtimeTranscriptionEvent = {
  message_type?: string;
  session_id?: string;
  segment_index?: number;
  text?: string;
  language_code?: string | null;
  words?: Array<ElevenLabsRealtimeTranscriptionEventWord> | null;
  entities?:
    | NonNullable<
        ElevenLabsStreamingTranscriptionProviderMetadata['elevenlabs']['committedTranscriptEntities']
      >[number]['entities']
    | null;
  redacted_text?: string;
  edited_text?: string;
  from_speaker_id?: string;
  to_speaker_id?: string;
  turn_probability?: number;
  warning?: string;
  error?: string;
};

const elevenLabsRealtimeErrorTypes = new Set([
  'auth_error',
  'chunk_size_exceeded',
  'commit_throttled',
  'error',
  'input_error',
  'insufficient_audio_activity',
  'invalid_request',
  'queue_overflow',
  'quota_exceeded',
  'rate_limited',
  'resource_exhausted',
  'session_time_limit_exceeded',
  'transcriber_error',
  'unaccepted_terms',
]);

const elevenLabsLateFinalizationErrorTypes = new Set([
  'commit_throttled',
  'input_error',
  'insufficient_audio_activity',
]);

// Error types that ElevenLabs describes as capacity limits or server-side
// failures, where the same request can succeed later. Like a 5xx response,
// the generic error is retryable.
const elevenLabsRetryableRealtimeErrorTypes = new Set([
  'error',
  'queue_overflow',
  'rate_limited',
  'resource_exhausted',
  'transcriber_error',
]);

const finalCommitGracePeriodMs = 250;

// Diarized, entity, redacted, and edited transcripts follow their committed
// transcript as separate events. An edit that cannot be produced is never
// sent, so the wait for the final commit's events is bounded.
const followUpEventTimeoutMs = 5000;

function isRealtimeTranscriptionModelId(modelId: string): boolean {
  return getElevenLabsTranscriptionModelEntry(modelId).capabilities
    .transcription.streaming;
}

interface ElevenLabsTranscriptionModelConfig extends ElevenLabsConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

export class ElevenLabsTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: ElevenLabsTranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: ElevenLabsTranscriptionModelId;
    config: ElevenLabsTranscriptionModelConfig;
  }) {
    return new ElevenLabsTranscriptionModel(options.modelId, options.config);
  }

  constructor(
    readonly modelId: ElevenLabsTranscriptionModelId,
    private readonly config: ElevenLabsTranscriptionModelConfig,
  ) {}

  private async getArgs({
    audio,
    mediaType,
    providerOptions,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    // Parse provider options
    const elevenlabsOptions = await parseProviderOptions({
      provider: 'elevenlabs',
      providerOptions,
      schema: elevenLabsTranscriptionModelOptionsSchema,
    });

    if (elevenlabsOptions?.streaming != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.elevenlabs.streaming',
        details:
          'ElevenLabs batch transcription does not support streaming options.',
      });
    }

    // A listed model whose catalog row marks an option unsupported gets a
    // warning and the option is not sent (ElevenLabs answers it with
    // `invalid_parameters`). Unlisted model ids send it unchanged.
    const optionSupport = getElevenLabsTranscriptionModelEntry(this.modelId)
      .providerOptions.transcription;
    const isUnsupported = (
      name: 'numbersFormat' | 'secondaryLanguageCodes',
      value: unknown,
    ) => {
      if (
        value == null ||
        (Array.isArray(value) && value.length === 0) ||
        optionSupport[name] !== false
      ) {
        return false;
      }
      warnings.push({
        type: 'unsupported',
        feature: `providerOptions.elevenlabs.${name}`,
        details: `${this.modelId} does not support ${name}, so it was not sent.`,
      });
      return true;
    };
    const numbersFormat = isUnsupported(
      'numbersFormat',
      elevenlabsOptions?.numbersFormat,
    )
      ? undefined
      : (elevenlabsOptions?.numbersFormat ?? undefined);
    const secondaryLanguageCodes = isUnsupported(
      'secondaryLanguageCodes',
      elevenlabsOptions?.secondaryLanguageCodes,
    )
      ? []
      : (elevenlabsOptions?.secondaryLanguageCodes ?? []);

    // Create form data with base fields
    const formData = new FormData();
    formData.append('model_id', this.modelId);

    // ElevenLabs accepts exactly one of `file` or `source_url`.
    const sourceUrl = elevenlabsOptions?.sourceUrl;
    if (sourceUrl != null) {
      formData.append('source_url', sourceUrl);

      if (audio.length > 0) {
        warnings.push({
          type: 'other',
          message:
            'ElevenLabs transcribes providerOptions.elevenlabs.sourceUrl; the audio input was ignored.',
        });
      }
    } else {
      const blob =
        audio instanceof Uint8Array
          ? new Blob([audio as Uint8Array<ArrayBuffer>])
          : new Blob([convertBase64ToUint8Array(audio)]);
      const fileExtension = mediaTypeToExtension(mediaType);
      formData.append(
        'file',
        new File([blob], 'audio', { type: mediaType }),
        `audio.${fileExtension}`,
      );
    }

    formData.append('diarize', String(elevenlabsOptions?.diarize ?? true));

    // ElevenLabs reads list fields as repeated form fields.
    for (const languageCode of secondaryLanguageCodes) {
      formData.append('secondary_language_codes', languageCode);
    }

    // Add provider-specific options
    if (elevenlabsOptions) {
      const transcriptionModelOptions: ElevenLabsTranscriptionAPITypes = {
        language_code: elevenlabsOptions.languageCode ?? undefined,
        tag_audio_events: elevenlabsOptions.tagAudioEvents ?? undefined,
        num_speakers: elevenlabsOptions.numSpeakers ?? undefined,
        timestamps_granularity:
          elevenlabsOptions.timestampsGranularity ?? undefined,
        file_format: elevenlabsOptions.fileFormat ?? undefined,
        numbers_format: numbersFormat,
      };

      for (const key in transcriptionModelOptions) {
        const value =
          transcriptionModelOptions[
            key as keyof ElevenLabsTranscriptionAPITypes
          ];
        if (value !== undefined) {
          formData.append(key, String(value));
        }
      }
    }

    return {
      formData,
      warnings,
    };
  }

  async doGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    if (isRealtimeTranscriptionModelId(this.modelId)) {
      throw new UnsupportedFunctionalityError({
        functionality: `non-streaming transcription with ${this.modelId}`,
      });
    }

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { formData, warnings } = await this.getArgs(options);

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postFormDataToApi({
      url: this.config.url({
        path: '/v1/speech-to-text',
        modelId: this.modelId,
      }),
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      formData,
      failedResponseHandler: elevenlabsFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        elevenlabsTranscriptionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // ElevenLabs reports the credits the request used in its character-cost
    // header; credits were formerly called characters.
    const creditsHeader = responseHeaders?.['character-cost'];
    const credits =
      creditsHeader != null && creditsHeader !== ''
        ? Number(creditsHeader)
        : undefined;

    return {
      text: response.text,
      segments:
        response.words?.map(word => ({
          text: word.text,
          startSecond: word.start ?? 0,
          endSecond: word.end ?? 0,
        })) ?? [],
      language: response.language_code,
      durationInSeconds:
        response.audio_duration_secs ??
        response.words?.at(-1)?.end ??
        undefined,
      warnings,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
      ...(credits != null &&
        Number.isFinite(credits) && { usage: { credits } }),
      providerMetadata: {
        elevenlabs: {
          ...(response.words != null && { words: response.words }),
          languageProbability: response.language_probability,
          ...(response.transcription_id != null && {
            transcriptionId: response.transcription_id,
          }),
        },
      },
    };
  }

  async doStream(
    options: TranscriptionModelV4StreamOptions,
  ): Promise<
    Awaited<ReturnType<NonNullable<TranscriptionModelV4['doStream']>>>
  > {
    if (!isRealtimeTranscriptionModelId(this.modelId)) {
      throw new UnsupportedFunctionalityError({
        functionality: `streaming transcription with ${this.modelId}`,
      });
    }

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const elevenLabsOptions = await parseProviderOptions({
      provider: 'elevenlabs',
      providerOptions: options.providerOptions,
      schema: elevenLabsTranscriptionModelOptionsSchema,
    });
    const streamingOptions = elevenLabsOptions?.streaming ?? undefined;
    const warnings: SharedV4Warning[] = [];

    const rawElevenLabsOptions = options.providerOptions?.elevenlabs ?? {};
    for (const option of [
      'diarize',
      'fileFormat',
      'numSpeakers',
      'numbersFormat',
      'secondaryLanguageCodes',
      'tagAudioEvents',
      'timestampsGranularity',
    ]) {
      if (
        rawElevenLabsOptions[option as keyof typeof rawElevenLabsOptions] !=
        null
      ) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.elevenlabs.${option}`,
          details:
            option === 'diarize'
              ? 'ElevenLabs realtime transcription does not support diarize. Realtime diarization is providerOptions.elevenlabs.streaming.diarize, on the realtime models that support it.'
              : option === 'secondaryLanguageCodes'
                ? 'ElevenLabs realtime transcription reads secondary languages from providerOptions.elevenlabs.streaming.secondaryLanguages.'
                : `ElevenLabs realtime transcription does not support ${option}.`,
        });
      }
    }

    // ElevenLabs documents filter_background_audio as incompatible with
    // include_timestamps. Language detection is delivered on the same
    // timestamp-bearing event, so it also requires include_timestamps here.
    // https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
    if (
      streamingOptions?.filterBackgroundAudio === true &&
      (streamingOptions.includeTimestamps === true ||
        streamingOptions.includeLanguageDetection === true)
    ) {
      throw new InvalidArgumentError({
        argument: 'providerOptions',
        message:
          'providerOptions.elevenlabs.streaming.filterBackgroundAudio cannot be combined with includeTimestamps or includeLanguageDetection',
      });
    }

    // ElevenLabs closes the connection with `invalid_request` when a model
    // that does not predict turns gets `commit_strategy=turn_prediction`.
    if (
      streamingOptions?.commitStrategy === 'turn_prediction' &&
      getElevenLabsTranscriptionModelEntry(this.modelId).capabilities
        .transcription.turnPrediction === false
    ) {
      throw new InvalidArgumentError({
        argument: 'providerOptions',
        message: `providerOptions.elevenlabs.streaming.commitStrategy 'turn_prediction' is not supported by ${this.modelId}. Use 'vad' or 'manual'.`,
      });
    }

    const inputFormat = getElevenLabsRealtimeAudioFormat(
      options.inputAudioFormat,
    );
    const url = buildElevenLabsRealtimeTranscriptionUrl({
      baseUrl: toWebSocketUrl(
        this.config.url({
          path: '/v1/speech-to-text/realtime',
          modelId: this.modelId,
        }),
      ),
      inputFormat: inputFormat.audioFormat,
      languageCode: elevenLabsOptions?.languageCode ?? undefined,
      modelId: this.modelId,
      streamingOptions,
    });

    return {
      request: { body: url.toString() },
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
      },
      stream: createElevenLabsRealtimeTranscriptionStream({
        abortSignal: options.abortSignal,
        audio: options.audio,
        headers: combineHeaders(
          await resolve(this.config.headers),
          options.headers,
        ),
        includeLanguageDetection:
          streamingOptions?.includeLanguageDetection === true,
        followUpEvents: {
          diarizedTranscripts: url.searchParams.get('diarize') === 'true',
          committedTranscriptEntities: url.searchParams.has('entity_detection'),
          redactedTranscripts: url.searchParams.has('entity_redaction'),
          editedTranscripts: url.searchParams.has('transcript_edit'),
        },
        includeRawChunks: options.includeRawChunks,
        includeTimestamps: streamingOptions?.includeTimestamps === true,
        language: elevenLabsOptions?.languageCode ?? undefined,
        previousText: streamingOptions?.previousText ?? undefined,
        sampleRate: inputFormat.sampleRate,
        url,
        warnings,
        webSocket: this.config.webSocket,
      }),
    };
  }
}

function getElevenLabsRealtimeAudioFormat(
  inputAudioFormat: TranscriptionModelV4StreamOptions['inputAudioFormat'],
): { audioFormat: string; sampleRate: number } {
  const type = inputAudioFormat.type.toLowerCase();
  const rate = inputAudioFormat.rate;

  if (type === 'audio/pcmu') {
    if (rate != null && rate !== 8000) {
      throw new InvalidArgumentError({
        argument: 'inputAudioFormat',
        message: 'ElevenLabs only supports audio/pcmu at 8000 Hz',
      });
    }
    return { audioFormat: 'ulaw_8000', sampleRate: 8000 };
  }

  const supportedPcmRates = [8000, 16000, 22050, 24000, 44100, 48000];
  const pcmRate = rate ?? 16000;
  if (type !== 'audio/pcm' || !supportedPcmRates.includes(pcmRate)) {
    throw new InvalidArgumentError({
      argument: 'inputAudioFormat',
      message:
        'ElevenLabs realtime transcription supports audio/pcm at 8000, 16000, 22050, 24000, 44100, or 48000 Hz, and audio/pcmu at 8000 Hz',
    });
  }

  return { audioFormat: `pcm_${pcmRate}`, sampleRate: pcmRate };
}

function buildElevenLabsRealtimeTranscriptionUrl({
  baseUrl,
  inputFormat,
  languageCode,
  modelId,
  streamingOptions,
}: {
  baseUrl: URL;
  inputFormat: string;
  languageCode: string | undefined;
  modelId: string;
  streamingOptions:
    | NonNullable<ElevenLabsTranscriptionModelOptions['streaming']>
    | undefined;
}): URL {
  const url = new URL(baseUrl);
  url.searchParams.set('model_id', modelId);
  url.searchParams.set('audio_format', inputFormat);
  const includeDetailedCommit =
    streamingOptions?.includeTimestamps === true ||
    streamingOptions?.includeLanguageDetection === true;

  const parameters = {
    commit_strategy: streamingOptions?.commitStrategy,
    diarize: streamingOptions?.diarize,
    enable_logging: streamingOptions?.enableLogging,
    entity_redaction_mode: streamingOptions?.entityRedactionMode,
    filter_background_audio: streamingOptions?.filterBackgroundAudio,
    include_language_detection: streamingOptions?.includeLanguageDetection,
    include_timestamps: includeDetailedCommit
      ? true
      : streamingOptions?.includeTimestamps,
    language_code: languageCode,
    min_silence_duration_ms: streamingOptions?.minSilenceDurationMs,
    min_speech_duration_ms: streamingOptions?.minSpeechDurationMs,
    multilang_mode: streamingOptions?.multilangMode,
    no_verbatim: streamingOptions?.noVerbatim,
    transcript_edit: streamingOptions?.transcriptEdit,
    vad_silence_threshold_secs: streamingOptions?.vadSilenceThresholdSecs,
    vad_threshold: streamingOptions?.vadThreshold,
  };
  for (const [key, value] of Object.entries(parameters)) {
    if (value != null) {
      url.searchParams.set(key, String(value));
    }
  }
  for (const keyterm of streamingOptions?.keyterms ?? []) {
    url.searchParams.append('keyterms', keyterm);
  }
  for (const secondaryLanguage of streamingOptions?.secondaryLanguages ?? []) {
    url.searchParams.append('secondary_languages', secondaryLanguage);
  }
  for (const entity of [streamingOptions?.entityDetection ?? []].flat()) {
    url.searchParams.append('entity_detection', entity);
  }
  for (const entity of [streamingOptions?.entityRedaction ?? []].flat()) {
    url.searchParams.append('entity_redaction', entity);
  }

  return url;
}

function createElevenLabsRealtimeTranscriptionStream({
  abortSignal,
  audio,
  followUpEvents,
  headers,
  includeLanguageDetection,
  includeRawChunks,
  includeTimestamps,
  language,
  previousText,
  sampleRate,
  url,
  warnings,
  webSocket,
}: {
  abortSignal: AbortSignal | undefined;
  audio: ReadableStream<Uint8Array | string>;
  followUpEvents: {
    diarizedTranscripts: boolean;
    committedTranscriptEntities: boolean;
    redactedTranscripts: boolean;
    editedTranscripts: boolean;
  };
  headers: Record<string, string | undefined>;
  includeLanguageDetection: boolean;
  includeRawChunks: boolean | undefined;
  includeTimestamps: boolean;
  language: string | undefined;
  previousText: string | undefined;
  sampleRate: number;
  url: URL;
  warnings: SharedV4Warning[];
  webSocket: ElevenLabsConfig['webSocket'];
}) {
  let finished = false;
  let cleanup: (closeCode?: number) => void = () => {};

  return new ReadableStream({
    start: controller => {
      let audioReader:
        | ReadableStreamDefaultReader<Uint8Array | string>
        | undefined;
      let connection: WebSocketConnection | undefined;
      let detectedLanguage = language;
      let endOfInput = false;
      let finalCommitGracePeriod: ReturnType<typeof setTimeout> | undefined;
      let receivedPostInputCommit = false;
      let segmentIndex = 0;
      let sessionId: string | undefined;
      let committedEventCount = 0;
      let nonEmptyCommittedEventCount = 0;
      let followUpEventDeadline: number | undefined;
      let committedEventsAtEndOfInput = 0;
      let finalCommitEventCount: number | undefined;
      let timestampedCommitCount = 0;
      // committed_transcript events still waiting for their timestamped event.
      let unpairedCommitCount = 0;
      const expectDetailedCommit =
        includeTimestamps || includeLanguageDetection;
      const finalSegments: Array<{
        text: string;
        startSecond: number;
        endSecond: number;
      }> = [];
      const finalTexts: string[] = [];
      const diarizedTranscripts: Array<{
        segment_index: number | undefined;
        text: string;
        words: Array<ElevenLabsRealtimeTranscriptionWord>;
      }> = [];
      type Metadata =
        ElevenLabsStreamingTranscriptionProviderMetadata['elevenlabs'];
      const committedTranscriptsWithTimestamps: NonNullable<
        Metadata['committedTranscriptsWithTimestamps']
      > = [];
      const providerWarnings: string[] = [];
      const committedTranscriptEntities: NonNullable<
        Metadata['committedTranscriptEntities']
      > = [];
      const redactedTranscripts: NonNullable<Metadata['redactedTranscripts']> =
        [];
      const editedTranscripts: NonNullable<Metadata['editedTranscripts']> = [];

      // The wait after the final commit is for every commit's redacted
      // transcript, which finish() requires, and for the final commit's own
      // entity and edited events. These carry no segment index, so they are
      // matched by text and counted per text: the final commit is the k-th
      // commit with its text, and its event of a kind has arrived once k
      // events of that kind carry that text. ElevenLabs may send no edit for
      // an earlier segment, and sends none of these for a commit without text.
      const commitTextCounts = new Map<string, number>();
      const followUpTextCounts = {
        committedTranscriptEntities: new Map<string, number>(),
        editedTranscripts: new Map<string, number>(),
      };
      let lastCommitText: string | undefined;
      const committedText = (text: string) => {
        lastCommitText = text;
        commitTextCounts.set(text, (commitTextCounts.get(text) ?? 0) + 1);
      };
      const isPending = (kind: keyof typeof followUpTextCounts) =>
        followUpEvents[kind] &&
        lastCommitText != null &&
        (followUpTextCounts[kind].get(lastCommitText) ?? 0) <
          (commitTextCounts.get(lastCommitText) ?? 0);
      const hasPendingFollowUpEvents = () =>
        isPending('committedTranscriptEntities') ||
        (followUpEvents.redactedTranscripts &&
          redactedTranscripts.length < nonEmptyCommittedEventCount) ||
        isPending('editedTranscripts');

      cleanup = (closeCode?: number) => {
        clearTimeout(finalCommitGracePeriod);
        if (audioReader != null) {
          void audioReader.cancel().catch(() => {});
        } else {
          void audio.cancel().catch(() => {});
        }
        connection?.close(closeCode);
      };

      const finishWithError = (error: unknown) => {
        if (finished) return;
        finished = true;
        cleanup();
        controller.error(error);
      };

      const finish = () => {
        if (finished) return;
        // ElevenLabs sends a redacted transcript for every commit with text,
        // even with nothing to redact. Without one, the caller would get only
        // the unredacted text, so the stream fails instead.
        if (
          followUpEvents.redactedTranscripts &&
          redactedTranscripts.length < nonEmptyCommittedEventCount
        ) {
          finishWithError(
            new Error(
              'ElevenLabs realtime transcription ended without a redacted transcript for every committed transcript, so the result is not returned unredacted.',
            ),
          );
          return;
        }
        finished = true;
        const metadata: Metadata = {
          ...(sessionId != null && { sessionId }),
          ...(providerWarnings.length > 0 && { warnings: providerWarnings }),
          ...(includeLanguageDetection && {
            committedTranscriptsWithTimestamps,
          }),
          ...(followUpEvents.diarizedTranscripts && {
            diarizedTranscripts: diarizedTranscripts
              .filter(transcript => transcript.text.length > 0)
              .map(transcript => ({
                ...(transcript.segment_index != null && {
                  segment_index: transcript.segment_index,
                }),
                text: transcript.text,
                words: transcript.words,
              })),
          }),
          ...(followUpEvents.committedTranscriptEntities && {
            committedTranscriptEntities,
          }),
          ...(followUpEvents.redactedTranscripts && { redactedTranscripts }),
          ...(followUpEvents.editedTranscripts && { editedTranscripts }),
        };
        controller.enqueue({
          type: 'finish',
          text: finalTexts.join(' ').trim(),
          segments: finalSegments,
          language: detectedLanguage,
          durationInSeconds: finalSegments.at(-1)?.endSecond,
          ...(Object.keys(metadata).length > 0 && {
            providerMetadata: { elevenlabs: metadata as JSONObject },
          }),
        });
        controller.close();
        cleanup(1000);
      };

      const startFinishTimer = (deadline: number) => {
        if (finished) return;
        const remainingMs = Math.max(deadline - Date.now(), 0);
        clearTimeout(finalCommitGracePeriod);
        // ElevenLabs can send speakers_merged at any point of a diarized
        // session, so a diarized stream waits out the deadline for late merges.
        finalCommitGracePeriod = setTimeout(
          finish,
          hasPendingFollowUpEvents() || followUpEvents.diarizedTranscripts
            ? remainingMs
            : Math.min(finalCommitGracePeriodMs, remainingMs),
        );
      };

      const scheduleFinish = () => {
        followUpEventDeadline = Date.now() + followUpEventTimeoutMs;
        startFinishTimer(followUpEventDeadline);
      };

      // Re-arms the timer against the deadline set by the final commit, so a
      // follow-up event cannot extend the wait for the ones still pending.
      const receivedFollowUpEvent = (
        kind?: keyof typeof followUpTextCounts,
        text?: string,
      ) => {
        if (kind != null && text != null) {
          const counts = followUpTextCounts[kind];
          counts.set(text, (counts.get(text) ?? 0) + 1);
        }
        if (followUpEventDeadline != null) {
          startFinishTimer(followUpEventDeadline);
        }
      };

      const sendAudio = async (socket: WebSocketLike) => {
        audioReader = audio.getReader();
        let firstChunk = true;
        try {
          while (true) {
            const { done, value } = await audioReader.read();
            if (done || finished) break;
            socket.send(
              JSON.stringify({
                message_type: 'input_audio_chunk',
                audio_base_64: convertToBase64(value),
                commit: false,
                sample_rate: sampleRate,
                ...(firstChunk && previousText != null
                  ? { previous_text: previousText }
                  : {}),
              }),
            );
            firstChunk = false;
            await waitForWebSocketBufferDrain(socket);
          }
        } finally {
          audioReader.releaseLock();
          audioReader = undefined;
        }
        if (!finished) {
          committedEventsAtEndOfInput = committedEventCount;
          endOfInput = true;
          socket.send(
            JSON.stringify({
              message_type: 'input_audio_chunk',
              audio_base_64: '',
              commit: true,
              sample_rate: sampleRate,
            }),
          );
        }
      };

      connection = connectToWebSocket({
        abortSignal,
        headers,
        onAbort: finishWithError,
        onClose: ({ code, reason }) => {
          if (finished) return;
          if (endOfInput && receivedPostInputCommit) {
            finish();
            return;
          }
          const closeInfo = [
            code != null ? `code ${code}` : undefined,
            reason != null && reason !== '' ? reason : undefined,
          ]
            .filter(part => part != null)
            .join(': ');
          finishWithError(
            new Error(
              `ElevenLabs realtime transcription stream closed before completion${
                closeInfo === '' ? '' : ` (${closeInfo})`
              }.`,
            ),
          );
        },
        onMessageText: async text => {
          // Events can still arrive after a cancel or finish.
          if (finished) return;
          const parsed = await safeParseJSON({ text });
          if (!parsed.success || finished) return;
          const raw = parsed.value as ElevenLabsRealtimeTranscriptionEvent;

          if (includeRawChunks) {
            controller.enqueue({ type: 'raw', rawValue: raw });
          }

          // A message_type this provider does not know yet still fails the
          // stream when it carries an error message.
          if (
            raw.message_type != null &&
            (elevenLabsRealtimeErrorTypes.has(raw.message_type) ||
              typeof raw.error === 'string')
          ) {
            if (
              endOfInput &&
              (committedEventCount > 0 || timestampedCommitCount > 0) &&
              elevenLabsLateFinalizationErrorTypes.has(raw.message_type)
            ) {
              receivedPostInputCommit = true;
              // Earlier commits can still have follow-up events pending.
              if (followUpEventDeadline == null) {
                scheduleFinish();
              } else {
                startFinishTimer(followUpEventDeadline);
              }
              return;
            }
            // The event is the provider's error response: its message_type
            // tells apart e.g. auth_error, rate_limited, and invalid_request.
            finishWithError(
              new APICallError({
                message: raw.error ?? 'ElevenLabs realtime transcription error',
                // Without the query, which holds caller-supplied values such as
                // keyterms and transcript_edit.
                url: `${url.origin}${url.pathname}`,
                requestBodyValues: undefined,
                responseBody: text,
                data: raw,
                isRetryable: elevenLabsRetryableRealtimeErrorTypes.has(
                  raw.message_type,
                ),
              }),
            );
            return;
          }

          switch (raw.message_type) {
            case 'session_started': {
              sessionId = raw.session_id;
              controller.enqueue({ type: 'stream-start', warnings });
              const socket = connection?.socket;
              if (socket == null) {
                finishWithError(new Error('WebSocket is not connected.'));
                break;
              }
              void sendAudio(socket).catch(finishWithError);
              break;
            }
            case 'partial_transcript': {
              controller.enqueue({
                type: 'transcript-partial',
                id: `${sessionId ?? 'session'}:${segmentIndex}`,
                text: raw.text ?? '',
                // Scribe v3 Live reports the probability that the speaker has
                // finished their turn and, with diarization, draft speaker
                // labels.
                ...((raw.words != null || raw.turn_probability != null) && {
                  providerMetadata: {
                    elevenlabs: {
                      ...(raw.words != null && {
                        words: raw.words as Array<JSONObject>,
                      }),
                      ...(raw.turn_probability != null && {
                        turnProbability: raw.turn_probability,
                      }),
                    },
                  },
                }),
              });
              break;
            }
            case 'warning': {
              if (raw.warning != null) {
                providerWarnings.push(raw.warning);
              }
              break;
            }
            case 'diarized_transcript': {
              // Copied because a later speakers_merged event relabels them.
              // ElevenLabs sends `characters: null` on these words; the field
              // is dropped, as the words are held for the whole session.
              diarizedTranscripts.push({
                segment_index: raw.segment_index,
                text: raw.text ?? '',
                words: (raw.words ?? []).map(
                  ({ characters: _characters, ...word }) => word,
                ),
              });
              receivedFollowUpEvent();
              break;
            }
            case 'speakers_merged': {
              for (const transcript of diarizedTranscripts) {
                for (const word of transcript.words) {
                  if (word.speaker_id === raw.from_speaker_id) {
                    word.speaker_id = raw.to_speaker_id;
                  }
                }
              }
              break;
            }
            case 'committed_transcript_entities': {
              const followUpText = (raw.text ?? '').trim();
              if (followUpText.length === 0) break;
              committedTranscriptEntities.push({
                text: raw.text ?? '',
                entities: raw.entities ?? [],
              });
              receivedFollowUpEvent(
                'committedTranscriptEntities',
                followUpText,
              );
              break;
            }
            case 'redacted_transcript': {
              const followUpText = (raw.text ?? '').trim();
              if (followUpText.length === 0) break;
              redactedTranscripts.push({
                text: raw.text ?? '',
                redacted_text: raw.redacted_text ?? '',
              });
              receivedFollowUpEvent();
              break;
            }
            case 'edited_transcript': {
              const followUpText = (raw.text ?? '').trim();
              if (followUpText.length === 0) break;
              editedTranscripts.push({
                text: raw.text ?? '',
                edited_text: raw.edited_text ?? '',
              });
              receivedFollowUpEvent('editedTranscripts', followUpText);
              break;
            }
            case 'final_transcript':
            case 'committed_transcript': {
              committedEventCount++;
              unpairedCommitCount++;
              const text = (raw.text ?? '').trim();
              const id = `${sessionId ?? 'session'}:${segmentIndex}`;

              if (text.length > 0) {
                nonEmptyCommittedEventCount++;
                committedText(text);
                finalTexts.push(text);
                segmentIndex++;
                controller.enqueue({
                  type: 'transcript-final',
                  id,
                  text,
                  // With diarization, matches the segment_index of the
                  // diarized transcript that follows.
                  ...(raw.segment_index != null && {
                    providerMetadata: {
                      elevenlabs: { segmentIndex: raw.segment_index },
                    },
                  }),
                });
              }

              // When timestamps are requested, ElevenLabs follows this event
              // with committed_transcript_with_timestamps for the same commit.
              if (
                endOfInput &&
                committedEventCount > committedEventsAtEndOfInput
              ) {
                receivedPostInputCommit = true;
                finalCommitEventCount = committedEventCount;
                if (
                  !expectDetailedCommit ||
                  raw.message_type === 'final_transcript'
                ) {
                  scheduleFinish();
                }
              }
              break;
            }
            case 'final_transcript_with_timestamps':
            case 'committed_transcript_with_timestamps': {
              const text = (raw.text ?? '').trim();
              const words = raw.words ?? [];
              const timestampedWords = words.filter(
                (word): word is typeof word & { start: number; end: number } =>
                  typeof word.start === 'number' &&
                  typeof word.end === 'number',
              );
              detectedLanguage = raw.language_code ?? detectedLanguage;
              // Word timing is already returned as segments, so only the
              // per-commit language is kept for the finish metadata.
              if (includeLanguageDetection && text.length > 0) {
                committedTranscriptsWithTimestamps.push({
                  text,
                  language_code: raw.language_code ?? null,
                });
              }

              // Normally this is paired with the preceding committed_transcript.
              // Still handle a timestamp-only server response defensively.
              const pairedWithCommit = unpairedCommitCount > 0;
              if (pairedWithCommit) unpairedCommitCount--;
              if (!pairedWithCommit && text.length > 0) {
                const id = `${sessionId ?? 'session'}:${segmentIndex++}`;
                // Entity, redacted, and edited events follow this commit too.
                nonEmptyCommittedEventCount++;
                committedText(text);
                finalTexts.push(text);
                controller.enqueue({
                  type: 'transcript-final',
                  id,
                  text,
                  ...(includeTimestamps
                    ? {
                        startSecond: timestampedWords[0]?.start,
                        endSecond: timestampedWords.at(-1)?.end,
                      }
                    : {}),
                  ...(raw.segment_index != null && {
                    providerMetadata: {
                      elevenlabs: { segmentIndex: raw.segment_index },
                    },
                  }),
                });
              }
              timestampedCommitCount++;
              if (includeTimestamps) {
                finalSegments.push(
                  ...timestampedWords.map(word => ({
                    text: word.text ?? '',
                    startSecond: word.start,
                    endSecond: word.end,
                  })),
                );
              }

              if (
                endOfInput &&
                timestampedCommitCount > committedEventsAtEndOfInput &&
                (finalCommitEventCount == null ||
                  timestampedCommitCount >= finalCommitEventCount)
              ) {
                receivedPostInputCommit = true;
                scheduleFinish();
              }
              break;
            }
          }
        },
        onProcessingError: finishWithError,
        onSocketError: () => {
          finishWithError(
            new Error(
              'ElevenLabs realtime transcription error.' +
                (webSocket == null
                  ? ' Note: the native WebSocket implementation in browsers,' +
                    ' Node.js, Deno, and Bun cannot send the xi-api-key header' +
                    ' required by ElevenLabs. Pass a header-capable WebSocket' +
                    " implementation (e.g. the 'ws' package) via" +
                    ' createElevenLabs({ webSocket }).'
                  : ''),
            ),
          );
        },
        url,
        webSocket,
      });
    },

    cancel: () => {
      if (finished) return;
      finished = true;
      cleanup();
    },
  });
}

const elevenlabsTranscriptionResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      audio_duration_secs: z.number().nullish(),
      language_code: z.string(),
      language_probability: z.number(),
      text: z.string(),
      transcription_id: z.string().nullish(),
      words: z
        .array(
          z.object({
            text: z.string(),
            type: z.enum(['word', 'spacing', 'audio_event']),
            start: z.number().nullish(),
            end: z.number().nullish(),
            speaker_id: z.string().nullish(),
            logprob: z.number().nullish(),
            characters: z
              .array(
                z.object({
                  text: z.string(),
                  start: z.number().nullish(),
                  end: z.number().nullish(),
                }),
              )
              .nullish(),
          }),
        )
        .nullish(),
    }),
  ),
);
