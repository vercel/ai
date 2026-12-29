import {
  createJsonErrorResponseHandler,
  getErrorMessage,
  lazySchema,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from './zod';

export const gatewayFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: lazySchema(() => zodSchema(z.any())),
  errorToMessage: data => getErrorMessage(data) ?? 'unknown error',
});
