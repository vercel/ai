import type {
  JSONObject,
  SharedV4Warning,
  TranscriptionModelV4,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  convertToBase64,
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
import { getInworldTranscriptionModelEntry } from './inworld-model-catalog';
import {
  inworldTranscriptionModelOptionsSchema,
  type InworldTranscriptionModelOptions,
} from './inworld-transcription-model-options';
import type { InworldTranscriptionModelId } from './inworld-transcription-options';

interface InworldTranscriptionModelConfig extends InworldConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

type InworldTranscriptionRequestBody = {
  transcribeConfig: {
    modelId: string;
    audioEncoding: NonNullable<
      InworldTranscriptionModelOptions['audioEncoding']
    >;
    language?: string;
    sampleRateHertz?: number;
    numberOfChannels?: number;
    prompts?: string[];
    includeWordTimestamps: boolean;
    voiceProfileConfig?: NonNullable<
      InworldTranscriptionModelOptions['voiceProfile']
    >;
  };
  audioData: {
    content: string;
  };
};

export class InworldTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: InworldTranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: InworldTranscriptionModelId;
    config: InworldTranscriptionModelConfig;
  }) {
    return new InworldTranscriptionModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: InworldTranscriptionModelId,
    private readonly config: InworldTranscriptionModelConfig,
  ) {}

  private async getArgs({
    audio,
    providerOptions,
  }: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const warnings: SharedV4Warning[] = [];

    const inworldOptions = await parseProviderOptions({
      provider: 'inworld',
      providerOptions,
      schema: inworldTranscriptionModelOptionsSchema,
    });

    // Request word timestamps by default so that `segments` is populated,
    // matching how callers expect transcription results to carry timings.
    const includeWordTimestamps =
      inworldOptions?.includeWordTimestamps ??
      getInworldTranscriptionModelEntry(this.modelId).requestConfig
        .transcription.includeWordTimestamps;

    const requestBody: InworldTranscriptionRequestBody = {
      transcribeConfig: {
        modelId: this.modelId,
        audioEncoding: inworldOptions?.audioEncoding ?? 'AUTO_DETECT',
        includeWordTimestamps,
        ...(inworldOptions?.language != null && {
          language: inworldOptions.language,
        }),
        ...(inworldOptions?.sampleRate != null && {
          sampleRateHertz: inworldOptions.sampleRate,
        }),
        ...(inworldOptions?.numberOfChannels != null && {
          numberOfChannels: inworldOptions.numberOfChannels,
        }),
        ...(inworldOptions?.prompts != null && {
          prompts: inworldOptions.prompts,
        }),
        ...(inworldOptions?.voiceProfile != null && {
          voiceProfileConfig: inworldOptions.voiceProfile,
        }),
      },
      audioData: {
        content: convertToBase64(audio),
      },
    };

    return { requestBody, warnings };
  }

  async doGenerate(
    options: Parameters<TranscriptionModelV4['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<TranscriptionModelV4['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { requestBody, warnings } = await this.getArgs(options);

    const {
      value: response,
      responseHeaders,
      rawValue: rawResponse,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/stt/v1/transcribe`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body: requestBody,
      failedResponseHandler: inworldFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        inworldTranscriptionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const segments =
      response.transcription?.wordTimestamps?.map(word => ({
        text: word.word ?? '',
        startSecond: (word.startTimeMs ?? 0) / 1000,
        endSecond: (word.endTimeMs ?? 0) / 1000,
      })) ?? [];

    const durationInSeconds =
      response.usage?.transcribedAudioMs != null
        ? response.usage.transcribedAudioMs / 1000
        : undefined;

    const responseModelId = response.usage?.modelId ?? undefined;
    const voiceProfile = response.transcription?.voiceProfile ?? undefined;

    const inworldMetadata: JSONObject = {
      ...(voiceProfile != null ? { voiceProfile } : {}),
    };

    return {
      text: response.transcription?.transcript ?? '',
      segments,
      language: undefined,
      durationInSeconds,
      ...(durationInSeconds != null
        ? { usage: { seconds: durationInSeconds } }
        : {}),
      warnings,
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

const inworldTranscriptionResponseSchema = lazySchema(() => {
  const voiceProfileLabelSchema = z.object({
    label: z.string().nullish(),
    confidence: z.number().nullish(),
  });

  return zodSchema(
    z.object({
      transcription: z
        .object({
          transcript: z.string().nullish(),
          isFinal: z.boolean().nullish(),
          wordTimestamps: z
            .array(
              z.object({
                word: z.string().nullish(),
                confidence: z.number().nullish(),
                startTimeMs: z.number().nullish(),
                endTimeMs: z.number().nullish(),
                speaker: z.number().nullish(),
              }),
            )
            .nullish(),
          voiceProfile: z
            .object({
              age: z.array(voiceProfileLabelSchema).nullish(),
              gender: z.array(voiceProfileLabelSchema).nullish(),
              emotion: z.array(voiceProfileLabelSchema).nullish(),
              vocalStyle: z.array(voiceProfileLabelSchema).nullish(),
              accent: z.array(voiceProfileLabelSchema).nullish(),
            })
            .nullish(),
        })
        .nullish(),
      usage: z
        .object({
          transcribedAudioMs: z.number().nullish(),
          modelId: z.string().nullish(),
        })
        .nullish(),
    }),
  );
});
