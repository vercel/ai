import {
  AISDKError,
  UnsupportedFunctionalityError,
  type ImageModelV4,
  type ImageModelV4CallOptions,
  type ImageModelV4Result,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  createJsonResponseHandler,
  createStatusCodeErrorResponseHandler,
  delay,
  encodePathSegment,
  getFromApi,
  parseProviderOptions,
  postJsonToApi,
  readResponseWithSizeLimit,
  resolve,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { klingaiFailedResponseHandler } from './klingai-error';
import { klingaiImageModelOptionsSchema } from './klingai-image-model-options';
import type { KlingAIImageModelId } from './klingai-image-settings';
import {
  getKlingAIImageApiModelName,
  getKlingAIImageModelEntry,
} from './klingai-model-catalog';
import {
  createTimeoutAbortSignal,
  fileToKlingBase64OrUrl,
  formatKlingV4BillingMetadata,
  isKlingAbortError,
  KLING_V4_PENDING_STATUSES,
  klingaiV4CreateTaskSchema,
  MAX_KLING_IMAGE_DOWNLOAD_BYTES,
  MAX_KLING_MISSING_TASK_POLLS,
  queryKlingV4Task,
} from './klingai-v4-tasks';

const DEFAULT_POLL_INTERVAL_MS = 2000;
const DEFAULT_POLL_TIMEOUT_MS = 300_000;

const SUPPORTED_ASPECT_RATIOS = new Set([
  '16:9',
  '9:16',
  '1:1',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '21:9',
  'auto',
]);

interface KlingAIImageModelConfig {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  _internal?: {
    currentDate?: () => Date;
  };
}

export class KlingAIImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4';
  readonly supportsFileInputs = true;
  readonly supportsMaskInputs = false;

  get maxImagesPerCall(): number {
    return getKlingAIImageModelEntry().capabilities.image.maxImagesPerCall;
  }

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: KlingAIImageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: KlingAIImageModelId;
    config: KlingAIImageModelConfig;
  }) {
    return new KlingAIImageModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: KlingAIImageModelId,
    private readonly config: KlingAIImageModelConfig,
  ) {}

  async doGenerate({
    prompt,
    n,
    size,
    aspectRatio,
    seed,
    files,
    mask,
    providerOptions,
    headers,
    abortSignal,
  }: ImageModelV4CallOptions): Promise<ImageModelV4Result> {
    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const warnings: SharedV4Warning[] = [];

    if (mask != null) {
      throw new UnsupportedFunctionalityError({
        functionality: 'KlingAI image masks',
      });
    }

    if (size != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'size',
        details:
          'KlingAI image models do not support the size option. Use aspectRatio and providerOptions.klingai.resolution instead.',
      });
    }

    if (seed != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'seed',
        details:
          'KlingAI image models do not support seed for deterministic generation.',
      });
    }

    const klingaiOptions = await parseProviderOptions({
      provider: 'klingai',
      providerOptions,
      schema: klingaiImageModelOptionsSchema,
    });

    if (prompt == null || prompt.trim() === '') {
      throw new AISDKError({
        name: 'KLINGAI_IMAGE_GENERATION_ERROR',
        message: 'KlingAI image generation requires a non-empty prompt.',
      });
    }

    const contents: Array<Record<string, unknown>> = [
      {
        type: 'prompt',
        text: prompt,
      },
    ];

    const inputFiles = files ?? [];
    for (let index = 0; index < inputFiles.length; index++) {
      const file = inputFiles[index];
      const fileProviderId =
        typeof file.providerOptions?.klingai?.id === 'string'
          ? file.providerOptions.klingai.id
          : undefined;
      const id =
        klingaiOptions?.fileIds?.[index] ??
        fileProviderId ??
        `image_${index + 1}`;
      contents.push({
        type: 'refer_image',
        url: fileToKlingBase64OrUrl(file),
        id,
      });
    }

    const elements = klingaiOptions?.elements ?? [];
    for (const element of elements) {
      contents.push({
        type: 'element',
        element_id: element.elementId,
        id: element.id,
      });
    }

    let resolvedAspectRatio: string | undefined =
      klingaiOptions?.aspectRatio ?? undefined;
    if (resolvedAspectRatio == null && aspectRatio != null) {
      const normalized = aspectRatio === '7:3' ? '21:9' : aspectRatio;
      if (SUPPORTED_ASPECT_RATIOS.has(normalized)) {
        resolvedAspectRatio = normalized;
      } else {
        warnings.push({
          type: 'unsupported',
          feature: 'aspectRatio',
          details: `KlingAI image generation does not support aspect ratio ${aspectRatio}. Using the default auto aspect ratio.`,
        });
      }
    }

    const settings: Record<string, unknown> = {};
    const resultType = klingaiOptions?.resultType ?? undefined;
    if (resultType != null) {
      settings.result_type = resultType;
    }

    if (resultType === 'series') {
      if (klingaiOptions?.seriesAmount != null) {
        settings.series_amount = klingaiOptions.seriesAmount;
      }
      if (n > 1) {
        warnings.push({
          type: 'unsupported',
          feature: 'n',
          details:
            'n is ignored when providerOptions.klingai.resultType is "series". Use seriesAmount instead.',
        });
      }
    } else {
      settings.n = n;
    }

    if (klingaiOptions?.resolution != null) {
      settings.resolution = klingaiOptions.resolution;
    }

    if (resolvedAspectRatio != null) {
      settings.aspect_ratio = resolvedAspectRatio;
    }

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

    const body: Record<string, unknown> = {
      contents,
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
      ...(Object.keys(requestOptions).length > 0
        ? { options: requestOptions }
        : {}),
    };

    const apiModelName = getKlingAIImageApiModelName(this.modelId);
    const requestHeaders = combineHeaders(
      await resolve(this.config.headers),
      headers,
    );

    const { value: createResponse } = await postJsonToApi({
      url: `${this.config.baseURL}/image-generation/${encodePathSegment(apiModelName)}`,
      headers: requestHeaders,
      body,
      successfulResponseHandler: createJsonResponseHandler(
        klingaiV4CreateTaskSchema,
      ),
      failedResponseHandler: klingaiFailedResponseHandler,
      abortSignal,
      fetch: this.config.fetch,
    });

    if (createResponse.code !== 0) {
      throw new AISDKError({
        name: 'KLINGAI_IMAGE_GENERATION_ERROR',
        message: `KlingAI image generation failed (code ${createResponse.code}): ${createResponse.message}`,
      });
    }

    const taskId = createResponse.data?.id;
    if (!taskId) {
      throw new AISDKError({
        name: 'KLINGAI_IMAGE_GENERATION_ERROR',
        message: `No task id returned from KlingAI API. Response: ${JSON.stringify(createResponse)}`,
      });
    }

    const pollIntervalMs =
      klingaiOptions?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const pollTimeoutMs =
      klingaiOptions?.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;

    const {
      signal: pollingAbortSignal,
      didTimeout,
      cleanup: cleanupTimeoutSignal,
    } = createTimeoutAbortSignal(abortSignal, pollTimeoutMs);

    let completedTask:
      | Awaited<ReturnType<typeof queryKlingV4Task>>['task']
      | undefined;
    let finalResponseHeaders: Record<string, string> | undefined;
    let missingTaskPolls = 0;

    try {
      while (true) {
        const pollHeaders = combineHeaders(
          await resolve(this.config.headers),
          headers,
        );
        const { response, task, responseHeaders } = await queryKlingV4Task({
          baseURL: this.config.baseURL,
          taskId,
          headers: pollHeaders,
          abortSignal: pollingAbortSignal,
          fetch: this.config.fetch,
        });

        if (response.code !== 0) {
          throw new AISDKError({
            name: 'KLINGAI_IMAGE_GENERATION_ERROR',
            message: `KlingAI image status query failed for task ${taskId} (code ${response.code}): ${response.message}`,
          });
        }

        if (task == null) {
          missingTaskPolls++;
          if (missingTaskPolls >= MAX_KLING_MISSING_TASK_POLLS) {
            throw new AISDKError({
              name: 'KLINGAI_IMAGE_GENERATION_ERROR',
              message: `Task ${taskId} not found in KlingAI image status response.`,
            });
          }
          await delay(pollIntervalMs, { abortSignal: pollingAbortSignal });
          continue;
        }

        missingTaskPolls = 0;

        if (task.status === 'succeeded') {
          completedTask = task;
          finalResponseHeaders = responseHeaders;
          break;
        }

        if (task.status === 'failed') {
          throw new AISDKError({
            name: 'KLINGAI_IMAGE_GENERATION_ERROR',
            message: `Image generation failed for task ${taskId}: ${task.message || 'Unknown error'}`,
          });
        }

        if (!KLING_V4_PENDING_STATUSES.has(task.status)) {
          throw new AISDKError({
            name: 'KLINGAI_IMAGE_GENERATION_ERROR',
            message: `Unexpected status "${task.status}" for KlingAI image task ${taskId}.`,
          });
        }

        await delay(pollIntervalMs, { abortSignal: pollingAbortSignal });
      }
    } catch (error) {
      if (didTimeout() && !abortSignal?.aborted && isKlingAbortError(error)) {
        throw new AISDKError({
          name: 'KLINGAI_IMAGE_GENERATION_TIMEOUT',
          message: `KlingAI image generation task ${taskId} timed out after ${pollTimeoutMs}ms.`,
        });
      }
      throw error;
    } finally {
      cleanupTimeoutSignal();
    }

    const imageOutputs =
      completedTask?.outputs?.filter(
        (output): output is typeof output & { url: string } =>
          output.type === 'image' &&
          typeof output.url === 'string' &&
          output.url.length > 0,
      ) ?? [];

    if (imageOutputs.length === 0) {
      throw new AISDKError({
        name: 'KLINGAI_IMAGE_GENERATION_ERROR',
        message: `No images in KlingAI task response for task ${taskId}.`,
      });
    }

    const images = await Promise.all(
      imageOutputs.map(async output => {
        const { value } = await getFromApi({
          url: output.url,
          validateUrl: true,
          trustedOrigin: this.config.baseURL,
          successfulResponseHandler: async ({ response, url }) => ({
            responseHeaders: Object.fromEntries([...response.headers]),
            value: await readResponseWithSizeLimit({
              response,
              url,
              maxBytes: MAX_KLING_IMAGE_DOWNLOAD_BYTES,
            }),
          }),
          failedResponseHandler: createStatusCodeErrorResponseHandler(),
          abortSignal,
          fetch: this.config.fetch,
        });
        return value;
      }),
    );

    const inputReferenceCount = inputFiles.length + elements.length;
    const billing = formatKlingV4BillingMetadata(completedTask?.billing);

    return {
      images,
      warnings,
      response: {
        timestamp: currentDate,
        modelId: this.modelId,
        headers: finalResponseHeaders,
      },
      providerMetadata: {
        klingai: {
          taskId,
          ...(inputReferenceCount > 0 ? { inputReferenceCount } : {}),
          ...(billing != null ? { billing } : {}),
          images: imageOutputs.map((output, index) => ({
            url: output.url,
            ...(output.watermark_url
              ? { watermarkUrl: output.watermark_url }
              : {}),
            ...(output.group_id ? { groupId: output.group_id } : {}),
            ...(index === 0 ? { taskId } : {}),
            ...(index === 0 && inputReferenceCount > 0
              ? { inputReferenceCount }
              : {}),
            ...(index === 0 && billing != null ? { billing } : {}),
          })),
        },
      },
    };
  }
}
