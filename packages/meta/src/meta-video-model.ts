import {
  AISDKError,
  InvalidResponseDataError,
  type Experimental_VideoModelV4 as VideoModelV4,
  type Experimental_VideoModelV4CallOptions as VideoModelV4CallOptions,
  type Experimental_VideoModelV4File as VideoModelV4File,
  type Experimental_VideoModelV4OperationStartResult as VideoModelV4OperationStartResult,
  type Experimental_VideoModelV4OperationStatusResult as VideoModelV4OperationStatusResult,
  type Experimental_VideoModelV4Result as VideoModelV4Result,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  convertImageModelFileToDataUri,
  createBinaryResponseHandler,
  createJsonResponseHandler,
  delay,
  encodePathSegment,
  getFromApi,
  getTopLevelMediaType,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  serializeModelOptions,
  validateTypes,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  zodSchema,
  type FetchFunction,
  type InferSchema,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  metaFailedResponseHandler,
  MetaVideoGenerationError,
  type MetaVideoBlockReason,
} from './meta-error';
import {
  metaVideoModelOptions,
  metaVideoRatios,
  type MetaVideoAudioReference,
  type MetaVideoImageReference,
  type MetaVideoModelId,
  type MetaVideoModelOptions,
  type MetaVideoRatio,
  type MetaVideoVideoReference,
} from './meta-video-model-options';

export type MetaVideoModelConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
};

export type MetaVideoErrorMetadata = {
  code?: string;
  message?: string;
  retryable?: boolean;
  blockReasons?: Array<MetaVideoBlockReason>;
};

export type MetaVideoUsageMetadata = {
  outputVideoSeconds?: number;
  inputVideoSeconds?: number;
  inputImages?: number;
};

export type MetaVideoProviderMetadata = {
  id: string;
  status?: string;
  seconds?: number;
  size?: string;
  createdAt?: number;
  completedAt?: number;
  referenceVideoCount: number;
  hasPreviousVideo: boolean;
  usage?: MetaVideoUsageMetadata;
  error?: MetaVideoErrorMetadata;
};

type MetaVideoOperation = {
  videoId: string;
  referenceVideoCount: number;
  hasPreviousVideo: boolean;
};

type MetaVideoStatusResult =
  | Exclude<VideoModelV4OperationStatusResult, { status: 'error' }>
  | {
      status: 'error';
      error: MetaVideoGenerationError;
      providerMetadata: { meta: MetaVideoProviderMetadata };
      response: VideoModelV4OperationStatusResult['response'];
    };

const DEFAULT_POLL_INTERVAL_MS = 10_000;
const DEFAULT_POLL_TIMEOUT_MS = 600_000;

const ALLOWED_RATIOS = new Set<string>(metaVideoRatios);

// Documented 720p output sizes for Muse Video 2.
const FRAME_SIZE_MAP: Record<
  string,
  { resolution: '720p'; ratio: MetaVideoRatio }
> = {
  '1280x720': { resolution: '720p', ratio: '16:9' },
  '720x1280': { resolution: '720p', ratio: '9:16' },
  '960x720': { resolution: '720p', ratio: '4:3' },
  '720x960': { resolution: '720p', ratio: '3:4' },
  '720x720': { resolution: '720p', ratio: '1:1' },
  '1680x720': { resolution: '720p', ratio: '21:9' },
};

const metaVideoOperationSchema = lazySchema(() =>
  zodSchema(
    z.object({
      videoId: z.string().min(1),
      referenceVideoCount: z.number().int().min(0),
      hasPreviousVideo: z.boolean(),
    }),
  ),
);

const metaVideoJobErrorSchema = () =>
  z.object({
    code: z.string().nullish(),
    message: z.string().nullish(),
    retryable: z.boolean().nullish(),
    block_reasons: z
      .array(
        z.object({
          rule: z.string().nullish(),
          content_type: z.string().nullish(),
        }),
      )
      .nullish(),
  });

const metaVideoJobSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
      status: z.string().nullish(),
      model: z.string().nullish(),
      progress: z.number().nullish(),
      created_at: z.number().nullish(),
      completed_at: z.number().nullish(),
      size: z.string().nullish(),
      seconds: z.union([z.string(), z.number()]).nullish(),
      usage: z
        .object({
          output_video_seconds: z.number().nullish(),
          input_video_seconds: z.number().nullish(),
          input_images: z.number().nullish(),
        })
        .nullish(),
      error: metaVideoJobErrorSchema().nullish(),
    }),
  ),
);

type MetaVideoJobResponse = InferSchema<typeof metaVideoJobSchema>;

function parseSeconds(
  value: string | number | null | undefined,
): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return undefined;
}

function mapImageReference(
  ref: MetaVideoImageReference,
): { file_id: string } | { image_url: string } {
  return 'fileId' in ref
    ? { file_id: ref.fileId }
    : { image_url: ref.imageUrl };
}

function mapVideoReference(
  ref: MetaVideoVideoReference,
): { file_id: string } | { video_url: string } | { video_id: string } {
  if ('fileId' in ref) {
    return { file_id: ref.fileId };
  }
  if ('videoId' in ref) {
    return { video_id: ref.videoId };
  }
  return { video_url: ref.videoUrl };
}

function mapAudioReference(
  ref: MetaVideoAudioReference,
): { file_id: string } | { audio_url: string } {
  return 'fileId' in ref
    ? { file_id: ref.fileId }
    : { audio_url: ref.audioUrl };
}

function nonImageFrameMediaType(file: VideoModelV4File): string | undefined {
  if (file.mediaType == null) {
    return undefined;
  }
  const topLevel = getTopLevelMediaType(file.mediaType);
  return topLevel === 'image' ? undefined : topLevel;
}

function extractErrorMetadata(
  jobError: MetaVideoJobResponse['error'],
): MetaVideoErrorMetadata | undefined {
  if (jobError == null) {
    return undefined;
  }

  const blockReasons: Array<MetaVideoBlockReason> | undefined =
    jobError.block_reasons != null
      ? jobError.block_reasons.map(reason => ({
          ...(reason.rule != null ? { rule: reason.rule } : {}),
          ...(reason.content_type != null
            ? { contentType: reason.content_type }
            : {}),
        }))
      : undefined;

  const metadata: MetaVideoErrorMetadata = {
    ...(jobError.code != null ? { code: jobError.code } : {}),
    ...(jobError.message != null ? { message: jobError.message } : {}),
    ...(jobError.retryable != null ? { retryable: jobError.retryable } : {}),
    ...(blockReasons != null ? { blockReasons } : {}),
  };

  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function formatFailureMessage(
  videoId: string,
  errorMetadata: MetaVideoErrorMetadata | undefined,
): string {
  const qualifiers: string[] = [];
  if (errorMetadata?.code != null) {
    qualifiers.push(`code: ${errorMetadata.code}`);
  }
  if (errorMetadata?.retryable != null) {
    qualifiers.push(`retryable: ${errorMetadata.retryable}`);
  }
  const qualifierSuffix =
    qualifiers.length > 0 ? ` (${qualifiers.join(', ')})` : '';

  const blockReasonSummary =
    errorMetadata?.blockReasons != null && errorMetadata.blockReasons.length > 0
      ? errorMetadata.blockReasons
          .map(reason =>
            [reason.rule, reason.contentType].filter(Boolean).join('/'),
          )
          .filter(Boolean)
          .join(', ')
      : '';
  const blockReasonSuffix =
    blockReasonSummary.length > 0
      ? ` [block reasons: ${blockReasonSummary}]`
      : '';

  if (errorMetadata?.message != null && errorMetadata.message.length > 0) {
    return `Meta video generation failed${qualifierSuffix}: ${errorMetadata.message}${blockReasonSuffix}`;
  }

  return `Meta video generation failed for video ${videoId}${qualifierSuffix}${blockReasonSuffix}`;
}

function extractUsageMetadata(
  jobUsage: MetaVideoJobResponse['usage'],
): MetaVideoUsageMetadata | undefined {
  if (jobUsage == null) {
    return undefined;
  }

  const usage: MetaVideoUsageMetadata = {
    ...(jobUsage.output_video_seconds != null
      ? { outputVideoSeconds: jobUsage.output_video_seconds }
      : {}),
    ...(jobUsage.input_video_seconds != null
      ? { inputVideoSeconds: jobUsage.input_video_seconds }
      : {}),
    ...(jobUsage.input_images != null
      ? { inputImages: jobUsage.input_images }
      : {}),
  };

  return Object.keys(usage).length > 0 ? usage : undefined;
}

function buildProviderMetadata({
  videoId,
  job,
  referenceVideoCount,
  hasPreviousVideo,
  errorMetadata,
}: {
  videoId: string;
  job: MetaVideoJobResponse;
  referenceVideoCount: number;
  hasPreviousVideo: boolean;
  errorMetadata?: MetaVideoErrorMetadata;
}): MetaVideoProviderMetadata {
  const seconds = parseSeconds(job.seconds);
  const usage = extractUsageMetadata(job.usage);

  return {
    id: videoId,
    ...(job.status != null ? { status: job.status } : {}),
    ...(seconds != null ? { seconds } : {}),
    ...(job.size != null ? { size: job.size } : {}),
    ...(job.created_at != null ? { createdAt: job.created_at } : {}),
    ...(job.completed_at != null ? { completedAt: job.completed_at } : {}),
    referenceVideoCount,
    hasPreviousVideo,
    ...(usage != null ? { usage } : {}),
    ...(errorMetadata != null ? { error: errorMetadata } : {}),
  };
}

export class MetaVideoModel implements VideoModelV4 {
  readonly specificationVersion = 'v4';
  readonly maxVideosPerCall = 1;

  static [WORKFLOW_SERIALIZE](model: MetaVideoModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: MetaVideoModelId;
    config: MetaVideoModelConfig;
  }) {
    return new MetaVideoModel(options.modelId, options.config);
  }

  constructor(
    readonly modelId: MetaVideoModelId,
    private readonly config: MetaVideoModelConfig,
  ) {}

  get provider(): string {
    return this.config.provider;
  }

  private async buildRequest(options: VideoModelV4CallOptions): Promise<{
    body: Record<string, unknown>;
    warnings: Array<SharedV4Warning>;
    metaOptions: MetaVideoModelOptions | undefined;
    referenceVideoCount: number;
    hasPreviousVideo: boolean;
  }> {
    const warnings: Array<SharedV4Warning> = [];

    const metaOptions = await parseProviderOptions({
      provider: 'meta',
      providerOptions: options.providerOptions,
      schema: metaVideoModelOptions,
    });

    if (options.n > 1) {
      warnings.push({
        type: 'unsupported',
        feature: 'n',
        details:
          'Meta video models generate one video per call. Only 1 video will be generated.',
      });
    }

    if (options.fps != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'fps',
        details:
          'Meta video models do not support custom FPS. Output is fixed at 24 fps.',
      });
    }

    if (options.seed != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'seed',
        details: 'Meta video models do not support seed.',
      });
    }

    if (options.generateAudio === false) {
      warnings.push({
        type: 'unsupported',
        feature: 'generateAudio',
        details: 'Meta video models always generate audio alongside the video.',
      });
    }

    // Resolution and ratio mapping: provider options take precedence over
    // standard call options. Documented 720p frame sizes imply a ratio when no
    // explicit ratio or aspectRatio is given.
    const frameSize =
      options.resolution != null
        ? FRAME_SIZE_MAP[options.resolution]
        : undefined;

    let resolution: string | undefined = metaOptions?.resolution;
    if (options.resolution != null) {
      const isNamed720p = options.resolution.toLowerCase() === '720p';
      if (resolution != null) {
        if (frameSize == null && !isNamed720p) {
          warnings.push({
            type: 'unsupported',
            feature: 'resolution',
            details:
              `Unsupported resolution "${options.resolution}". Meta Muse Video 2 only supports 720p; ` +
              `providerOptions.meta.resolution ("${resolution}") was used instead.`,
          });
        }
      } else if (frameSize != null || isNamed720p) {
        resolution = '720p';
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'resolution',
          details:
            `Unsupported resolution "${options.resolution}". Meta Muse Video 2 only supports 720p ` +
            '(1280x720, 720x1280, 960x720, 720x960, 720x720, 1680x720).',
        });
      }
    }

    let ratio: MetaVideoRatio | undefined = metaOptions?.ratio;
    if (ratio == null && options.aspectRatio != null) {
      if (ALLOWED_RATIOS.has(options.aspectRatio)) {
        ratio = options.aspectRatio as MetaVideoRatio;
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'aspectRatio',
          details:
            `Unsupported aspect ratio "${options.aspectRatio}". Meta Muse Video 2 supports ` +
            `${metaVideoRatios.join(', ')}.`,
        });
      }
    }
    if (ratio == null && frameSize != null) {
      ratio = frameSize.ratio;
    }

    const referenceImages: Array<{ file_id: string } | { image_url: string }> =
      [];
    const referenceVideos: Array<
      { file_id: string } | { video_url: string } | { video_id: string }
    > = [];
    const referenceAudios: Array<{ file_id: string } | { audio_url: string }> =
      [];

    // Standard start/first-frame image maps to the first entry in reference_images.
    const firstFrameImage = options.frameImages?.find(
      frame => frame.frameType === 'first_frame',
    )?.image;
    if (options.frameImages?.some(frame => frame.frameType === 'last_frame')) {
      warnings.push({
        type: 'unsupported',
        feature: 'frameImages',
        details:
          'Meta video models do not support last_frame conditioning. The last_frame was ignored.',
      });
    }

    const startImage = firstFrameImage ?? options.image;
    if (startImage != null) {
      const nonImage = nonImageFrameMediaType(startImage);
      if (nonImage != null) {
        warnings.push({
          type: 'unsupported',
          feature: firstFrameImage != null ? 'frameImages' : 'image',
          details:
            `Meta video models only accept an image for ${firstFrameImage != null ? 'first_frame' : 'image'}; ` +
            `the "${startImage.mediaType}" input was ignored. Pass video or audio clips via inputReferences or providerOptions.meta.`,
        });
      } else {
        referenceImages.push({
          image_url: convertImageModelFileToDataUri(startImage),
        });
      }
    }

    // Standard inputReferences are routed by top-level media type.
    for (const file of options.inputReferences ?? []) {
      const topLevelMediaType =
        file.mediaType != null
          ? getTopLevelMediaType(file.mediaType)
          : undefined;

      if (topLevelMediaType === 'image') {
        referenceImages.push({
          image_url: convertImageModelFileToDataUri(file),
        });
      } else if (topLevelMediaType === 'video') {
        referenceVideos.push({
          video_url: convertImageModelFileToDataUri(file),
        });
      } else if (topLevelMediaType === 'audio') {
        referenceAudios.push({
          audio_url: convertImageModelFileToDataUri(file),
        });
      } else if (topLevelMediaType == null) {
        warnings.push({
          type: 'compatibility',
          feature: 'inputReferences',
          details:
            'Meta routes inputReferences by mediaType; the reference without a mediaType was sent as an image. ' +
            'Pass { data, mediaType } to send a video or audio reference.',
        });
        referenceImages.push({
          image_url: convertImageModelFileToDataUri(file),
        });
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'inputReferences',
          details: `Meta video models only accept image, video, and audio references; the "${file.mediaType}" reference was ignored.`,
        });
      }
    }

    for (const ref of metaOptions?.referenceImages ?? []) {
      referenceImages.push(mapImageReference(ref));
    }
    for (const ref of metaOptions?.referenceVideos ?? []) {
      referenceVideos.push(mapVideoReference(ref));
    }
    for (const ref of metaOptions?.referenceAudios ?? []) {
      referenceAudios.push(mapAudioReference(ref));
    }

    const previousVideo =
      metaOptions?.previousVideo != null
        ? mapVideoReference(metaOptions.previousVideo)
        : undefined;

    const body: Record<string, unknown> = {
      model: this.modelId,
      ...(options.prompt != null ? { prompt: options.prompt } : {}),
      ...(referenceImages.length > 0
        ? { reference_images: referenceImages }
        : {}),
      ...(referenceVideos.length > 0
        ? { reference_videos: referenceVideos }
        : {}),
      ...(referenceAudios.length > 0
        ? { reference_audios: referenceAudios }
        : {}),
      ...(previousVideo != null ? { previous_video: previousVideo } : {}),
      ...(options.duration != null ? { duration: options.duration } : {}),
      ...(ratio != null ? { ratio } : {}),
      ...(resolution != null ? { resolution } : {}),
      ...(metaOptions?.safetyIdentifier != null
        ? { safety_identifier: metaOptions.safetyIdentifier }
        : {}),
    };

    return {
      body,
      warnings,
      metaOptions,
      referenceVideoCount: referenceVideos.length,
      hasPreviousVideo: previousVideo != null,
    };
  }

  async doStart(
    options: Parameters<NonNullable<VideoModelV4['doStart']>>[0],
  ): Promise<VideoModelV4OperationStartResult> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const { body, warnings, referenceVideoCount, hasPreviousVideo } =
      await this.buildRequest(options);

    const { value: createResponse, responseHeaders } = await postJsonToApi({
      url: `${this.config.baseURL}/videos`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
      ),
      body,
      failedResponseHandler: metaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(metaVideoJobSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const videoId = createResponse.id;
    if (!videoId) {
      throw new InvalidResponseDataError({
        data: createResponse,
        message: 'Meta video API did not return a video id.',
      });
    }

    if (createResponse.status === 'failed') {
      const errorMetadata = extractErrorMetadata(createResponse.error);
      throw new MetaVideoGenerationError({
        videoId,
        message: formatFailureMessage(videoId, errorMetadata),
        code: errorMetadata?.code,
        retryable: errorMetadata?.retryable,
        blockReasons: errorMetadata?.blockReasons,
      });
    }

    const operation: MetaVideoOperation = {
      videoId,
      referenceVideoCount,
      hasPreviousVideo,
    };

    return {
      operation,
      warnings,
      providerMetadata: {
        meta: buildProviderMetadata({
          videoId,
          job: createResponse,
          referenceVideoCount,
          hasPreviousVideo,
        }),
      },
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
      },
    };
  }

  private async getStatus(
    options: Parameters<NonNullable<VideoModelV4['doStatus']>>[0],
  ): Promise<MetaVideoStatusResult> {
    const operation = await validateTypes({
      value: options.operation,
      schema: metaVideoOperationSchema,
    });

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const combinedHeaders = combineHeaders(
      await resolve(this.config.headers),
      options.headers,
    );

    const { value: statusResponse, responseHeaders } = await getFromApi({
      url: `${this.config.baseURL}/videos/${encodePathSegment(operation.videoId)}`,
      validateUrl: true,
      trustedOrigin: this.config.baseURL,
      credentialedOrigin: this.config.baseURL,
      headers: combinedHeaders,
      failedResponseHandler: metaFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(metaVideoJobSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const response = {
      timestamp: currentDate,
      modelId: this.modelId,
      headers: responseHeaders,
    };

    if (
      statusResponse.status === 'queued' ||
      statusResponse.status === 'in_progress'
    ) {
      return {
        status: 'pending',
        providerMetadata: {
          meta: buildProviderMetadata({
            videoId: operation.videoId,
            job: statusResponse,
            referenceVideoCount: operation.referenceVideoCount,
            hasPreviousVideo: operation.hasPreviousVideo,
          }),
        },
        response,
      };
    }

    if (statusResponse.status === 'failed') {
      const errorMetadata = extractErrorMetadata(statusResponse.error);
      const message = formatFailureMessage(operation.videoId, errorMetadata);

      return {
        status: 'error',
        error: new MetaVideoGenerationError({
          videoId: operation.videoId,
          message,
          code: errorMetadata?.code,
          retryable: errorMetadata?.retryable,
          blockReasons: errorMetadata?.blockReasons,
        }),
        providerMetadata: {
          meta: buildProviderMetadata({
            videoId: operation.videoId,
            job: statusResponse,
            referenceVideoCount: operation.referenceVideoCount,
            hasPreviousVideo: operation.hasPreviousVideo,
            errorMetadata,
          }),
        },
        response,
      };
    }

    if (statusResponse.status !== 'completed') {
      throw new InvalidResponseDataError({
        data: statusResponse,
        message: `Meta returned an unexpected video job status: ${JSON.stringify(statusResponse.status)}.`,
      });
    }

    // Download the MP4 binary through the authenticated /content endpoint.
    const { value: videoBytes, responseHeaders: contentHeaders } =
      await getFromApi({
        url: `${this.config.baseURL}/videos/${encodePathSegment(operation.videoId)}/content`,
        validateUrl: true,
        trustedOrigin: this.config.baseURL,
        credentialedOrigin: this.config.baseURL,
        headers: combinedHeaders,
        failedResponseHandler: metaFailedResponseHandler,
        successfulResponseHandler: createBinaryResponseHandler(),
        abortSignal: options.abortSignal,
        fetch: this.config.fetch,
      });

    const contentType = contentHeaders?.['content-type']?.split(';')[0]?.trim();
    const mediaType =
      contentType != null && contentType.startsWith('video/')
        ? contentType
        : 'video/mp4';

    return {
      status: 'completed',
      videos: [
        {
          type: 'binary',
          data: videoBytes,
          mediaType,
        },
      ],
      warnings: [],
      providerMetadata: {
        meta: buildProviderMetadata({
          videoId: operation.videoId,
          job: statusResponse,
          referenceVideoCount: operation.referenceVideoCount,
          hasPreviousVideo: operation.hasPreviousVideo,
        }),
      },
      response,
    };
  }

  async doStatus(
    options: Parameters<NonNullable<VideoModelV4['doStatus']>>[0],
  ): Promise<VideoModelV4OperationStatusResult> {
    const result = await this.getStatus(options);
    return result.status === 'error'
      ? {
          status: 'error',
          error: result.error.message,
          providerMetadata: result.providerMetadata,
          response: result.response,
        }
      : result;
  }

  async doGenerate(
    options: VideoModelV4CallOptions,
  ): Promise<VideoModelV4Result> {
    const metaOptions = await parseProviderOptions({
      provider: 'meta',
      providerOptions: options.providerOptions,
      schema: metaVideoModelOptions,
    });
    const pollIntervalMs =
      metaOptions?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const pollTimeoutMs = metaOptions?.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;

    const startResult = await this.doStart(options);
    const operation = startResult.operation as MetaVideoOperation;
    const startTime = Date.now();

    while (true) {
      const elapsedMs = Date.now() - startTime;
      if (elapsedMs >= pollTimeoutMs) {
        throw new AISDKError({
          name: 'META_VIDEO_GENERATION_TIMEOUT',
          message: `Meta video generation timed out after ${pollTimeoutMs}ms. Video ID: ${operation.videoId}`,
        });
      }

      await delay(Math.min(pollIntervalMs, pollTimeoutMs - elapsedMs), {
        abortSignal: options.abortSignal,
      });

      const statusResult = await this.getStatus({
        operation,
        headers: options.headers,
        abortSignal: options.abortSignal,
      });

      if (statusResult.status === 'pending') {
        continue;
      }

      if (statusResult.status === 'error') {
        throw statusResult.error;
      }

      return {
        videos: statusResult.videos,
        warnings: [...startResult.warnings, ...statusResult.warnings],
        providerMetadata: statusResult.providerMetadata,
        response: statusResult.response,
      };
    }
  }
}
