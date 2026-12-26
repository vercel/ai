import { createOpenResponses } from '@ai-sdk/open-responses';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import {
  isRecord,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { metaFailedResponseHandler } from './meta-error';
import type { MetaResponsesModelId } from './meta-responses-language-model-options';
import { metaWebSearchExtension } from './meta-web-search-extension';
import { prepareMetaResponsesCallOptions } from './prepare-meta-responses-call-options';
import { VERSION } from './version';

export type MetaResponsesConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  generateId?: () => string;
};

const META_SUPPORTED_URLS: Record<string, RegExp[]> = {
  'image/*': [/^https?:\/\/.*$/],
  'application/pdf': [/^https?:\/\/.*$/],
};

/**
 * Meta's Responses API follows the Open Responses / OpenAI Responses protocol.
 * This model adapts call options where Meta differs and delegates request and
 * response handling to `@ai-sdk/open-responses`.
 */
export class MetaResponsesLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  readonly modelId: MetaResponsesModelId;

  private readonly config: MetaResponsesConfig;
  private readonly model: LanguageModelV4;

  static [WORKFLOW_SERIALIZE](model: MetaResponsesLanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: MetaResponsesModelId;
    config: MetaResponsesConfig;
  }) {
    return new MetaResponsesLanguageModel(options.modelId, options.config);
  }

  constructor(modelId: MetaResponsesModelId, config: MetaResponsesConfig) {
    this.modelId = modelId;
    this.config = config;
    this.model = createOpenResponses({
      name: 'meta',
      url: `${config.baseURL}/responses`,
      headers: config.headers,
      fetch: config.fetch,
      generateId: config.generateId,
      failedResponseHandler: metaFailedResponseHandler,
      strictResponseInput: true,
      supportedUrls: META_SUPPORTED_URLS,
      userAgentSuffix: `ai-sdk-meta/${VERSION}`,
      experimental_extensions: [metaWebSearchExtension],
      transformRequestBody: (body, { providerOptions }) => {
        const metaOptions = providerOptions?.meta;
        const promptCacheRetention = metaOptions?.promptCacheRetention;
        const instructions =
          typeof metaOptions?.instructions === 'string'
            ? metaOptions.instructions
            : undefined;
        const hasWebSearchTool =
          Array.isArray(body.tools) &&
          body.tools.some(tool => isRecord(tool) && tool.type === 'web_search');

        let nextInclude = Array.isArray(body.include)
          ? [...body.include]
          : undefined;
        if (
          hasWebSearchTool &&
          !(nextInclude ?? []).includes('web_search_call.action.sources')
        ) {
          nextInclude = [
            'web_search_call.action.sources',
            ...(nextInclude ?? []),
          ];
        }

        if (
          promptCacheRetention == null &&
          instructions == null &&
          nextInclude === undefined
        ) {
          return body;
        }

        return {
          ...body,
          ...(instructions != null && { instructions }),
          ...(promptCacheRetention != null && {
            prompt_cache_retention: promptCacheRetention,
          }),
          ...(nextInclude != null && { include: nextInclude }),
        };
      },
    }).languageModel(modelId);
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
