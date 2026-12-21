import type {
  JSONSchema7,
  JSONSchema7Definition,
  LanguageModelV3FunctionTool,
  SharedV3Warning,
} from '@ai-sdk/provider';
import { resolveSchemaPointer } from './has-circular-schema-reference';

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

// Ignore escaped literals when checking for backreferences, word boundaries,
// Unicode properties and special groups other than (?:...).
function supportsStrictPattern(pattern: string): boolean {
  return !/\\[1-9bp]|\(\?(?!:)/i.test(pattern.replace(/\\\\|\\\(/g, ''));
}

type StrictToolContext = {
  changed: Set<string>;
  openObjects: [JSONSchema7, JSONSchema7][];
  sharedObjectSchemas: Set<unknown>;
};

export function prepareStrictToolSchema(
  tool: LanguageModelV3FunctionTool,
  warnings: SharedV3Warning[],
): JSONSchema7 {
  const context: StrictToolContext = {
    changed: new Set(),
    openObjects: [],
    sharedObjectSchemas: new Set(),
  };
  const { changed, openObjects, sharedObjectSchemas } = context;
  const schema = sanitizeSchema(tool.inputSchema, context);

  // Composed schemas describe the same object. Closing a branch in isolation
  // would forbid keys declared by its parent or siblings. Follow only branches
  // and references, since properties and array items describe separate values.
  for (const node of sharedObjectSchemas) {
    if (!isPlainObject(node)) continue;
    if (typeof node.$ref === 'string') {
      sharedObjectSchemas.add(
        resolveSchemaPointer(tool.inputSchema, node.$ref),
      );
    }
    for (const branches of [node.allOf, node.anyOf, node.oneOf]) {
      if (!Array.isArray(branches)) continue;
      for (const branch of branches) sharedObjectSchemas.add(branch);
    }
  }
  let closesMap = false;
  for (const [source, target] of openObjects) {
    if (
      sharedObjectSchemas.has(source) ||
      source.anyOf ||
      source.oneOf ||
      source.$ref
    ) {
      continue;
    }
    target.additionalProperties = false;
    changed.add('additionalProperties');
    if (Object.keys(source.properties ?? {}).length === 0) {
      closesMap = true;
    }
  }

  if (changed.size > 0) {
    warnings.push({
      type: 'compatibility',
      feature: `tools.${tool.name}.inputSchema`,
      details:
        `Claude 5.6 strict mode adjusted these schema keywords: ${[...changed].join(', ')}. ` +
        (closesMap
          ? 'Maps and free-form objects without named properties can only return {}. '
          : '') +
        'Validate tool inputs locally using Zod or the validate option of jsonSchema().',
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
  return sanitizeSchema(schema);
}

function sanitizeSchema(
  schema: JSONSchema7,
  strictTool?: StrictToolContext,
): JSONSchema7 {
  function sanitizeDefinition(
    definition: JSONSchema7Definition,
  ): JSONSchema7Definition {
    return isPlainObject(definition)
      ? sanitizeSchema(definition, strictTool)
      : definition;
  }

  const result: JSONSchema7 = {};

  // Keep the definitions next to a `$ref` so a top-level reference still
  // resolves (e.g. `{ $ref: '#/definitions/Answer', definitions: {...} }`).
  if (schema.$ref != null) {
    if (!strictTool) {
      return {
        $ref: schema.$ref,
        ...sanitizeSchemaDefinitions(schema, sanitizeDefinition),
      };
    }
    result.$ref = schema.$ref;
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

  Object.assign(result, sanitizeSchemaDefinitions(schema, sanitizeDefinition));

  const isObject = schema.type === 'object' || schema.properties != null;
  if (
    isObject ||
    (strictTool &&
      (schema.additionalProperties != null ||
        (Array.isArray(schema.type) && schema.type.includes('object'))))
  ) {
    if (schema.properties != null) {
      result.properties = Object.fromEntries(
        Object.entries(schema.properties).map(([name, definition]) => [
          name,
          sanitizeDefinition(definition),
        ]),
      );
    }

    if (strictTool && schema.additionalProperties !== false) {
      strictTool.openObjects.push([schema, result]);
    } else {
      result.additionalProperties = false;
    }
  }

  // A strict tool's union branch can require properties declared by its parent.
  if ((isObject || strictTool) && schema.required != null) {
    result.required = schema.required;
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

  if (strictTool) {
    if (
      schema.allOf ||
      ((schema.anyOf || schema.oneOf || schema.$ref) &&
        (schema.required?.length ||
          Object.keys(schema.properties ?? {}).length))
    ) {
      strictTool.sharedObjectSchemas.add(schema);
    }
    preserveStrictToolConstraints(schema, result);
    for (const key of Object.keys(schema)) {
      if (!Object.prototype.hasOwnProperty.call(result, key)) {
        strictTool.changed.add(key);
      }
    }
  }

  const constraintDescription = getConstraintDescription(schema, result);
  if (constraintDescription != null) {
    result.description =
      result.description == null
        ? constraintDescription
        : `${result.description}\n${constraintDescription}`;
  }

  return result;
}

// Strict tools accept more constraints than output_config.format.
function preserveStrictToolConstraints(
  schema: JSONSchema7,
  result: JSONSchema7,
) {
  if (schema.examples != null) result.examples = schema.examples;
  if (schema.minLength != null) result.minLength = schema.minLength;
  if (schema.maxLength != null) result.maxLength = schema.maxLength;
  if (schema.pattern != null && supportsStrictPattern(schema.pattern)) {
    result.pattern = schema.pattern;
  }
  if (schema.minItems === 0 || schema.minItems === 1) {
    result.minItems = schema.minItems;
  }
  // Claude accepts bounds alongside a fixed set of values.
  if (schema.enum != null || schema.const !== undefined) {
    for (const key of [...NUMERIC_LIMITS, 'minItems', 'maxItems'] as const) {
      if (schema[key] != null) result[key] = schema[key];
    }
  }
}

function sanitizeSchemaDefinitions(
  schema: JSONSchema7,
  sanitizeDefinition: (
    definition: JSONSchema7Definition,
  ) => JSONSchema7Definition,
): Pick<JSONSchema7, 'definitions'> & {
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

function getConstraintDescription(
  schema: JSONSchema7,
  result: JSONSchema7,
): string | undefined {
  const descriptions = DESCRIPTION_CONSTRAINT_KEYS.flatMap(key => {
    const value = schema[key];

    if (value == null || value === false || result[key] != null) {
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
