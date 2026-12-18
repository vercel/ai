import { getQuiverAILanguageModelEntry } from './quiverai-model-catalog';
import {
  InvalidArgumentError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
  type LanguageModelV4StreamPart,
  type SharedV4ProviderMetadata,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  createOpenResponses,
  type OpenResponsesProviderSettings,
} from '@ai-sdk/open-responses';
import {
  isCustomReasoning,
  mapReasoningToProviderEffort,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import {
  getQuiverAIResponseErrorMetadata,
  quiveraiFailedResponseHandler,
} from './quiverai-error';

/** Applies QuiverAI's request policy while reusing the Open Responses transport. */
export class QuiverAILanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';

  static [WORKFLOW_SERIALIZE](model: QuiverAILanguageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: OpenResponsesProviderSettings;
  }) {
    // Restore QuiverAI's handlers, which cannot cross workflow boundaries.
    const config: OpenResponsesProviderSettings = {
      ...options.config,
      failedResponseHandler: quiveraiFailedResponseHandler,
      getResponseErrorMetadata: getQuiverAIResponseErrorMetadata,
    };

    return new QuiverAILanguageModel(
      createOpenResponses(config).languageModel(options.modelId),
      config,
    );
  }

  constructor(
    private readonly model: LanguageModelV4,
    private readonly config: OpenResponsesProviderSettings,
  ) {}

  get modelId() {
    return this.model.modelId;
  }

  get provider() {
    return this.model.provider;
  }

  get supportedUrls() {
    return this.model.supportedUrls;
  }

  async doGenerate(options: LanguageModelV4CallOptions) {
    const prepared = prepareQuiverAICall(this.modelId, options);
    const result = await this.model.doGenerate(prepared.options);
    return { ...result, warnings: [...prepared.warnings, ...result.warnings] };
  }

  async doStream(options: LanguageModelV4CallOptions) {
    const prepared = prepareQuiverAICall(this.modelId, options);
    const result = await this.model.doStream(prepared.options);
    if (prepared.warnings.length === 0) return result;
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

function prepareQuiverAICall(
  modelId: string,
  options: LanguageModelV4CallOptions,
): {
  options: LanguageModelV4CallOptions;
  warnings: SharedV4Warning[];
} {
  const { capabilities, requestConfig } =
    getQuiverAILanguageModelEntry(modelId);
  const { reasoningEffort, reasoningSummary } =
    options.providerOptions?.quiverai ?? {};
  if (
    reasoningEffort != null &&
    (typeof reasoningEffort !== 'string' ||
      !capabilities.language.reasoning.efforts.some(
        effort => effort === reasoningEffort,
      ))
  ) {
    throw new InvalidArgumentError({
      argument: 'providerOptions',
      message: `Unsupported reasoning effort: ${reasoningEffort}`,
    });
  }
  if (reasoningSummary != null && reasoningSummary !== 'auto') {
    throw new InvalidArgumentError({
      argument: 'providerOptions',
      message: `Unsupported reasoning summary: ${reasoningSummary}`,
    });
  }

  const warnings: SharedV4Warning[] = [];
  const { omitSampling } = requestConfig.language;
  if (omitSampling) {
    for (const feature of ['temperature', 'topP', 'presencePenalty'] as const) {
      if (options[feature] != null) {
        warnings.push({ type: 'unsupported', feature });
      }
    }
  }

  const reasoning =
    reasoningEffort == null && isCustomReasoning(options.reasoning)
      ? mapReasoningToProviderEffort({
          reasoning: options.reasoning,
          effortMap: {
            low: 'low',
            medium: 'medium',
            high: 'high',
            xhigh: 'xhigh',
          },
          warnings,
        })
      : options.reasoning;

  return {
    warnings,
    options: {
      ...options,
      ...(omitSampling && {
        temperature: undefined,
        topP: undefined,
        presencePenalty: undefined,
      }),
      reasoning,
      prompt: options.prompt.map(message =>
        message.role !== 'assistant'
          ? message
          : {
              ...message,
              content: message.content.map(part => {
                if (part.type !== 'reasoning') return part;
                const metadata =
                  part.providerOptions?.quiverai ??
                  (part as { providerMetadata?: SharedV4ProviderMetadata })
                    .providerMetadata?.quiverai;
                return {
                  ...part,
                  text: '',
                  providerOptions: {
                    ...part.providerOptions,
                    quiverai: {
                      itemId: metadata?.itemId,
                      reasoningSummary: metadata?.reasoningSummary,
                    },
                  },
                };
              }),
            },
      ),
    },
  };
}
