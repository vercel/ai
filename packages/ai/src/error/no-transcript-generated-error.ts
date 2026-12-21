import { AISDKError } from '@ai-sdk/provider';
import type { TranscriptionModelResponseMetadata } from '../types/transcription-model-response-metadata';

const name = 'AI_NoTranscriptGeneratedError';
const marker = `vercel.ai.error.${name}`;
const symbol = Symbol.for(marker);

/**
 * Error that is thrown when no transcript was generated.
 */
export class NoTranscriptGeneratedError extends AISDKError {
  private readonly [symbol] = true; // used in isInstance

  readonly responses: Array<TranscriptionModelResponseMetadata>;

  constructor({
    cause,
    responses,
  }: {
    /**
     * The provider error reported in the stream before it ended without a
     * transcript, if any.
     */
    cause?: unknown;
    responses: Array<TranscriptionModelResponseMetadata>;
  }) {
    super({
      name,
      message: 'No transcript generated.',
      cause,
    });

    this.responses = responses;
  }

  static isInstance(error: unknown): error is NoTranscriptGeneratedError {
    return AISDKError.hasMarker(error, marker);
  }
}
