// import gateway type augmentations so they are preserved in emitted .d.ts
import './compat/language-model';
export type { LanguageModel } from './compat/language-model';

// broad core re-export
export * from '@ai-sdk/core';

// gateway re-exports
export {
  createGateway,
  gateway,
  type GatewayAsyncJobMetadata,
  type GatewayModelId,
  type GatewayProviderMetadata,
} from '@ai-sdk/gateway';

// provider-utils re-exports (preserves full v7 Zod compatibility with shared
// Schema/Tool/ToolSet type identity via @ai-sdk/provider-utils-core)
export {
  asSchema,
  createIdGenerator,
  dynamicTool,
  experimental_toolCaller,
  generateId,
  jsonSchema,
  parseJsonEventStream,
  tool,
  zodSchema,
  type FlexibleSchema,
  type IdGenerator,
  type InferSchema,
  type InferToolInput,
  type InferToolOutput,
  type Experimental_SandboxSession,
  type Experimental_SandboxProcess,
  type Experimental_SandboxFileStat,
  type Experimental_SandboxDirectoryEntry,
  type Experimental_ToolCallerTool,
  type Schema,
  type Tool,
  type ToolApprovalRequest,
  type ToolApprovalResponse,
  type ToolExecuteFunction,
  type ToolExecutionOptions,
  type ToolSet,
} from '@ai-sdk/provider-utils';

// agent overrides & UI agent helpers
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
  type AgentCallParameters,
  type AgentStreamParameters,
  /**
   * @deprecated Use `InferAgentUIMessage` instead.
   */
  type InferAgentUIMessage as Experimental_InferAgentUIMessage,
  type InferAgentUIMessage,
  type ToolLoopAgentSettings,
  /**
   * @deprecated Use `ToolLoopAgentSettings` instead.
   */
  type ToolLoopAgentSettings as Experimental_AgentSettings,
} from './agent';

// generate-text & generate-object v7 overrides (UI stream methods, legacy Zod schemas, Gateway defaults)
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

// non-language model Gateway default overrides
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

// ai-only modules & v7 compatibility exports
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
