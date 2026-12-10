import type { SharedV2ProviderMetadata } from '@ai-sdk/provider';

export type CohereLanguageModelChatProviderMetadata = {
  cohere: {
    /**
     * The units Cohere bills for the call, as reported in `usage.billed_units`.
     * They can be lower than the token usage, since Cohere does not bill the
     * tokens it adds to the prompt itself. Keys that Cohere omits are absent.
     */
    billedUnits?: CohereBilledUnits;
  };
};

export type CohereBilledUnits = {
  inputTokens?: number;
  outputTokens?: number;
  searchUnits?: number;
  classifications?: number;
};

type CohereBilledUnitsResponse = {
  billed_units?: {
    input_tokens?: number | null;
    output_tokens?: number | null;
    search_units?: number | null;
    classifications?: number | null;
  } | null;
};

export function getCohereChatProviderMetadata(
  usage: CohereBilledUnitsResponse | undefined | null,
): { providerMetadata?: SharedV2ProviderMetadata } {
  const units = usage?.billed_units;
  if (units == null) {
    return {};
  }
  const billedUnits: CohereBilledUnits = {
    ...(units.input_tokens != null && { inputTokens: units.input_tokens }),
    ...(units.output_tokens != null && { outputTokens: units.output_tokens }),
    ...(units.search_units != null && { searchUnits: units.search_units }),
    ...(units.classifications != null && {
      classifications: units.classifications,
    }),
  };
  return Object.keys(billedUnits).length > 0
    ? { providerMetadata: { cohere: { billedUnits } } }
    : {};
}
