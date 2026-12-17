import {
  asSchema,
  type FlexibleSchema,
  type ToolSet,
} from '@ai-sdk/provider-utils';

function isZodVendorSchema(value: unknown): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    '~standard' in value &&
    (value as { '~standard'?: { vendor?: unknown } })['~standard']?.vendor ===
      'zod'
  );
}

export function adaptSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT>,
): FlexibleSchema<OBJECT>;
export function adaptSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT> | undefined,
): FlexibleSchema<OBJECT> | undefined;
export function adaptSchema<OBJECT>(
  schema: FlexibleSchema<OBJECT> | undefined,
): FlexibleSchema<OBJECT> | undefined {
  return schema != null && isZodVendorSchema(schema)
    ? asSchema(schema)
    : schema;
}

export function withToolSchemas<
  OPTIONS extends {
    tools?: ToolSet;
    _internal?: {
      asSchema?: typeof asSchema;
    };
  },
>(options: OPTIONS): OPTIONS {
  if (options.tools == null) return options;
  return {
    ...options,
    _internal: {
      ...options._internal,
      asSchema: options._internal?.asSchema ?? asSchema,
    },
  };
}
