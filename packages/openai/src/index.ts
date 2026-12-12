export { createOpenAI, openai } from './openai-provider';
export type { OpenAIProvider, OpenAIProviderSettings } from './openai-provider';
export type {
  OpenAILanguageModelResponsesOptions,
  OpenAIResponsesAudioFormat,
  OpenAIResponsesFilePartOptions,
  OpenAIResponsesSystemMessageOptions,
  OpenAIResponsesToolResultOptions,
  /** @deprecated Use `OpenAILanguageModelResponsesOptions` instead. */
  OpenAILanguageModelResponsesOptions as OpenAIResponsesProviderOptions,
} from './responses/openai-responses-options';
export type {
  OpenAILanguageModelChatOptions,
  /** @deprecated Use `OpenAILanguageModelChatOptions` instead. */
  OpenAILanguageModelChatOptions as OpenAIChatLanguageModelOptions,
} from './chat/openai-chat-options';
export type {
  OpenAIImageModelOptions,
  OpenAIImageModelGenerationOptions,
  OpenAIImageModelEditOptions,
} from './image/openai-image-model-options';
export type { OpenAILanguageModelCompletionOptions } from './completion/openai-completion-options';
export type { OpenAIEmbeddingModelOptions } from './embedding/openai-embedding-options';
export type { OpenAISpeechModelOptions } from './speech/openai-speech-options';
export type { OpenAITranscriptionModelOptions } from './transcription/openai-transcription-options';
export type { OpenAIToolOptions } from './responses/openai-responses-prepare-tools';
export type {
  OpenAIVideoReadArgs,
  OpenAIVideoReadInput,
  OpenAIVideoReadOutput,
} from './tool/video-read';
export type {
  OpenaiResponsesCompactionProviderMetadata,
  OpenaiResponsesProviderMetadata,
  OpenaiResponsesReasoningProviderMetadata,
  OpenaiResponsesToolCallProviderMetadata,
  OpenaiResponsesTextProviderMetadata,
  OpenaiResponsesSourceDocumentProviderMetadata,
} from './responses/openai-responses-provider-metadata';
export { VERSION } from './version';
