import type {
  EmbeddingModel,
  Experimental_DecisionModel as DecisionModel,
  Experimental_ExtractionModel as ExtractionModel,
  ImageModel,
  LanguageModel,
  LogWarningsFunction,
  RerankingModel,
  SpeechModel,
  TranscriptionModel,
} from '@ai-sdk/core';
import {
  asEvaluationModel,
  resolveDecisionModel as coreResolveDecisionModel,
  resolveEmbeddingModel as coreResolveEmbeddingModel,
  resolveExtractionModel as coreResolveExtractionModel,
  resolveImageModel as coreResolveImageModel,
  resolveLanguageModel as coreResolveLanguageModel,
  resolveRerankingModel as coreResolveRerankingModel,
  resolveSpeechModel as coreResolveSpeechModel,
  resolveSpeechTranslationModel as coreResolveSpeechTranslationModel,
  resolveTranscriptionModel as coreResolveTranscriptionModel,
  resolveVideoModel as coreResolveVideoModel,
  type DefaultProvider,
} from '@ai-sdk/core/internal';
import { gateway } from '@ai-sdk/gateway';
import type {
  EmbeddingModelV4,
  Experimental_DecisionModelV4 as DecisionModelV4,
  Experimental_ExtractionModelV4 as ExtractionModelV4,
  Experimental_SpeechTranslationModelV4,
  Experimental_VideoModelV4,
  ImageModelV4,
  LanguageModelV4,
  RerankingModelV4,
  SpeechModelV4,
  TranscriptionModelV4,
} from '@ai-sdk/provider';

export { asEvaluationModel };

export function resolveLanguageModel(
  model: LanguageModel,
  onWarning?: LogWarningsFunction,
): LanguageModelV4 {
  return coreResolveLanguageModel(model, onWarning, gateway);
}

export function resolveEmbeddingModel(model: EmbeddingModel): EmbeddingModelV4 {
  return coreResolveEmbeddingModel(model, gateway);
}

export function resolveTranscriptionModel(
  model: TranscriptionModel,
): TranscriptionModelV4 | undefined {
  return coreResolveTranscriptionModel(model, gateway);
}

export function resolveSpeechTranslationModel(
  model: Parameters<typeof coreResolveSpeechTranslationModel>[0],
): Experimental_SpeechTranslationModelV4 {
  return coreResolveSpeechTranslationModel(model, gateway);
}

export function resolveSpeechModel(
  model: SpeechModel,
): SpeechModelV4 | undefined {
  return coreResolveSpeechModel(model, gateway);
}

export function resolveImageModel(model: ImageModel): ImageModelV4 {
  return coreResolveImageModel(model, gateway);
}

export function resolveVideoModel(
  model: Parameters<typeof coreResolveVideoModel>[0],
): Experimental_VideoModelV4 {
  return coreResolveVideoModel(model, gateway);
}

export function resolveRerankingModel(model: RerankingModel): RerankingModelV4 {
  return coreResolveRerankingModel(model, gateway);
}

export function resolveDecisionModel(model: DecisionModel): DecisionModelV4 {
  return coreResolveDecisionModel(model, gateway);
}

export function resolveExtractionModel(
  model: ExtractionModel,
): ExtractionModelV4 {
  return coreResolveExtractionModel(model, gateway);
}

export function withLanguageModelDefaults<
  OPTIONS extends {
    _internal?: {
      defaultProvider?: DefaultProvider;
    };
  },
>(options: OPTIONS): OPTIONS {
  return {
    ...options,
    _internal: {
      ...options._internal,
      defaultProvider: options._internal?.defaultProvider ?? gateway,
    },
  };
}

export function withGatewayDefault<FN extends (options: any) => any>(
  fn: FN,
): FN {
  return ((options?: {
    _internal?: {
      defaultProvider?: DefaultProvider;
    };
  }) =>
    options == null
      ? fn(options)
      : fn({
          ...options,
          _internal: {
            ...options._internal,
            defaultProvider: options._internal?.defaultProvider ?? gateway,
          },
        })) as FN;
}
