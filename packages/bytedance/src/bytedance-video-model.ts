import {
  AISDKError,
  type Experimental_VideoModelV4 as VideoModelV4,
  type Experimental_VideoModelV4CallOptions as VideoModelV4CallOptions,
  type Experimental_VideoModelV4File as VideoModelV4File,
  type Experimental_VideoModelV4OperationStartResult as VideoModelV4OperationStartResult,
  type Experimental_VideoModelV4OperationStatusResult as VideoModelV4OperationStatusResult,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  convertImageModelFileToDataUri,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  encodePathSegment,
  getFromApi,
  getTopLevelMediaType,
  parseProviderOptions,
  postJsonToApi,
  resolve,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { ByteDanceConfig } from './bytedance-config';
import {
  byteDanceVideoModelOptionsSchema,
  type ByteDanceVideoModelOptions,
} from './bytedance-video-model-options';
import type { ByteDanceVideoModelId } from './bytedance-video-settings';

const HANDLED_PROVIDER_OPTIONS = new Set([
  'watermark',
  'generateAudio',
  'cameraFixed',
  'returnLastFrame',
  'serviceTier',
  'draft',
  'omniReferenceTaskType',
  'outputFormat',
  'lastFrameImage',
  'referenceImages',
  'referenceVideos',
  'referenceAudio',
  'pollIntervalMs',
  'pollTimeoutMs',
]);

const RESOLUTION_MAP: Record<string, string> = {
  '854x480': '480p',
  '480x854': '480p',
  '864x496': '480p',
  '496x864': '480p',
  '752x560': '480p',
  '560x752': '480p',
  '640x640': '480p',
  '992x432': '480p',
  '432x992': '480p',
  '864x480': '480p',
  '480x864': '480p',
  '736x544': '480p',
  '544x736': '480p',
  '960x416': '480p',
  '416x960': '480p',
  '832x480': '480p',
  '480x832': '480p',
  '624x624': '480p',
  '1280x720': '720p',
  '720x1280': '720p',
  '1112x834': '720p',
  '834x1112': '720p',
  '960x960': '720p',
  '1470x630': '720p',
  '630x1470': '720p',
  '1248x704': '720p',
  '704x1248': '720p',
  '1120x832': '720p',
  '832x1120': '720p',
  '1504x640': '720p',
  '640x1504': '720p',
  '1920x1080': '1080p',
  '1080x1920': '1080p',
  '1664x1248': '1080p',
  '1248x1664': '1080p',
  '1440x1440': '1080p',
  '2206x946': '1080p',
  '946x2206': '1080p',
  '1920x1088': '1080p',
  '1088x1920': '1080p',
  '2176x928': '1080p',
  '928x2176': '1080p',
  '3840x2160': '4k',
  '2160x3840': '4k',
  '3326x2494': '4k',
  '2494x3326': '4k',
  '2880x2880': '4k',
  '4398x1886': '4k',
};

interface ByteDanceVideoModelConfig extends ByteDanceConfig {
  _internal?: {
    currentDate?: () => Date;
  };
}

type ByteDanceVideoOperation = {
  taskId: string;
  // Absent on operations started by versions that did not record it.
  resolvedInputs?: {
    videoCount: number;
  };
};

function getFirstFrameImage(
  options: VideoModelV4CallOptions,
): VideoModelV4File | undefined {
  return options.frameImages?.find(frame => frame.frameType === 'first_frame')
    ?.image;
}

function resolveStartImage(
  options: VideoModelV4CallOptions,
): VideoModelV4File | undefined {
  return getFirstFrameImage(options) ?? options.image;
}

const isVideoFile = (f: VideoModelV4File) =>
  f.mediaType != null && getTopLevelMediaType(f.mediaType) === 'video';

const isAudioFile = (f: VideoModelV4File) =>
  f.mediaType != null && getTopLevelMediaType(f.mediaType) === 'audio';

function resolveReferenceContent(
  options: VideoModelV4CallOptions,
  byteDanceOptions: ByteDanceVideoModelOptions | undefined,
  warnings: SharedV4Warning[],
): Array<Record<string, unknown>> {
  if (options.frameImages != null && options.frameImages.length > 0) {
    return [];
  }

  const inputReferences = options.inputReferences;

  if (inputReferences != null && inputReferences.length > 0) {
    return inputReferences.map(reference => {
      if (reference.type === 'url' && reference.mediaType == null) {
        warnings.push({
          type: 'unsupported',
          feature: 'inputReferences',
          details:
            'ByteDance requires an explicit mediaType to route URL references as ' +
            'video, audio or image. Pass { data: url, mediaType: "video/mp4" } for video ' +
            'references. The reference was treated as an image.',
        });
      }

      const url = convertImageModelFileToDataUri(reference);
      if (isVideoFile(reference)) {
        return {
          type: 'video_url',
          video_url: { url },
          role: 'reference_video',
        };
      }
      if (isAudioFile(reference)) {
        return {
          type: 'audio_url',
          audio_url: { url },
          role: 'reference_audio',
        };
      }
      return { type: 'image_url', image_url: { url }, role: 'reference_image' };
    });
  }

  const content: Array<Record<string, unknown>> = [];

  for (const imageUrl of byteDanceOptions?.referenceImages ?? []) {
    content.push({
      type: 'image_url',
      image_url: { url: imageUrl },
      role: 'reference_image',
    });
  }

  for (const videoUrl of byteDanceOptions?.referenceVideos ?? []) {
    content.push({
      type: 'video_url',
      video_url: { url: videoUrl },
      role: 'reference_video',
    });
  }

  return content;
}

function resolveLastFrameImage(
  options: VideoModelV4CallOptions,
  byteDanceOptions: ByteDanceVideoModelOptions | undefined,
): string | undefined {
  const lastFrame = options.frameImages?.find(
    frame => frame.frameType === 'last_frame',
  )?.image;

  if (lastFrame != null) {
    return convertImageModelFileToDataUri(lastFrame);
  }

  return byteDanceOptions?.lastFrameImage ?? undefined;
}

export class ByteDanceVideoModel implements VideoModelV4 {
  readonly specificationVersion = 'v4';
  readonly maxVideosPerCall = 1;

  get provider(): string {
    return this.config.provider;
  }

  constructor(
    readonly modelId: ByteDanceVideoModelId,
    private readonly config: ByteDanceVideoModelConfig,
  ) {}

  private async buildRequestBody(options: VideoModelV4CallOptions): Promise<{
    body: Record<string, unknown>;
    warnings: SharedV4Warning[];
    resolvedInputs: NonNullable<ByteDanceVideoOperation['resolvedInputs']>;
  }> {
    const warnings: SharedV4Warning[] = [];

    const byteDanceOptions = await parseProviderOptions({
      provider: 'bytedance',
      providerOptions: options.providerOptions,
      schema: byteDanceVideoModelOptionsSchema,
    });

    // Polling is orchestrated by the AI SDK core via doStart/doStatus, so the
    // legacy provider-level poll options no longer have any effect.
    for (const setting of ['pollIntervalMs', 'pollTimeoutMs'] as const) {
      if (byteDanceOptions?.[setting] != null) {
        warnings.push({
          type: 'deprecated',
          setting,
          message:
            `\`${setting}\` is ignored. Polling is orchestrated by the AI SDK: ` +
            'pass `poll: { intervalMs, timeoutMs }` to `generateVideo` instead.',
        });
      }
    }

    // Warn about unsupported standard options
    if (options.fps) {
      warnings.push({
        type: 'unsupported',
        feature: 'fps',
        details:
          'ByteDance video models do not support custom FPS. Frame rate is fixed at 24 fps.',
      });
    }

    if (options.n != null && options.n > 1) {
      warnings.push({
        type: 'unsupported',
        feature: 'n',
        details:
          'ByteDance video models do not support generating multiple videos per call. ' +
          'Only 1 video will be generated.',
      });
    }

    const content: Array<Record<string, unknown>> = [];

    if (options.prompt != null) {
      content.push({
        type: 'text',
        text: options.prompt,
      });
    }

    const startImage = resolveStartImage(options);
    const lastFrameImageUrl = resolveLastFrameImage(options, byteDanceOptions);
    const referenceContent = resolveReferenceContent(
      options,
      byteDanceOptions,
      warnings,
    );

    if (startImage != null) {
      content.push({
        type: 'image_url',
        image_url: { url: convertImageModelFileToDataUri(startImage) },
        ...(lastFrameImageUrl != null
          ? { role: 'first_frame' }
          : referenceContent.length > 0
            ? { role: 'reference_image' }
            : {}),
      });
    }

    // Add last frame image if provided
    if (lastFrameImageUrl != null) {
      content.push({
        type: 'image_url',
        image_url: { url: lastFrameImageUrl },
        role: 'last_frame',
      });
    }

    for (const entry of referenceContent) {
      content.push(entry);
    }

    // Add reference audio if provided
    if (
      byteDanceOptions?.referenceAudio != null &&
      byteDanceOptions.referenceAudio.length > 0
    ) {
      for (const audioUrl of byteDanceOptions.referenceAudio) {
        content.push({
          type: 'audio_url',
          audio_url: { url: audioUrl },
          role: 'reference_audio',
        });
      }
    }

    const body: Record<string, unknown> = {
      model: this.modelId,
      content,
    };

    if (options.aspectRatio) {
      body.ratio = options.aspectRatio;
    }

    if (options.duration) {
      body.duration = options.duration;
    }

    if (options.seed != null) {
      body.seed = options.seed;
    }

    if (options.resolution) {
      const mapped = RESOLUTION_MAP[options.resolution];
      if (mapped) {
        body.resolution = mapped;
      } else {
        body.resolution = options.resolution;
      }
    }

    const generateAudio =
      options.generateAudio ?? byteDanceOptions?.generateAudio;
    if (generateAudio != null) {
      body.generate_audio = generateAudio;
    }

    if (byteDanceOptions != null) {
      if (byteDanceOptions.watermark != null) {
        body.watermark = byteDanceOptions.watermark;
      }
      if (byteDanceOptions.cameraFixed != null) {
        body.camera_fixed = byteDanceOptions.cameraFixed;
      }
      if (byteDanceOptions.returnLastFrame != null) {
        body.return_last_frame = byteDanceOptions.returnLastFrame;
      }
      if (byteDanceOptions.serviceTier != null) {
        body.service_tier = byteDanceOptions.serviceTier;
      }
      if (byteDanceOptions.draft != null) {
        body.draft = byteDanceOptions.draft;
      }
      if (byteDanceOptions.omniReferenceTaskType != null) {
        body.omni_reference_task_type = byteDanceOptions.omniReferenceTaskType;
      }
      if (byteDanceOptions.outputFormat != null) {
        body.output_format = byteDanceOptions.outputFormat;
      }
      // Pass through any additional options not explicitly handled
      for (const [key, value] of Object.entries(byteDanceOptions)) {
        if (!HANDLED_PROVIDER_OPTIONS.has(key)) {
          body[key] = value;
        }
      }
    }

    // Counted from the final body: frame images drop references,
    // inputReferences replace the legacy reference options, and a raw
    // `content` provider option replaces the built content entirely.
    const videoCount = Array.isArray(body.content)
      ? body.content.filter(entry => entry?.type === 'video_url').length
      : 0;

    return { body, warnings, resolvedInputs: { videoCount } };
  }

  async doStart(
    options: Parameters<NonNullable<VideoModelV4['doStart']>>[0],
  ): Promise<VideoModelV4OperationStartResult> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { body, warnings, resolvedInputs } =
      await this.buildRequestBody(options);

    // Progress notifications require a protocol-aware receiver, so omit handleWebhookOption.
    // Forward webhookUrl for a caller-owned receiver that filters progress notifications.
    if (options.webhookUrl != null) {
      body.callback_url = options.webhookUrl;
    }

    const { value: createResponse, responseHeaders } = await postJsonToApi({
      url: `${this.config.baseURL}/contents/generations/tasks`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler: byteDanceFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        byteDanceTaskResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const taskId = createResponse.id;

    if (!taskId) {
      throw new AISDKError({
        name: 'BYTEDANCE_VIDEO_GENERATION_ERROR',
        message: 'No task ID returned from API',
      });
    }

    return {
      operation: { taskId, resolvedInputs } satisfies ByteDanceVideoOperation,
      warnings,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
      },
    };
  }

  async doStatus(
    options: Parameters<NonNullable<VideoModelV4['doStatus']>>[0],
  ): Promise<VideoModelV4OperationStatusResult> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { taskId, resolvedInputs } =
      options.operation as ByteDanceVideoOperation;

    const { value: statusResponse, responseHeaders } = await getFromApi({
      url: `${this.config.baseURL}/contents/generations/tasks/${encodePathSegment(taskId)}`,
      validateUrl: true,
      trustedOrigin: this.config.baseURL,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      failedResponseHandler: byteDanceFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        byteDanceStatusResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    if (statusResponse.status === 'succeeded') {
      const videoUrl = statusResponse.content?.video_url;

      if (!videoUrl) {
        throw new AISDKError({
          name: 'BYTEDANCE_VIDEO_GENERATION_ERROR',
          message: `No video URL in response. Task ID: ${taskId}`,
        });
      }

      return {
        status: 'completed',
        videos: [
          {
            type: 'url',
            url: videoUrl,
            mediaType:
              statusResponse.output_format === 'mov'
                ? 'video/quicktime'
                : 'video/mp4',
          },
        ],
        warnings: [],
        response: {
          timestamp: currentDate,
          modelId: this.modelId,
          headers: responseHeaders,
        },
        providerMetadata: {
          bytedance: {
            taskId,
            usage: statusResponse.usage,
            ...(statusResponse.content?.last_frame_url != null
              ? { lastFrameUrl: statusResponse.content.last_frame_url }
              : {}),
            ...(resolvedInputs != null ? { resolvedInputs } : {}),
            ...(statusResponse.resolution != null
              ? { resolution: statusResponse.resolution }
              : {}),
            ...(statusResponse.ratio != null
              ? { ratio: statusResponse.ratio }
              : {}),
            ...(statusResponse.duration != null
              ? { duration: statusResponse.duration }
              : {}),
          },
        },
      };
    }

    // ModelArk documents `cancelled`; `canceled` is handled defensively.
    if (
      statusResponse.status === 'failed' ||
      statusResponse.status === 'expired' ||
      statusResponse.status === 'cancelled' ||
      statusResponse.status === 'canceled'
    ) {
      // Fall back to the raw body when the task carries no structured reason,
      // so a failure is never reported without any diagnostic detail.
      const failureDetails =
        statusResponse.error?.message ??
        statusResponse.error?.code ??
        JSON.stringify(statusResponse);

      return {
        status: 'error',
        error: `Video generation ${statusResponse.status}. Task ID: ${taskId}. ${failureDetails}`,
        response: {
          timestamp: currentDate,
          modelId: this.modelId,
          headers: responseHeaders,
        },
      };
    }

    return {
      status: 'pending',
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
      },
    };
  }
}

const byteDanceTaskResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
    }),
  ),
);

const byteDanceStatusResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
      model: z.string().nullish(),
      status: z.string(),
      output_format: z.string().nullish(),
      resolution: z.string().nullish(),
      ratio: z.string().nullish(),
      duration: z.number().nullish(),
      content: z
        .object({
          video_url: z.string().nullish(),
          last_frame_url: z.string().nullish(),
        })
        .nullish(),
      usage: z
        .object({
          completion_tokens: z.number().nullish(),
        })
        .nullish(),
      // Present on failed tasks (the HTTP response itself is still 200).
      error: z
        .object({
          code: z.string().nullish(),
          message: z.string().nullish(),
        })
        .nullish(),
    }),
  ),
);

const byteDanceErrorSchema = lazySchema(() =>
  zodSchema(
    z.object({
      error: z
        .object({
          message: z.string(),
          code: z.string().nullish(),
        })
        .nullish(),
      message: z.string().nullish(),
    }),
  ),
);

const byteDanceFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: byteDanceErrorSchema,
  errorToMessage: data =>
    data.error?.message ?? data.message ?? 'Unknown error',
});
