import type {
  ImageModelV4,
  ImageModelV4File,
  ImageModelV4ProviderMetadata,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  convertUint8ArrayToBase64,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  getErrorMessage,
  postJsonToApi,
  resolve,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { z } from './zod';
import type { GatewayConfig } from './gateway-config';
import { asGatewayError } from './errors';
import { parseAuthMethod } from './errors/parse-auth-method';
import { withGatewayRequestTelemetryRedaction } from './redact-gateway-request-credentials';

type GatewayImageConfig = GatewayConfig & {
  provider: string;
  o11yHeaders: Resolvable<Record<string, string>>;
};

export class GatewayImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4' as const;
  // Set a very large number to prevent client-side splitting of requests
  readonly maxImagesPerCall = Number.MAX_SAFE_INTEGER;

  static [WORKFLOW_SERIALIZE](model: GatewayImageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: GatewayImageConfig;
  }) {
    return new GatewayImageModel(options.modelId, options.config);
  }

  constructor(
    readonly modelId: string,
    private readonly config: GatewayImageConfig,
  ) {}

  get provider(): string {
    return this.config.provider;
  }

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
  }: Parameters<ImageModelV4['doGenerate']>[0]): Promise<
    Awaited<ReturnType<ImageModelV4['doGenerate']>>
  > {
    const gatewayOptions = providerOptions?.gateway;
    const streamingImageDecoding =
      gatewayOptions?.experimental_streamingImageDecoding === true;
    let requestProviderOptions: typeof providerOptions | undefined =
      providerOptions;
    if (
      gatewayOptions &&
      'experimental_streamingImageDecoding' in gatewayOptions
    ) {
      const { experimental_streamingImageDecoding: _, ...serviceOptions } =
        gatewayOptions;
      requestProviderOptions = { ...providerOptions };
      if (Object.keys(serviceOptions).length > 0) {
        requestProviderOptions.gateway = serviceOptions;
      } else {
        delete requestProviderOptions.gateway;
      }
      if (Object.keys(requestProviderOptions).length === 0) {
        requestProviderOptions = undefined;
      }
    }
    const resolvedHeaders = this.config.headers
      ? await resolve(this.config.headers)
      : undefined;
    try {
      const { responseHeaders, value: responseBody } = await postJsonToApi({
        url: this.getUrl(),
        headers: combineHeaders(
          resolvedHeaders,
          headers ?? {},
          this.getModelConfigHeaders(),
          await resolve(this.config.o11yHeaders),
        ),
        body: withGatewayRequestTelemetryRedaction({
          prompt,
          n,
          ...(size && { size }),
          ...(aspectRatio && { aspectRatio }),
          ...(seed != null && { seed }),
          ...(requestProviderOptions && {
            providerOptions: requestProviderOptions,
          }),
          ...(files && {
            files: files.map(file => maybeEncodeImageFile(file)),
          }),
          ...(mask && { mask: maybeEncodeImageFile(mask) }),
        }),
        successfulResponseHandler: createJsonResponseHandler(
          gatewayImageResponseSchema,
          streamingImageDecoding
            ? { experimental_binaryFields: ['images[*]'] }
            : undefined,
        ),
        failedResponseHandler: createJsonErrorResponseHandler({
          errorSchema: z.any(),
          errorToMessage: data => getErrorMessage(data) ?? 'unknown error',
        }),
        ...(abortSignal && { abortSignal }),
        fetch: this.config.fetch,
      });

      return {
        images: toImageModelImages(responseBody.images),
        ...(responseBody.mediaTypes != null && {
          mediaTypes: responseBody.mediaTypes.map(
            mediaType => mediaType ?? undefined,
          ),
        }),
        ...(responseBody.isRetryable != null && {
          isRetryable: responseBody.isRetryable,
        }),
        warnings: responseBody.warnings ?? [],
        providerMetadata:
          responseBody.providerMetadata as ImageModelV4ProviderMetadata,
        response: {
          timestamp: new Date(),
          modelId: this.modelId,
          headers: responseHeaders,
        },
        ...(responseBody.usage != null && {
          usage: {
            inputTokens: responseBody.usage.inputTokens ?? undefined,
            outputTokens: responseBody.usage.outputTokens ?? undefined,
            totalTokens: responseBody.usage.totalTokens ?? undefined,
          },
        }),
      };
    } catch (error) {
      throw await asGatewayError(
        error,
        await parseAuthMethod(resolvedHeaders ?? {}),
        abortSignal,
      );
    }
  }

  private getUrl() {
    return `${this.config.baseURL}/image-model`;
  }

  private getModelConfigHeaders() {
    return {
      'ai-image-model-specification-version': '4',
      'ai-model-id': this.modelId,
    };
  }
}

function maybeEncodeImageFile(file: ImageModelV4File) {
  if (file.type === 'file' && file.data instanceof Uint8Array) {
    return {
      ...file,
      data: convertUint8ArrayToBase64(file.data),
    };
  }
  return file;
}

// A result holds either strings or bytes. Images that the response handler
// decoded while reading arrive as `Uint8Array`, smaller ones stay base64
// strings, so a mix is decoded to bytes.
function toImageModelImages(
  images: Array<string | Uint8Array>,
): Array<string> | Array<Uint8Array> {
  if (images.every((image): image is string => typeof image === 'string')) {
    return images;
  }

  return images.map(image =>
    typeof image === 'string' ? convertBase64ToUint8Array(image) : image,
  );
}

const providerMetadataEntrySchema = () =>
  z.catchall(
    z.object({
      images: z.optional(z.array(z.unknown())),
    }),
    z.unknown(),
  );

const gatewayImageWarningSchema = () =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('unsupported'),
      feature: z.string(),
      details: z.optional(z.string()),
    }),
    z.object({
      type: z.literal('compatibility'),
      feature: z.string(),
      details: z.optional(z.string()),
    }),
    z.object({
      type: z.literal('deprecated'),
      setting: z.string(),
      message: z.string(),
    }),
    z.object({
      type: z.literal('other'),
      message: z.string(),
    }),
  ]);

const gatewayImageUsageSchema = () =>
  z.object({
    inputTokens: z.nullish(z.number()),
    outputTokens: z.nullish(z.number()),
    totalTokens: z.nullish(z.number()),
  });

const gatewayImageResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      // Base64 strings over the wire. Large ones are decoded to bytes while the
      // response is read (`experimental_binaryFields`), see
      // `toImageModelImages`.
      images: z.array(z.union([z.string(), z.instanceof(Uint8Array)])),
      mediaTypes: z.optional(z.array(z.nullish(z.string()))),
      isRetryable: z.optional(z.boolean()),
      warnings: z.optional(z.array(gatewayImageWarningSchema())),
      providerMetadata: z.optional(
        z.record(z.string(), providerMetadataEntrySchema()),
      ),
      usage: z.optional(gatewayImageUsageSchema()),
    }),
  ),
);
