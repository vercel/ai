import {
  AISDKError,
  type Experimental_VideoModelV3,
  type Experimental_VideoModelV3File,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import {
  type InferSchema,
  combineHeaders,
  convertImageModelFileToDataUri,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  delay,
  type FetchFunction,
  encodePathSegment,
  getFromApi,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  type Resolvable,
  resolve,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { AlibabaVideoModelId } from './alibaba-video-settings';

export type AlibabaVideoModelOptions = {
  /** Negative prompt to specify what to avoid (max 500 chars). */
  negativePrompt?: string | null;
  /** URL to audio file for audio-video sync (WAV/MP3, 3-30s, max 15MB). */
  audioUrl?: string | null;
  /** Enable prompt extension/rewriting for better generation. Defaults to true. */
  promptExtend?: boolean | null;
  /** Shot type: 'single' for single-shot or 'multi' for multi-shot narrative. */
  shotType?: 'single' | 'multi' | null;
  /** Whether to add watermark to generated video. Defaults to false. */
  watermark?: boolean | null;
  /**
   * Enable audio generation (I2V/R2V and wan3 models;
   * wan2.7 models always generate audio). Defaults to true on wan3.
   */
  audio?: boolean | null;
  /**
   * Reference URLs for reference-to-video mode.
   * Array of URLs to images (0-5) and/or videos (0-3), max 5 total.
   * Use character identifiers (character1, character2) in prompts to reference them.
   */
  referenceUrls?: string[] | null;
  /**
   * Explicit media array (wan2.7 and wan3 models). Overrides the automatic
   * mapping from `inputReferences` and `frameImages`.
   * Use `Image 1`, `Video 1`, etc. in prompts to reference media items
   * (images, videos, and audio are counted separately, in array order).
   *
   * `reference_audio`, `file`, and `link` are wan3-only. `file` and `link`
   * have no top-level call option, so they can only be passed here; audio
   * references can also be passed as `inputReferences` with an `audio/*`
   * media type. wan3 also rejects mixing `reference_*`/`file`/`link` with
   * `first_frame`/`last_frame`.
   */
  media?: Array<{
    type:
      | 'reference_image'
      | 'reference_video'
      | 'reference_audio'
      | 'first_frame'
      | 'last_frame'
      | 'file'
      | 'link';
    /** Public URL, or a `data:{mime};base64,{data}` URI for images. */
    url: string;
    /** URL to an audio file used as voice reference for this media item. */
    referenceVoice?: string | null;
  }> | null;
  /**
   * Aspect ratio (wan2.7 text-to-video and reference-to-video models, and
   * every wan3 generation). `adaptive` and `21:9` are wan3-only, and
   * `adaptive` is its default.
   */
  ratio?: 'adaptive' | '21:9' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | null;
  /**
   * Task type for wan3 models such as HappyWan. `auto` (the default) infers
   * the task from the media. `edit` changes an input video and requires
   * `ratio: 'adaptive'` and `duration: -1`. `extend` continues an input video
   * and requires `ratio: 'adaptive'`. Text-to-video and image-to-video
   * requests must use `auto`.
   */
  referenceTaskType?: 'auto' | 'reference' | 'edit' | 'extend' | null;
  /**
   * Return the last frame of the generated video as a JPEG (wan3 models
   * such as HappyWan). Its URL is returned as
   * `providerMetadata.alibaba.lastFrameUrl`. Defaults to false.
   */
  returnLastFrame?: boolean | null;
  /** Output container for wan3 models such as HappyWan. Defaults to `mp4`. */
  outputFormat?: 'mp4' | 'mov' | null;
  /** Polling interval in milliseconds. Defaults to 5000 (5 seconds). */
  pollIntervalMs?: number | null;
  /** Maximum wait time in milliseconds for video generation. Defaults to 600000 (10 minutes). */
  pollTimeoutMs?: number | null;
  [key: string]: unknown;
};

const alibabaVideoModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z
      .object({
        negativePrompt: z.string().nullish(),
        audioUrl: z.string().nullish(),
        promptExtend: z.boolean().nullish(),
        shotType: z.enum(['single', 'multi']).nullish(),
        watermark: z.boolean().nullish(),
        audio: z.boolean().nullish(),
        referenceUrls: z.array(z.string()).nullish(),
        media: z
          .array(
            z.object({
              type: z.enum([
                'reference_image',
                'reference_video',
                'reference_audio',
                'first_frame',
                'last_frame',
                'file',
                'link',
              ]),
              url: z.string(),
              referenceVoice: z.string().nullish(),
            }),
          )
          .nullish(),
        ratio: z
          .enum(['adaptive', '21:9', '16:9', '9:16', '1:1', '4:3', '3:4'])
          .nullish(),
        referenceTaskType: z
          .enum(['auto', 'reference', 'edit', 'extend'])
          .nullish(),
        returnLastFrame: z.boolean().nullish(),
        outputFormat: z.enum(['mp4', 'mov']).nullish(),
        pollIntervalMs: z.number().positive().nullish(),
        pollTimeoutMs: z.number().positive().nullish(),
      })
      .passthrough(),
  ),
);

interface AlibabaVideoModelConfig {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
}

// DashScope native API error format (different from OpenAI-compatible endpoint)
const alibabaVideoErrorSchema = lazySchema(() =>
  zodSchema(
    z.object({
      code: z.string().nullish(),
      message: z.string(),
      request_id: z.string().nullish(),
    }),
  ),
);

const alibabaVideoFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: alibabaVideoErrorSchema,
  errorToMessage: data => data.message,
});

const alibabaVideoCreateTaskSchema = lazySchema(() =>
  zodSchema(
    z.object({
      output: z
        .object({
          task_status: z.string(),
          task_id: z.string(),
        })
        .nullish(),
      request_id: z.string().nullish(),
    }),
  ),
);

const alibabaVideoTaskStatusSchema = lazySchema(() =>
  zodSchema(
    z.object({
      output: z
        .object({
          task_id: z.string(),
          task_status: z.string(),
          video_url: z.string().nullish(),
          last_frame_url: z.string().nullish(),
          output_format: z.string().nullish(),
          submit_time: z.string().nullish(),
          scheduled_time: z.string().nullish(),
          end_time: z.string().nullish(),
          orig_prompt: z.string().nullish(),
          actual_prompt: z.string().nullish(),
          code: z.string().nullish(),
          message: z.string().nullish(),
        })
        .nullish(),
      usage: z
        .object({
          duration: z.number().nullish(),
          output_video_duration: z.number().nullish(),
          // wan3 splits the total: input video counts toward its 30s ceiling.
          input_video_duration: z.number().nullish(),
          fps: z.number().nullish(),
          SR: z.number().nullish(),
          size: z.string().nullish(),
          ratio: z.string().nullish(),
          output_format: z.string().nullish(),
        })
        .nullish(),
      request_id: z.string().nullish(),
    }),
  ),
);

type AlibabaVideoTaskStatusResponse = InferSchema<
  typeof alibabaVideoTaskStatusSchema
>;

// Only meaningful for ids that name their mode (wan2.6/wan2.7). wan3 ships a
// single all-in-one id, so its mode comes from the media the request carries.
function detectMode(modelId: string): 't2v' | 'i2v' | 'r2v' {
  if (modelId.includes('-i2v')) return 'i2v';
  if (modelId.includes('-r2v')) return 'r2v';
  return 't2v';
}

/**
 * Request protocol, selected by model id:
 * - `legacy` (wan2.6 and earlier): `parameters.size`, `input.img_url`, and
 *   `input.reference_urls`.
 * - `wan27`: resolution tiers and `ratio` instead of `size`, `input.media`
 *   instead of `input.reference_urls`, no `shot_type`, audio always on.
 * - `wan3`: like `wan27`, plus a real `last_frame` slot, an `audio` toggle,
 *   a 480P tier, and one id covering every mode.
 */
type AlibabaVideoProtocol = 'legacy' | 'wan27' | 'wan3';

function detectProtocol(modelId: string): AlibabaVideoProtocol {
  // `wanx` is the older id prefix (e.g. `wanx2.1-t2v-turbo`).
  const version = /^wanx?(\d+)(?:\.(\d+))?(?=[.-]|$)/.exec(modelId);
  if (version != null) {
    const major = Number(version[1]);
    const minor = Number(version[2] ?? 0);
    if (major < 2 || (major === 2 && minor < 7)) return 'legacy';
    if (major === 2) return 'wan27';
  }

  // Unrecognized IDs inherit the latest all-in-one media protocol.
  return 'wan3';
}

// Maps SDK "WIDTHxHEIGHT" resolutions to Alibaba resolution tiers.
const resolutionTierMap: Record<string, string> = {
  '1280x720': '720P',
  '720x1280': '720P',
  '960x960': '720P',
  '1088x832': '720P',
  '832x1088': '720P',
  '1920x1080': '1080P',
  '1080x1920': '1080P',
  '1440x1440': '1080P',
  '1632x1248': '1080P',
  '1248x1632': '1080P',
  '832x480': '480P',
  '480x832': '480P',
  '624x624': '480P',
};

const supportedRatios = new Set(['16:9', '9:16', '1:1', '4:3', '3:4']);

function deriveRatioFromResolution(
  resolution: `${number}x${number}`,
): string | undefined {
  const [width, height] = resolution.split('x').map(Number);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }
  let a = width;
  let b = height;
  while (b !== 0) {
    [a, b] = [b, a % b];
  }
  const ratio = `${width / a}:${height / a}`;
  return supportedRatios.has(ratio) ? ratio : undefined;
}

// img_url takes a URL or a data URL, not bare base64. String data that is
// already a data URL or an http(s) URL is sent as given, as before; base64
// never contains ':', so such a string cannot be base64 data.
const URL_OR_DATA_URL_PREFIX = /^\s*(?:data:|https?:\/\/)/i;

function fileToImageString(file: Experimental_VideoModelV3File): string {
  if (
    file.type === 'file' &&
    typeof file.data === 'string' &&
    URL_OR_DATA_URL_PREFIX.test(file.data)
  ) {
    return file.data;
  }
  return convertImageModelFileToDataUri(file);
}

function getFirstFrameImage(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
): Experimental_VideoModelV3File | undefined {
  return options.frameImages?.find(frame => frame.frameType === 'first_frame')
    ?.image;
}

function getLastFrameImage(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
): Experimental_VideoModelV3File | undefined {
  return options.frameImages?.find(frame => frame.frameType === 'last_frame')
    ?.image;
}

function resolveStartImage(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
): Experimental_VideoModelV3File | undefined {
  return getFirstFrameImage(options) ?? options.image;
}

/**
 * The kind of an `inputReferences` entry: its top-level media type when one is
 * given, otherwise (URLs only) the file extension, defaulting to an image.
 */
function getReferenceKind(
  reference: Experimental_VideoModelV3File,
): 'image' | 'video' | 'audio' | undefined {
  if (reference.mediaType != null) {
    const topLevelType = reference.mediaType.split('/')[0]?.toLowerCase();
    return topLevelType === 'image' ||
      topLevelType === 'video' ||
      topLevelType === 'audio'
      ? topLevelType
      : undefined;
  }
  if (reference.type === 'url') {
    if (/\.(mp4|mov)([?#]|$)/i.test(reference.url)) return 'video';
    if (/\.(mp3|wav)([?#]|$)/i.test(reference.url)) return 'audio';
  }
  return 'image';
}

// Builds the input.media array (wan2.7 and wan3) from inputReferences plus the
// frame images the caller resolved for this protocol.
function resolveMedia(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
  alibabaOptions: AlibabaVideoModelOptions | undefined,
  warnings: SharedV3Warning[],
  frames: {
    first?: Experimental_VideoModelV3File;
    last?: Experimental_VideoModelV3File;
  },
  { supportsAudioReferences }: { supportsAudioReferences: boolean },
): Array<Record<string, unknown>> | undefined {
  if (alibabaOptions?.media != null && alibabaOptions.media.length > 0) {
    return alibabaOptions.media.map(item => ({
      type: item.type,
      url: item.url,
      ...(item.referenceVoice != null
        ? { reference_voice: item.referenceVoice }
        : {}),
    }));
  }

  const media: Array<Record<string, unknown>> = [];

  for (const reference of options.inputReferences ?? []) {
    const kind = getReferenceKind(reference);

    if (kind == null) {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'Alibaba accepts image, video, and audio references; the ' +
          `"${reference.mediaType}" reference was skipped.`,
      });
    } else if (kind === 'audio' && !supportsAudioReferences) {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'Audio references are only supported on wan3 models such as ' +
          'HappyWan. The audio reference was skipped.',
      });
    } else if (reference.type === 'url') {
      media.push({ type: `reference_${kind}`, url: reference.url });
    } else if (kind === 'video') {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'Alibaba reference-to-video requires URL references for videos. ' +
          'Non-URL video reference was skipped.',
      });
    } else {
      // Images and audio may be sent inline as data URIs.
      media.push({
        type: `reference_${kind}`,
        url: convertImageModelFileToDataUri(reference),
      });
    }
  }

  if (frames.first != null) {
    media.push({
      type: 'first_frame',
      url: convertImageModelFileToDataUri(frames.first),
    });
  }

  if (frames.last != null) {
    media.push({
      type: 'last_frame',
      url: convertImageModelFileToDataUri(frames.last),
    });
  }

  return media.length > 0 ? media : undefined;
}

function resolveReferenceUrls(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
  alibabaOptions: AlibabaVideoModelOptions | undefined,
  warnings: SharedV3Warning[],
): string[] | undefined {
  if (options.frameImages != null && options.frameImages.length > 0) {
    return undefined;
  }

  if (options.inputReferences != null && options.inputReferences.length > 0) {
    const urls: string[] = [];

    for (const reference of options.inputReferences) {
      if (reference.type === 'url') {
        urls.push(reference.url);
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'inputReferences',
          details:
            'Alibaba reference-to-video requires URL references. ' +
            'Non-URL reference was skipped.',
        });
      }
    }

    return urls.length > 0 ? urls : undefined;
  }

  return alibabaOptions?.referenceUrls ?? undefined;
}

export class AlibabaVideoModel implements Experimental_VideoModelV3 {
  readonly specificationVersion = 'v3';
  readonly maxVideosPerCall = 1;

  get provider(): string {
    return this.config.provider;
  }

  constructor(
    readonly modelId: AlibabaVideoModelId,
    private readonly config: AlibabaVideoModelConfig,
  ) {}

  async doGenerate(
    options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
  ): Promise<Awaited<ReturnType<Experimental_VideoModelV3['doGenerate']>>> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const warnings: SharedV3Warning[] = [];
    const mode = detectMode(this.modelId);

    const alibabaOptions = (await parseProviderOptions({
      provider: 'alibaba',
      providerOptions: options.providerOptions,
      schema: alibabaVideoModelOptionsSchema,
    })) as AlibabaVideoModelOptions | undefined;

    // Build input object
    const input: Record<string, unknown> = {};

    if (options.prompt != null) {
      input.prompt = options.prompt;
    }

    if (alibabaOptions?.negativePrompt != null) {
      input.negative_prompt = alibabaOptions.negativePrompt;
    }

    if (alibabaOptions?.audioUrl != null) {
      input.audio_url = alibabaOptions.audioUrl;
    }

    const startImage = resolveStartImage(options);
    const protocol = detectProtocol(this.modelId);
    const wan27 = protocol === 'wan27';
    const wan3 = protocol === 'wan3';
    // Resolution tiers and input.media replaced size/img_url from wan2.7 on.
    const tieredProtocol = wan27 || wan3;
    // wan2.7 T2V and R2V take an explicit aspect ratio (I2V follows the input
    // image); wan3 serves every mode from one id, so it always takes one.
    const supportsRatio = wan3 || (wan27 && mode !== 'i2v');

    // Handle image input for I2V mode (wan3 carries frames in input.media)
    if (!wan3 && mode === 'i2v' && startImage != null) {
      input.img_url = fileToImageString(startImage);
    }

    if (wan3) {
      // The media the request carries decides whether this is text-, image-,
      // or reference-to-video, so there is no mode to read off the id. A bare
      // prompt stays text-to-video.
      const media = resolveMedia(
        options,
        alibabaOptions,
        warnings,
        { first: startImage, last: getLastFrameImage(options) },
        { supportsAudioReferences: true },
      );
      if (media != null) {
        input.media = media;
      }
    } else if (mode === 'r2v') {
      if (wan27) {
        // wan2.7: input.media
        const media = resolveMedia(
          options,
          alibabaOptions,
          warnings,
          { first: getFirstFrameImage(options) },
          { supportsAudioReferences: false },
        );
        if (media != null) {
          input.media = media;
        }
      } else {
        // wan2.6: legacy protocol with input.reference_urls
        const referenceUrls = resolveReferenceUrls(
          options,
          alibabaOptions,
          warnings,
        );
        if (referenceUrls != null && referenceUrls.length > 0) {
          input.reference_urls = referenceUrls;
        }
      }
    }

    const lastFrame = getLastFrameImage(options);

    // wan3 has a real closing-frame slot, filled in input.media above.
    if (lastFrame != null && !wan3) {
      warnings.push({
        type: 'unsupported',
        feature: 'frameImages',
        details:
          'This model does not support last_frame. ' +
          'The last frame image was ignored.',
      });
    }

    if (
      options.inputReferences != null &&
      options.inputReferences.length > 0 &&
      mode !== 'r2v' &&
      !wan3
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'Alibaba only supports inputReferences (reference-to-video) on ' +
          'reference-to-video models. The reference images were ignored.',
      });
    }

    // Build parameters object
    const parameters: Record<string, unknown> = {};

    if (options.duration != null) {
      parameters.duration = options.duration;
    }

    if (options.seed != null) {
      parameters.seed = options.seed;
    }

    // Resolution / Size mapping
    if (options.resolution != null) {
      if (mode === 'i2v' || tieredProtocol) {
        // I2V, wan2.7, and wan3 use the "720P" / "1080P" tier format
        // wan3 adds a 480P tier to wan2.7's two.
        const supportedTiers = wan3
          ? ['480P', '720P', '1080P']
          : ['720P', '1080P'];
        const requestedTier =
          resolutionTierMap[options.resolution] || options.resolution;
        // The API matches tier names case-sensitively, so a tier that differs
        // from a supported one only by letter case is sent in the API's form.
        // Untyped callers can pass a non-string, and a key such as
        // `constructor` finds an inherited member; those are left as they are.
        const resolutionTier =
          typeof requestedTier === 'string'
            ? (supportedTiers.find(
                tier => tier.toLowerCase() === requestedTier.toLowerCase(),
              ) ?? requestedTier)
            : requestedTier;
        if (tieredProtocol && !supportedTiers.includes(resolutionTier)) {
          warnings.push({
            type: 'unsupported',
            feature: 'resolution',
            details:
              `${wan3 ? 'wan3' : 'wan2.7'} models only support the ` +
              `${supportedTiers.join(', ')} resolution tiers. ` +
              `The resolution "${options.resolution}" was ignored.`,
          });
        } else {
          parameters.resolution = resolutionTier;
        }
      } else {
        // wan2.6 T2V and R2V use "WIDTH*HEIGHT" format for the size parameter
        // Convert "WIDTHxHEIGHT" (SDK standard) to "WIDTH*HEIGHT" (Alibaba API)
        parameters.size = options.resolution.replace('x', '*');
      }
    }

    // wan2.7 T2V and R2V support an explicit aspect ratio parameter
    if (supportsRatio) {
      const ratio =
        alibabaOptions?.ratio ??
        options.aspectRatio ??
        (options.resolution != null
          ? deriveRatioFromResolution(options.resolution)
          : undefined);
      if (ratio != null) {
        parameters.ratio = ratio;
      }
    }

    // Provider-specific parameters
    if (alibabaOptions?.promptExtend != null) {
      parameters.prompt_extend = alibabaOptions.promptExtend;
    }
    if (alibabaOptions?.shotType != null) {
      if (tieredProtocol) {
        // wan2.7 removed shot_type; shot structure is described in the prompt
        warnings.push({
          type: 'unsupported',
          feature: 'shotType',
          details:
            `${wan3 ? 'wan3' : 'wan2.7'} models do not support the shotType ` +
            'option. Describe the shot structure in the prompt instead.',
        });
      } else {
        parameters.shot_type = alibabaOptions.shotType;
      }
    }
    if (alibabaOptions?.watermark != null) {
      parameters.watermark = alibabaOptions.watermark;
    }
    const audio = options.generateAudio ?? alibabaOptions?.audio;
    if (audio != null) {
      if (wan27) {
        // wan2.7 does not have an audio parameter (audio is always generated)
        warnings.push({
          type: 'unsupported',
          feature: 'generateAudio',
          details:
            'wan2.7 models always generate audio. ' +
            'The audio option was ignored.',
        });
      } else {
        parameters.audio = audio;
      }
    }

    const wan3Parameters = [
      ['referenceTaskType', 'reference_task_type'],
      ['returnLastFrame', 'return_last_frame'],
      ['outputFormat', 'output_format'],
    ] as const;
    for (const [option, parameter] of wan3Parameters) {
      const value = alibabaOptions?.[option];
      if (value == null) continue;
      if (wan3) {
        parameters[parameter] = value;
      } else {
        warnings.push({
          type: 'unsupported',
          feature: option,
          details: `The ${option} option is only supported on wan3 models such as HappyWan. It was ignored.`,
        });
      }
    }

    // Warn about unsupported standard options
    if (options.aspectRatio && !supportsRatio) {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details:
          'Alibaba video models use explicit size/resolution dimensions. Use the resolution option or providerOptions.alibaba for size control.',
      });
    }
    if (options.fps) {
      warnings.push({
        type: 'unsupported',
        feature: 'fps',
        details: 'Alibaba video models do not support custom FPS.',
      });
    }
    if (options.n != null && options.n > 1) {
      warnings.push({
        type: 'unsupported',
        feature: 'n',
        details:
          'Alibaba video models only support generating 1 video per call.',
      });
    }

    // Step 1: Create task
    const { value: createResponse } = await postJsonToApi({
      url: `${this.config.baseURL}/api/v1/services/aigc/video-generation/video-synthesis`,
      headers: combineHeaders(
        await resolve(this.config.headers),
        options.headers,
        {
          'X-DashScope-Async': 'enable',
        },
      ),
      body: {
        model: this.modelId,
        input,
        parameters,
      },
      successfulResponseHandler: createJsonResponseHandler(
        alibabaVideoCreateTaskSchema,
      ),
      failedResponseHandler: alibabaVideoFailedResponseHandler,
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    const taskId = createResponse.output?.task_id;
    if (!taskId) {
      throw new AISDKError({
        name: 'ALIBABA_VIDEO_GENERATION_ERROR',
        message: `No task_id returned from Alibaba API. Response: ${JSON.stringify(createResponse)}`,
      });
    }

    // Step 2: Poll for task completion
    const pollIntervalMs = alibabaOptions?.pollIntervalMs ?? 5000;
    const pollTimeoutMs = alibabaOptions?.pollTimeoutMs ?? 600000;
    const startTime = Date.now();
    let finalResponse: AlibabaVideoTaskStatusResponse | undefined;
    let responseHeaders: Record<string, string> | undefined;

    while (true) {
      await delay(pollIntervalMs, { abortSignal: options.abortSignal });

      if (Date.now() - startTime > pollTimeoutMs) {
        throw new AISDKError({
          name: 'ALIBABA_VIDEO_GENERATION_TIMEOUT',
          message: `Video generation timed out after ${pollTimeoutMs}ms`,
        });
      }

      const { value: statusResponse, responseHeaders: pollHeaders } =
        await getFromApi({
          url: `${this.config.baseURL}/api/v1/tasks/${encodePathSegment(taskId)}`,
          headers: combineHeaders(
            await resolve(this.config.headers),
            options.headers,
          ),
          successfulResponseHandler: createJsonResponseHandler(
            alibabaVideoTaskStatusSchema,
          ),
          failedResponseHandler: alibabaVideoFailedResponseHandler,
          abortSignal: options.abortSignal,
          fetch: this.config.fetch,
        });

      responseHeaders = pollHeaders;
      const taskStatus = statusResponse.output?.task_status;

      if (taskStatus === 'SUCCEEDED') {
        finalResponse = statusResponse;
        break;
      }

      if (taskStatus === 'FAILED' || taskStatus === 'CANCELED') {
        throw new AISDKError({
          name: 'ALIBABA_VIDEO_GENERATION_FAILED',
          message: `Video generation ${taskStatus.toLowerCase()}. Task ID: ${taskId}. ${statusResponse.output?.message ?? ''}`,
        });
      }

      // Continue polling for PENDING, RUNNING, UNKNOWN statuses
    }

    const videoUrl = finalResponse?.output?.video_url;
    if (!videoUrl) {
      throw new AISDKError({
        name: 'ALIBABA_VIDEO_GENERATION_ERROR',
        message: `No video URL in response. Task ID: ${taskId}`,
      });
    }

    const lastFrameUrl = finalResponse?.output?.last_frame_url;
    const outputFormat =
      finalResponse?.output?.output_format ??
      finalResponse?.usage?.output_format;

    return {
      videos: [
        {
          type: 'url',
          url: videoUrl,
          mediaType:
            outputFormat?.toLowerCase() === 'mov'
              ? 'video/quicktime'
              : 'video/mp4',
        },
      ],
      warnings,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: responseHeaders,
      },
      providerMetadata: {
        alibaba: {
          taskId,
          videoUrl,
          ...(lastFrameUrl != null ? { lastFrameUrl } : {}),
          ...(finalResponse?.output?.actual_prompt
            ? { actualPrompt: finalResponse.output.actual_prompt }
            : {}),
          ...(finalResponse?.usage
            ? {
                usage: {
                  duration: finalResponse.usage.duration,
                  outputVideoDuration:
                    finalResponse.usage.output_video_duration,
                  resolution: finalResponse.usage.SR,
                  size: finalResponse.usage.size,
                  // wan3-only. Spread rather than set to undefined so the
                  // metadata shape for older wan models is unchanged.
                  ...(finalResponse.usage.input_video_duration != null
                    ? {
                        inputVideoDuration:
                          finalResponse.usage.input_video_duration,
                      }
                    : {}),
                  ...(finalResponse.usage.fps != null
                    ? { fps: finalResponse.usage.fps }
                    : {}),
                  ...(finalResponse.usage.ratio != null
                    ? { ratio: finalResponse.usage.ratio }
                    : {}),
                },
              }
            : {}),
        },
      },
    };
  }
}
