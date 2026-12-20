import {
  GoogleSpeechTranslationModel,
  type GoogleSpeechTranslationModelConfig,
} from './speech-translation/google-speech-translation-model';
import type {
  GoogleSpeechTranslationModelId,
  GoogleSpeechTranslationModelOptions,
} from './speech-translation/google-speech-translation-model-options';

export type { GoogleErrorData } from './google-error';
export type { GoogleFilePartOptions } from './google-file-part-options';
export type { GoogleInteractionsFileOptions } from './interactions/google-interactions-file-options';
export type {
  GoogleInteractionsSystemMessageOptions,
  GoogleInteractionsToolOptions,
} from './interactions/google-interactions-system-message-options';
export type {
  GoogleDecisionFileOptions,
  GoogleDecisionModelId,
  GoogleDecisionModelOptions,
} from './google-decision-model-options';
export type {
  GoogleLanguageModelOptions,
  /** @deprecated Use `GoogleLanguageModelOptions` instead. */
  GoogleLanguageModelOptions as GoogleGenerativeAIProviderOptions,
} from './google-language-model-options';
export type {
  GoogleProviderMetadata,
  GoogleVideoMetadata,
  /** @deprecated Use `GoogleProviderMetadata` instead. */
  GoogleProviderMetadata as GoogleGenerativeAIProviderMetadata,
} from './google-prompt';
export type {
  GoogleImageModelOptions,
  /** @deprecated Use `GoogleImageModelOptions` instead. */
  GoogleImageModelOptions as GoogleGenerativeAIImageProviderOptions,
} from './google-image-model-options';
export type {
  GoogleEmbeddingModelOptions,
  /** @deprecated Use `GoogleEmbeddingModelOptions` instead. */
  GoogleEmbeddingModelOptions as GoogleGenerativeAIEmbeddingProviderOptions,
} from './google-embedding-model-options';
export type {
  GoogleVideoModelOptions,
  /** @deprecated Use `GoogleVideoModelOptions` instead. */
  GoogleVideoModelOptions as GoogleGenerativeAIVideoProviderOptions,
} from './google-video-model-options';
export type {
  GoogleVideoModelId,
  /** @deprecated Use `GoogleVideoModelId` instead. */
  GoogleVideoModelId as GoogleGenerativeAIVideoModelId,
} from './google-video-settings';
export type {
  GoogleSpeechModelOptions,
  GoogleSpeechModelId,
} from './google-speech-model-options';
export type { GoogleFilesUploadOptions } from './google-files';
export type {
  GoogleLanguageModelInteractionsOptions,
  GoogleInteractionsModelId,
  GoogleInteractionsVideoOptions,
} from './interactions/google-interactions-language-model-options';
export type { GoogleInteractionsProviderMetadata } from './interactions/google-interactions-provider-metadata';
export type { GoogleInteractionsAgentName } from './interactions/google-interactions-agent';
export {
  createGoogle,
  google,
  /** @deprecated Use `createGoogle` instead. */
  createGoogle as createGoogleGenerativeAI,
} from './google-provider';
export type {
  GoogleProvider,
  GoogleProviderSettings,
  /** @deprecated Use `GoogleProvider` instead. */
  GoogleProvider as GoogleGenerativeAIProvider,
  /** @deprecated Use `GoogleProviderSettings` instead. */
  GoogleProviderSettings as GoogleGenerativeAIProviderSettings,
} from './google-provider';
export { GoogleRealtimeModel as Experimental_GoogleRealtimeModel } from './realtime/google-realtime-model';
export type { GoogleRealtimeModelConfig as Experimental_GoogleRealtimeModelConfig } from './realtime/google-realtime-model';
export type {
  GoogleRealtimeModelId as Experimental_GoogleRealtimeModelId,
  GoogleRealtimeModelOptions as Experimental_GoogleRealtimeModelOptions,
  GoogleRealtimeOptions as Experimental_GoogleRealtimeOptions,
} from './realtime/google-realtime-model-options';
export type { GoogleRealtimeFactory as Experimental_GoogleRealtimeFactory } from './google-provider';
export { GoogleInteractionsRealtimeModel as Experimental_GoogleInteractionsRealtimeModel } from './realtime/interactions/google-interactions-realtime-model';
export type { GoogleInteractionsRealtimeModelConfig as Experimental_GoogleInteractionsRealtimeModelConfig } from './realtime/interactions/google-interactions-realtime-model';
export type {
  GoogleInteractionsRealtimeConversation as Experimental_GoogleInteractionsRealtimeConversation,
  GoogleInteractionsRealtimeModelOptions as Experimental_GoogleInteractionsRealtimeModelOptions,
} from './realtime/interactions/google-interactions-realtime-model-options';
export { GoogleTranscriptionModel } from './transcription/google-transcription-model';
export type {
  GoogleTranscriptionModelId,
  GoogleTranscriptionModelOptions,
} from './transcription/google-transcription-model-options';
export { GoogleSpeechTranslationModel } from './speech-translation/google-speech-translation-model';
export type { GoogleSpeechTranslationModelConfig } from './speech-translation/google-speech-translation-model';
export type {
  GoogleSpeechTranslationModelId,
  GoogleSpeechTranslationModelOptions,
} from './speech-translation/google-speech-translation-model-options';

export { VERSION } from './version';

// deprecated exports

/**
 * @deprecated Use `GoogleSpeechTranslationModel` instead.
 */
const Experimental_GoogleSpeechTranslationModel = GoogleSpeechTranslationModel;
type Experimental_GoogleSpeechTranslationModel = GoogleSpeechTranslationModel;
export { Experimental_GoogleSpeechTranslationModel };

/**
 * @deprecated Use `GoogleSpeechTranslationModel` instead.
 */
const Experimental_GoogleTranslationModel = GoogleSpeechTranslationModel;
type Experimental_GoogleTranslationModel = GoogleSpeechTranslationModel;
export { Experimental_GoogleTranslationModel };

/**
 * @deprecated Use `GoogleSpeechTranslationModelConfig` instead.
 */
export type Experimental_GoogleSpeechTranslationModelConfig =
  GoogleSpeechTranslationModelConfig;

/**
 * @deprecated Use `GoogleSpeechTranslationModelConfig` instead.
 */
export type Experimental_GoogleTranslationModelConfig =
  GoogleSpeechTranslationModelConfig;

/**
 * @deprecated Use `GoogleSpeechTranslationModelId` instead.
 */
export type Experimental_GoogleSpeechTranslationModelId =
  GoogleSpeechTranslationModelId;

/**
 * @deprecated Use `GoogleSpeechTranslationModelId` instead.
 */
export type Experimental_GoogleTranslationModelId =
  GoogleSpeechTranslationModelId;

/**
 * @deprecated Use `GoogleSpeechTranslationModelOptions` instead.
 */
export type Experimental_GoogleSpeechTranslationModelOptions =
  GoogleSpeechTranslationModelOptions;

/**
 * @deprecated Use `GoogleSpeechTranslationModelOptions` instead.
 */
export type Experimental_GoogleTranslationModelOptions =
  GoogleSpeechTranslationModelOptions;

export { googleModelCapabilities } from './google-model-capabilities-lookup';
