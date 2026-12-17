import { AISDKError } from '@ai-sdk/provider';
import {
  createJsonErrorResponseHandler,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export type MetaVideoBlockReason = {
  rule?: string;
  contentType?: string;
};

const videoErrorName = 'AI_MetaVideoGenerationError';
const videoErrorMarker = `vercel.ai.error.${videoErrorName}`;
const videoErrorSymbol = Symbol.for(videoErrorMarker);

/**
 * Non-retryable error thrown for post-submit Meta video generation failures
 * (failed job status, polling timeout, or unrecoverable post-submit failure).
 * Always carries the `videoId` and, for failed Meta jobs, preserves Meta's
 * `code`, `retryable` flag, and optional `blockReasons`.
 */
export class MetaVideoGenerationError extends AISDKError {
  private readonly [videoErrorSymbol] = true; // used in isInstance

  readonly videoId: string;
  readonly code?: string;
  readonly retryable?: boolean;
  readonly blockReasons?: Array<MetaVideoBlockReason>;

  constructor({
    videoId,
    message,
    code,
    retryable,
    blockReasons,
    cause,
  }: {
    videoId: string;
    message: string;
    code?: string;
    retryable?: boolean;
    blockReasons?: Array<MetaVideoBlockReason>;
    cause?: unknown;
  }) {
    super({ name: videoErrorName, message, cause });

    this.videoId = videoId;
    this.code = code;
    this.retryable = retryable;
    this.blockReasons = blockReasons;
  }

  static isInstance(error: unknown): error is MetaVideoGenerationError {
    return AISDKError.hasMarker(error, videoErrorMarker);
  }
}

// Meta uses the OpenAI error envelope.
export const metaErrorDataSchema = lazySchema(() =>
  zodSchema(
    z.object({
      error: z.object({
        message: z.string(),
        type: z.string().nullish(),
        param: z.any().nullish(),
        code: z.union([z.string(), z.number()]).nullish(),
        retryable: z.boolean().nullish(),
        block_reasons: z
          .array(
            z.object({
              rule: z.string().nullish(),
              content_type: z.string().nullish(),
            }),
          )
          .nullish(),
      }),
    }),
  ),
);

export type MetaErrorData = InferSchema<typeof metaErrorDataSchema>;

export const metaFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: metaErrorDataSchema,
  errorToMessage: data => data.error.message,
});
