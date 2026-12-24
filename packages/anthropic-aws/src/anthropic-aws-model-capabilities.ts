import { anthropicModelCapabilities } from '@ai-sdk/anthropic';

/** Looks up the Anthropic catalog used by Claude Platform on AWS. */
export function anthropicAwsModelCapabilities(
  modelId: Parameters<typeof anthropicModelCapabilities>[0],
) {
  const model = anthropicModelCapabilities(modelId);
  return model == null
    ? undefined
    : { ...model, provider: 'anthropic-aws' as const };
}
