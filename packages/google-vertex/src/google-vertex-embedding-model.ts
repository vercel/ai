import { getGoogleVertexRequestConfig } from './google-vertex-model-matrix';
import {
  TooManyEmbeddingValuesForCallError,
  type EmbeddingModelV4,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  createJsonResponseHandler,
  type EmbeddingModelProviderOptionsTransformer,
  EXPERIMENTAL_EMBEDDING_MODEL_PROVIDER_OPTIONS_TRANSFORMER,
  postJsonToApi,
  resolve,
  parseProviderOptions,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { googleVertexFailedResponseHandler } from './google-vertex-error';
import {
  googleVertexEmbeddingModelOptions,
  type GoogleVertexEmbeddingModelId,
} from './google-vertex-embedding-model-options';
import type { GoogleVertexConfig } from './google-vertex-config';

export class GoogleVertexEmbeddingModel implements EmbeddingModelV4 {
  readonly specificationVersion = 'v4';
  readonly modelId: GoogleVertexEmbeddingModelId;
  readonly supportsParallelCalls = true;
  readonly [EXPERIMENTAL_EMBEDDING_MODEL_PROVIDER_OPTIONS_TRANSFORMER]: EmbeddingModelProviderOptionsTransformer =
    ({ providerOptions, values, startIndex, endIndex }) => {
      if (providerOptions == null) {
        return providerOptions;
      }

      let transformedOptions: typeof providerOptions | undefined;
      for (const namespace of PROVIDER_OPTIONS_NAMESPACES) {
        const namespaceOptions = providerOptions[namespace];
        const multimodalContent = namespaceOptions?.content;

        // Leave schema validation to doEmbed, after middleware transforms options.
        if (!Array.isArray(multimodalContent)) {
          continue;
        }

        validateMultimodalContentLength({ multimodalContent, values });

        transformedOptions ??= { ...providerOptions };
        transformedOptions[namespace] = {
          ...namespaceOptions,
          content: multimodalContent.slice(startIndex, endIndex),
        };
      }

      return transformedOptions ?? providerOptions;
    };

  private readonly config: GoogleVertexConfig;

  static [WORKFLOW_SERIALIZE](model: GoogleVertexEmbeddingModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: GoogleVertexConfig;
  }) {
    return new GoogleVertexEmbeddingModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  get provider(): string {
    return this.config.provider;
  }

  // gemini-embedding-2 models only support :embedContent (one value per call),
  // not the :predict batch endpoint. https://github.com/vercel/ai/issues/15853
  get maxEmbeddingsPerCall(): number {
    return usesEmbedContentEndpoint(this.modelId) ? 1 : 250;
  }

  constructor(
    modelId: GoogleVertexEmbeddingModelId,
    config: GoogleVertexConfig,
  ) {
    this.modelId = modelId;
    this.config = config;
  }

  async doEmbed({
    values,
    dimensions,
    headers,
    abortSignal,
    providerOptions,
  }: Parameters<EmbeddingModelV4['doEmbed']>[0]): Promise<
    Awaited<ReturnType<EmbeddingModelV4['doEmbed']>>
  > {
    let googleOptions = await parseProviderOptions({
      provider: 'googleVertex',
      providerOptions,
      schema: googleVertexEmbeddingModelOptions,
    });

    if (googleOptions == null) {
      googleOptions = await parseProviderOptions({
        provider: 'vertex',
        providerOptions,
        schema: googleVertexEmbeddingModelOptions,
      });
    }

    if (googleOptions == null) {
      googleOptions = await parseProviderOptions({
        provider: 'google',
        providerOptions,
        schema: googleVertexEmbeddingModelOptions,
      });
    }

    googleOptions = googleOptions ?? {};

    if (values.length > this.maxEmbeddingsPerCall) {
      throw new TooManyEmbeddingValuesForCallError({
        provider: this.provider,
        modelId: this.modelId,
        maxEmbeddingsPerCall: this.maxEmbeddingsPerCall,
        values,
      });
    }

    const mergedHeaders = combineHeaders(
      this.config.headers ? await resolve(this.config.headers) : undefined,
      headers,
    );

    const multimodalContent = googleOptions.content;

    validateMultimodalContentLength({ multimodalContent, values });

    if (usesEmbedContentEndpoint(this.modelId)) {
      const valueParts = multimodalContent?.[0];
      const textPart = values[0] ? [{ text: values[0] }] : [];
      const parts =
        valueParts != null
          ? [...textPart, ...valueParts]
          : [{ text: values[0] }];

      const {
        responseHeaders,
        value: response,
        rawValue,
      } = await postJsonToApi({
        url: `${this.config.baseURL}/models/${this.modelId}:embedContent`,
        headers: mergedHeaders,
        body: {
          content: { parts },
          embedContentConfig: {
            outputDimensionality:
              googleOptions.outputDimensionality ?? dimensions,
            taskType: googleOptions.taskType,
            title: googleOptions.title,
            autoTruncate: googleOptions.autoTruncate,
          },
        },
        failedResponseHandler: googleVertexFailedResponseHandler,
        successfulResponseHandler: createJsonResponseHandler(
          googleVertexEmbedContentResponseSchema,
        ),
        abortSignal,
        fetch: this.config.fetch,
      });

      const usageMetadata = response.usageMetadata;

      return {
        warnings: [],
        embeddings: [response.embedding.values],
        usage:
          usageMetadata?.promptTokenCount == null
            ? undefined
            : { tokens: usageMetadata.promptTokenCount },
        // Per-modality token counts (promptTokensDetails) are not part of the
        // usage spec, so they are exposed as provider metadata.
        providerMetadata:
          usageMetadata == null
            ? undefined
            : Object.fromEntries(
                PROVIDER_METADATA_NAMESPACES.map(name => [
                  name,
                  { usageMetadata },
                ]),
              ),
        response: { headers: responseHeaders, body: rawValue },
      };
    }

    const warnings: SharedV4Warning[] = [];
    if (multimodalContent != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'content',
        details:
          'Multimodal content is only supported by embedding models that use the embedContent endpoint, such as gemini-embedding-2.',
      });
    }

    const url = `${this.config.baseURL}/models/${this.modelId}:predict`;
    const {
      responseHeaders,
      value: response,
      rawValue,
    } = await postJsonToApi({
      url,
      headers: mergedHeaders,
      body: {
        instances: values.map(value => ({
          content: value,
          task_type: googleOptions.taskType,
          title: googleOptions.title,
        })),
        parameters: {
          outputDimensionality:
            googleOptions.outputDimensionality ?? dimensions,
          autoTruncate: googleOptions.autoTruncate,
        },
      },
      failedResponseHandler: googleVertexFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        googleVertexTextEmbeddingResponseSchema,
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    return {
      warnings,
      embeddings: response.predictions.map(
        prediction => prediction.embeddings.values,
      ),
      usage: {
        tokens: response.predictions.reduce(
          (tokenCount, prediction) =>
            tokenCount + prediction.embeddings.statistics.token_count,
          0,
        ),
      },
      response: { headers: responseHeaders, body: rawValue },
    };
  }
}

// minimal version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const googleVertexTextEmbeddingResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      predictions: z.array(
        z.object({
          embeddings: z.object({
            values: z.array(z.number()),
            statistics: z.object({
              token_count: z.number(),
            }),
          }),
        }),
      ),
    }),
  ),
);

const googleVertexEmbedContentResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      embedding: z.object({
        values: z.array(z.number()),
      }),
      usageMetadata: z
        .object({
          promptTokenCount: z.number().nullish(),
          promptTokensDetails: z
            .array(
              z.object({
                modality: z.string(),
                tokenCount: z.number(),
              }),
            )
            .nullish(),
        })
        .nullish(),
    }),
  ),
);

// Options are read from the first present of these keys; metadata is written
// under the Vertex keys, matching the Vertex language and image models.
const PROVIDER_OPTIONS_NAMESPACES = ['googleVertex', 'vertex', 'google'];
const PROVIDER_METADATA_NAMESPACES = ['googleVertex', 'vertex'];

function validateMultimodalContentLength({
  multimodalContent,
  values,
}: {
  multimodalContent: Array<unknown> | undefined;
  values: Array<string>;
}) {
  if (multimodalContent != null && multimodalContent.length !== values.length) {
    throw new Error(
      `The number of multimodal content entries (${multimodalContent.length}) must match the number of values (${values.length}).`,
    );
  }
}

function usesEmbedContentEndpoint(modelId: GoogleVertexEmbeddingModelId) {
  return (
    getGoogleVertexRequestConfig(modelId).embedding?.endpoint === 'embedContent'
  );
}
