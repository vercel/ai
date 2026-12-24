import type { JSONObject, JSONValue } from '@ai-sdk/provider';
import { jsonSchema, type Schema } from '@ai-sdk/provider-utils';
import { safeParseAsync } from 'zod/v4';
import { config } from 'zod/v4/core';
import en from 'zod/v4/locales/en.js';
import type { ProviderMetadata } from '../types/provider-metadata';
import { normalizeJsonValue } from './normalize-json-value';
import { z, type ZodType } from './zod';

/**
 * Wraps an internal Zod Mini schema as a validation-only `Schema<T>` without
 * pulling in `zodSchema` (which retains `zod3ToJsonSchema` and `toJSONSchema`).
 */
export function createMiniValidatorSchema<T>(
  miniSchema: ZodType<T>,
): Schema<T> {
  // Mini does not initialize the default locale. Preserve classic Zod's error
  // messages while allowing a consumer-configured locale to take precedence.
  if (!config().localeError) {
    config(en());
  }

  return jsonSchema<T>(
    () => {
      throw new Error(
        'JSON Schema conversion is not supported for this internal validator.',
      );
    },
    {
      // Use the classic parser so callers still receive a ZodError with
      // format() and flatten(), even though the schema uses Mini.
      validate: async value => {
        const result = await safeParseAsync(miniSchema, value);
        return result.success
          ? { success: true, value: result.data }
          : { success: false, error: result.error };
      },
    },
  );
}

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
