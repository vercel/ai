import { z } from 'zod/v4';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  createJsonErrorResponseHandler,
} from '@ai-sdk/provider-utils';

// The Deepgram APIs answer errors as
// {"err_code":"INVALID_QUERY_PARAMETER","err_msg":"Invalid 'model' value of ...","request_id":"..."}.
// The nested {"error":{"message","code"}} shape is still accepted.
export const deepgramErrorDataSchema = lazySchema(() =>
  zodSchema(
    z.union([
      z.object({
        err_code: z.string(),
        err_msg: z.string(),
        request_id: z.string().optional(),
      }),
      z.object({
        error: z.object({
          message: z.string(),
          code: z.number(),
        }),
      }),
    ]),
  ),
);

export type DeepgramErrorData = InferSchema<typeof deepgramErrorDataSchema>;

export const deepgramFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: deepgramErrorDataSchema,
  errorToMessage: data =>
    'err_msg' in data ? data.err_msg : data.error.message,
});
