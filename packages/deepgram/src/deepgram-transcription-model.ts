import type {
  SharedV3ProviderMetadata,
  SharedV3Warning,
  TranscriptionModelV3,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  parseProviderOptions,
  postToApi,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { DeepgramTranscriptionAPITypes } from './deepgram-api-types';
import type { DeepgramConfig } from './deepgram-config';
import { deepgramFailedResponseHandler } from './deepgram-error';
import type { DeepgramTranscriptionModelId } from './deepgram-transcription-options';
import {
  extractDeepgramResponseWarnings,
  extractDeepgramTranscriptionProviderMetadata,
} from './deepgram-transcription-provider-metadata';

// https://developers.deepgram.com/docs/pre-recorded-audio#results
const deepgramTranscriptionModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /** Language to use for transcription. If not specified, Deepgram defaults to English. Use `detectLanguage: true` to enable automatic language detection. */
      language: z.string().nullish(),
      /** Whether to enable automatic language detection. When true, Deepgram will detect the language of the audio. */
      detectLanguage: z.boolean().nullish(),
      /** Whether to use smart formatting, which formats written-out numbers, dates, times, etc. */
      smartFormat: z.boolean().nullish(),
      /** Whether to add punctuation to the transcript. */
      punctuate: z.boolean().nullish(),
      /** Whether to format the transcript into paragraphs. */
      paragraphs: z.boolean().nullish(),
      /** Whether to generate a summary of the transcript. Use 'v2' for the latest version or false to disable. */
      summarize: z.union([z.literal('v2'), z.literal(false)]).nullish(),
      /** Whether to identify topics in the transcript. */
      topics: z.boolean().nullish(),
      /** Whether to identify intents in the transcript. */
      intents: z.boolean().nullish(),
      /** Whether to analyze sentiment in the transcript. */
      sentiment: z.boolean().nullish(),
      /** Whether to detect and tag named entities in the transcript. */
      detectEntities: z.boolean().nullish(),
      /** Specify terms or patterns to redact from the transcript. Can be a string or array of strings. */
      redact: z.union([z.string(), z.array(z.string())]).nullish(),
      /** A term to find and its replacement, as `find:replacement` (Deepgram find and replace). */
      replace: z.string().nullish(),
      /** Term or phrase to search for in the transcript. */
      search: z.string().nullish(),
      /**
       * Key terms to boost recognition of. Each list entry is sent as a
       * separate `keyterm` parameter; a single string is one term.
       */
      keyterm: z.union([z.string(), z.array(z.string())]).nullish(),
      /** Whether to identify different speakers in the audio. */
      diarize: z.boolean().nullish(),
      /** Whether to segment the transcript into utterances. */
      utterances: z.boolean().nullish(),
      /** Minimum duration of silence (in seconds) to trigger a new utterance. */
      uttSplit: z.number().nullish(),
      /** Whether to include filler words (um, uh, etc.) in the transcript. */
      fillerWords: z.boolean().nullish(),
      /** Opts out requests from the Deepgram Model Improvement Program. */
      mipOptOut: z.boolean().nullish(),
      /**
       * Store `[REDACTED]` in Deepgram's usage records in place of the
       * user-supplied text parameters (such as `keyterm`, `replace` and
       * `search`). Does not change the transcription or the response.
       */
      redactUsage: z.boolean().nullish(),
    }),
  ),
);

export type DeepgramTranscriptionModelOptions = InferSchema<
  typeof deepgramTranscriptionModelOptionsSchema
>;

/**
 * The `keyterm` entries to send. Deepgram treats an empty `keyterm` parameter
 * as a term, so a list skips empty and whitespace-only entries, and a list
 * with nothing left sends nothing. A single string is sent as given.
 */
function getDeepgramKeyterms(
  keyterm: DeepgramTranscriptionModelOptions['keyterm'],
): string | string[] | undefined {
  if (keyterm == null) return undefined;
  if (!Array.isArray(keyterm)) return keyterm;
  const entries = keyterm.filter(entry => entry.trim() !== '');
  return entries.length > 0 ? entries : undefined;
}

interface DeepgramTranscriptionModelConfig extends DeepgramConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

export class DeepgramTranscriptionModel implements TranscriptionModelV3 {
  readonly specificationVersion = 'v3';

  get provider(): string {
    return this.config.provider;
  }

  constructor(
    readonly modelId: DeepgramTranscriptionModelId,
    private readonly config: DeepgramTranscriptionModelConfig,
  ) {}

  private async getArgs({
    providerOptions,
  }: Parameters<TranscriptionModelV3['doGenerate']>[0]) {
    const warnings: SharedV3Warning[] = [];

    // Parse provider options
    const deepgramOptions = await parseProviderOptions({
      provider: 'deepgram',
      providerOptions,
      schema: deepgramTranscriptionModelOptionsSchema,
    });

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

  async doGenerate(
    options: Parameters<TranscriptionModelV3['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV3['doGenerate']>>> {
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
        ...combineHeaders(this.config.headers(), options.headers),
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
    // Audio intelligence, entities and speakers, from the raw body so that the
    // transcript schema below stays minimal and these never fail the call.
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
      durationInSeconds: response.metadata?.duration ?? undefined,
      // Features Deepgram accepted but did not run come back as warnings.
      warnings: [...warnings, ...extractDeepgramResponseWarnings(rawResponse)],
      ...(deepgramMetadata != null && {
        providerMetadata: {
          deepgram: deepgramMetadata,
        } as SharedV3ProviderMetadata,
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
