export type {
  CohereLanguageModelChatOptions,
  /** @deprecated Use `CohereLanguageModelChatOptions` instead. */
  CohereLanguageModelChatOptions as CohereLanguageModelOptions,
  /** @deprecated Use `CohereLanguageModelChatOptions` instead. */
  CohereLanguageModelChatOptions as CohereChatModelOptions,
} from './cohere-chat-language-model-options';
export type { CohereBilledUnits } from './cohere-billed-units';
export type { CohereLanguageModelChatProviderMetadata } from './cohere-chat-provider-metadata';
export { cohere, createCohere } from './cohere-provider';
export type { CohereProvider, CohereProviderSettings } from './cohere-provider';
export type { CohereEmbeddingModelOptions } from './cohere-embedding-model-options';
export type {
  CohereRerankingModelOptions,
  /** @deprecated Use `CohereRerankingModelOptions` instead. */
  CohereRerankingModelOptions as CohereRerankingOptions,
} from './reranking/cohere-reranking-model-options';
export type { CohereRerankingProviderMetadata } from './reranking/cohere-reranking-provider-metadata';
export type { CohereTranscriptionModelOptions } from './transcription/cohere-transcription-model-options';
export { VERSION } from './version';

export { cohereModelCapabilities } from './cohere-model-capabilities';
