import { z } from 'zod/v4';
import type { CohereUsage } from './convert-cohere-usage';

export type CohereBilledUnits = {
  inputTokens?: number;
  outputTokens?: number;
  searchUnits?: number;
  classifications?: number;
};

export const cohereBilledUnitsSchema = () =>
  z.looseObject({
    input_tokens: z.number().nullish(),
    output_tokens: z.number().nullish(),
    search_units: z.number().nullish(),
    classifications: z.number().nullish(),
  });

export function getBilledUnits(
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
