import type { JSONSchema7 } from '@ai-sdk/provider';
import type * as z3 from 'zod/v3';
import { toJSONSchema, type $ZodType } from 'zod/v4/core';
import { addAdditionalPropertiesToJsonSchema } from './add-additional-properties-to-json-schema';
import {
  ensureZod4DefaultLocale,
  isSchema,
  isZod4Schema,
  jsonSchema,
  lazySchema,
  validateStandardSchema,
  validateZod3Schema,
  validateZod4Schema,
  type FlexibleSchema,
  type InferSchema,
  type LazySchema,
  type Schema,
  type StandardSchema,
  type ValidationResult,
  type Zod3Schema,
  type ZodSchema,
} from './schema-validation';
import { zod3ToJsonSchema } from './to-json-schema/zod3-to-json-schema';

export {
  isZod4Schema,
  jsonSchema,
  lazySchema,
  type FlexibleSchema,
  type InferSchema,
  type LazySchema,
  type Schema,
  type StandardSchema,
  type ValidationResult,
  type ZodSchema,
};

type StandardSchemaWithJsonSchema<SCHEMA = any> = StandardSchema<SCHEMA> & {
  readonly '~standard': StandardSchema<SCHEMA>['~standard'] & {
    readonly jsonSchema: NonNullable<
      StandardSchema<SCHEMA>['~standard']['jsonSchema']
    >;
  };
};

export function asSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT> | undefined,
): Schema<OBJECT> {
  return schema == null
    ? jsonSchema({
        type: 'object',
        properties: {},
        additionalProperties: false,
      })
    : isSchema(schema)
      ? schema
      : '~standard' in schema
        ? schema['~standard'].vendor === 'zod'
          ? zodSchema(schema as ZodSchema<OBJECT>)
          : standardSchema(schema)
        : schema();
}

function standardSchema<OBJECT>(
  standardSchema: StandardSchema<OBJECT>,
): Schema<OBJECT> {
  return jsonSchema(
    () => {
      if (!hasStandardJsonSchema(standardSchema)) {
        throw new Error(
          `Standard schema vendor '${standardSchema['~standard'].vendor}' does not support JSON Schema conversion.`,
        );
      }

      return addAdditionalPropertiesToJsonSchema(
        standardSchema['~standard'].jsonSchema.input({
          target: 'draft-07',
        }),
      );
    },
    {
      validate: value => validateStandardSchema(standardSchema, value),
    },
  );
}

function hasStandardJsonSchema<OBJECT>(
  schema: StandardSchema<OBJECT>,
): schema is StandardSchemaWithJsonSchema<OBJECT> {
  return schema['~standard'].jsonSchema != null;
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
      validate: value => validateZod3Schema(zodSchema, value),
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
  ensureZod4DefaultLocale();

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
      validate: value => validateZod4Schema(zodSchema, value),
    },
  );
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
