export * from '../src/ui/client';

export { readUIMessageStream } from '../src/ui-message-stream/read-ui-message-stream';
export {
  uiMessageChunkSchema,
  type InferUIMessageChunk,
  type UIMessageChunk,
} from '../src/ui-message-stream/ui-message-chunks';
export { UI_MESSAGE_STREAM_HEADERS } from '../src/ui-message-stream/ui-message-stream-headers';

export { InvalidArgumentError } from '../src/error/invalid-argument-error';
export { UIMessageStreamError } from '../src/error/ui-message-stream-error';

export type { FinishReason } from '../src/types/language-model';
export type { ProviderMetadata } from '../src/types/provider-metadata';

export type { DeepPartial } from '../src/util/deep-partial';
export { type ErrorHandler } from '../src/util/error-handler';
export { isDeepEqualData } from '../src/util/is-deep-equal-data';
export { parsePartialJson } from '../src/util/parse-partial-json';

export {
  createIdGenerator,
  generateId,
  type IdGenerator,
} from '@ai-sdk/provider-utils';
export type { JSONValue } from '@ai-sdk/provider';
