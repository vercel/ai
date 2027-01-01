import type { SharedV4ProviderMetadata } from '@ai-sdk/provider';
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

export type CohereBilledUnits = {
  inputTokens?: number;
  outputTokens?: number;
  searchUnits?: number;
  classifications?: number;
};

export function getCohereChatProviderMetadata({
  logprobs,
  usage,
}: {
  logprobs: CohereLanguageModelChatProviderMetadata['cohere']['logprobs'];
  usage: CohereUsage | undefined | null;
}): SharedV4ProviderMetadata | undefined {
  const billedUnits = getCohereBilledUnits(usage);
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

export function getCohereBilledUnits(
  usage: CohereUsage | undefined | null,
): CohereBilledUnits | undefined {
  const units = usage?.billed_units;
  if (units == null) {
    return undefined;
  }
  const billedUnits: CohereBilledUnits = {
    ...(units.input_tokens != null && { inputTokens: units.input_tokens }),
    ...(units.output_tokens != null && { outputTokens: units.output_tokens }),
    ...(units.search_units != null && { searchUnits: units.search_units }),
    ...(units.classifications != null && {
      classifications: units.classifications,
    }),
  };
  return Object.keys(billedUnits).length > 0 ? billedUnits : undefined;
}
