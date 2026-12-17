import { prepareTools as corePrepareTools } from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

export const prepareTools: typeof corePrepareTools = options =>
  corePrepareTools({ ...options, asSchema: options.asSchema ?? asSchema });
