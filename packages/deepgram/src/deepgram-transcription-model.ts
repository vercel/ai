import {
  UnsupportedFunctionalityError,
  type SharedV4Warning,
  type TranscriptionModelV4,
} from '@ai-sdk/provider';
import {
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  parseProviderOptions,
  postToApi,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { DeepgramTranscriptionAPITypes } from './deepgram-api-types';
import type { DeepgramConfig } from './deepgram-config';
import { deepgramFailedResponseHandler } from './deepgram-error';
import { isDeepgramFluxTranscriptionModelId } from './deepgram-flux-streaming-transcription';
import {
  deepgramTranscriptionModelOptionsSchema,
  getDeepgramKeyterms,
} from './deepgram-transcription-model-options';
import {
  extractDeepgramResponseWarnings,
  extractDeepgramTranscriptionProviderMetadata,
} from './deepgram-transcription-provider-metadata';
import type { DeepgramTranscriptionModelId } from './deepgram-transcription-options';
import { streamDeepgramTranscription } from './deepgram-streaming-transcription';

interface DeepgramTranscriptionModelConfig extends DeepgramConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

export class DeepgramTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: DeepgramTranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: DeepgramTranscriptionModelId;
    config: DeepgramTranscriptionModelConfig;
  }) {
    return new DeepgramTranscriptionModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: DeepgramTranscriptionModelId,
    private readonly config: DeepgramTranscriptionModelConfig,
  ) {}

  private async getArgs({
    providerOptions,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    // Parse provider options
    const deepgramOptions = await parseProviderOptions({
      provider: 'deepgram',
      providerOptions,
      schema: deepgramTranscriptionModelOptionsSchema,
    });

    if (deepgramOptions?.streaming != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.deepgram.streaming',
        details:
          'Deepgram batch transcription does not support streaming options.',
      });
    }

    const body: DeepgramTranscriptionAPITypes = {
      model: this.modelId,
    };

    // Add provider-specific options
    if (deepgramOptions) {
      body.detect_entities = deepgramOptions.detectEntities ?? undefined;
      body.detect_language = deepgramOptions.detectLanguage ?? undefined;
      body.diarize = deepgramOptions.diarize ?? undefined;
      body.filler_words = deepgramOptions.fillerWords ?? undefined;
      body.intents = deepgramOptions.intents ?? undefined;
      body.keyterm = getDeepgramKeyterms(deepgramOptions.keyterm);
      body.language = deepgramOptions.language ?? undefined;
      body.mip_opt_out = deepgramOptions.mipOptOut ?? undefined;
      body.paragraphs = deepgramOptions.paragraphs ?? undefined;
      body.punctuate = deepgramOptions.punctuate ?? undefined;
      body.redact = deepgramOptions.redact ?? undefined;
      body.redact_usage = deepgramOptions.redactUsage ?? undefined;
      body.replace = deepgramOptions.replace ?? undefined;
      body.search = deepgramOptions.search ?? undefined;
      body.sentiment = deepgramOptions.sentiment ?? undefined;
      body.smart_format = deepgramOptions.smartFormat ?? undefined;
      body.summarize = deepgramOptions.summarize ?? undefined;
      body.topics = deepgramOptions.topics ?? undefined;
      body.utterances = deepgramOptions.utterances ?? undefined;
      body.utt_split = deepgramOptions.uttSplit ?? undefined;
    }

    // Convert body to URL query parameters. Deepgram takes several values of
    // a list option (`redact`, `keyterm`) as a repeated parameter, not a
    // comma-joined one.
    const queryParams = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      for (const entry of Array.isArray(value) ? value : [value]) {
        queryParams.append(key, String(entry));
      }
    }

    return {
      queryParams,
      warnings,
    };
  }

  async doStream(
    options: Parameters<NonNullable<TranscriptionModelV4['doStream']>>[0],
  ): Promise<
    Awaited<ReturnType<NonNullable<TranscriptionModelV4['doStream']>>>
  > {
    return streamDeepgramTranscription(this.modelId, this.config, options);
  }

  async doGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    if (isDeepgramFluxTranscriptionModelId(this.modelId)) {
      throw new UnsupportedFunctionalityError({
        functionality: `non-streaming transcription with ${this.modelId}`,
        message: `Deepgram ${this.modelId} is a streaming-only model; use streamTranscription instead.`,
      });
    }

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { queryParams, warnings } = await this.getArgs(options);
    // The listen endpoint takes the raw file, so a base64 string is decoded.
    const audio =
      typeof options.audio === 'string'
        ? convertBase64ToUint8Array(options.audio)
        : options.audio;

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postToApi({
      url:
        this.config.url({
          path: '/v1/listen',
          modelId: this.modelId,
        }) +
        '?' +
        queryParams.toString(),
      headers: {
        ...combineHeaders(await resolve(this.config.headers), options.headers),
        'Content-Type': options.mediaType,
      },
      body: {
        content: audio,
        values: audio,
      },
      failedResponseHandler: deepgramFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        deepgramTranscriptionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });
    const durationInSeconds = response.metadata?.duration ?? undefined;
    // Audio intelligence, entities and speakers, from the raw body so that the
    // transcript schema above stays minimal and these never fail the call.
    const deepgramMetadata =
      await extractDeepgramTranscriptionProviderMetadata(rawResponse);

    return {
      text:
        response.results?.channels.at(0)?.alternatives.at(0)?.transcript ?? '',
      // Audio without samples comes back with no channels.
      segments:
        response.results?.channels
          .at(0)
          ?.alternatives.at(0)
          ?.words.map(word => ({
            text: word.word,
            startSecond: word.start,
            endSecond: word.end,
          })) ?? [],
      language:
        response.results?.channels.at(0)?.detected_language ?? undefined,
      durationInSeconds,
      ...(durationInSeconds != null
        ? { usage: { seconds: durationInSeconds } }
        : {}),
      // Features Deepgram accepted but did not run come back as warnings.
      warnings: [...warnings, ...extractDeepgramResponseWarnings(rawResponse)],
      ...(deepgramMetadata != null && {
        providerMetadata: {
          deepgram: deepgramMetadata,
        },
      }),
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
    };
  }
}

const deepgramTranscriptionResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      metadata: z
        .object({
          duration: z.number(),
        })
        .nullish(),
      results: z
        .object({
          channels: z.array(
            z.object({
              detected_language: z.string().nullish(),
              alternatives: z.array(
                z.object({
                  transcript: z.string(),
                  words: z.array(
                    z.object({
                      word: z.string(),
                      start: z.number(),
                      end: z.number(),
                    }),
                  ),
                }),
              ),
            }),
          ),
        })
        .nullish(),
    }),
  ),
);
