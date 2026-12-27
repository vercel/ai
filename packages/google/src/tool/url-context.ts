import {
  createProviderExecutedToolFactory,
  lazySchema,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const urlContext = createProviderExecutedToolFactory<
  {
    urls?: Array<string>;
  },
  {},
  {}
>({
  id: 'google.url_context',
  inputSchema: lazySchema(() =>
    zodSchema(
      z.looseObject({
        urls: z.array(z.string()).optional(),
      }),
    ),
  ),
  outputSchema: lazySchema(() => zodSchema(z.object({}))),
});
