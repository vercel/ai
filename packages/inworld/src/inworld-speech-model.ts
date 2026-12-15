import {
  InvalidArgumentError,
  type JSONObject,
  type SharedV4Warning,
  type SpeechModelV4,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonResponseHandler,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { InworldConfig } from './inworld-config';
import { inworldFailedResponseHandler } from './inworld-error';
import { getInworldSpeechModelEntry } from './inworld-model-catalog';
import type {
  InworldSpeechAPITypes,
  InworldSpeechAudioConfig,
  InworldSpeechAudioEncoding,
  InworldSpeechSynthesisContext,
} from './inworld-speech-api-types';
import { inworldSpeechModelOptionsSchema } from './inworld-speech-model-options';
import type { InworldSpeechModelId } from './inworld-speech-options';

interface InworldSpeechModelConfig extends InworldConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

const OUTPUT_FORMAT_TO_ENCODING: Record<string, InworldSpeechAudioEncoding> = {
  mp3: 'MP3',
  wav: 'WAV',
  pcm: 'PCM',
  opus: 'OGG_OPUS',
  ogg: 'OGG_OPUS',
  flac: 'FLAC',
  mulaw: 'MULAW',
  alaw: 'ALAW',
};

const DEFAULT_ENCODING: InworldSpeechAudioEncoding = 'MP3';

function resolveAudioEncoding({
  outputFormat,
  warnings,
}: {
  outputFormat: string | undefined;
  warnings: SharedV4Warning[];
}): InworldSpeechAudioEncoding {
  if (outputFormat == null) {
    return DEFAULT_ENCODING;
  }

  const encoding = OUTPUT_FORMAT_TO_ENCODING[outputFormat.toLowerCase()];

  if (encoding == null) {
    warnings.push({
      type: 'unsupported',
      feature: 'outputFormat',
      details: `Inworld does not support the output format "${outputFormat}". Falling back to mp3. Supported formats are ${Object.keys(OUTPUT_FORMAT_TO_ENCODING).join(', ')}.`,
    });
    return DEFAULT_ENCODING;
  }

  return encoding;
}

export class InworldSpeechModel implements SpeechModelV4 {
  readonly specificationVersion = 'v4';

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: InworldSpeechModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: InworldSpeechModelId;
    config: InworldSpeechModelConfig;
  }) {
    return new InworldSpeechModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: InworldSpeechModelId,
    private readonly config: InworldSpeechModelConfig,
  ) {}

  private async getArgs({
    text,
    voice,
    outputFormat,
    instructions,
    language,
    speed,
    providerOptions,
  }: Parameters<SpeechModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    const inworldOptions = await parseProviderOptions({
      provider: 'inworld',
      providerOptions,
      schema: inworldSpeechModelOptionsSchema,
    });

    if (!voice || voice.trim().length === 0) {
      throw new InvalidArgumentError({
        argument: 'voice',
        message:
          'Inworld speech synthesis requires `voice` to be set (for example, `voice: "Ashley"`).',
      });
    }

    const audioEncoding = resolveAudioEncoding({ outputFormat, warnings });

    const audioConfig: InworldSpeechAudioConfig = {
      audioEncoding,
    };

    if (speed != null) {
      audioConfig.speakingRate = speed;
    }

    if (inworldOptions?.sampleRate != null) {
      audioConfig.sampleRateHertz = inworldOptions.sampleRate;
    }

    if (inworldOptions?.bitRate != null) {
      audioConfig.bitRate = inworldOptions.bitRate;
    }

    const requestBody: InworldSpeechAPITypes = {
      text,
      voiceId: voice,
      modelId: this.modelId,
      audioConfig,
    };

    // Omitting `language` lets Inworld auto-detect the language from the text.
    if (language != null && language.toLowerCase() !== 'auto') {
      requestBody.language = language;
    }

    if (instructions != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'instructions',
        details:
          'Inworld does not support the instructions parameter. For inworld-tts-2, write steering instructions inline in the text as [tags]. The instructions option was ignored.',
      });
    }

    if (inworldOptions != null) {
      const speechCapabilities = getInworldSpeechModelEntry(this.modelId)
        .capabilities.speech;

      if (inworldOptions.deliveryMode != null) {
        if (speechCapabilities.deliveryMode === false) {
          warnings.push({
            type: 'unsupported',
            feature: 'providerOptions.inworld.deliveryMode',
            details: `Inworld ignores deliveryMode on ${this.modelId}. It is only supported by inworld-tts-2.`,
          });
        } else {
          requestBody.deliveryMode = inworldOptions.deliveryMode;
        }
      }

      if (inworldOptions.temperature != null) {
        if (speechCapabilities.temperature === false) {
          warnings.push({
            type: 'unsupported',
            feature: 'providerOptions.inworld.temperature',
            details: `Inworld ignores temperature on ${this.modelId}. Use deliveryMode instead.`,
          });
        } else {
          requestBody.temperature = inworldOptions.temperature;
        }
      }

      if (inworldOptions.timestampType != null) {
        requestBody.timestampType = inworldOptions.timestampType;
      }

      if (inworldOptions.applyTextNormalization != null) {
        requestBody.applyTextNormalization =
          inworldOptions.applyTextNormalization;
      }

      if (inworldOptions.enhanceGeneration != null) {
        requestBody.enhanceGeneration = inworldOptions.enhanceGeneration;
      }

      // Returns whether an inworld-tts-2-only option can be sent, and warns
      // when the model is known not to support it.
      const isSupportedOption = (
        supported: boolean | 'unknown',
        option: string,
      ) => {
        if (supported === false) {
          warnings.push({
            type: 'unsupported',
            feature: `providerOptions.inworld.${option}`,
            details: `${option} is only supported by inworld-tts-2 and was not sent for ${this.modelId}.`,
          });
          return false;
        }
        return true;
      };

      if (inworldOptions.synthesisContext != null) {
        const { previousRequests, reasoning, reasoningContext } =
          inworldOptions.synthesisContext;
        const synthesisContext: InworldSpeechSynthesisContext = {};

        if (previousRequests != null) {
          synthesisContext.previousRequests = previousRequests;
        }

        if (
          reasoning != null &&
          isSupportedOption(
            speechCapabilities.reasoning,
            'synthesisContext.reasoning',
          )
        ) {
          synthesisContext.reasoning = reasoning;
        }

        if (
          reasoningContext != null &&
          isSupportedOption(
            speechCapabilities.reasoning,
            'synthesisContext.reasoningContext',
          )
        ) {
          synthesisContext.reasoningContext = reasoningContext;
        }

        if (Object.keys(synthesisContext).length > 0) {
          requestBody.synthesisContext = synthesisContext;
        }
      }

      if (
        inworldOptions.enableCustomPronunciation != null &&
        isSupportedOption(
          speechCapabilities.customPronunciation,
          'enableCustomPronunciation',
        )
      ) {
        requestBody.enableCustomPronunciation =
          inworldOptions.enableCustomPronunciation;
      }

      if (
        inworldOptions.pronunciationDictionarySettings != null &&
        isSupportedOption(
          speechCapabilities.customPronunciation,
          'pronunciationDictionarySettings',
        )
      ) {
        requestBody.pronunciationDictionarySettings =
          inworldOptions.pronunciationDictionarySettings;
      }

      if (inworldOptions.lipsyncConfig != null) {
        requestBody.lipsyncConfig = inworldOptions.lipsyncConfig;
      }
    }

    return { requestBody, warnings };
  }

  async doGenerate(
    options: Parameters<SpeechModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<SpeechModelV4['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { requestBody, warnings } = await this.getArgs(options);

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/tts/v1/voice`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: requestBody,
      failedResponseHandler: inworldFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        inworldSpeechResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const processedCharactersCount =
      response.usage?.processedCharactersCount ?? undefined;
    const responseModelId = response.usage?.modelId ?? undefined;
    const timestampInfo = response.timestampInfo ?? undefined;
    const reasoningInstruction = response.reasoningInstruction ?? undefined;

    const inworldMetadata: JSONObject = {
      ...(processedCharactersCount != null ? { processedCharactersCount } : {}),
      ...(timestampInfo != null ? { timestampInfo } : {}),
      ...(reasoningInstruction != null ? { reasoningInstruction } : {}),
    };

    return {
      audio: convertBase64ToUint8Array(response.audioContent),
      warnings,
      ...(processedCharactersCount != null
        ? { usage: { characters: processedCharactersCount } }
        : {}),
      request: {
        body: JSON.stringify(requestBody),
      },
      response: {
        timestamp: currentDate,
        modelId: responseModelId ?? this.modelId,
        headers: responseHeaders,
        body: rawResponse,
      },
      ...(Object.keys(inworldMetadata).length > 0
        ? { providerMetadata: { inworld: inworldMetadata } }
        : {}),
    };
  }
}

const inworldSpeechResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      audioContent: z.string(),
      usage: z
        .object({
          processedCharactersCount: z.number().nullish(),
          modelId: z.string().nullish(),
        })
        .nullish(),
      timestampInfo: z
        .object({
          wordAlignment: z
            .object({
              words: z.array(z.string()).nullish(),
              wordStartTimeSeconds: z.array(z.number()).nullish(),
              wordEndTimeSeconds: z.array(z.number()).nullish(),
              phoneticDetails: z
                .array(
                  z.object({
                    wordIndex: z.number().nullish(),
                    phones: z
                      .array(
                        z.object({
                          phoneSymbol: z.string().nullish(),
                          startTimeSeconds: z.number().nullish(),
                          durationSeconds: z.number().nullish(),
                          visemeSymbol: z.string().nullish(),
                        }),
                      )
                      .nullish(),
                    isPartial: z.boolean().nullish(),
                  }),
                )
                .nullish(),
            })
            .nullish(),
          characterAlignment: z
            .object({
              characters: z.array(z.string()).nullish(),
              characterStartTimeSeconds: z.array(z.number()).nullish(),
              characterEndTimeSeconds: z.array(z.number()).nullish(),
            })
            .nullish(),
          lipsyncAlignment: z
            .object({
              visemes: z.array(z.string()).nullish(),
              visemeStartTimeSeconds: z.array(z.number()).nullish(),
              visemeEndTimeSeconds: z.array(z.number()).nullish(),
            })
            .nullish(),
        })
        .nullish(),
      reasoningInstruction: z.string().nullish(),
    }),
  ),
);
