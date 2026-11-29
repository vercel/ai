import {
  APICallError,
  InvalidArgumentError,
  InvalidResponseDataError,
  UnsupportedFunctionalityError,
  type ImageModelV4,
  type ImageModelV4CallOptions,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  createBinaryResponseHandler,
  createJsonResponseHandler,
  createStatusCodeErrorResponseHandler,
  delay,
  getFromApi,
  lazySchema,
  postJsonToApi,
  resolve,
  zodSchema,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const gmicloudImageModelId = 'gemini-3.1-flash-image-preview';

const imageRequestResponseHandler = createJsonResponseHandler(
  lazySchema(() =>
    zodSchema(
      z.object({
        request_id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
        status: z.string(),
        outcome: z
          .object({
            media_urls: z.array(z.object({ url: z.string() })).nullish(),
          })
          .nullish(),
      }),
    ),
  ),
);
const failedResponseHandler = createStatusCodeErrorResponseHandler();
const pollIntervalMillis = 1000;
const timeoutMillis = 120000;

interface GmicloudImageModelConfig {
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
}

export class GmicloudImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'gmicloud.image';
  readonly maxImagesPerCall = 1;
  readonly supportsFileInputs = false;
  readonly supportsMaskInputs = false;

  constructor(
    readonly modelId: typeof gmicloudImageModelId,
    private readonly config: GmicloudImageModelConfig,
  ) {}

  async doGenerate({
    prompt,
    aspectRatio,
    size,
    seed,
    files,
    mask,
    headers,
    abortSignal,
  }: ImageModelV4CallOptions): Promise<
    Awaited<ReturnType<ImageModelV4['doGenerate']>>
  > {
    if (files?.length || mask != null) {
      throw new UnsupportedFunctionalityError({
        functionality: 'GMI Cloud image editing',
      });
    }
    if (!prompt?.trim()) {
      throw new InvalidArgumentError({
        argument: 'prompt',
        message: 'GMI Cloud image generation requires a text prompt.',
      });
    }

    const warnings: SharedV4Warning[] = [];
    if (size != null) warnings.push({ type: 'unsupported', feature: 'size' });
    if (seed != null) warnings.push({ type: 'unsupported', feature: 'seed' });

    const url = `${this.config.baseURL}/requests`;
    const requestHeaders = combineHeaders(
      await resolve(this.config.headers),
      headers,
    );
    const timestamp = new Date();
    const timeoutSignal = AbortSignal.timeout(timeoutMillis);
    const signal =
      abortSignal == null
        ? timeoutSignal
        : AbortSignal.any([abortSignal, timeoutSignal]);
    let submissionAccepted = false;
    try {
      const { value: submission, responseHeaders } = await postJsonToApi({
        url,
        headers: requestHeaders,
        body: {
          model: this.modelId,
          payload: { prompt, aspect_ratio: aspectRatio },
        },
        successfulResponseHandler: responseOptions => {
          // The job may already be billable when reading the body fails.
          submissionAccepted = true;
          return imageRequestResponseHandler(responseOptions);
        },
        failedResponseHandler,
        abortSignal: signal,
        fetch: this.config.fetch,
      });
      const requestId = submission.request_id;
      const statusURL = `${url}/${requestId}`;
      let current = submission;
      while (current.status !== 'success' || current.outcome == null) {
        if (current.status === 'failed' || current.status === 'cancelled') {
          throw new APICallError({
            message: `GMI Cloud image generation ${current.status}.`,
            url: statusURL,
            requestBodyValues: {},
            data: { requestId },
            isRetryable: false,
          });
        }
        await delay(pollIntervalMillis, { abortSignal: signal });
        ({ value: current } = await getFromApi({
          url: statusURL,
          validateUrl: false,
          headers: requestHeaders,
          successfulResponseHandler: imageRequestResponseHandler,
          failedResponseHandler,
          abortSignal: signal,
          fetch: this.config.fetch,
        }));
      }

      const imageURL = current.outcome.media_urls?.[0]?.url;
      if (!imageURL) {
        throw new InvalidResponseDataError({
          data: { requestId },
          message:
            'GMI Cloud completed the request without returning an image URL.',
        });
      }
      const { value: image } = await getFromApi({
        url: imageURL,
        validateUrl: true,
        trustedOrigin: this.config.baseURL,
        successfulResponseHandler: createBinaryResponseHandler(),
        failedResponseHandler,
        abortSignal: signal,
        fetch: this.config.fetch,
      });
      return {
        images: [image],
        warnings,
        response: {
          timestamp,
          modelId: this.modelId,
          headers: responseHeaders,
        },
        providerMetadata: { gmicloud: { images: [{ requestId }] } },
      };
    } catch (error) {
      if (
        submissionAccepted &&
        APICallError.isInstance(error) &&
        error.isRetryable
      ) {
        throw new APICallError({
          ...error,
          message: error.message,
          cause: error,
          isRetryable: false,
        });
      }
      throw error;
    }
  }
}
