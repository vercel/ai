import {
  InvalidArgumentError,
  TooManyEmbeddingValuesForCallError,
  type EmbeddingModelV4,
} from '@ai-sdk/provider';
import {
  resolve,
  type Resolvable,
  combineHeaders,
  createJsonResponseHandler,
  parseProviderOptions,
  postJsonToApi,
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_SERIALIZE,
  WORKFLOW_DESERIALIZE,
  EXPERIMENTAL_EMBEDDING_MODEL_PROVIDER_OPTIONS_TRANSFORMER,
  type EmbeddingModelProviderOptionsTransformer,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  cohereEmbeddingModelOptions,
  type CohereEmbeddingModelId,
  type CohereEmbeddingModelOptions,
} from './cohere-embedding-model-options';
import { cohereFailedResponseHandler } from './cohere-error';
import {
  cohereEmbeddingModelLimits,
  getCohereEmbeddingModelEntry,
} from './cohere-model-catalog';

type CohereEmbeddingConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
};

export class CohereEmbeddingModel implements EmbeddingModelV4 {
  readonly specificationVersion = 'v4';
  readonly modelId: CohereEmbeddingModelId;

  readonly maxEmbeddingsPerCall: number;
  readonly supportsParallelCalls: boolean;

  // `content` has one entry per value, so it is sliced together with the
  // values when a call is split into batches.
  readonly [EXPERIMENTAL_EMBEDDING_MODEL_PROVIDER_OPTIONS_TRANSFORMER]: EmbeddingModelProviderOptionsTransformer =
    ({ providerOptions, values, startIndex, endIndex }) => {
      const content = providerOptions?.cohere?.content;

      // Leave schema validation to doEmbed, after middleware transforms options.
      if (!Array.isArray(content)) {
        return providerOptions;
      }

      validateContentLength({ content, values });

      return {
        ...providerOptions,
        cohere: {
          ...providerOptions?.cohere,
          content: content.slice(startIndex, endIndex),
        },
      };
    };

  private readonly config: CohereEmbeddingConfig;

  static [WORKFLOW_SERIALIZE](model: CohereEmbeddingModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: CohereEmbeddingModelId;
    config: CohereEmbeddingConfig;
  }) {
    return new CohereEmbeddingModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(modelId: CohereEmbeddingModelId, config: CohereEmbeddingConfig) {
    this.modelId = modelId;
    const limits =
      getCohereEmbeddingModelEntry(modelId).capabilities.embedding ??
      cohereEmbeddingModelLimits;
    this.maxEmbeddingsPerCall = limits.maxEmbeddingsPerCall;
    this.supportsParallelCalls = limits.supportsParallelCalls;
    this.config = config;
  }

  get provider(): string {
    return this.config.provider;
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
    const embeddingOptions = await parseProviderOptions({
      provider: 'cohere',
      providerOptions,
      schema: cohereEmbeddingModelOptions,
    });
    const defaults = getCohereEmbeddingModelEntry(this.modelId).requestConfig
      .embedding;
    const embeddingType =
      embeddingOptions?.embeddingType ?? defaults.embeddingType;
    const content = embeddingOptions?.content;

    validateContentLength({ content, values });

    if (values.length > this.maxEmbeddingsPerCall) {
      throw new TooManyEmbeddingValuesForCallError({
        provider: this.provider,
        modelId: this.modelId,
        maxEmbeddingsPerCall: this.maxEmbeddingsPerCall,
        values,
      });
    }

    const {
      responseHeaders,
      value: response,
      rawValue,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/embed`,
      headers: combineHeaders(await resolve(this.config.headers), headers),
      body: {
        model: this.modelId,
        embedding_types: [embeddingType],
        // only one of `texts` and `inputs` can be sent:
        ...(content == null
          ? { texts: values }
          : {
              inputs: values.map((value, index) => {
                const parts = content[index];
                const textPart = { type: 'text' as const, text: value };

                return {
                  content:
                    parts == null
                      ? [textPart]
                      : [...(value !== '' ? [textPart] : []), ...parts],
                };
              }),
            }),
        input_type: embeddingOptions?.inputType ?? defaults.inputType,
        truncate: embeddingOptions?.truncate,
        output_dimension: embeddingOptions?.outputDimension ?? dimensions,
      },
      failedResponseHandler: cohereFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        cohereTextEmbeddingResponseSchema(embeddingType),
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    return {
      warnings: [],
      embeddings: response.embeddings[embeddingType],
      usage: {
        // Image inputs are billed in image tokens. Embed v3.0 models bill
        // images per image and report no tokens for them.
        tokens:
          (response.meta.billed_units.input_tokens ?? 0) +
          (response.meta.billed_units.image_tokens ?? 0),
      },
      response: { headers: responseHeaders, body: rawValue },
    };
  }
}

// minimal version of the schema, focussed on what is needed for the implementation
// this approach limits breakages when the API changes and increases efficiency
const cohereTextEmbeddingResponseSchema = (
  embeddingType: NonNullable<CohereEmbeddingModelOptions['embeddingType']>,
) =>
  z.object({
    embeddings: z.object({
      [embeddingType]: z.array(z.array(z.number())),
    }),
    meta: z.object({
      billed_units: z.object({
        input_tokens: z.number().nullish(),
        image_tokens: z.number().nullish(),
      }),
    }),
  });

function validateContentLength({
  content,
  values,
}: {
  content: Array<unknown> | undefined;
  values: Array<string>;
}) {
  if (content != null && content.length !== values.length) {
    throw new InvalidArgumentError({
      argument: 'providerOptions',
      message: `The number of providerOptions.cohere.content entries (${content.length}) must match the number of values (${values.length}).`,
    });
  }
}
