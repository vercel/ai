import {
  type JSONSchema7,
  type SharedV3Warning,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import {
  hasCircularSchemaReference,
  isRecord,
} from './has-circular-schema-reference';
import {
  getConstraintDescription,
  SUPPORTED_STRING_FORMATS,
} from './sanitize-json-schema';

// Strict tools accept string lengths and simple patterns, unlike the
// output_config.format sanitizer. Only relax constraints Claude rejects.
const UNSUPPORTED_LIMITS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'not',
] satisfies (keyof JSONSchema7)[];

function unsupportedPattern(pattern: string): boolean {
  // Backreferences, word boundaries, Unicode properties and special groups
  // other than (?:...). Ignore escaped backslashes.
  return /\\[1-9bp]|\(\?(?!:)/i.test(pattern.replace(/\\\\/g, ''));
}

/** Prepare the provider copy only. Local validation must use the original schema. */
export function prepareStrictToolSchema({
  inputSchema,
  toolName,
  warnings,
  rejectsCustomKeywords = false,
}: {
  inputSchema: JSONSchema7;
  toolName: string;
  warnings: SharedV3Warning[];
  rejectsCustomKeywords?: boolean;
}): JSONSchema7 {
  const changed = new Set<string>();

  function unsupported(reason: string): never {
    throw new UnsupportedFunctionalityError({
      functionality: `tools.${toolName}.strict`,
      message: `Cannot use strict mode for tool "${toolName}". ${reason}`,
    });
  }

  if (hasCircularSchemaReference(inputSchema)) {
    unsupported('The schema contains a recursive reference.');
  }

  function visit(value: unknown, inAllOf = false): unknown {
    if (!isRecord(value)) return value;

    const node = { ...value };
    if (
      node.additionalProperties === true ||
      isRecord(node.additionalProperties) ||
      (isRecord(node.patternProperties) &&
        Object.keys(node.patternProperties).length > 0)
    ) {
      unsupported(
        'Strict tools cannot represent maps. Define named properties or disable strict mode.',
      );
    }

    // Closing an allOf branch would exclude keys declared by its siblings.
    const standalone =
      !inAllOf &&
      node.$ref == null &&
      node.allOf == null &&
      node.anyOf == null &&
      node.oneOf == null;
    const isObject =
      node.type === 'object' ||
      (Array.isArray(node.type) && node.type.includes('object'));
    if (
      standalone &&
      node.additionalProperties == null &&
      (isObject || isRecord(node.properties))
    ) {
      // An explicit empty properties list at the root is a no-argument tool.
      if (
        !isRecord(node.properties) ||
        (value !== inputSchema && Object.keys(node.properties).length === 0)
      ) {
        unsupported(
          'Strict tools cannot represent free-form objects. Define named properties or disable strict mode.',
        );
      }
      node.additionalProperties = false;
    }

    // Walk only schema positions. Names and literal values (e.g. in const,
    // enum or default) can themselves look like JSON Schema keywords.
    for (const key of ['properties', 'definitions', '$defs']) {
      const entries = node[key];
      if (isRecord(entries)) {
        node[key] = Object.fromEntries(
          Object.entries(entries).map(([name, child]) => [name, visit(child)]),
        );
      }
    }
    if (isRecord(node.items)) node.items = visit(node.items);
    for (const key of ['items', 'allOf', 'anyOf', 'oneOf']) {
      const children = node[key];
      if (Array.isArray(children)) {
        node[key] = children.map(child => visit(child, key === 'allOf'));
      }
    }

    if (rejectsCustomKeywords) {
      for (const key of Object.keys(node)) {
        if (key === 'nullable' || key.startsWith('x-')) {
          changed.add(key);
          delete node[key];
        }
      }
    }

    // Claude already accepts constraints alongside a fixed set of values.
    if (node.enum != null || node.const !== undefined) return node;

    const limits: Record<string, unknown> = {};
    function move(key: string) {
      if (node[key] == null) return;
      limits[key] = node[key];
      delete node[key];
      changed.add(key);
    }
    for (const key of UNSUPPORTED_LIMITS) move(key);
    if (typeof node.minItems === 'number' && node.minItems > 1)
      move('minItems');
    if (typeof node.pattern === 'string' && unsupportedPattern(node.pattern))
      move('pattern');
    if (
      typeof node.format === 'string' &&
      !SUPPORTED_STRING_FORMATS.has(node.format)
    )
      move('format');

    const description = getConstraintDescription(limits);
    if (description != null) {
      node.description =
        node.description == null
          ? description
          : `${node.description}\n${description}`;
    }
    return node;
  }

  const schema = visit(inputSchema) as JSONSchema7;
  if (changed.size > 0) {
    warnings.push({
      type: 'compatibility',
      feature: `tools.${toolName}.inputSchema`,
      details: `Claude cannot enforce these strict tool keywords: ${[...changed].join(', ')}. Validate tool inputs locally using Zod or the validate option of jsonSchema().`,
    });
  }
  return schema;
}
