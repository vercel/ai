import type { ProviderMetadata } from '../types/provider-metadata';
import { z, type ZodType } from '../util/zod';

/** Only text acknowledgements belong here. Final outputs stay on the tool UI part. */
export function asyncToolStepFields(
  providerMetadataSchema: ZodType<ProviderMetadata>,
) {
  return {
    runningToolResults: z.optional(
      z.array(
        z.object({
          type: z.literal('tool-result'),
          toolCallId: z.string(),
          toolName: z.string(),
          output: z.object({ type: z.literal('text'), value: z.string() }),
          providerOptions: z.optional(providerMetadataSchema),
        }),
      ),
    ),
    lateToolCallIds: z.optional(z.array(z.string())),
  };
}
