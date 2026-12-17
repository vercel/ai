// import gateway type augmentations so they are preserved in emitted .d.ts
import './compat/language-model';
export type { LanguageModel } from './compat/language-model';

export * from '@ai-sdk/core';

export {
  createGateway,
  gateway,
  type GatewayAsyncJobMetadata,
  type GatewayModelId,
  type GatewayProviderMetadata,
} from '@ai-sdk/gateway';

// re-export runtime utilities directly so tool-only bundles avoid pulling in @ai-sdk/core
export {
  asSchema,
  createIdGenerator,
  dynamicTool,
  experimental_toolCaller,
  generateId,
  jsonSchema,
  lazySchema,
  parseJsonEventStream,
  tool,
  zodSchema,
} from '@ai-sdk/provider-utils';

export {
  createAgentUIStream,
  createAgentUIStreamResponse,
  pipeAgentUIStreamToResponse,
  ToolLoopAgent,
  /**
   * @deprecated Use `ToolLoopAgent` instead.
   */
  ToolLoopAgent as Experimental_Agent,
  type Agent,
  /**
   * @deprecated Use `InferAgentUIMessage` instead.
   */
  type InferAgentUIMessage as Experimental_InferAgentUIMessage,
  type InferAgentUIMessage,
} from './agent';

export { generateText } from './compat/generate-text';
export * as Output from './compat/output';
export { streamLanguageModelCall as experimental_streamLanguageModelCall } from './compat/stream-language-model-call';
export {
  streamText,
  streamTextLowMemory as experimental_streamTextLowMemory,
} from './compat/stream-text';
export type {
  StreamTextResult,
  UIMessageStreamOptions,
} from './compat/stream-text-result';
export { fingerprintTools } from './compat/tool-fingerprint';
export { generateObject } from './compat/generate-object';
export { streamObject } from './compat/stream-object';

export {
  customProvider,
  embed,
  embedMany,
  experimental_decide,
  experimental_evaluate,
  experimental_extract,
  experimental_generateSpeech,
  experimental_generateVideo,
  experimental_getVideoStatus,
  experimental_startVideo,
  experimental_streamSpeech,
  experimental_streamTranscribe,
  experimental_streamTranslate,
  experimental_transcribe,
  generateImage,
  generateSpeech,
  rerank,
  streamSpeechTranslation,
  streamTranscription,
  transcribe,
} from './compat/with-gateway';

export * from './batch';
export { UIMessageStreamError } from './error/ui-message-stream-error';
export { MessageConversionError } from './prompt/message-conversion-error';
export {
  assistantModelMessageSchema,
  modelMessageSchema,
  systemModelMessageSchema,
  toolModelMessageSchema,
  userModelMessageSchema,
} from './prompt/message';
export * from './realtime';
export * from './ui';
export * from './ui-message-stream';
