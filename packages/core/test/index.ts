import { DecisionMockModelV4 } from '../src/test/decision-mock-model-v4';

import { simulateReadableStream as originalSimulateReadableStream } from '../src/util/simulate-readable-stream';

export {
  convertArrayToAsyncIterable,
  convertArrayToReadableStream,
  convertReadableStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils-core/test';
export { MockEmbeddingModelV2 } from '../src/test/mock-embedding-model-v2';
export { MockEmbeddingModelV3 } from '../src/test/mock-embedding-model-v3';
export { MockEmbeddingModelV4 } from '../src/test/mock-embedding-model-v4';
export { DecisionMockModelV4 as Experimental_DecisionMockModelV4 } from '../src/test/decision-mock-model-v4';
export { ExtractionMockModelV4 as Experimental_ExtractionMockModelV4 } from '../src/test/extraction-mock-model-v4';
export { MockImageModelV2 } from '../src/test/mock-image-model-v2';
export { MockImageModelV3 } from '../src/test/mock-image-model-v3';
export { MockImageModelV4 } from '../src/test/mock-image-model-v4';
export { MockLanguageModelV2 } from '../src/test/mock-language-model-v2';
export { MockLanguageModelV3 } from '../src/test/mock-language-model-v3';
export { MockLanguageModelV4 } from '../src/test/mock-language-model-v4';
export { MockProviderV2 } from '../src/test/mock-provider-v2';
export { MockProviderV3 } from '../src/test/mock-provider-v3';
export { MockProviderV4 } from '../src/test/mock-provider-v4';
export { MockSpeechModelV2 } from '../src/test/mock-speech-model-v2';
export { MockSpeechModelV3 } from '../src/test/mock-speech-model-v3';
export { MockSpeechModelV4 } from '../src/test/mock-speech-model-v4';
export { MockSpeechTranslationModelV4 as Experimental_MockSpeechTranslationModelV4 } from '../src/test/mock-speech-translation-model-v4';
export { MockStreamingSpeechModelV4 as Experimental_MockStreamingSpeechModelV4 } from '../src/test/mock-streaming-speech-model-v4';
export { MockTranscriptionModelV2 } from '../src/test/mock-transcription-model-v2';
export { MockTranscriptionModelV3 } from '../src/test/mock-transcription-model-v3';
export { MockTranscriptionModelV4 } from '../src/test/mock-transcription-model-v4';
export { MockRerankingModelV3 } from '../src/test/mock-reranking-model-v3';
export { MockRerankingModelV4 } from '../src/test/mock-reranking-model-v4';
export { MockVideoModelV3 } from '../src/test/mock-video-model-v3';
export { MockVideoModelV4 } from '../src/test/mock-video-model-v4';
export { mockSandboxSessionFileStubs } from '../src/test/mock-sandbox';
export {
  createMockServerResponse,
  type MockServerResponse,
} from '../src/test/mock-server-response';
export { mockValues } from '../src/test/mock-values';

/**
 * @deprecated Use `simulateReadableStream` from `@ai-sdk/core` instead.
 */
export const simulateReadableStream = originalSimulateReadableStream;

/** @deprecated Use `Experimental_DecisionMockModelV4` instead. */
export const Experimental_EvaluationMockModelV4 = DecisionMockModelV4;
/** @deprecated Use `Experimental_DecisionMockModelV4` instead. */
export type Experimental_EvaluationMockModelV4 = DecisionMockModelV4;

export * from './bridge';
