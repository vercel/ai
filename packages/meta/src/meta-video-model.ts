import {
  AISDKError,
  APICallError,
  InvalidResponseDataError,
  type Experimental_VideoModelV3 as VideoModelV3,
  type Experimental_VideoModelV3CallOptions as VideoModelV3CallOptions,
  type Experimental_VideoModelV3File as VideoModelV3File,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  convertImageModelFileToDataUri,
  createBinaryResponseHandler,
  createJsonResponseHandler,
  delay,
  encodePathSegment,
  getErrorMessage,
  getFromApi,
  isAbortError,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  resolve,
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
    initialRetryDelayMs?: number;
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

export type MetaVideoJobMetadata = {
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

export type MetaVideoProviderMetadata = MetaVideoJobMetadata & {
  videos?: Array<MetaVideoJobMetadata>;
};

const contentDeliveryErrorName = 'AI_MetaVideoContentDeliveryError';
const contentDeliveryErrorMarker = `vercel.ai.error.${contentDeliveryErrorName}`;
const contentDeliveryErrorSymbol = Symbol.for(contentDeliveryErrorMarker);

/**
 * Non-retryable error thrown when a Meta video job finished
 * (`status: 'completed'`) but downloading the MP4 from
 * `/v1/videos/{video_id}/content` failed permanently, exhausted internal
 * retries, or timed out.
 *
 * Carries `videoId`, `videoMetadata`, and `providerMetadata` so callers can
 * distinguish a rendered-but-undelivered clip from a failed render without
 * causing the outer retry wrapper to submit a second render job.
 */
export class MetaVideoContentDeliveryError extends APICallError {
  private readonly [contentDeliveryErrorSymbol] = true; // used in isInstance

  readonly videoId: string;
  readonly code = 'content_unavailable' as const;
  readonly videoMetadata: MetaVideoJobMetadata;
  readonly providerMetadata: { meta: MetaVideoProviderMetadata };

  constructor({
    videoId,
    videoMetadata,
    message,
    url,
    statusCode,
    responseHeaders,
    responseBody,
    data,
    cause,
  }: {
    videoId: string;
    videoMetadata: MetaVideoJobMetadata;
    message: string;
    url: string;
    statusCode?: number;
    responseHeaders?: Record<string, string>;
    responseBody?: string;
    data?: unknown;
    cause?: unknown;
  }) {
    super({
      message,
      url,
      requestBodyValues: undefined,
      statusCode,
      responseHeaders,
      responseBody,
      isRetryable: false,
      data,
      cause,
    });

    this.name = contentDeliveryErrorName;
    this.videoId = videoId;
    this.videoMetadata = videoMetadata;
    this.providerMetadata = {
      meta: {
        ...videoMetadata,
        videos: [videoMetadata],
      },
    };
  }

  static isInstance(error: unknown): error is MetaVideoContentDeliveryError {
    return AISDKError.hasMarker(error, contentDeliveryErrorMarker);
  }
}

type VideoModelResult = Awaited<ReturnType<VideoModelV3['doGenerate']>>;

const DEFAULT_POLL_INTERVAL_MS = 10_000;
const DEFAULT_POLL_TIMEOUT_MS = 600_000;
const DEFAULT_MAX_TRANSIENT_RETRIES = 3;
const DEFAULT_INITIAL_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;

const ALLOWED_RATIOS = new Set<string>(metaVideoRatios);

// Positive whole-number decimal strings (rejects 0, negatives, fractions, hex, exponents).
const POSITIVE_DECIMAL_INTEGER_PATTERN = /^[1-9]\d*$/;

const FETCH_FAILED_MESSAGES = new Set(['fetch failed', 'failed to fetch']);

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
      // Optional undocumented field returned on completed jobs; parsed
      // tolerantly below so unexpected shapes do not discard a completed clip.
      usage: z.unknown().optional(),
      error: metaVideoJobErrorSchema().nullish(),
    }),
  ),
);

type MetaVideoJobResponse = InferSchema<typeof metaVideoJobSchema>;

function getTopLevelMediaType(mediaType: string): string {
  const slashIndex = mediaType.indexOf('/');
  const top = slashIndex === -1 ? mediaType : mediaType.slice(0, slashIndex);
  return top.trim().toLowerCase();
}

function createAbortError(): Error {
  return typeof DOMException !== 'undefined'
    ? new DOMException('The operation was aborted.', 'AbortError')
    : Object.assign(new Error('The operation was aborted.'), {
        name: 'AbortError',
      });
}

function createTimeoutError(
  videoId: string,
  pollTimeoutMs: number,
): MetaVideoGenerationError {
  return new MetaVideoGenerationError({
    videoId,
    message: `Meta video generation timed out after ${pollTimeoutMs}ms. Video ID: ${videoId}`,
  });
}

function parseSeconds(
  value: string | number | null | undefined,
  job: MetaVideoJobResponse,
): number | undefined {
  if (value == null) {
    return undefined;
  }

  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value > 0) {
      return value;
    }
  } else if (POSITIVE_DECIMAL_INTEGER_PATTERN.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  throw new InvalidResponseDataError({
    data: job,
    message: `Meta returned an invalid video duration ("seconds"): ${JSON.stringify(value)}.`,
  });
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

function nonImageFrameMediaType(file: VideoModelV3File): string | undefined {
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

function readNonNegativeNumber(
  record: Record<string, unknown>,
  key: string,
): { ok: true; value: number | undefined } | { ok: false } {
  const value = record[key];
  if (value == null) {
    return { ok: true, value: undefined };
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return { ok: true, value };
  }
  return { ok: false };
}

function extractUsageMetadata(
  rawUsage: unknown,
): MetaVideoUsageMetadata | undefined {
  if (
    rawUsage == null ||
    typeof rawUsage !== 'object' ||
    Array.isArray(rawUsage)
  ) {
    return undefined;
  }

  const record = rawUsage as Record<string, unknown>;
  const outputVideoSeconds = readNonNegativeNumber(
    record,
    'output_video_seconds',
  );
  const inputVideoSeconds = readNonNegativeNumber(
    record,
    'input_video_seconds',
  );
  const inputImages = readNonNegativeNumber(record, 'input_images');

  if (!outputVideoSeconds.ok || !inputVideoSeconds.ok || !inputImages.ok) {
    return undefined;
  }

  const usage: MetaVideoUsageMetadata = {
    ...(outputVideoSeconds.value != null
      ? { outputVideoSeconds: outputVideoSeconds.value }
      : {}),
    ...(inputVideoSeconds.value != null
      ? { inputVideoSeconds: inputVideoSeconds.value }
      : {}),
    ...(inputImages.value != null ? { inputImages: inputImages.value } : {}),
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
}): MetaVideoJobMetadata {
  const seconds = parseSeconds(job.seconds, job);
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

function isTransientPostSubmitError(error: unknown): boolean {
  if (APICallError.isInstance(error)) {
    return (
      error.isRetryable === true ||
      error.statusCode === 408 ||
      error.statusCode === 409 ||
      error.statusCode === 429 ||
      (error.statusCode != null && error.statusCode >= 500)
    );
  }

  if (
    error instanceof TypeError &&
    FETCH_FAILED_MESSAGES.has(error.message.toLowerCase())
  ) {
    return true;
  }

  return false;
}

function getRetryDelayMs(
  error: unknown,
  attempt: number,
  initialDelayMs: number,
): number {
  const exponentialDelay = Math.min(
    initialDelayMs * 2 ** attempt,
    MAX_RETRY_DELAY_MS,
  );

  if (!APICallError.isInstance(error) || error.responseHeaders == null) {
    return exponentialDelay;
  }

  const normalized = Object.fromEntries(
    Object.entries(error.responseHeaders).map(([k, v]) => [k.toLowerCase(), v]),
  );

  const retryAfterMs = normalized['retry-after-ms'];
  if (retryAfterMs != null) {
    const parsed = parseFloat(retryAfterMs);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 60_000) {
      return parsed;
    }
  }

  const retryAfter = normalized['retry-after'];
  if (retryAfter != null) {
    const seconds = parseFloat(retryAfter);
    if (Number.isFinite(seconds)) {
      const ms = seconds * 1000;
      if (ms >= 0 && ms <= 60_000) {
        return ms;
      }
    } else {
      const ms = Date.parse(retryAfter) - Date.now();
      if (Number.isFinite(ms) && ms >= 0 && ms <= 60_000) {
        return ms;
      }
    }
  }

  return exponentialDelay;
}

/**
 * Bounds an in-flight GET request by the remaining `pollTimeoutMs` deadline,
 * combining the deadline abort signal with the caller's `abortSignal`.
 */
async function withDeadlineAbort<T>({
  deadline,
  pollTimeoutMs,
  videoId,
  callerAbortSignal,
  fn,
}: {
  deadline: number;
  pollTimeoutMs: number;
  videoId: string;
  callerAbortSignal?: AbortSignal;
  fn: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  if (callerAbortSignal?.aborted) {
    throw callerAbortSignal.reason ?? createAbortError();
  }

  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    throw createTimeoutError(videoId, pollTimeoutMs);
  }

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerAbortSignal?.reason ?? createAbortError());
  };
  callerAbortSignal?.addEventListener('abort', onCallerAbort, { once: true });

  let rejectOnTimeout!: (error: Error) => void;
  const timeoutPromise = new Promise<never>((_, reject) => {
    rejectOnTimeout = reject;
  });

  const timeoutId = setTimeout(() => {
    timedOut = true;
    const timeoutError = createTimeoutError(videoId, pollTimeoutMs);
    controller.abort(timeoutError);
    rejectOnTimeout(timeoutError);
  }, remainingMs);

  const fnPromise = fn(controller.signal);
  // Avoid unhandled rejection if the timeout wins while the aborted fetch settles.
  fnPromise.catch(() => {});

  try {
    return await Promise.race([fnPromise, timeoutPromise]);
  } catch (error) {
    // Response handlers wrap body-read aborts in APICallError, so surface the
    // caller's abort reason directly instead of the wrapped error.
    if (callerAbortSignal?.aborted) {
      throw callerAbortSignal.reason ?? createAbortError();
    }
    if (timedOut) {
      throw createTimeoutError(videoId, pollTimeoutMs);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    callerAbortSignal?.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Wraps any terminal post-submit error into a non-retryable error carrying
 * `videoId`, so the v6 `experimental_generateVideo` outer retry loop never
 * re-invokes `doGenerate` and creates a second render job.
 *
 * When `completedMetadata` is provided (failure during `/content` download
 * after the render completed), throws `MetaVideoContentDeliveryError` so
 * callers retain the completed job's `id`, `seconds`, `size`, `usage`, and
 * `videos` metadata.
 */
function toNonRetryablePostSubmitError({
  error,
  videoId,
  phase,
  url,
  completedMetadata,
}: {
  error: unknown;
  videoId: string;
  phase: 'status poll' | 'content download';
  url: string;
  completedMetadata?: MetaVideoJobMetadata;
}): Error {
  if (isAbortError(error)) {
    return error as Error;
  }

  if (completedMetadata != null) {
    const apiError = APICallError.isInstance(error) ? error : undefined;
    return new MetaVideoContentDeliveryError({
      videoId,
      videoMetadata: completedMetadata,
      message: `Meta video content download failed after completion for video ${videoId}: ${getErrorMessage(error)}`,
      url: apiError?.url ?? url,
      statusCode: apiError?.statusCode,
      responseHeaders: apiError?.responseHeaders,
      responseBody: apiError?.responseBody,
      data: apiError?.data,
      cause: error,
    });
  }

  if (
    MetaVideoGenerationError.isInstance(error) ||
    InvalidResponseDataError.isInstance(error) ||
    (AISDKError.isInstance(error) && !APICallError.isInstance(error))
  ) {
    return error;
  }

  if (APICallError.isInstance(error)) {
    return new APICallError({
      message: `Meta video ${phase} failed for video ${videoId}: ${error.message}`,
      url: error.url,
      requestBodyValues: error.requestBodyValues,
      statusCode: error.statusCode,
      responseHeaders: error.responseHeaders,
      responseBody: error.responseBody,
      data: error.data,
      isRetryable: false,
      cause: error,
    });
  }

  return new MetaVideoGenerationError({
    videoId,
    message: `Meta video ${phase} failed for video ${videoId}: ${getErrorMessage(error)}`,
    cause: error,
  });
}

async function runWithPostSubmitRetries<T>({
  videoId,
  phase,
  url,
  deadline,
  pollTimeoutMs,
  abortSignal,
  initialRetryDelayMs,
  maxTransientRetries = DEFAULT_MAX_TRANSIENT_RETRIES,
  completedMetadata,
  fn,
}: {
  videoId: string;
  phase: 'status poll' | 'content download';
  url: string;
  deadline: number;
  pollTimeoutMs: number;
  abortSignal?: AbortSignal;
  initialRetryDelayMs: number;
  maxTransientRetries?: number;
  completedMetadata?: MetaVideoJobMetadata;
  fn: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await withDeadlineAbort({
        deadline,
        pollTimeoutMs,
        videoId,
        callerAbortSignal: abortSignal,
        fn,
      });
    } catch (error) {
      if (abortSignal?.aborted || isAbortError(error)) {
        throw error;
      }

      const remainingMs = deadline - Date.now();
      if (
        isTransientPostSubmitError(error) &&
        attempt < maxTransientRetries &&
        remainingMs > 0
      ) {
        const retryDelayMs = getRetryDelayMs(
          error,
          attempt,
          initialRetryDelayMs,
        );
        await delay(Math.min(retryDelayMs, remainingMs), { abortSignal });
        if (Date.now() >= deadline) {
          throw toNonRetryablePostSubmitError({
            error: createTimeoutError(videoId, pollTimeoutMs),
            videoId,
            phase,
            url,
            completedMetadata,
          });
        }
        continue;
      }

      throw toNonRetryablePostSubmitError({
        error,
        videoId,
        phase,
        url,
        completedMetadata,
      });
    }
  }
}

export class MetaVideoModel implements VideoModelV3 {
  readonly specificationVersion = 'v3';
  readonly maxVideosPerCall = 1;

  constructor(
    readonly modelId: MetaVideoModelId,
    private readonly config: MetaVideoModelConfig,
  ) {}

  get provider(): string {
    return this.config.provider;
  }

  private async buildRequest(options: VideoModelV3CallOptions): Promise<{
    body: Record<string, unknown>;
    warnings: Array<SharedV3Warning>;
    metaOptions: MetaVideoModelOptions | undefined;
    referenceVideoCount: number;
    hasPreviousVideo: boolean;
  }> {
    const warnings: Array<SharedV3Warning> = [];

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

    if (options.fps != null && options.fps !== 24) {
      warnings.push({
        type: 'unsupported',
        feature: 'fps',
        details: 'Meta video models generate video at a fixed 24 fps.',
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

  async doGenerate(
    options: VideoModelV3CallOptions,
  ): Promise<VideoModelResult> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const initialRetryDelayMs =
      this.config._internal?.initialRetryDelayMs ??
      DEFAULT_INITIAL_RETRY_DELAY_MS;

    const {
      body,
      warnings,
      metaOptions,
      referenceVideoCount,
      hasPreviousVideo,
    } = await this.buildRequest(options);

    const pollIntervalMs =
      metaOptions?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const pollTimeoutMs = metaOptions?.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;

    const combinedHeaders = combineHeaders(
      await resolve(this.config.headers),
      options.headers,
    );

    const { value: createResponse } = await postJsonToApi({
      url: `${this.config.baseURL}/videos`,
      headers: combinedHeaders,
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

    const deadline = Date.now() + pollTimeoutMs;
    const statusUrl = `${this.config.baseURL}/videos/${encodePathSegment(videoId)}`;
    const contentUrl = `${statusUrl}/content`;

    let completedJob: MetaVideoJobResponse;
    let statusResponseHeaders: Record<string, string> | undefined;

    while (true) {
      const remainingBeforeSleep = deadline - Date.now();
      if (remainingBeforeSleep <= 0) {
        throw createTimeoutError(videoId, pollTimeoutMs);
      }

      await delay(Math.min(pollIntervalMs, remainingBeforeSleep), {
        abortSignal: options.abortSignal,
      });

      // Timers can fire slightly before Date.now() reaches the deadline, so a
      // sleep clamped to the remaining time always ends the poll loop.
      if (pollIntervalMs >= remainingBeforeSleep || Date.now() >= deadline) {
        throw createTimeoutError(videoId, pollTimeoutMs);
      }

      const { value: statusResponse, responseHeaders } =
        await runWithPostSubmitRetries({
          videoId,
          phase: 'status poll',
          url: statusUrl,
          deadline,
          pollTimeoutMs,
          abortSignal: options.abortSignal,
          initialRetryDelayMs,
          fn: signal =>
            getFromApi({
              url: statusUrl,
              validateUrl: true,
              trustedOrigin: this.config.baseURL,
              credentialedOrigin: this.config.baseURL,
              headers: combinedHeaders,
              failedResponseHandler: metaFailedResponseHandler,
              successfulResponseHandler:
                createJsonResponseHandler(metaVideoJobSchema),
              abortSignal: signal,
              fetch: this.config.fetch,
            }),
        });

      if (
        statusResponse.status === 'queued' ||
        statusResponse.status === 'in_progress'
      ) {
        continue;
      }

      if (statusResponse.status === 'failed') {
        const errorMetadata = extractErrorMetadata(statusResponse.error);
        throw new MetaVideoGenerationError({
          videoId,
          message: formatFailureMessage(videoId, errorMetadata),
          code: errorMetadata?.code,
          retryable: errorMetadata?.retryable,
          blockReasons: errorMetadata?.blockReasons,
        });
      }

      if (statusResponse.status !== 'completed') {
        throw new InvalidResponseDataError({
          data: statusResponse,
          message: `Meta returned an unexpected video job status: ${JSON.stringify(statusResponse.status)}.`,
        });
      }

      completedJob = statusResponse;
      statusResponseHeaders = responseHeaders;
      break;
    }

    // Validate completed job metadata before downloading the MP4.
    const jobMetadata = buildProviderMetadata({
      videoId,
      job: completedJob,
      referenceVideoCount,
      hasPreviousVideo,
    });

    const { value: videoBytes, responseHeaders: contentHeaders } =
      await runWithPostSubmitRetries({
        videoId,
        phase: 'content download',
        url: contentUrl,
        deadline,
        pollTimeoutMs,
        abortSignal: options.abortSignal,
        initialRetryDelayMs,
        completedMetadata: jobMetadata,
        fn: signal =>
          getFromApi({
            url: contentUrl,
            validateUrl: true,
            trustedOrigin: this.config.baseURL,
            credentialedOrigin: this.config.baseURL,
            headers: combinedHeaders,
            failedResponseHandler: metaFailedResponseHandler,
            successfulResponseHandler: createBinaryResponseHandler(),
            abortSignal: signal,
            fetch: this.config.fetch,
          }),
      });

    const contentType = contentHeaders?.['content-type']?.split(';')[0]?.trim();
    const mediaType =
      contentType != null && contentType.startsWith('video/')
        ? contentType
        : 'video/mp4';

    return {
      videos: [
        {
          type: 'binary',
          data: videoBytes,
          mediaType,
        },
      ],
      warnings,
      providerMetadata: {
        meta: {
          ...jobMetadata,
          videos: [jobMetadata],
        },
      },
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: statusResponseHeaders,
      },
    };
  }
}
