import { z } from 'zod/v4';
import {
  lazySchema,
  zodSchema,
  type InferSchema,
  createJsonErrorResponseHandler,
  safeParseJSON,
  type ResponseHandler,
} from '@ai-sdk/provider-utils';

export const falErrorDataSchema = lazySchema(() =>
  zodSchema(
    z.object({
      error: z.object({
        message: z.string(),
        code: z.number(),
      }),
    }),
  ),
);

export type FalErrorData = InferSchema<typeof falErrorDataSchema>;

export const falFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: falErrorDataSchema,
  errorToMessage: data => data.error.message,
});

const falQueueStatusSchema = lazySchema(() =>
  zodSchema(z.object({ detail: z.string() })),
);

/**
 * Handles failed responses when polling the queue. The queue answers with an
 * error status while a request is still running, which is reported as an error
 * with the message `Request is still in progress` so that callers keep polling.
 */
export const falQueueFailedResponseHandler: ResponseHandler<Error> = async ({
  response,
  url,
  requestBodyValues,
}) => {
  const status = await safeParseJSON({
    text: await response.clone().text(),
    schema: falQueueStatusSchema,
  });

  if (
    status.success &&
    status.value.detail === 'Request is still in progress'
  ) {
    return {
      value: new Error('Request is still in progress'),
      rawValue: status.rawValue,
      responseHeaders: {},
    };
  }

  return falFailedResponseHandler({ response, url, requestBodyValues });
};
