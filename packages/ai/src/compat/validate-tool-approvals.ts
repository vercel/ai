import { validateApprovedToolApprovals as coreValidateApprovedToolApprovals } from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

export const validateApprovedToolApprovals: typeof coreValidateApprovedToolApprovals =
  options =>
    coreValidateApprovedToolApprovals({
      ...options,
      asSchema: options.asSchema ?? asSchema,
    });
