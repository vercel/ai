import {
  AISDKError,
  type Experimental_VideoModelV3,
  type Experimental_VideoModelV3File,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import { encodePathSegment } from '@ai-sdk/provider-utils';
import {
  fileToKlingBase64OrUrl,
  formatKlingV4BillingMetadata,
  formatKlingV4UsageMetadata,
  type KlingAIV4TaskItem,
} from './klingai-v4-tasks';
import type { KlingAIVideoModelOptions } from './klingai-video-model';

export type KlingAIV4VideoEndpoint =
  | 'text-to-video'
  | 'image-to-video'
  | 'omni-video'
  | 'draft-to-video';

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

const KLING_V4_RESOLUTION_TIERS: Record<number, string> = {
  720: '720p',
  1080: '1080p',
  2160: '4k',
};

const KLING_V4_FLASH_RESOLUTION_TIERS: Record<number, string> = {
  720: '720p',
};

const KLING_V4_5_PREVIEW_RESOLUTION_TIERS: Record<number, string> = {
  480: '480p',
  1080: '1080p',
};

const KLING_DRAFT_TO_VIDEO_RESOLUTION_TIERS: Record<number, string> = {
  1080: '1080p',
};

const SUPPORTED_VIDEO_ASPECT_RATIOS = new Set([
  '21:9',
  '16:9',
  '9:16',
  '1:1',
  '4:3',
  '3:4',
  'adaptive',
]);

const OMNI_ONLY_CONTENT_TYPES = new Set([
  'refer_image',
  'feature_video',
  'base_video',
  'element',
]);

const LEGACY_ONLY_VIDEO_OPTIONS: ReadonlyArray<keyof KlingAIVideoModelOptions> =
  [
    'mode',
    'negativePrompt',
    'sound',
    'cfgScale',
    'cameraControl',
    'staticMask',
    'dynamicMasks',
    'multiShot',
    'shotType',
    'multiPrompt',
    'elementList',
    'voiceList',
    'videoUrl',
    'characterOrientation',
    'keepOriginalSound',
  ];

function getTopLevelMediaType(mediaType: string): string {
  const slashIndex = mediaType.indexOf('/');
  return slashIndex === -1 ? mediaType : mediaType.substring(0, slashIndex);
}

const isVideoFile = (file: Experimental_VideoModelV3File): boolean =>
  file.mediaType != null && getTopLevelMediaType(file.mediaType) === 'video';

const isAudioFile = (file: Experimental_VideoModelV3File): boolean =>
  file.mediaType != null && getTopLevelMediaType(file.mediaType) === 'audio';

function mapResolutionToTier(
  resolution: `${number}x${number}`,
  tiers: Record<number, string>,
): string | undefined {
  const [width, height] = resolution.split('x').map(Number);
  return tiers[Math.min(width, height)];
}

function resolveV4Resolution(
  modelId: string,
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
  klingaiOptions: KlingAIVideoModelOptions | undefined,
  warnings: SharedV3Warning[],
): string | undefined {
  const isKling45Preview = modelId === 'kling-4.5-preview';

  if (klingaiOptions?.resolution != null) {
    if (isKling45Preview) {
      if (
        klingaiOptions.resolution !== '480p' &&
        klingaiOptions.resolution !== '1080p'
      ) {
        throw new AISDKError({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message:
            'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
        });
      }
      return klingaiOptions.resolution;
    }

    if (klingaiOptions.resolution === '480p') {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.resolution',
        details:
          'providerOptions.klingai.resolution "480p" is only supported by kling-4.5-preview; it was ignored.',
      });
    } else {
      return klingaiOptions.resolution;
    }
  }

  if (options.resolution == null) {
    return undefined;
  }

  const tiers = isKling45Preview
    ? KLING_V4_5_PREVIEW_RESOLUTION_TIERS
    : modelId.endsWith('-flash')
      ? KLING_V4_FLASH_RESOLUTION_TIERS
      : KLING_V4_RESOLUTION_TIERS;
  const tier = mapResolutionToTier(options.resolution, tiers);
  if (tier == null) {
    warnings.push({
      type: 'unsupported',
      feature: 'resolution',
      details: `Resolution ${options.resolution} does not map to a supported tier (${Object.values(tiers).join(', ')}); the default resolution was used.`,
    });
  }
  return tier;
}

function resolveDraftToVideoResolution(
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0],
  klingaiOptions: KlingAIVideoModelOptions | undefined,
  warnings: SharedV3Warning[],
): '1080p' | undefined {
  if (klingaiOptions?.resolution != null) {
    if (klingaiOptions.resolution === '1080p') {
      return '1080p';
    }
    warnings.push({
      type: 'unsupported',
      feature: 'resolution',
      details: `KlingAI draft-to-video only supports "1080p" resolution; "${klingaiOptions.resolution}" was ignored.`,
    });
    return undefined;
  }

  if (options.resolution == null) {
    return undefined;
  }

  const tier = mapResolutionToTier(
    options.resolution,
    KLING_DRAFT_TO_VIDEO_RESOLUTION_TIERS,
  );
  if (tier === '1080p') {
    return '1080p';
  }

  warnings.push({
    type: 'unsupported',
    feature: 'resolution',
    details: `Resolution ${options.resolution} is not supported by KlingAI draft-to-video (only 1080p is supported); it was ignored.`,
  });
  return undefined;
}

function buildV4RequestOptions(
  klingaiOptions: KlingAIVideoModelOptions | undefined,
): Record<string, unknown> {
  const requestOptions: Record<string, unknown> = {};
  if (klingaiOptions?.callbackUrl != null) {
    requestOptions.callback_url = klingaiOptions.callbackUrl;
  }
  if (klingaiOptions?.externalTaskId != null) {
    requestOptions.external_task_id = klingaiOptions.externalTaskId;
  }
  if (klingaiOptions?.watermarkEnabled != null) {
    requestOptions.watermark_info = {
      enabled: klingaiOptions.watermarkEnabled,
    };
  }
  return requestOptions;
}

export function buildKlingV4VideoRequest({
  modelId,
  options,
  klingaiOptions,
  warnings,
}: {
  modelId: string;
  options: Parameters<Experimental_VideoModelV3['doGenerate']>[0];
  klingaiOptions: KlingAIVideoModelOptions | undefined;
  warnings: SharedV3Warning[];
}): { endpointPath: string; body: Record<string, unknown> } {
  if (options.seed != null) {
    warnings.push({
      type: 'unsupported',
      feature: 'seed',
      details:
        'KlingAI video models do not support seed for deterministic generation.',
    });
  }

  if (options.fps != null) {
    warnings.push({
      type: 'unsupported',
      feature: 'fps',
      details: 'KlingAI video models do not support custom FPS.',
    });
  }

  if (options.n != null && options.n > 1) {
    warnings.push({
      type: 'unsupported',
      feature: 'n',
      details:
        'KlingAI video models do not support generating multiple videos per call. ' +
        'Only 1 video will be generated.',
    });
  }

  if (options.generateAudio === false) {
    warnings.push({
      type: 'unsupported',
      feature: 'generateAudio',
      details:
        'KlingAI 4.0 video models always generate audio and do not support disabling audio.',
    });
  }

  if (klingaiOptions != null) {
    for (const key of LEGACY_ONLY_VIDEO_OPTIONS) {
      if (klingaiOptions[key] != null) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.klingai.${String(key)}`,
          details: `providerOptions.klingai.${String(key)} is not supported by ${modelId}.`,
        });
      }
    }
  }

  const isFlash = modelId.endsWith('-flash');
  const isKling45Preview = modelId === 'kling-4.5-preview';

  if (isKling45Preview && klingaiOptions?.endpoint === 'omni-video') {
    throw new AISDKError({
      name: 'KLINGAI_VIDEO_GENERATION_ERROR',
      message: 'Kling 4.5 Preview does not support the omni-video endpoint.',
    });
  }

  if (!isKling45Preview && klingaiOptions?.endpoint === 'draft-to-video') {
    throw new AISDKError({
      name: 'KLINGAI_VIDEO_GENERATION_ERROR',
      message:
        'The draft-to-video endpoint is only supported by kling-4.5-preview.',
    });
  }

  const requestOptions = buildV4RequestOptions(klingaiOptions);
  const rawDraftId = klingaiOptions?.draftId ?? undefined;

  if (
    isKling45Preview &&
    (rawDraftId != null || klingaiOptions?.endpoint === 'draft-to-video')
  ) {
    const draftId = rawDraftId?.trim();
    if (draftId == null || draftId.length === 0) {
      throw new AISDKError({
        name: 'KLINGAI_VIDEO_GENERATION_ERROR',
        message:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      });
    }

    if (options.prompt != null && options.prompt.trim().length > 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'prompt',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept prompt; it was ignored.',
      });
    }
    if (options.image != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'image',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept image; it was ignored.',
      });
    }
    if (options.frameImages != null && options.frameImages.length > 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'frameImages',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept frameImages; they were ignored.',
      });
    }
    if (options.inputReferences != null && options.inputReferences.length > 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept inputReferences; they were ignored.',
      });
    }
    if (klingaiOptions?.contents != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.contents',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept contents; it was ignored.',
      });
    }
    if (
      klingaiOptions?.elements != null &&
      klingaiOptions.elements.length > 0
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.elements',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept elements; they were ignored.',
      });
    }
    if (klingaiOptions?.imageTail != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.imageTail',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept imageTail; it was ignored.',
      });
    }
    if (options.duration != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'duration',
        details:
          'KlingAI draft-to-video reuses the original draft duration and does not accept duration; it was ignored.',
      });
    }
    if (options.aspectRatio != null || klingaiOptions?.aspectRatio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details:
          'KlingAI draft-to-video reuses the original draft aspect ratio and does not accept aspectRatio; it was ignored.',
      });
    }
    if (klingaiOptions?.promptMode != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.promptMode',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept promptMode; it was ignored.',
      });
    }
    if (klingaiOptions?.audio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.audio',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept audio; it was ignored.',
      });
    }
    if (klingaiOptions?.referenceVideoType != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.referenceVideoType',
        details:
          'KlingAI draft-to-video reuses the original draft parameters and does not accept referenceVideoType; it was ignored.',
      });
    }

    const resolution = resolveDraftToVideoResolution(
      options,
      klingaiOptions,
      warnings,
    );
    const settings: Record<string, unknown> = {};
    if (resolution != null) {
      settings.resolution = resolution;
    }

    const body: Record<string, unknown> = {
      draft_id: draftId,
    };
    if (Object.keys(settings).length > 0) {
      body.settings = settings;
    }
    if (Object.keys(requestOptions).length > 0) {
      body.options = requestOptions;
    }

    return {
      endpointPath: `/draft-to-video/${encodePathSegment(modelId)}`,
      body,
    };
  }

  if (!isKling45Preview && rawDraftId != null) {
    warnings.push({
      type: 'unsupported',
      feature: 'providerOptions.klingai.draftId',
      details:
        'providerOptions.klingai.draftId is only supported by kling-4.5-preview; it was ignored.',
    });
  }

  const contentItems: Array<Record<string, unknown>> = [];

  if (klingaiOptions?.contents != null) {
    if (
      options.image != null ||
      (options.frameImages != null && options.frameImages.length > 0) ||
      (options.inputReferences != null && options.inputReferences.length > 0) ||
      (klingaiOptions.elements != null && klingaiOptions.elements.length > 0)
    ) {
      warnings.push({
        type: 'compatibility',
        feature: 'providerOptions.klingai.contents',
        details:
          'providerOptions.klingai.contents overrides top-level image, frameImages, inputReferences, and elements.',
      });
    }

    let hasPrompt = false;
    for (const item of klingaiOptions.contents) {
      if (item.type === 'prompt') {
        hasPrompt = true;
        contentItems.push({ type: 'prompt', text: item.text });
      } else if (
        isFlash &&
        (item.type === 'middle_frame' || item.type === 'last_frame')
      ) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.klingai.contents.${item.type}`,
          details: `${modelId} does not support ${item.type}; it was ignored.`,
        });
      } else if (
        isKling45Preview &&
        (item.type === 'middle_frame' || OMNI_ONLY_CONTENT_TYPES.has(item.type))
      ) {
        warnings.push({
          type: 'unsupported',
          feature: `providerOptions.klingai.contents.${item.type}`,
          details: `${modelId} does not support ${item.type}; it was ignored.`,
        });
      } else if (item.type === 'element') {
        contentItems.push({
          type: 'element',
          element_id: item.elementId,
          id: item.id,
        });
      } else {
        contentItems.push({
          type: item.type,
          url: item.url,
          ...(item.id != null ? { id: item.id } : {}),
        });
      }
    }

    if (!hasPrompt && options.prompt != null) {
      contentItems.unshift({ type: 'prompt', text: options.prompt });
    }
  } else {
    if (options.prompt != null) {
      contentItems.push({ type: 'prompt', text: options.prompt });
    }

    const firstFrame =
      options.frameImages?.find(frame => frame.frameType === 'first_frame')
        ?.image ?? options.image;
    if (firstFrame != null) {
      if (isVideoFile(firstFrame)) {
        warnings.push({
          type: 'unsupported',
          feature: 'frameImages',
          details:
            'KlingAI does not accept video as a frame image; it was ignored.',
        });
      } else {
        contentItems.push({
          type: 'first_frame',
          url: fileToKlingBase64OrUrl(firstFrame),
          id: 'frame_1',
        });
      }
    }

    if (
      isKling45Preview &&
      options.inputReferences != null &&
      options.inputReferences.length > 0
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'inputReferences',
        details: `${modelId} does not support inputReferences; they were ignored.`,
      });
    } else {
      let imageIndex = 1;
      let videoIndex = 1;
      let usedBaseVideo = false;
      for (const reference of options.inputReferences ?? []) {
        if (isAudioFile(reference)) {
          warnings.push({
            type: 'unsupported',
            feature: 'inputReferences',
            details:
              'KlingAI 4.0 does not accept audio files in inputReferences.',
          });
          continue;
        }

        if (isVideoFile(reference)) {
          if (reference.type !== 'url') {
            warnings.push({
              type: 'unsupported',
              feature: 'inputReferences',
              details:
                'KlingAI 4.0 video references require a URL; binary/base64 video input was ignored.',
            });
            continue;
          }

          let videoType: 'feature_video' | 'base_video' = 'feature_video';
          if (klingaiOptions?.referenceVideoType === 'base') {
            if (!usedBaseVideo) {
              videoType = 'base_video';
              usedBaseVideo = true;
            } else {
              warnings.push({
                type: 'compatibility',
                feature: 'providerOptions.klingai.referenceVideoType',
                details:
                  'KlingAI 4.0 supports at most one base_video; additional reference videos were sent as feature_video.',
              });
            }
          }

          contentItems.push({
            type: videoType,
            url: reference.url,
            id: `video_${videoIndex++}`,
          });
        } else {
          contentItems.push({
            type: 'refer_image',
            url: fileToKlingBase64OrUrl(reference),
            id: `image_${imageIndex++}`,
          });
        }
      }
    }

    if (
      isKling45Preview &&
      klingaiOptions?.elements != null &&
      klingaiOptions.elements.length > 0
    ) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.elements',
        details: `${modelId} does not support elements; they were ignored.`,
      });
    } else {
      for (const element of klingaiOptions?.elements ?? []) {
        contentItems.push({
          type: 'element',
          element_id: element.elementId,
          id: element.id,
        });
      }
    }

    const lastFrame = options.frameImages?.find(
      frame => frame.frameType === 'last_frame',
    )?.image;
    if (lastFrame != null) {
      if (isFlash) {
        warnings.push({
          type: 'unsupported',
          feature: 'frameImages',
          details: `${modelId} does not support last_frame; it was ignored.`,
        });
      } else if (isVideoFile(lastFrame)) {
        warnings.push({
          type: 'unsupported',
          feature: 'frameImages',
          details:
            'KlingAI does not accept video as a frame image; it was ignored.',
        });
      } else {
        contentItems.push({
          type: 'last_frame',
          url: fileToKlingBase64OrUrl(lastFrame),
          id: 'last_frame',
        });
      }
    } else if (klingaiOptions?.imageTail != null) {
      if (isFlash) {
        warnings.push({
          type: 'unsupported',
          feature: 'providerOptions.klingai.imageTail',
          details: `${modelId} does not support imageTail (last_frame); it was ignored.`,
        });
      } else {
        contentItems.push({
          type: 'last_frame',
          url: klingaiOptions.imageTail,
          id: 'last_frame',
        });
      }
    }
  }

  const nonPromptItems = contentItems.filter(item => item.type !== 'prompt');
  const hasOmniOnlyContent = nonPromptItems.some(item =>
    OMNI_ONLY_CONTENT_TYPES.has(String(item.type)),
  );
  const hasKeyframes = nonPromptItems.some(
    item =>
      item.type === 'first_frame' ||
      item.type === 'middle_frame' ||
      item.type === 'last_frame',
  );

  const resolution = resolveV4Resolution(
    modelId,
    options,
    klingaiOptions,
    warnings,
  );
  let aspectRatio: string | undefined =
    klingaiOptions?.aspectRatio ?? undefined;
  if (aspectRatio == null && options.aspectRatio != null) {
    const normalized =
      options.aspectRatio === '7:3' ? '21:9' : options.aspectRatio;
    if (SUPPORTED_VIDEO_ASPECT_RATIOS.has(normalized)) {
      aspectRatio = normalized;
    } else {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details: `KlingAI video generation does not support aspect ratio ${options.aspectRatio}; it was ignored.`,
      });
    }
  }
  if (isKling45Preview && klingaiOptions?.referenceVideoType != null) {
    warnings.push({
      type: 'unsupported',
      feature: 'providerOptions.klingai.referenceVideoType',
      details: `${modelId} does not support providerOptions.klingai.referenceVideoType; it was ignored.`,
    });
  }
  const audio = klingaiOptions?.audio ?? undefined;
  const promptMode = klingaiOptions?.promptMode ?? undefined;

  let endpoint: KlingAIV4VideoEndpoint;
  if (klingaiOptions?.endpoint != null) {
    endpoint = klingaiOptions.endpoint;
  } else if (isKling45Preview) {
    endpoint = hasKeyframes ? 'image-to-video' : 'text-to-video';
  } else if (
    hasOmniOnlyContent ||
    audio != null ||
    aspectRatio === 'adaptive'
  ) {
    endpoint = 'omni-video';
  } else if (hasKeyframes) {
    endpoint = aspectRatio != null ? 'omni-video' : 'image-to-video';
  } else {
    endpoint = 'text-to-video';
  }

  if (isKling45Preview && endpoint === 'image-to-video') {
    const firstFrameIndices: number[] = [];
    const lastFrameIndices: number[] = [];
    for (let i = 0; i < contentItems.length; i++) {
      if (contentItems[i].type === 'first_frame') {
        firstFrameIndices.push(i);
      } else if (contentItems[i].type === 'last_frame') {
        lastFrameIndices.push(i);
      }
    }

    if (firstFrameIndices.length === 0) {
      throw new AISDKError({
        name: 'KLINGAI_VIDEO_GENERATION_ERROR',
        message:
          lastFrameIndices.length > 0
            ? 'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.'
            : 'Kling 4.5 Preview image-to-video requires exactly one first frame.',
      });
    }

    if (
      firstFrameIndices.length > 1 ||
      lastFrameIndices.length > 1 ||
      (lastFrameIndices.length === 1 &&
        lastFrameIndices[0] < firstFrameIndices[0])
    ) {
      throw new AISDKError({
        name: 'KLINGAI_VIDEO_GENERATION_ERROR',
        message:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      });
    }
  }

  // Kling 4.0 Flash image-to-video defines first_frame as { type, url } only.
  if (isFlash && endpoint === 'image-to-video') {
    for (const item of contentItems) {
      if (item.type === 'first_frame') {
        delete item.id;
      }
    }
  }

  const settings: Record<string, unknown> = {};
  if (resolution != null) {
    settings.resolution = resolution;
  }
  if (options.duration != null) {
    settings.duration = options.duration;
  }

  if (promptMode != null) {
    if (isKling45Preview) {
      settings.prompt_mode = promptMode;
    } else {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.promptMode',
        details:
          'providerOptions.klingai.promptMode is only supported by kling-4.5-preview; it was ignored.',
      });
    }
  }

  if (endpoint === 'omni-video') {
    if (audio != null) {
      settings.audio = audio;
    }
    if (aspectRatio != null) {
      settings.aspect_ratio = aspectRatio;
    }
  } else if (endpoint === 'text-to-video') {
    if (audio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.audio',
        details: isKling45Preview
          ? `${modelId} does not support providerOptions.klingai.audio; it was ignored.`
          : 'providerOptions.klingai.audio is only supported on the omni-video endpoint.',
      });
    }
    if (aspectRatio === 'adaptive') {
      if (isKling45Preview) {
        settings.aspect_ratio = aspectRatio;
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'aspectRatio',
          details:
            'aspectRatio "adaptive" is only supported on the omni-video endpoint.',
        });
      }
    } else if (aspectRatio != null) {
      settings.aspect_ratio = aspectRatio;
    }
    if (nonPromptItems.length > 0) {
      warnings.push({
        type: 'unsupported',
        feature: 'image',
        details:
          'KlingAI text-to-video does not accept image, video, or element inputs; they were ignored.',
      });
    }
  } else {
    if (audio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'providerOptions.klingai.audio',
        details: isKling45Preview
          ? `${modelId} does not support providerOptions.klingai.audio; it was ignored.`
          : 'providerOptions.klingai.audio is only supported on the omni-video endpoint.',
      });
    }
    if (aspectRatio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details:
          'KlingAI image-to-video does not support aspectRatio. The output dimensions are determined by the input image.',
      });
    }
  }

  const body: Record<string, unknown> = {};
  if (endpoint === 'text-to-video') {
    const promptText =
      (contentItems.find(item => item.type === 'prompt')?.text as
        | string
        | undefined) ??
      options.prompt ??
      '';
    body.prompt = promptText;
  } else {
    body.contents = contentItems;
  }

  if (Object.keys(settings).length > 0) {
    body.settings = settings;
  }
  if (Object.keys(requestOptions).length > 0) {
    body.options = requestOptions;
  }

  return {
    endpointPath: `/${endpoint}/${encodePathSegment(modelId)}`,
    body,
  };
}

export function buildKlingV4VideoCompletedResult({
  task,
  taskId,
  modelId,
  responseHeaders,
  warnings,
  currentDate,
}: {
  task: KlingAIV4TaskItem;
  taskId: string;
  modelId: string;
  responseHeaders: Record<string, string> | undefined;
  warnings: SharedV3Warning[];
  currentDate: Date;
}) {
  const videoOutputs =
    task.outputs?.filter(
      (output): output is typeof output & { url: string } =>
        output.type === 'video' &&
        typeof output.url === 'string' &&
        output.url.length > 0,
    ) ?? [];

  if (videoOutputs.length === 0) {
    throw new AISDKError({
      name: 'KLINGAI_VIDEO_GENERATION_ERROR',
      message: `No videos in response. Response: ${JSON.stringify(task)}`,
    });
  }

  const videos = videoOutputs.map(output => ({
    type: 'url' as const,
    url: output.url,
    mediaType: 'video/mp4',
  }));

  const videoMetadata = videoOutputs.map(output => ({
    id: output.id ?? '',
    url: output.url,
    ...(output.watermark_url ? { watermarkUrl: output.watermark_url } : {}),
    ...(output.duration ? { duration: output.duration } : {}),
    ...(output.expires_at != null ? { expiresAt: output.expires_at } : {}),
  }));

  const usage = formatKlingV4UsageMetadata(task.usage);
  const billing = formatKlingV4BillingMetadata(task.billing);

  return {
    videos,
    warnings,
    response: {
      timestamp: currentDate,
      modelId,
      headers: responseHeaders,
    },
    providerMetadata: {
      klingai: {
        taskId,
        videos: videoMetadata,
        ...(usage != null ? { usage } : {}),
        ...(billing != null ? { billing } : {}),
      },
    },
  };
}
