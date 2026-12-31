import type { JSONSchema7, JSONSchema7Definition } from '@ai-sdk/provider';

/**
 * Recursively adds additionalProperties: false to object schemas that do not
 * define a schema for their additional properties. This is necessary because
 * some providers (e.g. OpenAI) do not support additionalProperties: true.
 *
 * Every keyword that can hold a subschema is visited, not only `properties`
 * and the composition keywords. An object schema nested under e.g.
 * `patternProperties` (which Zod emits for `z.record()` with a regex key),
 * `contains`, or `if`/`then`/`else` needs the same treatment, otherwise it
 * reaches the provider without `additionalProperties: false` and strict
 * structured-output modes reject it.
 */
export function addAdditionalPropertiesToJsonSchema(
  jsonSchema: JSONSchema7,
): JSONSchema7 {
  const isObjectSchema =
    jsonSchema.type === 'object' ||
    (Array.isArray(jsonSchema.type) && jsonSchema.type.includes('object'));

  const { additionalProperties } = jsonSchema;
  if (isObjectSchema) {
    jsonSchema.additionalProperties =
      additionalProperties != null && typeof additionalProperties !== 'boolean'
        ? visit(additionalProperties)
        : false;
  } else if (
    additionalProperties != null &&
    typeof additionalProperties !== 'boolean'
  ) {
    // The schema itself is not closed, but object schemas nested inside a
    // schema-valued `additionalProperties` still are.
    jsonSchema.additionalProperties = visit(additionalProperties);
  }

  // Subschemas are visited whether or not this schema declares
  // `type: 'object'`: `properties` and friends only constrain objects, and
  // a nested object schema still needs closing when the parent omits `type`.
  visitRecord(jsonSchema.properties);
  visitRecord(jsonSchema.patternProperties);
  visitRecord(jsonSchema.definitions);

  if (jsonSchema.items != null) {
    jsonSchema.items = Array.isArray(jsonSchema.items)
      ? jsonSchema.items.map(visit)
      : visit(jsonSchema.items);
  }

  for (const keyword of [
    'additionalItems',
    'contains',
    'not',
    'propertyNames',
    'if',
    'then',
    'else',
  ] as const) {
    const subschema = jsonSchema[keyword];
    if (subschema != null) {
      jsonSchema[keyword] = visit(subschema);
    }
  }

  if (jsonSchema.anyOf != null) {
    jsonSchema.anyOf = jsonSchema.anyOf.map(visit);
  }

  if (jsonSchema.allOf != null) {
    jsonSchema.allOf = jsonSchema.allOf.map(visit);
  }

  if (jsonSchema.oneOf != null) {
    jsonSchema.oneOf = jsonSchema.oneOf.map(visit);
  }

  const { dependencies } = jsonSchema;
  if (dependencies != null) {
    for (const key of Object.keys(dependencies)) {
      const dependency = dependencies[key];
      // A dependency is either a list of property names or a subschema.
      if (!Array.isArray(dependency)) {
        dependencies[key] = visit(dependency);
      }
    }
  }

  return jsonSchema;
}

function visitRecord(
  record: Record<string, JSONSchema7Definition> | undefined,
): void {
  if (record != null) {
    for (const key of Object.keys(record)) {
      record[key] = visit(record[key]);
    }
  }
}

function visit(def: JSONSchema7Definition): JSONSchema7Definition {
  if (typeof def === 'boolean') return def;
  return addAdditionalPropertiesToJsonSchema(def);
}
