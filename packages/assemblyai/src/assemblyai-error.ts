import { z } from 'zod/v4';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  createJsonErrorResponseHandler,
} from '@ai-sdk/provider-utils';

/**
 * AssemblyAI documents a flat error shape for async REST 4xx/5xx responses:
 * `{ "error": "Invalid API key", "status": "error" }`.
 *
 * Text-to-Speech (`/v1/speech`) and LLM Gateway endpoints return a top-level
 * `{ "message": "...", "code": "..." }` envelope, and Sync/Dictation endpoints
 * return RFC 9457 problem details (`{ "detail": "...", "title": "..." }`).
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
        message: z.string().min(1),
      }),
      z.object({
        detail: z.string().min(1),
      }),
    ]),
  ),
);

export type AssemblyAIErrorData = InferSchema<typeof assemblyaiErrorDataSchema>;

function assemblyaiErrorToMessage(data: AssemblyAIErrorData): string {
  if ('error' in data) {
    return typeof data.error === 'string' ? data.error : data.error.message;
  }
  if ('message' in data) {
    return data.message;
  }
  return data.detail;
}

export const assemblyaiFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: assemblyaiErrorDataSchema,
  errorToMessage: assemblyaiErrorToMessage,
});
