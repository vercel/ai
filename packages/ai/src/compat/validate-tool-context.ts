import { validateToolContext as coreValidateToolContext } from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

export const validateToolContext: typeof coreValidateToolContext = options =>
  coreValidateToolContext({
    ...options,
    asSchema: options.asSchema ?? asSchema,
  });
