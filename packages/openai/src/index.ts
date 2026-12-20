import { OpenAISpeechTranslationModel } from './speech-translation/openai-speech-translation-model';
import type {
  OpenAISpeechTranslationModelId,
  OpenAISpeechTranslationModelOptions,
} from './speech-translation/openai-speech-translation-model-options';

export { createOpenAI, openai } from './openai-provider';
export { openaiModelCapabilities } from './openai-model-catalog';
export type { OpenAIProvider, OpenAIProviderSettings } from './openai-provider';
export type {
  OpenAIRealtimeFactory as Experimental_OpenAIRealtimeFactory,
  OpenAIRealtimeOptions as Experimental_OpenAIRealtimeOptions,
} from './realtime/openai-realtime-factory';
export { OpenAIRealtimeModelLive as Experimental_OpenAIRealtimeModelLive } from './live/openai-realtime-model-live';
export type { OpenAIRealtimeModelLiveConfig as Experimental_OpenAIRealtimeModelLiveConfig } from './live/openai-realtime-model-live';
export type {
  OpenAIRealtimeModelLiveId as Experimental_OpenAIRealtimeModelLiveId,
  OpenAIRealtimeModelLiveOptions as Experimental_OpenAIRealtimeModelLiveOptions,
} from './live/openai-realtime-model-live-options';
export { OpenAIRealtimeModel as Experimental_OpenAIRealtimeModel } from './realtime/openai-realtime-model';
export type { OpenAIRealtimeModelConfig as Experimental_OpenAIRealtimeModelConfig } from './realtime/openai-realtime-model';
export type {
  OpenAILanguageModelResponsesOptions,
  OpenAIResponsesAudioFormat,
  OpenAIResponsesFilePartOptions,
  OpenAIResponsesSystemMessageOptions,
  OpenAIResponsesToolResultOptions,
  /** @deprecated Use `OpenAILanguageModelResponsesOptions` instead. */
  OpenAILanguageModelResponsesOptions as OpenAIResponsesProviderOptions,
} from './responses/openai-responses-language-model-options';
export type { OpenAIToolOptions } from './responses/openai-responses-prepare-tools';
export type {
  OpenAILanguageModelChatOptions,
  OpenAIChatMessageProviderOptions,
  /** @deprecated Use `OpenAILanguageModelChatOptions` instead. */
  OpenAILanguageModelChatOptions as OpenAIChatLanguageModelOptions,
} from './chat/openai-chat-language-model-options';
export type {
  OpenAIImageModelOptions,
  OpenAIImageModelGenerationOptions,
  OpenAIImageModelEditOptions,
} from './image/openai-image-model-options';
export type { OpenAILanguageModelCompletionOptions } from './completion/openai-completion-language-model-options';
export type { OpenAIEmbeddingModelOptions } from './embedding/openai-embedding-model-options';
export type { OpenAISpeechModelOptions } from './speech/openai-speech-model-options';
export type { OpenAITranscriptionModelOptions } from './transcription/openai-transcription-model-options';
export { OpenAISpeechTranslationModel } from './speech-translation/openai-speech-translation-model';
export type {
  OpenAISpeechTranslationModelId,
  OpenAISpeechTranslationModelOptions,
} from './speech-translation/openai-speech-translation-model-options';
export type { OpenAIFilesOptions } from './files/openai-files-options';
export type {
  OpenAIComputerAction,
  OpenAIComputerSafetyCheck,
} from './tool/computer';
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
export type { OpenAIDecisionModelId } from './openai-decision-model';
export type { OpenAIDecisionModelOptions } from './openai-decision-model-options';

// deprecated exports

/**
 * @deprecated Use `OpenAISpeechTranslationModel` instead.
 */
const Experimental_OpenAISpeechTranslationModel = OpenAISpeechTranslationModel;
type Experimental_OpenAISpeechTranslationModel = OpenAISpeechTranslationModel;
export { Experimental_OpenAISpeechTranslationModel };

/**
 * @deprecated Use `OpenAISpeechTranslationModel` instead.
 */
const Experimental_OpenAITranslationModel = OpenAISpeechTranslationModel;
type Experimental_OpenAITranslationModel = OpenAISpeechTranslationModel;
export { Experimental_OpenAITranslationModel };

/**
 * @deprecated Use `OpenAISpeechTranslationModelId` instead.
 */
export type Experimental_OpenAISpeechTranslationModelId =
  OpenAISpeechTranslationModelId;

/**
 * @deprecated Use `OpenAISpeechTranslationModelId` instead.
 */
export type Experimental_OpenAITranslationModelId =
  OpenAISpeechTranslationModelId;

/**
 * @deprecated Use `OpenAISpeechTranslationModelOptions` instead.
 */
export type Experimental_OpenAISpeechTranslationModelOptions =
  OpenAISpeechTranslationModelOptions;

/**
 * @deprecated Use `OpenAISpeechTranslationModelOptions` instead.
 */
export type Experimental_OpenAITranslationModelOptions =
  OpenAISpeechTranslationModelOptions;
