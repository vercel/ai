import { simulateReadableStream as originalSimulateReadableStream } from '@ai-sdk/core';

export {
  convertArrayToAsyncIterable,
  convertArrayToReadableStream,
  convertReadableStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils/test';
export {
  Experimental_DecisionMockModelV4,
  Experimental_EvaluationMockModelV4,
  Experimental_ExtractionMockModelV4,
  Experimental_MockSpeechTranslationModelV4,
  Experimental_MockStreamingSpeechModelV4,
  MockEmbeddingModelV3,
  MockEmbeddingModelV4,
  MockImageModelV3,
  MockImageModelV4,
  MockLanguageModelV3,
  MockLanguageModelV4,
  MockProviderV3,
  MockProviderV4,
  MockRerankingModelV3,
  MockRerankingModelV4,
  MockSpeechModelV3,
  MockSpeechModelV4,
  MockTranscriptionModelV3,
  MockTranscriptionModelV4,
  MockVideoModelV3,
  MockVideoModelV4,
  mockValues,
} from '@ai-sdk/core/test';

/**
 * @deprecated Use `simulateReadableStream` from `ai` instead.
 */
export const simulateReadableStream = originalSimulateReadableStream;
