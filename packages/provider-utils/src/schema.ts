import type { JSONSchema7 } from '@ai-sdk/provider';
import {
  asSchema as asCoreSchema,
  jsonSchema,
  lazySchema,
  type FlexibleSchema,
  type InferSchema,
  type LazySchema,
  type Schema,
  type StandardSchema,
  type ValidationResult,
} from '@ai-sdk/provider-utils-core';
import {
  addAdditionalPropertiesToJsonSchema,
  isSchema,
} from '@ai-sdk/provider-utils-core/internal';
import type * as z3 from 'zod/v3';
import { safeParseAsync } from 'zod/v4';
import { config, toJSONSchema, type $ZodType } from 'zod/v4/core';
import en from 'zod/v4/locales/en.js';
import { zod3ToJsonSchema } from './to-json-schema/zod3-to-json-schema';

export {
  jsonSchema,
  lazySchema,
  type FlexibleSchema,
  type InferSchema,
  type LazySchema,
  type Schema,
  type StandardSchema,
  type ValidationResult,
};

// Compare the fields used by the adapter, rather than recursively comparing
// Zod 3's fluent methods across installed versions. `_type` distinguishes v3.
type Zod3Schema<SCHEMA = any> = {
  readonly _type: SCHEMA;
  readonly _output: SCHEMA;
  readonly _input: any;
  readonly _def: z3.ZodTypeDef;
  safeParseAsync: z3.Schema<SCHEMA>['safeParseAsync'];
};

export type ZodSchema<SCHEMA = any> =
  | Zod3Schema<SCHEMA>
  | $ZodType<SCHEMA, any>;

export function asSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT> | undefined,
): Schema<OBJECT> {
  return schema != null &&
    !isSchema(schema) &&
    '~standard' in schema &&
    schema['~standard'].vendor === 'zod'
    ? zodSchema(schema as ZodSchema<OBJECT>)
    : asCoreSchema(schema);
}

export function adaptZodSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT>,
): FlexibleSchema<OBJECT> {
  return !isSchema(schema) &&
    '~standard' in schema &&
    schema['~standard'].vendor === 'zod'
    ? lazySchema(() => zodSchema(schema as ZodSchema<OBJECT>))
    : schema;
}

export function zod3Schema<OBJECT>(
  zodSchema: Zod3Schema<OBJECT>,
  options?: {
    /**
     * Enables support for references in the schema.
     * This is required for recursive schemas, e.g. with `z.lazy`.
     * However, not all language models and providers support such references.
     * Defaults to `false`.
     */
    useReferences?: boolean;
  },
): Schema<OBJECT> {
  // default to no references (to support openapi conversion for google)
  const useReferences = options?.useReferences ?? false;

  return jsonSchema(
    // defer json schema creation to avoid unnecessary computation when only validation is needed
    () =>
      zod3ToJsonSchema(zodSchema as z3.Schema<OBJECT, z3.ZodTypeDef, any>, {
        $refStrategy: useReferences ? 'root' : 'none',
      }) as JSONSchema7,
    {
      validate: async value => {
        const result = await zodSchema.safeParseAsync(value);
        return result.success
          ? { success: true, value: result.data }
          : { success: false, error: result.error };
      },
    },
  );
}

export function zod4Schema<OBJECT>(
  zodSchema: $ZodType<OBJECT, any>,
  options?: {
    /**
     * Enables support for references in the schema.
     * This is required for recursive schemas, e.g. with `z.lazy`.
     * However, not all language models and providers support such references.
     * Defaults to `false`.
     */
    useReferences?: boolean;
  },
): Schema<OBJECT> {
  // Mini does not initialize the default locale. Preserve classic Zod's error
  // messages while allowing a consumer-configured locale to take precedence.
  if (!config().localeError) {
    config(en());
  }

  // default to no references (to support openapi conversion for google)
  const useReferences = options?.useReferences ?? false;

  return jsonSchema(
    // defer json schema creation to avoid unnecessary computation when only validation is needed
    () =>
      addAdditionalPropertiesToJsonSchema(
        toJSONSchema(zodSchema, {
          target: 'draft-7',
          io: 'input',
          reused: useReferences ? 'ref' : 'inline',
        }) as JSONSchema7,
      ),
    {
      validate: async value => {
        const result = await safeParseAsync(zodSchema, value);
        return result.success
          ? { success: true, value: result.data }
          : { success: false, error: result.error };
      },
    },
  );
}

export function isZod4Schema(
  zodSchema: ZodSchema,
): zodSchema is $ZodType<any, any> {
  // https://zod.dev/library-authors?id=how-to-support-zod-3-and-zod-4-simultaneously
  return '_zod' in zodSchema;
}

export function zodSchema<OBJECT>(
  zodSchema: ZodSchema<OBJECT>,
  options?: {
    /**
     * Enables support for references in the schema.
     * This is required for recursive schemas, e.g. with `z.lazy`.
     * However, not all language models and providers support such references.
     * Defaults to `false`.
     */
    useReferences?: boolean;
  },
): Schema<OBJECT> {
  if (isZod4Schema(zodSchema)) {
    return zod4Schema(zodSchema, options);
  } else {
    return zod3Schema(zodSchema, options);
  }
}
