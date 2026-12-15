import {
  createJsonErrorResponseHandler,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// Inworld APIs return gRPC-style error payloads: `{ code, message, details }`.
// https://docs.inworld.ai/stt/troubleshooting
export const inworldErrorDataSchema = lazySchema(() =>
  zodSchema(
    z.object({
      code: z.number().nullish(),
      message: z.string().nullish(),
      details: z.array(z.unknown()).nullish(),
    }),
  ),
);

export type InworldErrorData = InferSchema<typeof inworldErrorDataSchema>;

export const inworldFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: inworldErrorDataSchema,
  errorToMessage: data => data.message ?? 'Unknown Inworld error',
});
