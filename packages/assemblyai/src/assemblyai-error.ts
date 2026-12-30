import { z } from 'zod/v4';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  createJsonErrorResponseHandler,
} from '@ai-sdk/provider-utils';

/**
 * AssemblyAI documents a flat error shape for 4xx/5xx responses:
 * `{ "error": "Invalid API key", "status": "error" }`.
 *
 * Dictation API validation and HTTP errors also use RFC 7807 Problem Details:
 * `{ "status": 400, "title": "Bad Request", "detail": "..." }`.
 *
 * Previously supported nested shape, kept for backward compatibility:
 * `{ "error": { "message": "...", "code": 429 } }`.
 */
export const assemblyaiErrorDataSchema = lazySchema(() =>
  zodSchema(
    z.union([
      z.object({
        error: z.string(),
      }),
      z.object({
        error: z.object({
          message: z.string(),
          code: z.number(),
        }),
      }),
      z.object({
        detail: z.string().min(1),
        title: z.string().optional(),
        status: z.number().optional(),
      }),
    ]),
  ),
);

export type AssemblyAIErrorData = InferSchema<typeof assemblyaiErrorDataSchema>;

function assemblyaiErrorToMessage(data: AssemblyAIErrorData): string {
  if ('detail' in data) {
    return data.detail;
  }
  return typeof data.error === 'string' ? data.error : data.error.message;
}

export const assemblyaiFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: assemblyaiErrorDataSchema,
  errorToMessage: assemblyaiErrorToMessage,
});
