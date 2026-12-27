export { createKlingAI, klingai } from './klingai-provider';
export type {
  KlingAIProvider,
  KlingAIProviderSettings,
} from './klingai-provider';
export type { KlingAIImageModelId } from './klingai-image-settings';
export type { KlingAIImageModelOptions } from './klingai-image-model-options';
export type { KlingAIVideoModelId } from './klingai-video-settings';
export type {
  KlingAIV4VideoContent,
  KlingAIVideoModelOptions,
  /** @deprecated Use `KlingAIVideoModelOptions` instead. */
  KlingAIVideoModelOptions as KlingAIVideoProviderOptions,
} from './klingai-video-model-options';
export { VERSION } from './version';

export { klingaiModelCapabilities } from './klingai-model-capabilities';
