import { AISDKError } from '@ai-sdk/provider';
import type { SpeechTranslationModelResponseMetadata } from '../types/speech-translation-model-response-metadata';

const name = 'AI_NoTranslationGeneratedError';
const marker = `vercel.ai.error.${name}`;
const symbol = Symbol.for(marker);

/**
 * Error that is thrown when no translation was generated.
 */
export class NoTranslationGeneratedError extends AISDKError {
  private readonly [symbol] = true; // used in isInstance

  readonly response: SpeechTranslationModelResponseMetadata;

  constructor({
    cause,
    response,
  }: {
    /**
     * The provider error reported in the stream before it ended without a
     * translation, if any.
     */
    cause?: unknown;
    response: SpeechTranslationModelResponseMetadata;
  }) {
    super({
      name,
      message: 'No translation generated.',
      cause,
    });

    this.response = response;
  }

  static isInstance(error: unknown): error is NoTranslationGeneratedError {
    return AISDKError.hasMarker(error, marker);
  }
}
