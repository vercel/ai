import * as core from '@ai-sdk/core/internal';
import { asSchema } from '@ai-sdk/provider-utils';

const withSchema = <OPTIONS extends { asSchema?: typeof asSchema }>(
  options: OPTIONS,
) => ({
  ...options,
  asSchema: options.asSchema ?? asSchema,
});

export const prepareTools: typeof core.prepareTools = options =>
  core.prepareTools(withSchema(options));

export const parseToolCall: typeof core.parseToolCall = options =>
  core.parseToolCall(withSchema(options));

export const validateToolContext: typeof core.validateToolContext = options =>
  core.validateToolContext(withSchema(options));

export const validateApprovedToolApprovals: typeof core.validateApprovedToolApprovals =
  options => core.validateApprovedToolApprovals(withSchema(options));

export const resolveToolApproval: typeof core.resolveToolApproval = options =>
  core.resolveToolApproval(withSchema(options));
