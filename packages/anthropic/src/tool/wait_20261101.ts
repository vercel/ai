import {
  createProviderDefinedToolFactory,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const wait_20261101ArgsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      maxWaitSeconds: z.number().int().min(1).max(86400).optional(),
    }),
  ),
);

const createWait = createProviderDefinedToolFactory<
  { timeout_seconds?: number },
  InferSchema<typeof wait_20261101ArgsSchema>
>({
  id: 'anthropic.wait_20261101',
  inputSchema: lazySchema(() =>
    zodSchema(
      z.object({ timeout_seconds: z.number().nonnegative().optional() }),
    ),
  ),
});

export function wait_20261101(
  options: InferSchema<typeof wait_20261101ArgsSchema> = {},
) {
  return createWait<string>(options);
}
