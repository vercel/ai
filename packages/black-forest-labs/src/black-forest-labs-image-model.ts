import { getBlackForestLabsImageModelEntry } from './black-forest-labs-model-catalog';
import {
  APICallError,
  UnsupportedFunctionalityError,
  type ImageModelV4,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  createBinaryResponseHandler,
  createJsonResponseHandler,
  createStatusCodeErrorResponseHandler,
  delay,
  getFromApi,
  isSameOrigin,
  parseProviderOptions,
  postJsonToApi,
  resolve,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type Resolvable,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  bflErrorSchema,
  bflFailedResponseHandler,
  isTrustedUrl,
} from './black-forest-labs-api';
import {
  blackForestLabsFlux3ImageModelOptionsSchema,
  blackForestLabsLatestImageModelOptionsSchema,
  blackForestLabsImageModelOptionsSchema,
  blackForestLabsKleinImageModelOptionsSchema,
} from './black-forest-labs-image-model-options';
import type {
  BlackForestLabsAspectRatio,
  BlackForestLabsImageModelId,
} from './black-forest-labs-image-settings';

const DEFAULT_POLL_INTERVAL_MILLIS = 500;
const DEFAULT_POLL_TIMEOUT_MILLIS = 60000;
// Webhook jobs can answer `get_result` with "Task not found" for a moment after
// submission. Cap those retries separately from the overall poll timeout: at the
// default 500ms interval this gives the job roughly 10s to register, and a task
// that stays unknowable fails with a clear error instead of a generic timeout.
const MAX_TASK_NOT_FOUND_ATTEMPTS = 20;

interface BlackForestLabsImageModelConfig {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  /**
   * Poll interval in milliseconds between status checks. Defaults to 500ms.
   */
  pollIntervalMillis?: number;
  /**
   * Overall timeout in milliseconds for polling before giving up. Defaults to 60s.
   */
  pollTimeoutMillis?: number;
  _internal?: {
    currentDate?: () => Date;
  };
}

export class BlackForestLabsImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4';
  get maxImagesPerCall(): number {
    return getBlackForestLabsImageModelEntry(this.modelId).capabilities.image
      .maxImagesPerCall;
  }

  private get modelApi():
    | 'legacy'
    | 'flux-3-image'
    | 'latest'
    | 'flux-3-image-klein' {
    return getBlackForestLabsImageModelEntry(this.modelId).requestConfig.image
      .modelApi;
  }

  get supportsFileInputs(): boolean | undefined {
    const support = getBlackForestLabsImageModelEntry(this.modelId).capabilities
      .image.fileInput;
    return support === 'unknown' ? undefined : support;
  }

  get supportsMaskInputs(): boolean | undefined {
    const support = getBlackForestLabsImageModelEntry(this.modelId).capabilities
      .image.maskInput;
    return support === 'unknown' ? undefined : support;
  }

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: BlackForestLabsImageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: BlackForestLabsImageModelId;
    config: BlackForestLabsImageModelConfig;
  }) {
    return new BlackForestLabsImageModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    readonly modelId: BlackForestLabsImageModelId,
    private readonly config: BlackForestLabsImageModelConfig,
  ) {}

  private async getArgs({
    prompt,
    files,
    mask,
    size,
    aspectRatio,
    seed,
    providerOptions,
  }: Parameters<ImageModelV4['doGenerate']>[0]) {
    const warnings: Array<SharedV4Warning> = [];
    const modelApi = this.modelApi;
    const acceptsDimensions =
      modelApi === 'flux-3-image-klein' || modelApi === 'latest';

    const finalAspectRatio =
      aspectRatio ?? (size ? convertSizeToAspectRatio(size) : undefined);

    if (size && !aspectRatio && !acceptsDimensions) {
      warnings.push({
        type: 'unsupported',
        feature: 'size',
        details:
          modelApi === 'flux-3-image'
            ? 'Deriving aspect_ratio from size. FLUX 3 uses the resolution provider option to select output resolution.'
            : 'Deriving aspect_ratio from size. Use the width and height provider options to specify dimensions for models that support them.',
      });
    } else if (size && aspectRatio && !acceptsDimensions) {
      warnings.push({
        type: 'unsupported',
        feature: 'size',
        details:
          modelApi === 'flux-3-image'
            ? 'FLUX 3 ignores size when aspectRatio is provided. Use the resolution provider option to select output resolution.'
            : 'Black Forest Labs ignores size when aspectRatio is provided. Use the width and height provider options to specify dimensions for models that support them',
      });
    }

    const [widthStr, heightStr] = size?.split('x') ?? [];

    const bflOptions = await parseProviderOptions({
      provider: 'blackForestLabs',
      providerOptions:
        acceptsDimensions && size != null
          ? {
              ...providerOptions,
              blackForestLabs: {
                width: Number(widthStr),
                height: Number(heightStr),
                ...providerOptions.blackForestLabs,
              },
            }
          : providerOptions,
      schema:
        modelApi === 'flux-3-image-klein'
          ? blackForestLabsKleinImageModelOptionsSchema
          : modelApi === 'latest'
            ? blackForestLabsLatestImageModelOptionsSchema
            : modelApi === 'flux-3-image'
              ? blackForestLabsFlux3ImageModelOptionsSchema
              : blackForestLabsImageModelOptionsSchema,
    });

    const inputImages: string[] =
      files?.map(file => {
        if (file.type === 'url') {
          return file.url;
        }

        if (typeof file.data === 'string') {
          return file.data;
        }

        return Buffer.from(file.data).toString('base64');
      }) || [];

    if (inputImages.length > 10) {
      throw new Error('Black Forest Labs supports up to 10 input images.');
    }

    if (modelApi !== 'legacy') {
      const hasDimensions = acceptsDimensions && bflOptions?.width != null;
      // The endpoint uses 21:9 and 9:21 instead of their reduced forms.
      let flux3AspectRatio = hasDimensions
        ? undefined
        : finalAspectRatio === '7:3'
          ? '21:9'
          : finalAspectRatio === '3:7'
            ? '9:21'
            : finalAspectRatio;
      if (
        flux3AspectRatio != null &&
        ![
          '21:9',
          '2:1',
          '16:9',
          '3:2',
          '7:5',
          '4:3',
          '5:4',
          '1:1',
          '4:5',
          '3:4',
          '5:7',
          '2:3',
          '9:16',
          '1:2',
          '9:21',
        ].includes(flux3AspectRatio)
      ) {
        warnings.push({
          type: 'unsupported',
          feature: 'aspectRatio',
          details: `FLUX 3 does not support aspect ratio ${finalAspectRatio}. Using the endpoint's default auto aspect ratio.`,
        });
        flux3AspectRatio = undefined;
      }
      if (mask != null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'FLUX 3 image masks',
        });
      }
      if (seed != null && modelApi !== 'flux-3-image-klein') {
        warnings.push({ type: 'unsupported', feature: 'seed' });
      }
      const supportedOptions =
        modelApi === 'latest'
          ? [
              'height',
              'mode',
              'outputFormat',
              'pollIntervalMillis',
              'pollTimeoutMillis',
              'resolution',
              'safetyTolerance',
              'width',
            ]
          : modelApi === 'flux-3-image-klein'
            ? [
                'height',
                'outputFormat',
                'pollIntervalMillis',
                'pollTimeoutMillis',
                'resolution',
                'safetyTolerance',
                'steps',
                'width',
              ]
            : [
                'grounding',
                'pollIntervalMillis',
                'pollTimeoutMillis',
                'resolution',
                'safetyTolerance',
                'version',
              ];
      for (const [key, value] of Object.entries(bflOptions ?? {})) {
        if (value != null && !supportedOptions.includes(key)) {
          warnings.push({
            type: 'unsupported',
            feature: `blackForestLabs.${key}`,
          });
        }
      }

      return {
        body: {
          prompt,
          aspect_ratio: flux3AspectRatio,
          images: inputImages.length > 0 ? inputImages : undefined,
          resolution: hasDimensions ? undefined : bflOptions?.resolution,
          safety_tolerance: bflOptions?.safetyTolerance,
          ...(modelApi === 'latest'
            ? {
                width: bflOptions?.width,
                height: bflOptions?.height,
                mode: bflOptions?.mode,
                output_format: bflOptions?.outputFormat,
              }
            : modelApi === 'flux-3-image-klein'
              ? {
                  width: bflOptions?.width,
                  height: bflOptions?.height,
                  seed,
                  steps: bflOptions?.steps,
                  output_format: bflOptions?.outputFormat,
                }
              : {
                  grounding: bflOptions?.grounding,
                  version: bflOptions?.version,
                }),
        },
        warnings,
        bflOptions,
      };
    }

    const inputImageField = getBlackForestLabsImageModelEntry(this.modelId)
      .requestConfig.image.inputImageKey;
    const inputImagesObj: Record<string, string> = inputImages.reduce<
      Record<string, string>
    >((acc, img, index) => {
      acc[`${inputImageField}${index === 0 ? '' : `_${index + 1}`}`] = img;
      return acc;
    }, {});

    let maskValue: string | undefined;
    if (mask) {
      if (mask.type === 'url') {
        maskValue = mask.url;
      } else {
        if (typeof mask.data === 'string') {
          maskValue = mask.data;
        } else {
          maskValue = Buffer.from(mask.data).toString('base64');
        }
      }
    }

    const body: Record<string, unknown> = {
      prompt,
      seed,
      aspect_ratio: finalAspectRatio,
      width: bflOptions?.width ?? (size ? Number(widthStr) : undefined),
      height: bflOptions?.height ?? (size ? Number(heightStr) : undefined),
      steps: bflOptions?.steps,
      guidance: bflOptions?.guidance,
      image_prompt_strength: bflOptions?.imagePromptStrength,
      image_prompt: bflOptions?.imagePrompt,
      ...inputImagesObj,
      mask: maskValue,
      output_format: bflOptions?.outputFormat,
      prompt_upsampling: bflOptions?.promptUpsampling,
      raw: bflOptions?.raw,
      safety_tolerance: bflOptions?.safetyTolerance,
      webhook_secret: bflOptions?.webhookSecret,
      webhook_url: bflOptions?.webhookUrl,
    };

    return { body, warnings, bflOptions };
  }

  async doGenerate({
    prompt,
    files,
    mask,
    size,
    aspectRatio,
    seed,
    providerOptions,
    headers,
    abortSignal,
  }: Parameters<ImageModelV4['doGenerate']>[0]): Promise<
    Awaited<ReturnType<ImageModelV4['doGenerate']>>
  > {
    const { body, warnings, bflOptions } = await this.getArgs({
      prompt,
      files,
      mask,
      size,
      aspectRatio,
      seed,
      providerOptions,
      n: 1,
      headers,
      abortSignal,
    });

    const currentDate = this.config._internal?.currentDate?.() ?? new Date();
    const getHeaders = async () =>
      combineHeaders(await resolve(this.config.headers), headers);
    const combinedHeaders = await getHeaders();

    const submit = await postJsonToApi({
      url: `${this.config.baseURL}/${this.modelId}`,
      headers: combinedHeaders,
      body,
      failedResponseHandler: bflFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(bflSubmitSchema),
      abortSignal,
      fetch: this.config.fetch,
    });

    // BFL responds with a webhook-shaped object (no `polling_url`) when a
    // webhook is registered for the request. The task can still be polled via
    // the documented `get_result` endpoint using the configured base URL.
    const pollingUrl = submit.value.polling_url;
    const usesGetResultFallback = pollingUrl == null;
    const pollUrl = pollingUrl ?? `${this.config.baseURL}/get_result`;
    const requestId = submit.value.id;

    const {
      imageUrl,
      seed: resultSeed,
      start_time: resultStartTime,
      end_time: resultEndTime,
      duration: resultDuration,
    } = await this.pollForImageUrl({
      pollUrl,
      requestId,
      allowTaskNotFound: usesGetResultFallback,
      headers: getHeaders,
      abortSignal,
      pollOverrides: {
        pollIntervalMillis: bflOptions?.pollIntervalMillis,
        pollTimeoutMillis: bflOptions?.pollTimeoutMillis,
      },
    });

    const baseHostname = new URL(this.config.baseURL).hostname;
    const useCustomDownloadHeaders =
      isSameOrigin(imageUrl, this.config.baseURL) &&
      baseHostname !== 'bfl.ai' &&
      !baseHostname.endsWith('.bfl.ai');
    const { value: imageBytes, responseHeaders } = await getFromApi({
      url: imageUrl,
      // imageUrl comes from the provider response body; validate it.
      validateUrl: true,
      trustedOrigin: this.config.baseURL,
      credentialedOrigin: useCustomDownloadHeaders
        ? this.config.baseURL
        : undefined,
      // Signed BFL downloads need no credentials; custom proxies may need them.
      headers: useCustomDownloadHeaders
        ? await getHeaders()
        : { 'user-agent': combinedHeaders['user-agent'] },
      abortSignal,
      failedResponseHandler: createStatusCodeErrorResponseHandler(),
      successfulResponseHandler: createBinaryResponseHandler(),
      fetch: this.config.fetch,
    });

    return {
      images: [imageBytes],
      warnings,
      providerMetadata: {
        blackForestLabs: {
          images: [
            {
              ...(resultSeed != null && { seed: resultSeed }),
              ...(resultStartTime != null && { start_time: resultStartTime }),
              ...(resultEndTime != null && { end_time: resultEndTime }),
              ...(resultDuration != null && { duration: resultDuration }),
              ...(submit.value.cost != null && { cost: submit.value.cost }),
              ...(submit.value.input_mp != null && {
                inputMegapixels: submit.value.input_mp,
              }),
              ...(submit.value.output_mp != null && {
                outputMegapixels: submit.value.output_mp,
              }),
            },
          ],
        },
      },
      response: {
        modelId: this.modelId,
        timestamp: currentDate,
        headers: responseHeaders,
      },
    };
  }

  private async pollForImageUrl({
    pollUrl,
    requestId,
    allowTaskNotFound = false,
    headers,
    abortSignal,
    pollOverrides,
  }: {
    pollUrl: string;
    requestId: string;
    allowTaskNotFound?: boolean;
    headers: Resolvable<Record<string, string | undefined>>;
    abortSignal: AbortSignal | undefined;
    pollOverrides?: {
      pollIntervalMillis?: number;
      pollTimeoutMillis?: number;
    };
  }): Promise<{
    imageUrl: string;
    seed?: number;
    start_time?: number;
    end_time?: number;
    duration?: number;
  }> {
    const pollIntervalMillis =
      pollOverrides?.pollIntervalMillis ??
      this.config.pollIntervalMillis ??
      DEFAULT_POLL_INTERVAL_MILLIS;
    const pollTimeoutMillis =
      pollOverrides?.pollTimeoutMillis ??
      this.config.pollTimeoutMillis ??
      DEFAULT_POLL_TIMEOUT_MILLIS;

    const url = new URL(pollUrl);
    if (!url.searchParams.has('id')) {
      url.searchParams.set('id', requestId);
    }

    const timeoutController = new AbortController();
    let didTimeout = false;
    const timeoutId = setTimeout(() => {
      didTimeout = true;
      timeoutController.abort();
    }, pollTimeoutMillis);
    const pollingAbortSignal =
      abortSignal == null
        ? timeoutController.signal
        : AbortSignal.any([abortSignal, timeoutController.signal]);

    const fetchPollResult = async () => {
      const { value } = await getFromApi({
        url: url.toString(),
        // The URL is the provider-supplied polling URL or, for the webhook
        // `get_result` fallback, built from the configured base URL; validate
        // it against the base URL (trustedOrigin) either way.
        validateUrl: true,
        trustedOrigin: this.config.baseURL,
        // Only send credentials when it stays on a trusted provider host.
        headers: isTrustedUrl(url.toString(), this.config.baseURL)
          ? await resolve(headers)
          : undefined,
        failedResponseHandler: bflFailedResponseHandler,
        successfulResponseHandler: createJsonResponseHandler(bflPollSchema),
        abortSignal: pollingAbortSignal,
        fetch: this.config.fetch,
      });
      return value;
    };

    const taskNotFoundError = () =>
      new Error(
        `Black Forest Labs task ${requestId} was not found via get_result before timing out`,
      );

    let lastStatus: string | undefined;
    let taskNotFoundAttempts = 0;

    // Record "Task not found" answers so that a task that never appears is
    // reported as such instead of as a generic poll timeout.
    const trackTaskNotFound = () => {
      lastStatus = 'Task not found';
      taskNotFoundAttempts += 1;
      if (taskNotFoundAttempts >= MAX_TASK_NOT_FOUND_ATTEMPTS) {
        throw taskNotFoundError();
      }
    };

    try {
      while (true) {
        let value: Awaited<ReturnType<typeof fetchPollResult>>;
        try {
          value = await fetchPollResult();
        } catch (error) {
          // Webhook jobs are registered asynchronously: `get_result` can
          // briefly answer HTTP 404 "Task not found" after submission.
          if (allowTaskNotFound && isTaskNotFoundError(error)) {
            trackTaskNotFound();
            await delay(pollIntervalMillis, {
              abortSignal: pollingAbortSignal,
            });
            continue;
          }
          throw error;
        }

        const status = value.status;
        lastStatus = status;
        if (status === 'Ready') {
          if (typeof value.result?.sample === 'string') {
            return {
              imageUrl: value.result.sample,
              seed: value.result.seed ?? undefined,
              start_time: value.result.start_time ?? undefined,
              end_time: value.result.end_time ?? undefined,
              duration: value.result.duration ?? undefined,
            };
          }
          throw new Error(
            'Black Forest Labs poll response is Ready but missing result.sample',
          );
        }
        if (status === 'Task not found' && allowTaskNotFound) {
          trackTaskNotFound();
          await delay(pollIntervalMillis, { abortSignal: pollingAbortSignal });
          continue;
        }
        if (status === 'Error' || status === 'Failed') {
          throw new Error('Black Forest Labs generation failed.');
        }
        if (
          status === 'Request Moderated' ||
          status === 'Content Moderated' ||
          status === 'Task not found'
        ) {
          throw new Error(`Black Forest Labs generation failed: ${status}.`);
        }

        await delay(pollIntervalMillis, {
          abortSignal: pollingAbortSignal,
        });
      }
    } catch (error) {
      if (didTimeout) {
        throw lastStatus === 'Task not found'
          ? taskNotFoundError()
          : new Error('Black Forest Labs generation timed out.');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

function convertSizeToAspectRatio(
  size: string,
): BlackForestLabsAspectRatio | undefined {
  const [wStr, hStr] = size.split('x');
  const width = Number(wStr);
  const height = Number(hStr);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }
  const g = gcd(width, height);
  return `${Math.round(width / g)}:${Math.round(height / g)}`;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function isTaskNotFoundError(error: unknown): boolean {
  if (!APICallError.isInstance(error) || error.statusCode !== 404) {
    return false;
  }

  const parsed = bflErrorSchema.safeParse(error.data);
  return (
    parsed.success &&
    (parsed.data.status ?? parsed.data.state) === 'Task not found'
  );
}

const bflSubmitSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string(),
      // Absent for webhook-shaped responses (`AsyncWebhookResponse`).
      polling_url: z.url().nullish(),
      cost: z.number().nullish(),
      input_mp: z.number().nullish(),
      output_mp: z.number().nullish(),
    }),
  ),
);

const bflStatus = () =>
  z.union([
    z.literal('Content Moderated'),
    z.literal('Generating'),
    z.literal('Pending'),
    z.literal('Reasoning'),
    z.literal('Ready'),
    z.literal('Error'),
    z.literal('Failed'),
    z.literal('Request Moderated'),
    z.literal('Task not found'),
  ]);

const bflPollSchema = lazySchema(() =>
  zodSchema(
    z
      .object({
        status: bflStatus().optional(),
        state: bflStatus().optional(),
        details: z.unknown().optional(),
        result: z
          .object({
            sample: z.url(),
            seed: z.number().optional(),
            start_time: z.number().optional(),
            end_time: z.number().optional(),
            duration: z.number().optional(),
          })
          .nullish(),
      })
      .refine(v => v.status != null || v.state != null, {
        message: 'Missing status in Black Forest Labs poll response',
      })
      .transform(v => ({
        status: (v.status ?? v.state)!,
        result: v.result,
      })),
  ),
);
