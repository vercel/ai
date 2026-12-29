import {
  createJsonErrorResponseHandler,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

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
