import {
  InvalidArgumentError,
  type SpeechModelV3,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  combineHeaders,
  createBinaryResponseHandler,
  parseProviderOptions,
  postJsonToApi,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { DeepgramConfig } from './deepgram-config';
import { deepgramFailedResponseHandler } from './deepgram-error';
import {
  composeDeepgramSpeechModelId,
  getIgnoredLanguageWarning,
  getIgnoredVoiceWarning,
  isDeepgramFluxSpeechModelId,
} from './deepgram-speech-model-id';
import type { DeepgramSpeechModelId } from './deepgram-speech-options';
import { sanitizeWarningText } from './deepgram-warning-text';

// https://developers.deepgram.com/reference/text-to-speech/speak-request
const deepgramSpeechModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      /** Bitrate of the audio in bits per second. Can be a number or predefined enum value. */
      bitRate: z.union([z.number(), z.string()]).nullish(),
      /** Container format for the output audio (mp3, wav, etc.). */
      container: z.string().nullish(),
      /** Encoding type for the audio output (linear16, mulaw, alaw, etc.). */
      encoding: z.string().nullish(),
      /** Sample rate for the output audio in Hz (8000, 16000, 24000, 44100, 48000). */
      sampleRate: z.number().nullish(),
      /**
       * URL to which Deepgram would deliver the audio asynchronously.
       *
       * Deepgram answers callback requests with a JSON acknowledgement instead
       * of audio, so `generateSpeech` rejects this option.
       *
       * @deprecated Not supported by generateSpeech: throws InvalidArgumentError.
       */
      callback: z.string().url().nullish(),
      /**
       * HTTP method by which the callback request will be made (POST or PUT).
       *
       * @deprecated Ignored (with a warning).
       */
      callbackMethod: z.enum(['POST', 'PUT']).nullish(),
      /**
       * Flux TTS only (beta): delivery register from -2 (calm) to 2
       * (animated). Defaults to 0, the voice's tuned delivery.
       */
      expressivity: z.number().int().min(-2).max(2).nullish(),
      /** Opts out requests from the Deepgram Model Improvement Program. */
      mipOptOut: z.boolean().nullish(),
      /** Label your requests for the purpose of identification during usage reporting. */
      tag: z.union([z.string(), z.array(z.string())]).nullish(),
    }),
  ),
);

export type DeepgramSpeechModelOptions = InferSchema<
  typeof deepgramSpeechModelOptionsSchema
>;

interface DeepgramSpeechModelConfig extends DeepgramConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

export class DeepgramSpeechModel implements SpeechModelV3 {
  readonly specificationVersion = 'v3';

  get provider(): string {
    return this.config.provider;
  }

  constructor(
    readonly modelId: DeepgramSpeechModelId,
    private readonly config: DeepgramSpeechModelConfig,
  ) {}

  private async getArgs({
    text,
    voice,
    outputFormat = 'mp3',
    speed,
    language,
    instructions,
    providerOptions,
  }: Parameters<SpeechModelV3['doGenerate']>[0]) {
    const warnings: SharedV3Warning[] = [];

    // Parse provider options
    const deepgramOptions = await parseProviderOptions({
      provider: 'deepgram',
      providerOptions,
      schema: deepgramSpeechModelOptionsSchema,
    });

    // With a `callback` URL Deepgram processes the request asynchronously and
    // answers with a JSON acknowledgement (`{"request_id": "..."}`) instead of
    // audio, so the audio can never be returned from `generateSpeech`.
    if (deepgramOptions?.callback != null) {
      throw new InvalidArgumentError({
        argument: 'providerOptions.deepgram.callback',
        message:
          'Deepgram processes speech requests with a `callback` URL asynchronously: it returns a JSON acknowledgement instead of audio and delivers the audio to the callback URL. `generateSpeech` requires the audio response, so `providerOptions.deepgram.callback` is not supported. Remove the option to receive the audio, or call the Deepgram REST API directly when you need asynchronous callback delivery.',
      });
    }

    if (deepgramOptions?.callbackMethod != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.deepgram.callbackMethod',
        details:
          'providerOptions.deepgram.callbackMethod is only used together with `callback`, which is not supported by the AI SDK. Callback method was ignored.',
      });
    }

    const upstreamModelId = composeDeepgramSpeechModelId({
      modelId: this.modelId,
      voice,
      language,
      warnings,
    });

    // Flux TTS (/v2/speak) accepts more output settings than Aura (/v1/speak).
    // https://developers.deepgram.com/docs/flux-tts/batch#query-parameters
    const isFlux = isDeepgramFluxSpeechModelId(this.modelId);
    const linear16SampleRates = isFlux
      ? [8000, 16000, 24000, 32000, 44100, 48000]
      : [8000, 16000, 24000, 32000, 48000];
    const mp3BitRates = isFlux
      ? [8000, 16000, 24000, 32000, 40000, 48000]
      : [32000, 48000];

    // Create request body
    const requestBody = {
      text,
    };

    // Prepare query parameters
    const queryParams: Record<string, string> = {
      model: upstreamModelId,
    };

    // Map outputFormat to encoding/container/sample_rate
    // https://developers.deepgram.com/docs/tts-media-output-settings#audio-format-combinations
    if (outputFormat) {
      const formatLower = outputFormat.toLowerCase();

      // Common format mappings based on Deepgram's valid combinations
      const formatMap: Record<
        string,
        {
          encoding?: string;
          container?: string;
          sampleRate?: number;
          bitRate?: number;
        }
      > = {
        // MP3: no container, fixed 22050 sample rate, bitrate 32000/48000
        mp3: { encoding: 'mp3' }, // Don't set container or sample_rate for mp3
        // Linear16: wav/none container, configurable sample rate
        wav: { container: 'wav', encoding: 'linear16' },
        linear16: { encoding: 'linear16', container: 'wav' },
        // MuLaw: wav/none container, 8000/16000 sample rate
        mulaw: { encoding: 'mulaw', container: 'wav' },
        // ALaw: wav/none container, 8000/16000 sample rate
        alaw: { encoding: 'alaw', container: 'wav' },
        // Opus: ogg container, fixed 48000 sample rate
        opus: { encoding: 'opus', container: 'ogg' },
        ogg: { encoding: 'opus', container: 'ogg' },
        // FLAC: no container, configurable sample rate
        flac: { encoding: 'flac' },
        // AAC: no container, fixed 22050 sample rate
        aac: { encoding: 'aac' },
        // Raw audio (no container)
        pcm: { encoding: 'linear16', container: 'none' },
      };

      const mappedFormat = formatMap[formatLower];
      if (mappedFormat) {
        if (mappedFormat.encoding) {
          queryParams.encoding = mappedFormat.encoding;
        }
        // Only set container if specified and valid for the encoding
        if (mappedFormat.container) {
          queryParams.container = mappedFormat.container;
        }
        // Only set sample_rate if specified and valid for the encoding
        if (mappedFormat.sampleRate) {
          queryParams.sample_rate = String(mappedFormat.sampleRate);
        }
        // Set bitrate for formats that support it
        if (mappedFormat.bitRate) {
          queryParams.bit_rate = String(mappedFormat.bitRate);
        }
      } else {
        // Try to parse format like "wav_44100" or "linear16_24000"
        const parts = formatLower.split('_');
        if (parts.length >= 2) {
          const firstPart = parts[0];
          const secondPart = parts[1];
          const sampleRate = parseInt(secondPart, 10);

          // Check if first part is an encoding
          if (
            [
              'linear16',
              'mulaw',
              'alaw',
              'mp3',
              'opus',
              'flac',
              'aac',
            ].includes(firstPart)
          ) {
            queryParams.encoding = firstPart;

            // Set container based on encoding
            if (['linear16', 'mulaw', 'alaw'].includes(firstPart)) {
              // These can use wav or none, default to wav
              queryParams.container = 'wav';
            } else if (firstPart === 'opus') {
              queryParams.container = 'ogg';
            }
            // mp3, flac, aac don't use container

            // Set sample rate if valid for encoding
            if (!isNaN(sampleRate)) {
              if (
                firstPart === 'linear16' &&
                linear16SampleRates.includes(sampleRate)
              ) {
                queryParams.sample_rate = String(sampleRate);
              } else if (
                firstPart === 'mulaw' &&
                [8000, 16000].includes(sampleRate)
              ) {
                queryParams.sample_rate = String(sampleRate);
              } else if (
                firstPart === 'alaw' &&
                [8000, 16000].includes(sampleRate)
              ) {
                queryParams.sample_rate = String(sampleRate);
              } else if (
                firstPart === 'flac' &&
                [8000, 16000, 22050, 32000, 48000].includes(sampleRate)
              ) {
                queryParams.sample_rate = String(sampleRate);
              }
              // mp3, opus, aac have fixed sample rates, don't set
            }
          } else if (['wav', 'ogg'].includes(firstPart)) {
            // First part is container
            if (firstPart === 'wav') {
              queryParams.container = 'wav';
              queryParams.encoding = 'linear16'; // Default encoding for wav
            } else if (firstPart === 'ogg') {
              queryParams.container = 'ogg';
              queryParams.encoding = 'opus'; // Default encoding for ogg
            }
            if (!isNaN(sampleRate)) {
              queryParams.sample_rate = String(sampleRate);
            }
          }
        }
      }
    }

    // Add provider-specific options - map camelCase to snake_case
    // Validate combinations according to Deepgram's spec
    if (deepgramOptions) {
      if (deepgramOptions.encoding) {
        const newEncoding = deepgramOptions.encoding.toLowerCase();

        // If encoding changes, we may need to clear incompatible parameters
        queryParams.encoding = newEncoding;

        // Validate container based on encoding
        if (deepgramOptions.container) {
          // Validate container is valid for this encoding
          if (['linear16', 'mulaw', 'alaw'].includes(newEncoding)) {
            if (
              !['wav', 'none'].includes(deepgramOptions.container.toLowerCase())
            ) {
              warnings.push({
                type: 'unsupported',
                feature: 'providerOptions',
                details: `Encoding "${sanitizeWarningText(newEncoding)}" only supports containers "wav" or "none". Container "${sanitizeWarningText(deepgramOptions.container)}" was ignored.`,
              });
            } else {
              queryParams.container = deepgramOptions.container.toLowerCase();
            }
          } else if (newEncoding === 'opus') {
            // opus requires ogg container, override any previous container setting
            queryParams.container = 'ogg';
          } else if (['mp3', 'flac', 'aac'].includes(newEncoding)) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "${sanitizeWarningText(newEncoding)}" does not support container parameter. Container "${sanitizeWarningText(deepgramOptions.container)}" was ignored.`,
            });
            // Remove container if it was set by outputFormat
            delete queryParams.container;
          }
        } else {
          // No container specified in providerOptions
          // If encoding changed to one that doesn't support container, remove it
          if (['mp3', 'flac', 'aac'].includes(newEncoding)) {
            delete queryParams.container;
          } else if (['linear16', 'mulaw', 'alaw'].includes(newEncoding)) {
            // Set default container if not already set
            if (!queryParams.container) {
              queryParams.container = 'wav'; // Default for these encodings
            }
          } else if (newEncoding === 'opus') {
            // opus requires ogg container, override any previous container setting
            queryParams.container = 'ogg';
          }
        }

        // Clean up sample_rate and bit_rate if they're incompatible with the new encoding
        // Fixed sample rate encodings (mp3, opus, aac) don't support sample_rate parameter
        if (['mp3', 'opus', 'aac'].includes(newEncoding)) {
          delete queryParams.sample_rate;
        }
        // Lossless encodings without bitrate support (linear16, mulaw, alaw, flac) don't support bit_rate
        if (['linear16', 'mulaw', 'alaw', 'flac'].includes(newEncoding)) {
          delete queryParams.bit_rate;
        }
      } else if (deepgramOptions.container) {
        // Container specified without encoding - set default encoding
        const container = deepgramOptions.container.toLowerCase();
        const oldEncoding = queryParams.encoding?.toLowerCase();
        let newEncoding: string | undefined;

        if (container === 'wav') {
          queryParams.container = 'wav';
          newEncoding = 'linear16'; // Default encoding for wav
        } else if (container === 'ogg') {
          queryParams.container = 'ogg';
          newEncoding = 'opus'; // Default encoding for ogg
        } else if (container === 'none') {
          queryParams.container = 'none';
          newEncoding = 'linear16'; // Default encoding for raw audio
        }

        // If encoding changed, clean up incompatible parameters
        if (newEncoding && newEncoding !== oldEncoding) {
          queryParams.encoding = newEncoding;
          // Clean up sample_rate and bit_rate if they're incompatible with the new encoding
          if (['mp3', 'opus', 'aac'].includes(newEncoding)) {
            delete queryParams.sample_rate;
          }
          if (['linear16', 'mulaw', 'alaw', 'flac'].includes(newEncoding)) {
            delete queryParams.bit_rate;
          }
        }
      }

      if (deepgramOptions.sampleRate != null) {
        const encoding = queryParams.encoding?.toLowerCase() || '';
        const sampleRate = deepgramOptions.sampleRate;

        // Validate sample rate based on encoding
        if (encoding === 'linear16') {
          if (!linear16SampleRates.includes(sampleRate)) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "linear16" only supports sample rates: ${linear16SampleRates.join(', ')}. Sample rate ${sampleRate} was ignored.`,
            });
          } else {
            queryParams.sample_rate = String(sampleRate);
          }
        } else if (encoding === 'mulaw' || encoding === 'alaw') {
          if (![8000, 16000].includes(sampleRate)) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "${sanitizeWarningText(encoding)}" only supports sample rates: 8000, 16000. Sample rate ${sampleRate} was ignored.`,
            });
          } else {
            queryParams.sample_rate = String(sampleRate);
          }
        } else if (encoding === 'flac') {
          if (![8000, 16000, 22050, 32000, 48000].includes(sampleRate)) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "flac" only supports sample rates: 8000, 16000, 22050, 32000, 48000. Sample rate ${sampleRate} was ignored.`,
            });
          } else {
            queryParams.sample_rate = String(sampleRate);
          }
        } else if (['mp3', 'opus', 'aac'].includes(encoding)) {
          warnings.push({
            type: 'unsupported',
            feature: 'providerOptions',
            details: `Encoding "${sanitizeWarningText(encoding)}" has a fixed sample rate and does not support sample_rate parameter. Sample rate ${sampleRate} was ignored.`,
          });
        } else {
          // No encoding set yet, allow it (will be validated when encoding is set)
          queryParams.sample_rate = String(sampleRate);
        }
      }

      if (deepgramOptions.bitRate != null) {
        const encoding = queryParams.encoding?.toLowerCase() || '';
        const bitRate = deepgramOptions.bitRate;

        // Validate bitrate based on encoding
        if (encoding === 'mp3') {
          if (!mp3BitRates.includes(Number(bitRate))) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "mp3" only supports bit rates: ${mp3BitRates.join(', ')}. Bit rate ${sanitizeWarningText(String(bitRate))} was ignored.`,
            });
          } else {
            queryParams.bit_rate = String(bitRate);
          }
        } else if (encoding === 'opus') {
          const bitRateNum = Number(bitRate);
          if (bitRateNum < 4000 || bitRateNum > 650000) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "opus" supports bit rates between 4000 and 650000. Bit rate ${sanitizeWarningText(String(bitRate))} was ignored.`,
            });
          } else {
            queryParams.bit_rate = String(bitRate);
          }
        } else if (encoding === 'aac') {
          const bitRateNum = Number(bitRate);
          if (bitRateNum < 4000 || bitRateNum > 192000) {
            warnings.push({
              type: 'unsupported',
              feature: 'providerOptions',
              details: `Encoding "aac" supports bit rates between 4000 and 192000. Bit rate ${sanitizeWarningText(String(bitRate))} was ignored.`,
            });
          } else {
            queryParams.bit_rate = String(bitRate);
          }
        } else if (['linear16', 'mulaw', 'alaw', 'flac'].includes(encoding)) {
          warnings.push({
            type: 'unsupported',
            feature: 'providerOptions',
            details: `Encoding "${sanitizeWarningText(encoding)}" does not support bit_rate parameter. Bit rate ${sanitizeWarningText(String(bitRate))} was ignored.`,
          });
        } else {
          // No encoding set yet, allow it
          queryParams.bit_rate = String(bitRate);
        }
      }

      if (deepgramOptions.expressivity != null) {
        if (isFlux) {
          queryParams.expressivity = String(deepgramOptions.expressivity);
        } else {
          warnings.push({
            type: 'unsupported',
            feature: 'providerOptions.deepgram.expressivity',
            details: `Expressivity is only supported by Flux TTS models and was ignored for "${sanitizeWarningText(this.modelId)}".`,
          });
        }
      }
      if (deepgramOptions.mipOptOut != null) {
        queryParams.mip_opt_out = String(deepgramOptions.mipOptOut);
      }
      if (deepgramOptions.tag) {
        if (Array.isArray(deepgramOptions.tag)) {
          queryParams.tag = deepgramOptions.tag.join(',');
        } else {
          queryParams.tag = deepgramOptions.tag;
        }
      }
    }

    const ignoredVoiceWarning = getIgnoredVoiceWarning({
      modelId: this.modelId,
      upstreamModelId,
      voice,
    });
    if (ignoredVoiceWarning != null) {
      warnings.push(ignoredVoiceWarning);
    }

    // Map speed to Deepgram's speed query parameter. Deepgram does not
    // support it for all languages and validates the value upstream.
    if (speed != null) {
      queryParams.speed = String(speed);
    }

    const ignoredLanguageWarning = getIgnoredLanguageWarning({
      modelId: this.modelId,
      upstreamModelId,
      language,
    });
    if (ignoredLanguageWarning != null) {
      warnings.push(ignoredLanguageWarning);
    }

    // Handle instructions - not supported in Deepgram REST API
    if (instructions) {
      warnings.push({
        type: 'unsupported',
        feature: 'instructions',
        details: `Deepgram TTS REST API does not support instructions. Instructions parameter was ignored.`,
      });
    }

    return {
      requestBody,
      queryParams,
      warnings,
    };
  }

  async doGenerate(
    options: Parameters<SpeechModelV3['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<SpeechModelV3['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { requestBody, queryParams, warnings } = await this.getArgs(options);

    const {
      value: audio,
      responseHeaders,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: (() => {
        const baseUrl = this.config.url({
          path: isDeepgramFluxSpeechModelId(this.modelId)
            ? '/v2/speak'
            : '/v1/speak',
          modelId: this.modelId,
        });
        const queryString = new URLSearchParams(queryParams).toString();
        return queryString ? `${baseUrl}?${queryString}` : baseUrl;
      })(),
      headers: combineHeaders(this.config.headers(), options.headers),
      body: requestBody,
      failedResponseHandler: deepgramFailedResponseHandler,
      successfulResponseHandler: createBinaryResponseHandler(),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // Deepgram returns usage and model details in response headers
    // (dg-project-id deliberately excluded: account identifier). The v3
    // speech result has no usage field, so the billed character count is
    // reported as providerMetadata.deepgram.charCount only.
    const headerNumber = (name: string): number | undefined => {
      const value = responseHeaders?.[name];
      if (value == null) {
        return undefined;
      }
      const parsed = Number(value);
      return Number.isNaN(parsed) ? undefined : parsed;
    };
    const charCount = headerNumber('dg-char-count');
    const breaksApplied = headerNumber('dg-breaks-applied');
    const pronunciationsApplied = headerNumber('dg-pronunciations-applied');
    const additionalModelUuids =
      responseHeaders?.['dg-additional-model-uuids']?.split(',');

    return {
      audio,
      warnings,
      request: {
        body: JSON.stringify(requestBody),
      },
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
      providerMetadata: {
        deepgram: {
          ...(responseHeaders?.['dg-model-name']
            ? { modelName: responseHeaders['dg-model-name'] }
            : {}),
          ...(responseHeaders?.['dg-model-uuid']
            ? { modelUuid: responseHeaders['dg-model-uuid'] }
            : {}),
          ...(additionalModelUuids ? { additionalModelUuids } : {}),
          ...(charCount != null ? { charCount } : {}),
          ...(breaksApplied != null ? { breaksApplied } : {}),
          ...(pronunciationsApplied != null ? { pronunciationsApplied } : {}),
          ...(responseHeaders?.['dg-pronunciation-warnings']
            ? {
                pronunciationWarnings:
                  responseHeaders['dg-pronunciation-warnings'],
              }
            : {}),
          ...(responseHeaders?.['dg-request-id']
            ? { requestId: responseHeaders['dg-request-id'] }
            : {}),
        },
      },
    };
  }
}
