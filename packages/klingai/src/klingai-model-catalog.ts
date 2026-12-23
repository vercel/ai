import type {
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { KlingAIImageModelOptions } from './klingai-image-model-options';
import type { KlingAIVideoModelOptions } from './klingai-video-model-options';

/** Known options accepted under providerOptions; open-ended extension keys remain undeclared. */
export const klingAIProviderOptions = {
  image: {
    resolution: {
      description:
        "Output image resolution tier (`'2k'`, `'4k'`, or `'8k'`). Defaults to `'2k'`.",
    },
    aspectRatio: {
      description:
        "Aspect ratio of the generated images. Overrides the top-level `aspectRatio` option and additionally supports `'auto'`.",
    },
    resultType: {
      description:
        "Output generation mode: `'single'` for independent images controlled by `n` (1-9), or `'series'` for a coordinated series controlled by `seriesAmount`.",
    },
    seriesAmount: {
      description:
        "Number of images to generate in `'series'` mode (integer 2-10 or `'auto'`). Only applies when `resultType` is `'series'`.",
    },
    elements: {
      description:
        'Multi-image reference elements to include alongside reference images, referenced via `@id` in the prompt. Combined images and elements must not exceed 10.',
    },
    fileIds: {
      description:
        "Custom reference IDs corresponding by index to the top-level `files` array, used to reference images via `@id` in the prompt. Defaults to `'image_1'`, `'image_2'`, etc.",
    },
    watermarkEnabled: {
      description: 'Whether to generate watermarked results simultaneously.',
    },
    externalTaskId: {
      description: 'User-defined external task ID.',
    },
    callbackUrl: {
      description: 'Callback URL for asynchronous task status notifications.',
    },
    pollIntervalMs: {
      description:
        'Polling interval in milliseconds for checking task status. Default: 2000 (2 seconds).',
    },
    pollTimeoutMs: {
      description:
        'Maximum time in milliseconds to wait for image generation. Default: 300000 (5 minutes).',
    },
  } satisfies Record<keyof KlingAIImageModelOptions, ProviderOptionDefinition>,
  video: {
    mode: {
      description:
        "Video generation mode (Kling v1-v3). - `'std'`: Standard mode — cost-effective. - `'pro'`: Professional mode — higher quality but longer generation time.",
    },
    pollIntervalMs: {
      description:
        'Polling interval in milliseconds for checking task status. Default: 5000 (5 seconds).',
    },
    pollTimeoutMs: {
      description:
        'Maximum time in milliseconds to wait for video generation. Default: 600000 (10 minutes).',
    },
    negativePrompt: {
      description:
        'Negative text prompt to specify what to avoid (Kling v1-v3). Cannot exceed 2500 characters.',
    },
    sound: {
      description:
        "Whether to generate sound simultaneously when generating videos (Kling v2.6-v3.0). Requires `mode: 'pro'`.",
    },
    cfgScale: {
      description:
        "Flexibility in video generation (Kling v1.x). The higher the value, the lower the model's flexibility, and the stronger the relevance to the user's prompt. Value range: [0, 1].",
    },
    cameraControl: {
      description:
        'Camera movement control (Kling v1-v3). If not specified, the model will intelligently match based on the input text/images.',
    },
    imageTail: {
      description:
        "End frame image for I2V start+end frame control. Supports image URL or raw base64-encoded image data. Requires `mode: 'pro'` for most legacy models.",
    },
    staticMask: {
      description:
        'Static brush mask image for I2V motion brush (Kling v1-v3). Supports image URL or raw base64-encoded image data.',
    },
    dynamicMasks: {
      description:
        'Dynamic brush configurations for I2V motion brush (Kling v1-v3). Up to 6 groups, each with a mask and motion trajectories.',
    },
    multiShot: {
      description:
        "Enable multi-shot video generation (Kling v3.0). When true, the video is split into up to 6 storyboard shots with individual prompts and durations. When multiShot is true with shotType 'customize', multiPrompt is required. When multiShot is true, the main prompt parameter is ignored by the API.",
    },
    shotType: {
      description:
        "Storyboard method for multi-shot video generation (Kling v3.0). Required when multiShot is true. - `'customize'`: User-defined shots via multiPrompt. - `'intelligence'`: Model auto-segments based on the main prompt.",
    },
    multiPrompt: {
      description:
        "Per-shot details for multi-shot video generation (Kling v3.0). Required when multiShot is true and shotType is 'customize'. Up to 6 shots. Each shot has an index, prompt (max 512 chars), and duration in seconds. Shot durations must sum to the total duration.",
    },
    elementList: {
      description:
        'Reference elements for element control (Kling v3.0). Supports video character elements and multi-image elements.',
    },
    voiceList: {
      description:
        'Voice references for voice control (Kling v3.0). Up to 2 voice references. Referenced via `<<<voice_1>>>` template syntax in the prompt.',
    },
    watermarkEnabled: {
      description: 'Whether to generate watermarked results simultaneously.',
    },
    videoUrl: {
      description:
        'URL of the reference video for motion control (Kling v2.6-v3.0). Supports .mp4/.mov, max 100MB, side lengths 340px-3850px, duration 3-30 seconds.',
    },
    characterOrientation: {
      description:
        "Orientation of the characters in the generated video for motion control (Kling v2.6-v3.0). - `'image'`: Same orientation as the person in the image. - `'video'`: Same orientation as the person in the video.",
    },
    keepOriginalSound: {
      description:
        "Whether to keep the original sound of the reference video for motion control (Kling v2.6-v3.0). Default: `'yes'`.",
    },
    resolution: {
      description:
        "Output video resolution tier for Kling 4.0+ models (`'720p'`, `'1080p'`, or `'4k'` on `kling-4.0`; `'720p'` on `kling-4.0-flash`; `'480p'` or `'1080p'` on `kling-4.5-preview`; `'1080p'` only on `/draft-to-video` — any other resolution emits an unsupported warning and omits `settings`). Overrides top-level `resolution`.",
    },
    aspectRatio: {
      description:
        "Aspect ratio of the generated video for Kling 4.0+ models (`'21:9'`, `'16:9'`, `'9:16'`, `'1:1'`, `'4:3'`, `'3:4'`, or `'adaptive'`). Overrides top-level `aspectRatio`.",
    },
    audio: {
      description:
        "Audio handling mode for Kling 4.0+ Omni video generation (`'native'` or `'original'`). Defaults to `'native'`.",
    },
    endpoint: {
      description:
        "Explicit endpoint selection for Kling 4.0+ video models (`'text-to-video'`, `'image-to-video'`, `'omni-video'` on Kling 4.0, or `'draft-to-video'` on `kling-4.5-preview`). Auto-selected from inputs when omitted.",
    },
    promptMode: {
      description:
        "Prompt interpretation mode for `kling-4.5-preview` text-to-video and image-to-video (`'director'` or `'precision'`). `'precision'` requires Kling enterprise allowlisting and returns an error otherwise.",
    },
    draftId: {
      description:
        "Draft video output ID (`outputs[].id`) from a succeeded 480p draft task on `kling-4.5-preview`, used to render the final 1080p video via `/draft-to-video`. Only `'1080p'` resolution is accepted; any other resolution emits an unsupported warning and omits `settings`.",
    },
    referenceVideoType: {
      description:
        "Role for video files passed via `inputReferences` on Kling 4.0+ models (`'feature'` for `feature_video`, `'base'` for `base_video`). Defaults to `'feature'`.",
    },
    contents: {
      description:
        'Explicit structured `contents` array for Kling 4.0+ image-to-video and Omni requests (supports `middle_frame`, custom `@id` names, and mixed media). Overrides top-level media inputs.',
    },
    elements: {
      description:
        'Reference elements for Kling 4.0+ Omni video generation, referenced via `@id` in the prompt.',
    },
    callbackUrl: {
      description:
        'Callback URL for asynchronous Kling 4.0+ video task status notifications. Overrides top-level `webhookUrl` when both are provided.',
    },
    externalTaskId: {
      description: 'User-defined external task ID for Kling 4.0+ video tasks.',
    },
  } satisfies Record<keyof KlingAIVideoModelOptions, ProviderOptionDefinition>,
} as const satisfies ProviderOptionDefinitions;

const imageModelIds = ['kling-image-4.0'] as const;

const videoModelIds = [
  'kling-4.0',
  'kling-4.0-flash',
  'kling-4.5-preview',
  'kling-v1-t2v',
  'kling-v1.6-t2v',
  'kling-v2-master-t2v',
  'kling-v2.1-master-t2v',
  'kling-v2.5-turbo-t2v',
  'kling-v2.6-t2v',
  'kling-v3.0-t2v',
  'kling-v1-i2v',
  'kling-v1.5-i2v',
  'kling-v1.6-i2v',
  'kling-v2-master-i2v',
  'kling-v2.1-i2v',
  'kling-v2.1-master-i2v',
  'kling-v2.5-turbo-i2v',
  'kling-v2.6-i2v',
  'kling-v3.0-i2v',
  'kling-v2.6-motion-control',
  'kling-v3.0-motion-control',
] as const;

export type KlingAIVideoMode = 't2v' | 'i2v' | 'mi2v' | 'motion-control' | 'v4';

const videoDescriptions: Partial<Record<string, { description: string }>> = {
  'kling-4.0': {
    description:
      'Kling 4.0 unified T2V, multi-keyframe I2V, and Omni multi-reference video (720p/1080p/4K, 3-30s, native audio)',
  },
  'kling-4.0-flash': {
    description:
      'Kling 4.0 Flash fast T2V, first-frame I2V, and Omni multi-reference video (720p, 3-20s, native audio)',
  },
  'kling-4.5-preview': {
    description:
      'Kling 4.5 Preview T2V, first/last-frame I2V, and 480p-to-1080p Draft Mode (480p/1080p, 3-45s or prompt duration/30s default, native audio)',
  },
  'kling-v3.0-t2v': {
    description: 'Latest v3.0, multi-shot, voice control, sound (3-15s)',
  },
  'kling-v2.6-t2v': { description: 'V2.6, sound in pro mode' },
  'kling-v2.5-turbo-t2v': { description: 'Optimized for speed, std and pro' },
  'kling-v2.1-master-t2v': { description: 'High-quality generation, pro only' },
  'kling-v2-master-t2v': { description: 'Master-quality generation' },
  'kling-v1.6-t2v': { description: 'V1.6 generation, std and pro' },
  'kling-v1-t2v': {
    description: 'Original V1 model, supports camera control (std)',
  },
  'kling-v3.0-i2v': {
    description:
      'Latest v3.0, multi-shot, element/voice control, sound (3-15s)',
  },
  'kling-v2.6-i2v': { description: 'V2.6, sound and end-frame in pro mode' },
  'kling-v2.5-turbo-i2v': {
    description: 'Optimized for speed, end-frame in pro',
  },
  'kling-v2.1-master-i2v': { description: 'High-quality generation, pro only' },
  'kling-v2.1-i2v': { description: 'V2.1 generation, end-frame in pro' },
  'kling-v2-master-i2v': { description: 'Master-quality generation' },
  'kling-v1.6-i2v': { description: 'V1.6 generation, end-frame in pro' },
  'kling-v1.5-i2v': {
    description: 'V1.5 generation, end-frame and motion brush in pro',
  },
  'kling-v1-i2v': {
    description: 'Original V1 model, end-frame and motion brush in std/pro',
  },
  'kling-v3.0-motion-control': {
    description: 'Latest v3.0, enhanced facial consistency via element binding',
  },
  'kling-v2.6-motion-control': {
    description: 'Transfers motion from a reference video to a character image',
  },
};

const KLING_V4_VIDEO_MODEL_REGEX = /^kling-(\d+)(?:\.\d+)*(?:-[a-z0-9-]+)?$/i;

export function isKlingV4VideoModel(modelId: string): boolean {
  if (
    modelId.endsWith('-t2v') ||
    modelId.endsWith('-i2v') ||
    modelId.endsWith('-motion-control')
  ) {
    return false;
  }
  const match = KLING_V4_VIDEO_MODEL_REGEX.exec(modelId);
  return match != null && Number(match[1]) >= 4;
}

export function getKlingAIImageApiModelName(modelId: string): string {
  if (modelId.startsWith('kling-image-')) {
    return `kling-${modelId.slice('kling-image-'.length)}`;
  }
  return modelId;
}

function resolveMode(
  modelId: string,
): Exclude<KlingAIVideoMode, 'mi2v'> | undefined {
  if (modelId.endsWith('-t2v')) return 't2v';
  if (modelId.endsWith('-i2v')) return 'i2v';
  if (modelId.endsWith('-motion-control')) return 'motion-control';
  if (isKlingV4VideoModel(modelId)) return 'v4';
  return undefined;
}

export function getKlingAIApiModelName(
  modelId: string,
  mode: KlingAIVideoMode,
): string {
  if (mode === 'v4') {
    return modelId;
  }
  const suffix =
    mode === 'motion-control'
      ? '-motion-control'
      : mode === 'mi2v'
        ? '-i2v'
        : '-' + mode;
  const baseName = modelId.slice(0, -suffix.length);
  return baseName.replace(/\.0$/, '').replace(/\./g, '-');
}

const V4_VIDEO_OPTIONS = new Set<string>([
  'resolution',
  'aspectRatio',
  'audio',
  'endpoint',
  'referenceVideoType',
  'contents',
  'elements',
  'callbackUrl',
  'externalTaskId',
  'imageTail',
  'watermarkEnabled',
]);

const V4_5_PREVIEW_VIDEO_OPTIONS = new Set<string>([
  'resolution',
  'aspectRatio',
  'endpoint',
  'contents',
  'promptMode',
  'draftId',
  'imageTail',
  'callbackUrl',
  'externalTaskId',
  'watermarkEnabled',
]);

const V4_ONLY_VIDEO_OPTIONS = new Set<string>([
  ...V4_VIDEO_OPTIONS,
  ...V4_5_PREVIEW_VIDEO_OPTIONS,
]);

export function getKlingAIVideoModelEntry(modelId: string) {
  const mode = resolveMode(modelId);
  const isV4 = mode === 'v4';
  const isFlash = isV4 && modelId.endsWith('-flash');
  const isKling45Preview = isV4 && modelId === 'kling-4.5-preview';

  const entry = {
    capabilities: {
      video: isV4
        ? ({
            inputs: {
              text: true,
              image: true,
              firstFrame: true,
              lastFrame: isFlash
                ? false
                : isKling45Preview
                  ? {
                      condition:
                        'Requires a first frame; last frame alone is not supported.',
                    }
                  : true,
              referenceImage: !isKling45Preview,
              referenceVideo: !isKling45Preview,
            },
            generateAudio: {
              condition:
                'Audio is always generated natively; disabling audio is not supported.',
            },
            aspectRatio: isKling45Preview
              ? {
                  condition:
                    'Supported for text-to-video (including adaptive); image-to-video uses the first frame aspect ratio.',
                }
              : true,
            resolution: isFlash
              ? { condition: '720p only.' }
              : isKling45Preview
                ? { condition: '480p (draft) and 1080p.' }
                : true,
            duration: true,
            fps: false,
            seed: false,
            maxVideosPerCall: 1,
            ...videoDescriptions[modelId],
          } as const)
        : ({
            inputs: {
              text:
                mode === 'motion-control'
                  ? false
                  : mode == null
                    ? ('unknown' as const)
                    : true,
              image: mode == null ? ('unknown' as const) : mode !== 't2v',
              firstFrame: mode == null ? ('unknown' as const) : mode === 'i2v',
              lastFrame:
                mode === 'i2v'
                  ? {
                      condition:
                        'Requires an end-frame-capable model and API mode.',
                    }
                  : mode == null
                    ? ('unknown' as const)
                    : false,
              referenceImage:
                mode == null ? ('unknown' as const) : mode === 'i2v',
              referenceVideo: false,
            },
            generateAudio:
              mode === 'motion-control'
                ? false
                : { condition: 'Requires a sound-capable model and API mode.' },
            aspectRatio:
              mode === 't2v'
                ? true
                : mode === 'i2v'
                  ? {
                      condition: 'Supported for multi-image-to-video requests.',
                    }
                  : false,
            resolution: false,
            duration:
              mode == null ? ('unknown' as const) : mode !== 'motion-control',
            fps: false,
            seed: false,
            maxVideosPerCall: 1,
            ...videoDescriptions[modelId],
          } as const),
    },
    providerOptions: {
      video: Object.fromEntries(
        Object.keys(klingAIProviderOptions.video).map(key => [
          key,
          isV4
            ? isKling45Preview
              ? V4_5_PREVIEW_VIDEO_OPTIONS.has(key)
              : key === 'imageTail' && isFlash
                ? false
                : V4_VIDEO_OPTIONS.has(key)
            : V4_ONLY_VIDEO_OPTIONS.has(key) &&
                key !== 'imageTail' &&
                key !== 'watermarkEnabled'
              ? false
              : ('unknown' as const),
        ]),
      ),
    },
    requestConfig: { video: { mode } },
  } as const;
  return entry satisfies ModelEntry<{
    video: { mode: Exclude<KlingAIVideoMode, 'mi2v'> | undefined };
  }>;
}

export function getKlingAIImageModelEntry() {
  return {
    capabilities: {
      image: {
        fileInput: true,
        maskInput: false,
        sizes: {
          description:
            '2K, 4K, and 8K resolution tiers with aspect ratios 16:9, 9:16, 1:1, 4:3, 3:4, 3:2, 2:3, 21:9, or auto.',
        },
        maxImagesPerCall: 9,
      },
    },
    providerOptions: {
      image: Object.fromEntries(
        Object.keys(klingAIProviderOptions.image).map(key => [
          key,
          key === 'seriesAmount'
            ? { condition: "Only applies when `resultType` is `'series'`." }
            : true,
        ]),
      ),
    },
  } as const satisfies ModelEntry;
}

export const klingAIModelCatalog = Object.fromEntries([
  ...imageModelIds.map(id => [id, getKlingAIImageModelEntry()] as const),
  ...videoModelIds.map(id => [id, getKlingAIVideoModelEntry(id)] as const),
]);

/** Known model IDs, derived from the declarations used to build the catalog. */
export type KlingAIModelIds = {
  image: (typeof imageModelIds)[number];
  video: (typeof videoModelIds)[number];
};
