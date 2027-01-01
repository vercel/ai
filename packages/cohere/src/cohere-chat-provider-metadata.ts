import type { SharedV4ProviderMetadata } from '@ai-sdk/provider';
import { getBilledUnits, type CohereBilledUnits } from './cohere-billed-units';
import type { CohereUsage } from './convert-cohere-usage';

export type CohereLanguageModelChatProviderMetadata = {
  cohere: {
    /**
     * The units Cohere bills for the call, as reported in `usage.billed_units`.
     * They can be lower than the token usage, since Cohere does not bill the
     * tokens it adds to the prompt itself. Keys that Cohere omits are absent.
     */
    billedUnits?: CohereBilledUnits;
    /**
     * The log probabilities of the generated tokens. Returned when the
     * `logprobs` provider option is set.
     */
    logprobs?: Array<{
      text?: string | null;
      token_ids?: number[] | null;
      logprobs?: number[] | null;
    }>;
  };
};

export function getCohereChatProviderMetadata({
  logprobs,
  usage,
}: {
  logprobs: CohereLanguageModelChatProviderMetadata['cohere']['logprobs'];
  usage: CohereUsage | undefined | null;
}): SharedV4ProviderMetadata | undefined {
  const billedUnits = getBilledUnits(usage);
  if (billedUnits == null && logprobs == null) {
    return undefined;
  }
  return {
    cohere: {
      ...(billedUnits != null && { billedUnits }),
      ...(logprobs != null && { logprobs }),
    },
  };
}

export function withProviderMetadata(
  providerMetadata: SharedV4ProviderMetadata | undefined,
): { providerMetadata?: SharedV4ProviderMetadata } {
  return providerMetadata != null ? { providerMetadata } : {};
}
