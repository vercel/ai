import {
  InvalidArgumentError,
  TooManyEmbeddingValuesForCallError,
  type EmbeddingModelV3,
} from '@ai-sdk/provider';
import {
  lazySchema,
  zodSchema,
  combineHeaders,
  createJsonResponseHandler,
  parseProviderOptions,
  postJsonToApi,
  EXPERIMENTAL_EMBEDDING_MODEL_PROVIDER_OPTIONS_TRANSFORMER,
  type EmbeddingModelProviderOptionsTransformer,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import {
  cohereEmbeddingModelOptions,
  type CohereEmbeddingModelId,
} from './cohere-embedding-options';
import { cohereFailedResponseHandler } from './cohere-error';

type CohereEmbeddingConfig = {
  provider: string;
  baseURL: string;
  headers: () => Record<string, string | undefined>;
  fetch?: FetchFunction;
};

export class CohereEmbeddingModel implements EmbeddingModelV3 {
  readonly specificationVersion = 'v3';
  readonly modelId: CohereEmbeddingModelId;

  readonly maxEmbeddingsPerCall = 96;
  readonly supportsParallelCalls = true;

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

  constructor(modelId: CohereEmbeddingModelId, config: CohereEmbeddingConfig) {
    this.modelId = modelId;
    this.config = config;
  }

  get provider(): string {
    return this.config.provider;
  }

  async doEmbed({
    values,
    headers,
    abortSignal,
    providerOptions,
  }: Parameters<EmbeddingModelV3['doEmbed']>[0]): Promise<
    Awaited<ReturnType<EmbeddingModelV3['doEmbed']>>
  > {
    const embeddingOptions = await parseProviderOptions({
      provider: 'cohere',
      providerOptions,
      schema: cohereEmbeddingModelOptions,
    });

    if (values.length > this.maxEmbeddingsPerCall) {
      throw new TooManyEmbeddingValuesForCallError({
        provider: this.provider,
        modelId: this.modelId,
        maxEmbeddingsPerCall: this.maxEmbeddingsPerCall,
        values,
      });
    }

    const content = embeddingOptions?.content;

    validateContentLength({ content, values });

    const {
      responseHeaders,
      value: response,
      rawValue,
    } = await postJsonToApi({
      url: `${this.config.baseURL}/embed`,
      headers: combineHeaders(this.config.headers(), headers),
      body: {
        model: this.modelId,
        // The AI SDK only supports 'float' embeddings. Note that the Cohere API
        // supports other embedding types, but they are not currently supported by the AI SDK.
        // https://docs.cohere.com/v2/reference/embed#request.body.embedding_types
        embedding_types: ['float'],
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
        input_type: embeddingOptions?.inputType ?? 'search_query',
        truncate: embeddingOptions?.truncate,
        output_dimension: embeddingOptions?.outputDimension,
      },
      failedResponseHandler: cohereFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        cohereTextEmbeddingResponseSchema,
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    return {
      warnings: [],
      embeddings: response.embeddings.float,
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
const cohereTextEmbeddingResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      embeddings: z.object({
        float: z.array(z.array(z.number())),
      }),
      meta: z.object({
        billed_units: z.object({
          input_tokens: z.number().nullish(),
          image_tokens: z.number().nullish(),
        }),
      }),
    }),
  ),
);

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
