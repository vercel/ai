import {
  TooManyEmbeddingValuesForCallError,
  type EmbeddingModelV4,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolve,
  lazySchema,
  zodSchema,
  combineHeaders,
  convertBase64ToUint8Array,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  parseProviderOptions,
  postJsonToApi,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { z } from './zod';
import {
  perplexityEmbeddingModelOptions,
  type PerplexityEmbeddingModelId,
} from './perplexity-embedding-model-options';
import {
  perplexityErrorSchema,
  perplexityErrorToMessage,
} from './perplexity-language-model';
import {
  getPerplexityEmbeddingModelEntry,
  perplexityEmbeddingModelLimits,
} from './perplexity-model-catalog';

type PerplexityEmbeddingConfig = {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
};

export class PerplexityEmbeddingModel implements EmbeddingModelV4 {
  readonly specificationVersion = 'v4';
  readonly modelId: PerplexityEmbeddingModelId;
  readonly maxEmbeddingsPerCall: typeof perplexityEmbeddingModelLimits.maxEmbeddingsPerCall;
  readonly supportsParallelCalls: typeof perplexityEmbeddingModelLimits.supportsParallelCalls;

  private readonly config: PerplexityEmbeddingConfig;

  get provider(): string {
    return this.config.provider;
  }

  static [WORKFLOW_SERIALIZE](model: PerplexityEmbeddingModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: PerplexityEmbeddingModelId;
    config: PerplexityEmbeddingConfig;
  }) {
    return new PerplexityEmbeddingModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(
    modelId: PerplexityEmbeddingModelId,
    config: PerplexityEmbeddingConfig,
  ) {
    this.modelId = modelId;
    this.config = config;
    const limits =
      getPerplexityEmbeddingModelEntry(modelId).capabilities.embedding ??
      perplexityEmbeddingModelLimits;
    this.maxEmbeddingsPerCall = limits.maxEmbeddingsPerCall;
    this.supportsParallelCalls = limits.supportsParallelCalls;
  }

  async doEmbed({
    values,
    dimensions,
    abortSignal,
    headers,
    providerOptions,
  }: Parameters<EmbeddingModelV4['doEmbed']>[0]): Promise<
    Awaited<ReturnType<EmbeddingModelV4['doEmbed']>>
  > {
    if (values.length > this.maxEmbeddingsPerCall) {
      throw new TooManyEmbeddingValuesForCallError({
        provider: this.provider,
        modelId: this.modelId,
        maxEmbeddingsPerCall: this.maxEmbeddingsPerCall,
        values,
      });
    }

    const perplexityOptions =
      (await parseProviderOptions({
        provider: 'perplexity',
        providerOptions,
        schema: perplexityEmbeddingModelOptions,
      })) ?? {};

    // Perplexity only returns quantized (base64-encoded) embeddings.
    const encodingFormat =
      perplexityOptions.encodingFormat ??
      getPerplexityEmbeddingModelEntry(this.modelId).requestConfig.embedding
        .encodingFormat;

    const {
      responseHeaders,
      value: response,
      rawValue,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/v1/embeddings`,
      headers: combineHeaders(await resolve(this.config.headers), headers),
      body: {
        model: this.modelId,
        input: values,
        dimensions: perplexityOptions.dimensions ?? dimensions,
        encoding_format: encodingFormat,
      },
      failedResponseHandler: createJsonErrorResponseHandler({
        errorSchema: perplexityErrorSchema,
        errorToMessage: perplexityErrorToMessage,
      }),
      successfulResponseHandler: createJsonResponseHandler(
        perplexityEmbeddingResponseSchema,
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    const cost = response.usage?.cost;

    return {
      embeddings: response.data.map(item =>
        decodeEmbedding(item.embedding, encodingFormat),
      ),
      usage: response.usage
        ? { tokens: response.usage.prompt_tokens }
        : undefined,
      providerMetadata: cost
        ? {
            perplexity: {
              cost: {
                inputCost: cost.input_cost ?? null,
                totalCost: cost.total_cost ?? null,
                currency: cost.currency ?? null,
              },
            },
          }
        : undefined,
      response: { headers: responseHeaders, body: rawValue },
      warnings: [],
    };
  }
}

/**
 * Decodes a base64-encoded Perplexity embedding into a numeric vector.
 * For `base64_int8` the bytes are reinterpreted as signed int8 values;
 * for `base64_binary` the raw unsigned bytes (packed bits) are returned.
 */
function decodeEmbedding(
  base64: string,
  encodingFormat: 'base64_int8' | 'base64_binary',
): number[] {
  const bytes = convertBase64ToUint8Array(base64);

  if (encodingFormat === 'base64_int8') {
    const int8 = new Int8Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
    return Array.from(int8);
  }

  return Array.from(bytes);
}

// minimal version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const perplexityEmbeddingResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      data: z.array(z.object({ embedding: z.string() })),
      usage: z
        .object({
          prompt_tokens: z.number(),
          cost: z
            .object({
              input_cost: z.number().nullish(),
              total_cost: z.number().nullish(),
              currency: z.string().nullish(),
            })
            .nullish(),
        })
        .nullish(),
    }),
  ),
);
