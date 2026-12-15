import { OpenAIResponsesLanguageModel } from '@ai-sdk/openai/internal';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import {
  deserializeModelOptions,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import type { MetaResponsesModelId } from './meta-responses-language-model-options';
import { prepareMetaResponsesCallOptions } from './prepare-meta-responses-call-options';

export type MetaResponsesConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  generateId?: () => string;
};

/**
 * Meta's Responses API follows the OpenAI Responses API. This model adapts
 * the call options to where Meta differs and leaves the request and response
 * handling to the OpenAI Responses model, which reads and writes the `meta`
 * provider options and metadata.
 */
export class MetaResponsesLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: MetaResponsesModelId;

  private readonly config: MetaResponsesConfig;
  private readonly model: OpenAIResponsesLanguageModel;

  static [WORKFLOW_SERIALIZE](model: MetaResponsesLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
      referenceEnvironmentVariables: true,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: MetaResponsesModelId;
    config: MetaResponsesConfig;
  }) {
    return new MetaResponsesLanguageModel(
      options.modelId,
      deserializeModelOptions(options.config),
    );
  }

  constructor(modelId: MetaResponsesModelId, config: MetaResponsesConfig) {
    this.modelId = modelId;
    this.config = config;
    this.model = new OpenAIResponsesLanguageModel(modelId, {
      provider: config.provider,
      providerOptionsName: 'meta',
      // Meta rejects requests that ask for encrypted reasoning and continue
      // from a previous response.
      supportsEncryptedReasoningWithPreviousResponseId: false,
      url: ({ path }) => `${config.baseURL}${path}`,
      headers: config.headers,
      fetch: config.fetch,
      generateId: config.generateId,
    });
  }

  get provider(): string {
    return this.config.provider;
  }

  get supportedUrls() {
    return this.model.supportedUrls;
  }

  async doGenerate(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4GenerateResult> {
    const prepared = prepareMetaResponsesCallOptions({
      modelId: this.modelId,
      options,
    });

    const result = await this.model.doGenerate(prepared.options);

    return {
      ...result,
      warnings: [...prepared.warnings, ...result.warnings],
    };
  }

  async doStream(
    options: LanguageModelV4CallOptions,
  ): Promise<LanguageModelV4StreamResult> {
    const prepared = prepareMetaResponsesCallOptions({
      modelId: this.modelId,
      options,
    });

    const result = await this.model.doStream(prepared.options);

    if (prepared.warnings.length === 0) {
      return result;
    }

    return {
      ...result,
      stream: result.stream.pipeThrough(
        new TransformStream<
          LanguageModelV4StreamPart,
          LanguageModelV4StreamPart
        >({
          transform(part, controller) {
            controller.enqueue(
              part.type === 'stream-start'
                ? {
                    ...part,
                    warnings: [...prepared.warnings, ...part.warnings],
                  }
                : part,
            );
          },
        }),
      ),
    };
  }
}
