import type { JSONObject, JSONValue } from '@ai-sdk/provider';
import type { ProviderMetadata } from '../types/provider-metadata';
import { normalizeJsonValue } from './normalize-json-value';
import { z, type ZodType } from './zod';

/**
 * Creates Zod Mini schemas for untrusted JSON values, tool metadata, and
 * provider metadata using single-pass `normalizeJsonValue` validation.
 *
 * Unlike a recursive `z.lazy(() => z.union(...))` schema, single-pass
 * normalization avoids exponential error blowup, cycle stack overflows, and
 * prototype-key issues on untrusted UI messages and stream chunks.
 */
export function createMiniJsonValueSchemas() {
  const jsonValueSchema = z.pipe(
    z.unknown(),
    z.transform((value: unknown, context) => {
      const result = normalizeJsonValue(value);

      if (!result.success) {
        context.issues.push({
          code: 'custom',
          message:
            'Invalid JSON value. Expected null, a string, a finite number, ' +
            'a boolean, an array, or an object.',
          input: value,
          path: result.path,
        });

        return z.NEVER;
      }

      return result.value;
    }),
  );

  // The values of the records are JSON values that have already been validated.
  const validatedJsonValueSchema = z.custom<JSONValue | undefined>();

  const toolMetadataSchema: ZodType<JSONObject> = z.pipe(
    jsonValueSchema,
    z.record(z.string(), validatedJsonValueSchema),
  );

  const providerMetadataSchema: ZodType<ProviderMetadata> = z.pipe(
    jsonValueSchema,
    z.record(z.string(), z.record(z.string(), validatedJsonValueSchema)),
  );

  return {
    jsonValueSchema,
    toolMetadataSchema,
    providerMetadataSchema,
  };
}
