import {
  UnsupportedFunctionalityError,
  type JSONSchema7,
  type JSONSchema7Definition,
} from '@ai-sdk/provider';

type JSONSchema7WithDefinitions = JSONSchema7 & {
  $defs?: Record<string, JSONSchema7Definition>;
};

type ReferenceContext = {
  definitions: Record<string, JSONSchema7Definition> | undefined;
  dollarDefinitions: Record<string, JSONSchema7Definition> | undefined;
  resolvingReferences: ReadonlySet<string>;
  budget: { nodes: number; size: number };
  depth: number;
  preserveConstraints: boolean;
};

const maxSchemaDepth = 100;
const maxSchemaNodes = 10_000;
const maxSchemaSize = 1_000_000;

const recursiveReferenceFunctionalityPrefix =
  'recursive JSON Schema reference:';

export function isRecursiveJSONSchemaReferenceError(
  error: unknown,
): error is UnsupportedFunctionalityError {
  return (
    UnsupportedFunctionalityError.isInstance(error) &&
    error.functionality.startsWith(recursiveReferenceFunctionalityPrefix)
  );
}

/**
 * Converts JSON Schema 7 to OpenAPI Schema 3.0
 *
 * @param options.preserveConstraints - Also keep `minItems`, `maxItems`,
 * `minimum`, `maximum`, `maxLength` and `pattern`. Tool parameters set it, so
 * the model sees the limits of a tool's input. Response schemas do not: Gemini
 * can reject a response schema with many such constraints as too complex.
 */
export function convertJSONSchemaToOpenAPISchema(
  jsonSchema: JSONSchema7Definition | undefined,
  isRoot = true,
  { preserveConstraints = false }: { preserveConstraints?: boolean } = {},
): unknown {
  // Bound the input too, including metadata copied while resolving references.
  consumeSchemaBudget(jsonSchema, {
    nodes: maxSchemaNodes,
    size: maxSchemaSize,
  });

  const rootSchema =
    typeof jsonSchema === 'object'
      ? (jsonSchema as JSONSchema7WithDefinitions)
      : undefined;

  return convertJSONSchemaDefinition(jsonSchema, isRoot, {
    definitions: rootSchema?.definitions,
    dollarDefinitions: rootSchema?.$defs,
    resolvingReferences: new Set(),
    budget: { nodes: maxSchemaNodes, size: maxSchemaSize },
    depth: 0,
    preserveConstraints,
  });
}

function convertJSONSchemaDefinition(
  jsonSchema: JSONSchema7Definition | undefined,
  isRoot: boolean,
  referenceContext: ReferenceContext,
): unknown {
  if (jsonSchema == null) {
    return undefined;
  }

  // Every visit is charged, even when the same definition was already expanded.
  // Reserve space for emitted schema keywords and container punctuation.
  referenceContext.budget.nodes--;
  referenceContext.budget.size -= 128;
  checkSchemaBudget(referenceContext.budget, referenceContext.depth);
  referenceContext = {
    ...referenceContext,
    depth: referenceContext.depth + 1,
  };

  if (typeof jsonSchema === 'boolean') {
    return { type: 'boolean', properties: {} };
  }

  consumeSchemaBudget(
    [
      jsonSchema.$ref,
      jsonSchema.type,
      jsonSchema.description,
      jsonSchema.required,
      jsonSchema.format,
      jsonSchema.const,
      jsonSchema.enum,
      jsonSchema.minLength,
      ...(referenceContext.preserveConstraints
        ? [
            jsonSchema.minItems,
            jsonSchema.maxItems,
            jsonSchema.minimum,
            jsonSchema.maximum,
            jsonSchema.maxLength,
            jsonSchema.pattern,
          ]
        : []),
    ],
    referenceContext.budget,
  );

  if (jsonSchema.$ref != null) {
    return convertJSONSchemaReference({
      jsonSchema,
      reference: jsonSchema.$ref,
      isRoot,
      referenceContext,
    });
  }

  // Handle empty object schemas: undefined at root, preserved when nested
  if (isEmptyObjectSchema(jsonSchema)) {
    if (isRoot) {
      return undefined;
    }

    if (jsonSchema.description) {
      return { type: 'object', description: jsonSchema.description };
    }
    return { type: 'object' };
  }

  const {
    type,
    description,
    required,
    properties,
    items,
    allOf,
    anyOf,
    oneOf,
    format,
    const: constValue,
    minLength,
    enum: enumValues,
  } = jsonSchema;

  const result: Record<string, unknown> = {};

  if (description) result.description = description;
  if (required) result.required = required;
  if (format) result.format = format;

  // Handle type
  if (type) {
    if (Array.isArray(type)) {
      const hasNull = type.includes('null');
      const nonNullTypes = type.filter(t => t !== 'null');

      if (nonNullTypes.length === 0) {
        // Only null type
        result.type = 'null';
      } else if (nonNullTypes.length === 1) {
        // A single type stays a plain node so sibling keywords (items,
        // format, ...) remain valid: Gemini rejects fields beside anyOf and
        // items on a non-array node.
        result.type = nonNullTypes[0];
        if (hasNull) {
          result.nullable = true;
        }
      } else {
        // Multiple non-null types: use anyOf. Type-specific keywords
        // (items, format, ...) still land beside it, which Gemini rejects;
        // splitting them per branch is not handled yet.
        result.anyOf = nonNullTypes.map(t => ({ type: t }));
        if (hasNull) {
          result.nullable = true;
        }
      }
    } else {
      result.type = type;
    }
  }

  const values =
    enumValues ?? (constValue !== undefined ? [constValue] : undefined);

  if (values !== undefined) {
    addEnumToSchema({ values, type, result });
  }

  if (properties != null) {
    result.properties = Object.entries(properties).reduce(
      (acc, [key, value]) => {
        consumeSchemaBudget(key, referenceContext.budget);
        acc[key] = convertJSONSchemaDefinition(value, false, referenceContext);
        return acc;
      },
      {} as Record<string, unknown>,
    );
  }

  if (items) {
    result.items = Array.isArray(items)
      ? items.map(item =>
          convertJSONSchemaDefinition(item, false, referenceContext),
        )
      : convertJSONSchemaDefinition(items, false, referenceContext);
  }

  if (allOf) {
    result.allOf = allOf.map(item =>
      convertJSONSchemaDefinition(item, false, referenceContext),
    );
  }
  if (anyOf) {
    // Handle cases where anyOf includes a null type
    if (
      anyOf.some(
        schema => typeof schema === 'object' && schema?.type === 'null',
      )
    ) {
      const nonNullSchemas = anyOf.filter(
        schema => !(typeof schema === 'object' && schema?.type === 'null'),
      );

      if (nonNullSchemas.length === 1) {
        // If there's only one non-null schema, convert it and make it nullable
        const converted = convertJSONSchemaDefinition(
          nonNullSchemas[0],
          false,
          referenceContext,
        );
        if (typeof converted === 'object') {
          result.nullable = true;
          Object.assign(result, converted);
        }
      } else {
        // If there are multiple non-null schemas, keep them in anyOf
        result.anyOf = nonNullSchemas.map(item =>
          convertJSONSchemaDefinition(item, false, referenceContext),
        );
        result.nullable = true;
      }
    } else {
      result.anyOf = anyOf.map(item =>
        convertJSONSchemaDefinition(item, false, referenceContext),
      );
    }
  }
  if (oneOf) {
    result.oneOf = oneOf.map(item =>
      convertJSONSchemaDefinition(item, false, referenceContext),
    );
  }

  if (minLength !== undefined) {
    result.minLength = minLength;
  }

  if (referenceContext.preserveConstraints) {
    addConstraintsToSchema({ jsonSchema, result });
  }

  return result;
}

/**
 * Copies the constraints that Google's schema format supports besides
 * `minLength`. A constraint is only copied to a node of its own type: Vertex AI
 * rejects other fields beside `anyOf`, which is what a node with several types
 * converts to. Counts must be integers, because Gemini rejects other numbers.
 *
 * The node can already have a constraint from a nullable `anyOf` branch that
 * was merged into it. Both apply, so the stricter one is kept.
 */
function addConstraintsToSchema({
  jsonSchema,
  result,
}: {
  jsonSchema: JSONSchema7;
  result: Record<string, unknown>;
}): void {
  const { minItems, maxItems, minimum, maximum, maxLength, pattern } =
    jsonSchema;

  const setLowerLimit = (key: string, value: number) => {
    const current = result[key];
    result[key] =
      typeof current === 'number' ? Math.max(current, value) : value;
  };
  const setUpperLimit = (key: string, value: number) => {
    const current = result[key];
    result[key] =
      typeof current === 'number' ? Math.min(current, value) : value;
  };

  switch (result.type) {
    case 'array': {
      if (isCount(minItems)) setLowerLimit('minItems', minItems);
      if (isCount(maxItems)) setUpperLimit('maxItems', maxItems);
      break;
    }
    case 'number':
    case 'integer': {
      if (isBound(minimum)) setLowerLimit('minimum', minimum);
      if (isBound(maximum)) setUpperLimit('maximum', maximum);
      break;
    }
    case 'string': {
      if (isCount(maxLength)) setUpperLimit('maxLength', maxLength);
      if (typeof pattern === 'string') result.pattern ??= pattern;
      break;
    }
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Zod 4 gives every integer the range of safe integers. Such a bound limits
 * nothing that a model would write, so it is left out.
 */
function isBound(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) < Number.MAX_SAFE_INTEGER
  );
}

function checkSchemaBudget(
  budget: ReferenceContext['budget'],
  depth: number,
): void {
  if (budget.nodes < 0 || budget.size < 0 || depth > maxSchemaDepth) {
    throw new UnsupportedFunctionalityError({
      functionality: 'JSON Schema conversion exceeding resource limits',
      message:
        'Google schema conversion exceeded its node, size, or depth limit.',
    });
  }
}

function consumeSchemaBudget(
  value: unknown,
  budget: ReferenceContext['budget'],
  depth = 0,
): void {
  if (value === undefined) {
    return;
  }

  budget.nodes--;
  // A JSON string can require six characters per UTF-16 code unit when escaped.
  // Other values reserve room for numbers, delimiters, and separators.
  budget.size -= typeof value === 'string' ? value.length * 6 + 2 : 32;
  checkSchemaBudget(budget, depth);

  if (Array.isArray(value)) {
    for (const item of value) {
      consumeSchemaBudget(item, budget, depth + 1);
    }
  } else if (value !== null && typeof value === 'object') {
    for (const key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        consumeSchemaBudget(key, budget, depth + 1);
        consumeSchemaBudget(
          (value as Record<string, unknown>)[key],
          budget,
          depth + 1,
        );
      }
    }
  }
}

type EnumValues = NonNullable<JSONSchema7['enum']>;
type EnumType = 'string' | 'number' | 'integer' | 'boolean';
type GoogleEnumSchema = {
  type?: JSONSchema7['type'];
  enum?: JSONSchema7['enum'];
  format?: JSONSchema7['format'];
  anyOf?: JSONSchema7['anyOf'];
  nullable?: boolean;
};

function addEnumToSchema({
  values,
  type,
  result,
}: {
  values: EnumValues;
  type: JSONSchema7['type'];
  result: GoogleEnumSchema;
}) {
  const nullable =
    (Array.isArray(type) && type.includes('null')) ||
    (type === undefined && values.includes(null));

  // Gemini uses nullable instead of a null enum member.
  const enumValues = nullable ? values.filter(value => value !== null) : values;

  if (values.length > 0 && values.every(value => value === null)) {
    const typeAllowsNull =
      type === undefined ||
      type === 'null' ||
      (Array.isArray(type) && type.includes('null'));

    if (typeAllowsNull) {
      result.type = 'null';
      if (Array.isArray(type)) {
        delete result.anyOf;
      }
      return;
    }
  }

  const enumType = getEnumType({ values: enumValues, type });

  if (enumType === undefined) {
    throw new UnsupportedFunctionalityError({
      functionality: 'JSON Schema enum with mixed or unsupported values',
      message:
        'Google does not support this JSON Schema enum. Enum values must share one supported primitive type and match the schema type.',
    });
  }

  result.type = enumType;

  // The earlier type-array conversion created anyOf. The enum gives us one
  // concrete value type, so store that type directly.
  if (Array.isArray(type)) {
    delete result.anyOf;
  }

  if (nullable) {
    result.nullable = true;
  }

  if (enumType === 'string') {
    result.enum = enumValues;
  } else {
    result.format = 'enum';
    result.enum = enumValues.map(String);
  }
}

function getEnumType({
  values,
  type,
}: {
  values: EnumValues;
  type: JSONSchema7['type'];
}): EnumType | undefined {
  if (values.length === 0) {
    return undefined;
  }

  const typeAllows = (enumType: EnumType) =>
    type === undefined ||
    type === enumType ||
    (Array.isArray(type) && type.includes(enumType));

  if (
    typeAllows('string') &&
    values.every(value => typeof value === 'string')
  ) {
    return 'string';
  }

  if (
    (typeAllows('number') || typeAllows('integer')) &&
    values.every(value => typeof value === 'number' && Number.isFinite(value))
  ) {
    if (typeAllows('number')) {
      return 'number';
    }

    if (values.every(value => Number.isInteger(value))) {
      return 'integer';
    }
  }

  if (
    typeAllows('boolean') &&
    values.every(value => typeof value === 'boolean')
  ) {
    return 'boolean';
  }

  return undefined;
}

function convertJSONSchemaReference({
  jsonSchema,
  reference,
  isRoot,
  referenceContext,
}: {
  jsonSchema: JSONSchema7;
  reference: string;
  isRoot: boolean;
  referenceContext: ReferenceContext;
}): unknown {
  const { definition, referenceKey } = getReferencedDefinition(
    reference,
    referenceContext,
  );

  if (referenceContext.resolvingReferences.has(referenceKey)) {
    throw new UnsupportedFunctionalityError({
      functionality: `${recursiveReferenceFunctionalityPrefix} ${reference}`,
      message:
        'Google schema conversion does not support recursive JSON Schema references.',
    });
  }

  const resolvingReferences = new Set(referenceContext.resolvingReferences);
  resolvingReferences.add(referenceKey);

  // Inline references instead of emitting Google's `ref` / `defs` fields.
  // Those fields are supported by Vertex AI's Schema representation but are
  // rejected by the Gemini Developer API representation used by this shared
  // converter.
  const { $ref: _reference, ...siblingSchema } = jsonSchema;
  const resolvedSchema =
    typeof definition === 'boolean'
      ? definition
        ? siblingSchema
        : false
      : { ...definition, ...siblingSchema };

  return convertJSONSchemaDefinition(resolvedSchema, isRoot, {
    ...referenceContext,
    resolvingReferences,
  });
}

function getReferencedDefinition(
  reference: string,
  referenceContext: ReferenceContext,
): {
  definition: JSONSchema7Definition;
  referenceKey: string;
} {
  const definitionSources = [
    {
      prefix: '#/$defs/',
      definitions: referenceContext.dollarDefinitions,
    },
    {
      prefix: '#/definitions/',
      definitions: referenceContext.definitions,
    },
  ];

  const source = definitionSources.find(({ prefix }) =>
    reference.startsWith(prefix),
  );
  const encodedDefinitionName = source
    ? reference.slice(source.prefix.length)
    : undefined;

  if (
    source == null ||
    encodedDefinitionName == null ||
    encodedDefinitionName.length === 0 ||
    encodedDefinitionName.includes('/')
  ) {
    throwUnsupportedReference(reference);
  }

  let decodedDefinitionName: string;
  try {
    decodedDefinitionName = decodeURIComponent(encodedDefinitionName);
  } catch {
    throwUnsupportedReference(reference);
  }

  if (
    decodedDefinitionName.includes('/') ||
    /~(?![01])/u.test(decodedDefinitionName) ||
    source.definitions == null
  ) {
    throwUnsupportedReference(reference);
  }

  const definitionName = decodedDefinitionName.replace(/~[01]/g, match =>
    match === '~1' ? '/' : '~',
  );

  if (
    !Object.prototype.hasOwnProperty.call(source.definitions, definitionName)
  ) {
    throwUnsupportedReference(reference);
  }

  return {
    definition: source.definitions[definitionName],
    referenceKey: `${source.prefix}${definitionName}`,
  };
}

function throwUnsupportedReference(reference: string): never {
  throw new UnsupportedFunctionalityError({
    functionality: `JSON Schema reference: ${reference}`,
    message:
      'Google schema conversion only supports references to direct children of root-level $defs or definitions.',
  });
}

function isEmptyObjectSchema(jsonSchema: JSONSchema7Definition): boolean {
  return (
    jsonSchema != null &&
    typeof jsonSchema === 'object' &&
    jsonSchema.type === 'object' &&
    (jsonSchema.properties == null ||
      Object.keys(jsonSchema.properties).length === 0) &&
    !jsonSchema.additionalProperties
  );
}
