import type {
  JSONSchema7,
  JSONSchema7Definition,
  LanguageModelV3FunctionTool,
  SharedV3Warning,
} from '@ai-sdk/provider';

const SUPPORTED_STRING_FORMATS = new Set([
  'date-time',
  'time',
  'date',
  'duration',
  'email',
  'hostname',
  'uri',
  'ipv4',
  'ipv6',
  'uuid',
]);

const NUMERIC_LIMITS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
] as const;

const STRICT_TOOL_LIMITS = [...NUMERIC_LIMITS, 'minItems', 'maxItems'] as const;

const DESCRIPTION_CONSTRAINT_KEYS = [
  ...NUMERIC_LIMITS,
  'minLength',
  'maxLength',
  'pattern',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'not',
] satisfies Array<keyof JSONSchema7>;

// Claude 5.6 strict tools support string lengths and patterns, unlike
// output_config.format. Only change the provider copy of the schema.
export function prepareStrictToolSchema(
  tool: LanguageModelV3FunctionTool,
  warnings: SharedV3Warning[],
): JSONSchema7 {
  const changed = new Set<string>();

  function visit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(visit);
    if (!isPlainObject(value)) return value;

    const node = { ...value };
    // Only visit schema positions. Literal data and property names can
    // themselves contain keywords such as "minimum".
    for (const key of ['properties', 'definitions', '$defs']) {
      const entries = node[key];
      if (isPlainObject(entries)) {
        node[key] = Object.fromEntries(
          Object.entries(entries).map(([name, child]) => [name, visit(child)]),
        );
      }
    }
    for (const key of ['items', 'anyOf', 'oneOf', 'allOf']) {
      if (node[key] != null) node[key] = visit(node[key]);
    }

    // Claude accepts limits alongside a fixed set of values.
    if (node.enum != null || node.const !== undefined) return node;

    const limits: Record<string, unknown> = {};
    for (const key of STRICT_TOOL_LIMITS) {
      if (node[key] == null) continue;
      if (key === 'minItems' && (node[key] === 0 || node[key] === 1)) continue;
      limits[key] = node[key];
      delete node[key];
      changed.add(key);
    }
    const description = getConstraintDescription(limits);
    if (description != null) {
      node.description =
        node.description == null
          ? description
          : `${node.description}\n${description}`;
    }
    return node;
  }

  const schema = visit(tool.inputSchema) as JSONSchema7;
  if (changed.size > 0) {
    warnings.push({
      type: 'compatibility',
      feature: `tools.${tool.name}.inputSchema`,
      details: `Claude cannot enforce these strict tool limits: ${[...changed].join(', ')}. Validate tool inputs locally using Zod or the validate option of jsonSchema().`,
    });
  }
  return schema;
}

/**
 * Removes JSON Schema keywords that Anthropic rejects in
 * `output_config.format.schema`.
 *
 * The full original schema is still used by AI SDK result validation. This
 * only relaxes the schema sent to Anthropic's constrained decoder.
 */
export function sanitizeJsonSchema(schema: JSONSchema7): JSONSchema7 {
  return sanitizeSchema(schema) as JSONSchema7;
}

function sanitizeDefinition(
  definition: JSONSchema7Definition,
): JSONSchema7Definition {
  if (typeof definition === 'boolean' || !isPlainObject(definition)) {
    return definition;
  }

  return sanitizeSchema(definition as JSONSchema7);
}

function sanitizeSchema(schema: JSONSchema7): JSONSchema7 {
  const result: JSONSchema7 = {};

  // Keep the definitions next to a `$ref` so a top-level reference still
  // resolves (e.g. `{ $ref: '#/definitions/Answer', definitions: {...} }`).
  if (schema.$ref != null) {
    return { $ref: schema.$ref, ...sanitizeSchemaDefinitions(schema) };
  }

  if (schema.$schema != null) {
    result.$schema = schema.$schema;
  }

  if (schema.$id != null) {
    result.$id = schema.$id;
  }

  if (schema.title != null) {
    result.title = schema.title;
  }

  if (schema.description != null) {
    result.description = schema.description;
  }

  if (schema.default !== undefined) {
    result.default = schema.default;
  }

  if (schema.const !== undefined) {
    result.const = schema.const;
  }

  if (schema.enum != null) {
    result.enum = schema.enum;
  }

  if (schema.type != null) {
    result.type = schema.type;
  }

  if (schema.anyOf != null) {
    result.anyOf = schema.anyOf.map(sanitizeDefinition);
  } else if (schema.oneOf != null) {
    result.anyOf = schema.oneOf.map(sanitizeDefinition);
  }

  if (schema.allOf != null) {
    result.allOf = schema.allOf.map(sanitizeDefinition);
  }

  Object.assign(result, sanitizeSchemaDefinitions(schema));

  if (schema.type === 'object' || schema.properties != null) {
    if (schema.properties != null) {
      result.properties = Object.fromEntries(
        Object.entries(schema.properties).map(([name, definition]) => [
          name,
          sanitizeDefinition(definition),
        ]),
      );
    }

    result.additionalProperties = false;

    if (schema.required != null) {
      result.required = schema.required;
    }
  }

  if (schema.items != null) {
    result.items = Array.isArray(schema.items)
      ? schema.items.map(sanitizeDefinition)
      : sanitizeDefinition(schema.items);
  }

  if (
    typeof schema.format === 'string' &&
    SUPPORTED_STRING_FORMATS.has(schema.format)
  ) {
    result.format = schema.format;
  }

  const constraintDescription = getConstraintDescription(schema);
  if (constraintDescription != null) {
    result.description =
      result.description == null
        ? constraintDescription
        : `${result.description}\n${constraintDescription}`;
  }

  return result;
}

function sanitizeSchemaDefinitions(schema: JSONSchema7): Pick<
  JSONSchema7,
  'definitions'
> & {
  $defs?: Record<string, JSONSchema7Definition>;
} {
  const { $defs } = schema as { $defs?: Record<string, JSONSchema7Definition> };
  const sanitizeAll = (definitions: Record<string, JSONSchema7Definition>) =>
    Object.fromEntries(
      Object.entries(definitions).map(([name, definition]) => [
        name,
        sanitizeDefinition(definition),
      ]),
    );

  return {
    ...(schema.definitions != null && {
      definitions: sanitizeAll(schema.definitions),
    }),
    ...($defs != null && { $defs: sanitizeAll($defs) }),
  };
}

function getConstraintDescription(schema: JSONSchema7): string | undefined {
  const descriptions = DESCRIPTION_CONSTRAINT_KEYS.flatMap(key => {
    const value = schema[key];

    if (value == null || value === false) {
      return [];
    }

    return `${formatConstraintName(key)}: ${formatConstraintValue(value)}`;
  });

  if (
    typeof schema.format === 'string' &&
    !SUPPORTED_STRING_FORMATS.has(schema.format)
  ) {
    descriptions.push(`format: ${schema.format}`);
  }

  return descriptions.length === 0 ? undefined : `${descriptions.join('; ')}.`;
}

function formatConstraintName(key: string): string {
  return key.replace(/[A-Z]/g, match => ` ${match.toLowerCase()}`);
}

function formatConstraintValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  return JSON.stringify(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
