import { TypeValidationError, type JSONSchema7 } from '@ai-sdk/provider';
import type {
  StandardJSONSchemaV1,
  StandardSchemaV1,
} from '@standard-schema/spec';
import type * as z3 from 'zod/v3';
import { safeParseAsync } from 'zod/v4';
import { config, type $ZodType } from 'zod/v4/core';
import en from 'zod/v4/locales/en.js';

/**
 * Used to mark schemas so we can support both Zod and custom schemas.
 */
const schemaSymbol = Symbol.for('vercel.ai.schema');

export type ValidationResult<OBJECT> =
  | { success: true; value: OBJECT }
  | { success: false; error: Error };

export type Schema<OBJECT = unknown> = {
  /**
   * Used to mark schemas so we can support both Zod and custom schemas.
   */
  [schemaSymbol]: true;

  /**
   * Schema type for inference.
   */
  _type: OBJECT;

  /**
   * Optional. Validates that the structure of a value matches this schema,
   * and returns a typed version of the value if it does.
   */
  readonly validate?: (
    value: unknown,
  ) => ValidationResult<OBJECT> | PromiseLike<ValidationResult<OBJECT>>;

  /**
   * The JSON Schema for the schema. It is passed to the providers.
   */
  readonly jsonSchema: JSONSchema7 | PromiseLike<JSONSchema7>;
};

/**
 * Creates a schema with deferred creation.
 * This is important to reduce the startup time of the library
 * and to avoid initializing unused validators.
 *
 * @param createValidator A function that creates a schema.
 * @returns A function that returns a schema.
 */
export function lazySchema<SCHEMA>(
  createSchema: () => Schema<SCHEMA>,
): LazySchema<SCHEMA> {
  // cache the validator to avoid initializing it multiple times
  let schema: Schema<SCHEMA> | undefined;
  return () => {
    if (schema == null) {
      schema = createSchema();
    }
    return schema;
  };
}

export type LazySchema<SCHEMA> = () => Schema<SCHEMA>;

// Compare the fields used by the adapter, rather than recursively comparing
// Zod 3's fluent methods across installed versions. `_type` distinguishes v3.
export type Zod3Schema<SCHEMA = any> = {
  readonly _type: SCHEMA;
  readonly _output: SCHEMA;
  readonly _input: any;
  readonly _def: z3.ZodTypeDef;
  safeParseAsync: z3.ZodType<SCHEMA, z3.ZodTypeDef, unknown>['safeParseAsync'];
};

export type ZodSchema<SCHEMA = any> =
  | Zod3Schema<SCHEMA>
  | $ZodType<SCHEMA, any>;

export type StandardSchema<SCHEMA = any> = StandardSchemaV1<unknown, SCHEMA> & {
  readonly '~standard': StandardSchemaV1.Props<unknown, SCHEMA> & {
    readonly jsonSchema?: StandardJSONSchemaV1.Converter;
  };
};

export type FlexibleSchema<SCHEMA = any> =
  | Schema<SCHEMA>
  | LazySchema<SCHEMA>
  // Zod 3 implements Standard Schema. Avoid comparing its recursive fluent
  // methods across installed Zod versions during type inference.
  | StandardSchema<SCHEMA>
  | $ZodType<SCHEMA, any>;

export type InferSchema<SCHEMA> =
  SCHEMA extends StandardSchema<infer T>
    ? T
    : SCHEMA extends ZodSchema<infer T>
      ? T
      : SCHEMA extends LazySchema<infer T>
        ? T
        : SCHEMA extends Schema<infer T>
          ? T
          : never;

/**
 * Create a schema using a JSON Schema.
 *
 * @param jsonSchema The JSON Schema for the schema.
 * @param options.validate Optional. A validation function for the schema.
 */
export function jsonSchema<OBJECT = unknown>(
  jsonSchema:
    | JSONSchema7
    | PromiseLike<JSONSchema7>
    | (() => JSONSchema7 | PromiseLike<JSONSchema7>),
  {
    validate,
  }: {
    validate?: (
      value: unknown,
    ) => ValidationResult<OBJECT> | PromiseLike<ValidationResult<OBJECT>>;
  } = {},
): Schema<OBJECT> {
  return {
    [schemaSymbol]: true,
    _type: undefined as OBJECT, // should never be used directly
    get jsonSchema() {
      if (typeof jsonSchema === 'function') {
        jsonSchema = jsonSchema(); // cache the function results
      }
      return jsonSchema;
    },
    validate,
  };
}

export function isSchema(value: unknown): value is Schema {
  return (
    typeof value === 'object' &&
    value !== null &&
    schemaSymbol in value &&
    value[schemaSymbol] === true &&
    'jsonSchema' in value &&
    'validate' in value
  );
}

export function isZod4Schema(
  zodSchema: ZodSchema,
): zodSchema is $ZodType<any, any> {
  // https://zod.dev/library-authors?id=how-to-support-zod-3-and-zod-4-simultaneously
  return '_zod' in zodSchema;
}

export function ensureZod4DefaultLocale(): void {
  // Mini does not initialize the default locale. Preserve classic Zod's error
  // messages while allowing a consumer-configured locale to take precedence.
  if (!config().localeError) {
    config(en());
  }
}

export async function validateZod4Schema<OBJECT>(
  zodSchema: $ZodType<OBJECT, any>,
  value: unknown,
): Promise<ValidationResult<OBJECT>> {
  ensureZod4DefaultLocale();
  const result = await safeParseAsync(zodSchema, value);
  return result.success
    ? { success: true, value: result.data }
    : { success: false, error: result.error };
}

export async function validateZod3Schema<OBJECT>(
  zodSchema: Zod3Schema<OBJECT>,
  value: unknown,
): Promise<ValidationResult<OBJECT>> {
  const result = await zodSchema.safeParseAsync(value);
  return result.success
    ? { success: true, value: result.data }
    : { success: false, error: result.error };
}

export async function validateStandardSchema<OBJECT>(
  standardSchema: StandardSchema<OBJECT>,
  value: unknown,
): Promise<ValidationResult<OBJECT>> {
  const result = await standardSchema['~standard'].validate(value);
  // Failed Standard Schema results can also contain a value.
  return result.issues === undefined && 'value' in result
    ? { success: true, value: result.value }
    : {
        success: false,
        error: new TypeValidationError({
          value,
          cause: result.issues,
        }),
      };
}

function isStandardSchema(value: unknown): value is StandardSchema {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    '~standard' in value &&
    typeof value['~standard'] === 'object' &&
    value['~standard'] !== null
  );
}

/**
 * Validates a value against any `FlexibleSchema` without pulling in JSON Schema
 * converters (`zod3ToJsonSchema`, `zod/v4/core` `toJSONSchema`).
 */
export async function validateFlexibleSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT>,
  value: unknown,
): Promise<ValidationResult<OBJECT>> {
  if (isSchema(schema)) {
    return schema.validate == null
      ? { success: true, value: value as OBJECT }
      : schema.validate(value);
  }

  // Check Standard Schema before `typeof schema === 'function'` because
  // libraries such as ArkType expose callable schema functions with `'~standard'`.
  if (isStandardSchema(schema)) {
    if (schema['~standard'].vendor === 'zod') {
      const zodCandidate = schema as ZodSchema<OBJECT>;
      return isZod4Schema(zodCandidate)
        ? validateZod4Schema(zodCandidate, value)
        : validateZod3Schema(zodCandidate, value);
    }

    return validateStandardSchema(schema, value);
  }

  if (typeof schema === 'function') {
    const resolved = schema();
    if (!isSchema(resolved)) {
      return {
        success: false,
        error: new TypeValidationError({
          value,
          cause: new Error('Invalid lazy schema.'),
        }),
      };
    }
    return resolved.validate == null
      ? { success: true, value: value as OBJECT }
      : resolved.validate(value);
  }

  return {
    success: false,
    error: new TypeValidationError({
      value,
      cause: new Error('Invalid schema.'),
    }),
  };
}
