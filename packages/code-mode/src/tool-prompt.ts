import { isRecord } from '@ai-sdk/provider-utils';
import { asSchema } from 'ai';
import type { CodeModeToolSet } from './types.js';

type JsonSchema = Record<string, unknown>;

interface SchemaContext {
  root: JsonSchema;
  activeRefs: Set<string>;
  depth: number;
  canVisit: () => boolean;
  expansions: number;
  charge: (length: number) => void;
  aliases?: {
    offset: number;
    types: Map<string, { name: string; type: string }>;
  };
}

// Measured in JavaScript string units, including instructions, declarations,
// comments and examples. Leave room for wide, unshared schemas.
const MAX_CATALOG_LENGTH = 96 * 1024;
const catalogLimitExceeded = new Error('Code mode catalog size limit exceeded');
const MAX_SCHEMA_DEPTH = 8;
const MAX_SCHEMA_VISITS = 16_384;
const MAX_SCHEMA_EXPANSIONS = 1024;
const MAX_COMPACT_OBJECT_TYPE_LENGTH = 120;

export function buildCodeModeToolDescription(
  tools: CodeModeToolSet,
  toolDiscovery: 'description' | 'conversation' = 'description',
): string {
  const sections = [
    'Execute code-mode TypeScript in an isolated sandbox.',
    '',
    'Put the full program in `js`; top-level `await`/`return` work. Return a JSON-serializable result.',
    'Call host tools only as async `tools.name(input)`; await each or use `Promise.all` for independent calls.',
    toolDiscovery === 'description'
      ? 'Use exact names/types below. `JSON.parse`/`JSON.stringify` are available.'
      : 'Use exact names/types from the latest capability update. `JSON.parse`/`JSON.stringify` are available.',
    'Fetch: `fetch` is not available.',
  ];

  if (toolDiscovery === 'conversation') {
    sections.push(
      '',
      'Tools:',
      'The current host-tool API is provided in "Code mode capability update" user messages. Follow the latest catalog and ignore earlier catalogs.',
    );
    return sections.join('\n');
  }

  sections.push('', 'Tools:');
  return renderToolCatalog(tools, sections.join('\n'));
}

export function buildCodeModeToolCatalogMessage(
  tools: CodeModeToolSet,
): string {
  const sections = [
    'Code mode capability update.',
    '',
    'This catalog replaces all previous code mode capability catalogs. Only the tools listed below are currently available through `tools`.',
    '',
    'Tools:',
  ];
  return renderToolCatalog(tools, sections.join('\n'));
}

// Stop expanding large intermediate values early. The final length check
// also accounts for escaping, indentation, separators and Markdown.
function sizeGuard(remaining: number) {
  return (length: number) => {
    remaining -= length;
    if (remaining < 0) throw catalogLimitExceeded;
  };
}

function renderToolCatalog(tools: CodeModeToolSet, prefix: string): string {
  const entries = Object.entries(tools);
  if (entries.length === 0) {
    return prefix + '\nNo host tools. Do not call `tools.*`.';
  }

  const start = prefix + '\n```ts\n';
  const declaration = 'declare const tools: {\n';
  const end = '};\n```';
  const omitted = '  // Additional tools omitted.\n';
  let remaining =
    MAX_CATALOG_LENGTH -
    start.length -
    declaration.length -
    end.length -
    omitted.length;

  // Reserve a complete signature for each tool before expanding any schemas.
  const signatures = new Map<string, string>();
  for (const [name] of entries) {
    if (name.length > remaining) continue;
    const signature = toolSignature(name, 'unknown', 'unknown');
    if (signature.length > remaining) continue;
    signatures.set(name, signature);
    remaining -= signature.length;
  }
  const incomplete = signatures.size !== entries.length;
  if (!incomplete) remaining += omitted.length;

  const aliases: string[] = [];
  function renderType(schema: JsonSchema | undefined): string {
    if (!schema) return 'unknown';
    const limit = remaining + 'unknown'.length;
    const rendered = schemaToType(schema, limit, aliases.length);
    if (!rendered) return 'unknown';
    aliases.push(...rendered.aliases);
    remaining = limit - rendered.length;
    return rendered.type;
  }

  for (const name of signatures.keys()) {
    const tool = tools[name]!;
    const input = renderType(resolveInputSchema(tool));
    const output = renderType(resolveOutputSchema(tool));
    signatures.set(name, toolSignature(name, input, output));
  }

  const lines = [start, ...aliases, declaration];
  for (const [name, signature] of signatures) {
    const tool = tools[name]!;
    const description = firstString(tool.description, tool.title);
    if (description !== undefined && description.length <= remaining) {
      const comment = `  /** ${toComment(description)} */\n`;
      if (comment.length <= remaining) {
        lines.push(comment);
        remaining -= comment.length;
      }
    }
    lines.push(signature);
  }
  if (incomplete) lines.push(omitted);
  lines.push(end);

  const catalog = lines.join('');
  if (incomplete) return catalog;
  // Examples are optional. Never cut a call or its JSON argument in half.
  try {
    const examples = [
      '',
      '',
      'Tool call examples:',
      '```ts',
      ...renderToolExamples(entries, sizeGuard(remaining)),
      '```',
    ].join('\n');
    return catalog.length + examples.length <= MAX_CATALOG_LENGTH
      ? catalog + examples
      : catalog;
  } catch (error) {
    if (error !== catalogLimitExceeded) throw error;
    return catalog;
  }
}

function toolSignature(name: string, input: string, output: string): string {
  return `  ${formatObjectKey(name)}: (input: ${input}) => Promise<${output}>;\n`;
}

function renderToolExamples(
  toolEntries: Array<[string, CodeModeToolSet[string]]>,
  charge: (length: number) => void,
): string[] {
  if (toolEntries.length === 1) {
    const toolEntry = toolEntries[0]!;
    const projection = renderToolProjection('result', toolEntry[1], charge);
    return [
      `const result = await ${renderToolExampleCall(toolEntry, charge)};`,
      `return ${projection};`,
    ];
  }

  const variableNames = uniqueToolVariableNames(
    toolEntries.map(([toolName]) => toolName),
  );
  const calls = toolEntries.map(
    toolEntry => `  ${renderToolExampleCall(toolEntry, charge)},`,
  );
  return [
    `const [${variableNames.join(', ')}] = await Promise.all([`,
    ...calls,
    ']);',
    'return {',
    ...toolEntries.map(([toolName, tool], index) => {
      const projection = renderToolProjection(
        variableNames[index]!,
        tool,
        charge,
      );
      return `  ${formatObjectKey(toolName)}: ${projection},`;
    }),
    '};',
  ];
}

function renderToolExampleCall(
  [toolName, tool]: [string, CodeModeToolSet[string]],
  charge: (length: number) => void,
): string {
  const schema = resolveInputSchema(tool);
  const input =
    firstInputExample(tool) ??
    (schema === undefined ? {} : sampleFromSchema(schema));
  const json = JSON.stringify(input, (key, value) => {
    charge(key.length + (typeof value === 'string' ? value.length : 1));
    return value;
  });
  return `tools${formatPropertyAccess(toolName)}(${json})`;
}

function renderToolProjection(
  variableName: string,
  tool: CodeModeToolSet[string],
  charge: (length: number) => void,
): string {
  const field = firstObjectProperty(resolveOutputSchema(tool));
  if (field === undefined) {
    return variableName;
  }
  charge(field.length * 2);
  return `{ ${formatObjectKey(field)}: ${variableName}${formatPropertyAccess(field)} }`;
}

function firstObjectProperty(
  schema: JsonSchema | undefined,
): string | undefined {
  if (schema === undefined || !isRecord(schema.properties)) {
    return undefined;
  }
  return Object.entries(schema.properties).find(entry =>
    isRecord(entry[1]),
  )?.[0];
}

function resolveInputSchema(
  tool: CodeModeToolSet[string],
): JsonSchema | undefined {
  try {
    const jsonSchema = asSchema(tool.inputSchema).jsonSchema;
    if (isPromiseLike(jsonSchema) || !isRecord(jsonSchema)) {
      return undefined;
    }
    return jsonSchema;
  } catch {
    return undefined;
  }
}

function resolveOutputSchema(
  tool: CodeModeToolSet[string],
): JsonSchema | undefined {
  try {
    const outputSchema = tool.outputSchema;
    if (outputSchema === undefined) {
      return undefined;
    }
    const jsonSchema = asSchema(outputSchema).jsonSchema;
    if (isPromiseLike(jsonSchema) || !isRecord(jsonSchema)) {
      return undefined;
    }
    return jsonSchema;
  } catch {
    return undefined;
  }
}

function createSchemaContext(root: JsonSchema, limit: number): SchemaContext {
  // All branches share the visit limit, including repeated wide references.
  let visits = 0;
  return {
    root,
    activeRefs: new Set(),
    depth: 0,
    canVisit: () => ++visits <= MAX_SCHEMA_VISITS,
    charge: sizeGuard(limit),
    expansions: 0,
  };
}

function schemaToType(schema: JsonSchema, limit: number, offset: number) {
  // Keep small signatures inline. Retry large ones with shared definitions
  // before falling back to unknown for just this input or output.
  for (const useAliases of [false, true]) {
    const context = createSchemaContext(schema, limit);
    if (useAliases) context.aliases = { offset, types: new Map() };
    try {
      const type = indentType(schemaToTypeInner(schema, context), 2);
      const aliases = Array.from(
        context.aliases?.types.values() ?? [],
        entry => `type ${entry.name} = ${entry.type};\n`,
      );
      const length = aliases.reduce(
        (sum, line) => sum + line.length,
        type.length,
      );
      if (length <= limit) return { type, aliases, length };
    } catch (error) {
      if (error !== catalogLimitExceeded) throw error;
    }
  }
}

function schemaToTypeInner(schema: JsonSchema, context: SchemaContext): string {
  if (!context.canVisit() || context.depth > MAX_SCHEMA_DEPTH) {
    return 'unknown';
  }

  const expand = (part: JsonSchema) => {
    context.charge(1);
    return canExpand(context) ? schemaToTypeInner(part, context) : 'unknown';
  };

  const ref = firstString(schema.$ref);
  if (ref !== undefined) {
    const aliases = context.aliases;
    if (!aliases) return withResolvedRef(ref, context, expand, 'unknown');
    // A reference can have a different shape at the nesting limit.
    const key = `${context.depth}:${ref}`;
    const existing = aliases.types.get(key);
    if (existing) return existing.name;
    const type = withResolvedRef(ref, context, expand, 'unknown');
    if (type === 'unknown') return type;
    const name = `T${aliases.offset + aliases.types.size + 1}`;
    aliases.types.set(key, { name, type });
    return name;
  }

  const constValue = schema.const;
  if (constValue !== undefined) {
    return literalType(constValue, context);
  }

  const enumValues = asArray(schema.enum);
  if (enumValues !== undefined) {
    return union(enumValues.map(value => literalType(value, context)));
  }

  const alternatives = schemaArray(schema.oneOf) ?? schemaArray(schema.anyOf);
  const allOf = schemaArray(schema.allOf);
  const composeAlternatives =
    alternatives && canComposeParentProperties(schema, alternatives)
      ? alternatives
      : undefined;
  const composeAllOf =
    allOf &&
    (canComposeParentProperties(schema, allOf) ||
      (!isRecord(schema.properties) &&
        allOf.some(branch => !isObjectConstraint(branch))))
      ? allOf
      : undefined;
  if (composeAlternatives || composeAllOf) {
    const parts: string[] = [];
    if (
      isRecord(schema.properties) &&
      Object.keys(schema.properties).length > 0
    ) {
      parts.push(objectType(schema, context));
    }
    if (alternatives) {
      parts.push(
        composeAlternatives
          ? parenthesiseUnion(union(alternatives.map(expand)))
          : union(alternatives.map(expand)),
      );
    }
    if (allOf) {
      parts.push(
        ...allOf
          .filter(
            branch =>
              !(isRecord(schema.properties) && isObjectConstraint(branch)),
          )
          .map(branch => parenthesiseUnion(expand(branch))),
      );
    }
    return parts.join(' & ');
  }
  if (alternatives && !canUseParentProperties(schema, alternatives)) {
    return union(alternatives.map(expand));
  }
  if (allOf && !canUseParentProperties(schema, allOf)) {
    return allOf
      .map(branch => parenthesiseUnion(expand(branch)))
      .join(' & ');
  }

  const type = schema.type;
  if (Array.isArray(type)) {
    return union(type.map(part => expand({ ...schema, type: part })));
  }

  if (type === 'object' || isRecord(schema.properties)) {
    return objectType(schema, context);
  }

  if (type === 'array' || schema.items !== undefined) {
    return arrayType(schema, context);
  }

  if (type === 'string') {
    return 'string';
  }

  if (type === 'number' || type === 'integer') {
    return 'number';
  }

  if (type === 'boolean') {
    return 'boolean';
  }

  if (type === 'null') {
    return 'null';
  }

  return 'unknown';
}

// A branch such as { required: ['orderId'] } constrains the parent object's
// fields without defining a standalone type.
function isObjectConstraint(branch: JsonSchema): boolean {
  return (
    (branch.type === undefined || branch.type === 'object') &&
    branch.$ref === undefined &&
    branch.properties === undefined &&
    !isRecord(branch.additionalProperties) &&
    branch.items === undefined &&
    branch.const === undefined &&
    branch.enum === undefined &&
    branch.oneOf === undefined &&
    branch.anyOf === undefined &&
    branch.allOf === undefined
  );
}

function canUseParentProperties(
  schema: JsonSchema,
  branches: JsonSchema[],
): boolean {
  return (
    isRecord(schema.properties) &&
    branches.every(
      branch =>
        isObjectConstraint(branch) &&
        branch.additionalProperties !== false &&
        (branch.propertyNames === undefined || branch.propertyNames === true),
    )
  );
}

function branchDefinesOwnFields(branch: JsonSchema): boolean {
  return (
    (isRecord(branch.properties) &&
      Object.keys(branch.properties).length > 0) ||
    branch.$ref !== undefined ||
    schemaArray(branch.oneOf) !== undefined ||
    schemaArray(branch.anyOf) !== undefined ||
    schemaArray(branch.allOf) !== undefined
  );
}

// When branches define their own fields next to parent `properties`, the
// parent object type can be composed with the branch types using `&`,
// unless a branch could forbid the parent fields.
function canComposeParentProperties(
  schema: JsonSchema,
  branches: JsonSchema[],
): boolean {
  if (
    !isRecord(schema.properties) ||
    Object.keys(schema.properties).length === 0
  ) {
    return false;
  }
  if (!branches.some(branchDefinesOwnFields)) {
    return false;
  }
  return branches.every(
    branch =>
      branch.additionalProperties !== false &&
      (branch.propertyNames === undefined ||
        branch.propertyNames === true) &&
      branch.const === undefined &&
      branch.enum === undefined &&
      branch.items === undefined &&
      (branch.type === undefined ||
        branch.type === 'object' ||
        isRecord(branch.properties)),
  );
}

function parenthesiseUnion(type: string): string {
  let depth = 0;
  for (const char of type) {
    if (char === '{' || char === '(' || char === '[') {
      depth++;
    } else if (char === '}' || char === ')' || char === ']') {
      depth--;
    } else if (char === '|' && depth === 0) {
      return '(' + type + ')';
    }
  }
  return type;
}

function requiredProperties(parts: JsonSchema[]): Set<string> {
  return new Set(
    parts.flatMap(part => asArray(part.required)?.filter(isString) ?? []),
  );
}

function objectType(schema: JsonSchema, context: SchemaContext): string {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = requiredProperties([
    schema,
    ...(schemaArray(schema.allOf) ?? []),
  ]);
  const entries = Object.entries(properties).filter(
    (entry): entry is [string, JsonSchema] => isRecord(entry[1]),
  );

  if (entries.length === 0) {
    const additionalProperties = schema.additionalProperties;
    if (isRecord(additionalProperties)) {
      return `Record<string, ${schemaToTypeInner(additionalProperties, nextContext(context))}>`;
    }
    if (additionalProperties === true) {
      return 'Record<string, unknown>';
    }
    return '{}';
  }

  const lines = entries.flatMap(([name, value]) => {
    context.charge(name.length + 2);
    const propertyLines: string[] = [];
    const description = firstString(value.description);
    if (description !== undefined && !context.aliases) {
      context.charge(description.length);
      propertyLines.push(`  /** ${toComment(description)} */`);
    }
    propertyLines.push(
      `  ${formatObjectKey(name)}${required.has(name) ? '' : '?'}: ${indentType(
        schemaToTypeInner(value, nextContext(context)),
        2,
      )};`,
    );
    return propertyLines;
  });

  const additionalProperties = schema.additionalProperties;
  if (isRecord(additionalProperties)) {
    lines.push(
      `  [key: string]: ${schemaToTypeInner(additionalProperties, nextContext(context))};`,
    );
  } else if (additionalProperties === true) {
    lines.push('  [key: string]: unknown;');
  }

  const compact = compactObjectType(lines);
  if (compact !== undefined) {
    return compact;
  }

  return `{\n${lines.join('\n')}\n}`;
}

function arrayType(schema: JsonSchema, context: SchemaContext): string {
  const items = schema.items;
  if (Array.isArray(items)) {
    context.charge(items.length);
    return `[${items
      .map(item =>
        isRecord(item)
          ? schemaToTypeInner(item, nextContext(context))
          : 'unknown',
      )
      .join(', ')}]`;
  }
  if (isRecord(items)) {
    const itemType = schemaToTypeInner(items, nextContext(context));
    return needsParentheses(itemType) || itemType.includes('\n')
      ? `Array<${itemType}>`
      : `${itemType}[]`;
  }
  return 'unknown[]';
}

function sampleFromSchema(schema: JsonSchema): unknown {
  return sampleFromSchemaInner(
    schema,
    createSchemaContext(schema, MAX_CATALOG_LENGTH),
  );
}

function objectSample(
  schema: JsonSchema,
  context: SchemaContext,
): Record<string, unknown> {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const alternative =
    schemaArray(schema.oneOf)?.[0] ?? schemaArray(schema.anyOf)?.[0];
  const sampleKeys = objectSampleKeys(schema, properties, alternative);
  return Object.fromEntries(
    Object.entries(properties)
      .filter(
        (entry): entry is [string, JsonSchema] =>
          (!sampleKeys || sampleKeys.has(entry[0])) && isRecord(entry[1]),
      )
      .map(([name, value]) => {
        context.charge(name.length + 3);
        return [name, sampleFromSchemaInner(value, nextContext(context))];
      }),
  );
}

function sampleFromSchemaInner(
  schema: JsonSchema,
  context: SchemaContext,
): unknown {
  if (!context.canVisit()) throw catalogLimitExceeded;
  if (context.depth > MAX_SCHEMA_DEPTH) {
    return null;
  }

  const expand = (part: JsonSchema) => {
    if (!canExpand(context)) throw catalogLimitExceeded;
    return sampleFromSchemaInner(part, context);
  };

  if (schema.default !== undefined) {
    return schema.default;
  }

  const ref = firstString(schema.$ref);
  if (ref !== undefined) {
    return withResolvedRef(ref, context, expand, null);
  }

  if (schema.const !== undefined) {
    return schema.const;
  }

  const enumValues = asArray(schema.enum);
  if (enumValues !== undefined) {
    return enumValues[0] ?? null;
  }

  const alternatives = schemaArray(schema.oneOf) ?? schemaArray(schema.anyOf);
  const allOf = schemaArray(schema.allOf);
  const composeAlternatives =
    alternatives && canComposeParentProperties(schema, alternatives)
      ? alternatives
      : undefined;
  const composeAllOf =
    allOf &&
    (canComposeParentProperties(schema, allOf) ||
      (!isRecord(schema.properties) &&
        allOf.some(branch => !isObjectConstraint(branch))))
      ? allOf
      : undefined;
  if (composeAlternatives || composeAllOf) {
    const sample: Record<string, unknown> = {};
    if (isRecord(schema.properties)) {
      Object.assign(sample, objectSample(schema, context));
    }
    if (
      alternatives &&
      (composeAlternatives ||
        !(
          isRecord(schema.properties) &&
          alternatives.every(isObjectConstraint)
        ))
    ) {
      const branchSample = expand(alternatives[0] ?? {});
      if (isRecord(branchSample)) {
        Object.assign(sample, branchSample);
      }
    }
    if (allOf) {
      for (const branch of allOf) {
        if (isObjectConstraint(branch)) {
          continue;
        }
        const branchSample = expand(branch);
        if (isRecord(branchSample)) {
          Object.assign(sample, branchSample);
        }
      }
    }
    return sample;
  }
  if (
    alternatives &&
    !(isRecord(schema.properties) && alternatives.every(isObjectConstraint))
  ) {
    return expand(alternatives[0] ?? {});
  }

  const type = schema.type;
  if (Array.isArray(type)) {
    return expand({
      ...schema,
      type: type.find(part => part !== 'null') ?? type[0],
    });
  }

  if (type === 'object' || isRecord(schema.properties)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const sampleKeys = objectSampleKeys(schema, properties, alternatives?.[0]);
    return Object.fromEntries(
      Object.entries(properties)
        .filter(
          (entry): entry is [string, JsonSchema] =>
            (!sampleKeys || sampleKeys.has(entry[0])) && isRecord(entry[1]),
        )
        .map(([name, value]) => {
          context.charge(name.length + 3);
          return [name, sampleFromSchemaInner(value, nextContext(context))];
        }),
    );
  }

  if (type === 'array' || schema.items !== undefined) {
    const items = Array.isArray(schema.items) ? schema.items[0] : schema.items;
    return [
      isRecord(items)
        ? sampleFromSchemaInner(items, nextContext(context))
        : null,
    ];
  }

  if (type === 'number' || type === 'integer') {
    return 1;
  }

  if (type === 'boolean') {
    return true;
  }

  if (type === 'null') {
    return null;
  }

  if (type === 'string' || type === undefined) {
    const examples = asArray(schema.examples);
    if (examples?.[0] !== undefined) {
      return examples[0];
    }
    const format = firstString(schema.format);
    if (format === 'uri' || format === 'url') {
      return 'https://example.com';
    }
    if (format === 'date-time') {
      return '2026-01-01T00:00:00.000Z';
    }
    if (format === 'date') {
      return '2026-01-01';
    }
    return 'string';
  }

  return null;
}

function objectSampleKeys(
  schema: JsonSchema,
  properties: JsonSchema,
  alternative: JsonSchema | undefined,
): Set<string> | undefined {
  const allOf = schemaArray(schema.allOf) ?? [];
  if (!alternative && allOf.length === 0) {
    return undefined;
  }

  // Optional parent fields can violate a branch's constraints. Start with
  // required fields and only add optional fields to meet minProperties.
  const parts = [schema, ...allOf];
  if (alternative) {
    parts.push(alternative);
  }
  const keys = requiredProperties(parts);
  let minimum = 0;
  for (const part of parts) {
    if (typeof part.minProperties === 'number') {
      minimum = Math.max(minimum, part.minProperties);
    }
  }
  if (keys.size >= minimum) return keys;

  let candidates = Object.keys(properties);
  for (const { propertyNames } of parts) {
    if (!isRecord(propertyNames)) continue;
    const names =
      propertyNames.const !== undefined
        ? [propertyNames.const]
        : asArray(propertyNames.enum);
    if (names) {
      const allowed = new Set(names);
      candidates = candidates.filter(name => allowed.has(name));
    }
  }
  for (const name of candidates) {
    if (isRecord(properties[name])) keys.add(name);
    if (keys.size >= minimum) break;
  }
  return keys;
}

function firstInputExample(tool: CodeModeToolSet[string]): unknown {
  const examples = asArray(tool.inputExamples);
  const first = examples?.[0];
  return isRecord(first) && 'input' in first ? first.input : undefined;
}

function withResolvedRef<T>(
  ref: string,
  context: SchemaContext,
  render: (schema: JsonSchema) => T,
  fallback: T,
): T {
  if (!ref.startsWith('#/') || context.activeRefs.has(ref)) {
    return fallback;
  }

  context.charge(ref.length);
  const value = ref
    .slice(2)
    .split('/')
    .map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((current, part) => {
      if (!isRecord(current)) {
        return;
      }
      return current[part];
    }, context.root);

  if (!isRecord(value)) {
    return fallback;
  }

  context.activeRefs.add(ref);
  try {
    return render(value);
  } finally {
    context.activeRefs.delete(ref);
  }
}

function canExpand(context: SchemaContext): boolean {
  return ++context.expansions <= MAX_SCHEMA_EXPANSIONS;
}

function nextContext(context: SchemaContext): SchemaContext {
  // Copy the expansion count so references and composition stay bounded on
  // descent, but expanding one field doesn't consume its siblings' budget.
  return {
    ...context,
    depth: context.depth + 1,
  };
}

function union(types: string[]): string {
  const unique = [...new Set(types)];
  return unique.length === 0 ? 'unknown' : unique.join(' | ');
}

function literalType(value: unknown, context: SchemaContext): string {
  context.charge(typeof value === 'string' ? value.length + 2 : 1);
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
  ) {
    return String(value);
  }
  return 'unknown';
}

function indentType(type: string, spaces: number): string {
  if (!type.includes('\n')) {
    return type;
  }

  const padding = ' '.repeat(spaces);
  return type.replaceAll('\n', `\n${padding}`);
}

function needsParentheses(type: string): boolean {
  return type.includes(' | ') || type.includes(' & ');
}

function formatObjectKey(key: string): string {
  return isIdentifier(key) ? key : JSON.stringify(key);
}

export function formatPropertyAccess(key: string): string {
  return isIdentifier(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

function uniqueToolVariableNames(toolNames: string[]): string[] {
  const seen = new Map<string, number>();
  return toolNames.map(toolName => {
    const base = toIdentifier(toolName);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}${count + 1}`;
  });
}

function toIdentifier(value: string): string {
  const identifier = value
    .replace(/[^A-Za-z0-9_$]/g, '_')
    .replace(/^[^A-Za-z_$]+/, '');
  return identifier.length === 0 ? 'tool' : identifier;
}

function isIdentifier(value: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value);
}

function compactObjectType(lines: string[]): string | undefined {
  if (lines.length === 0 || lines.some(line => line.includes('/**'))) {
    return undefined;
  }

  const fields = lines.map(line => line.trim());
  if (fields.some(field => field.includes('\n'))) {
    return undefined;
  }

  const compact = `{ ${fields.join(' ')} }`;
  return compact.length <= MAX_COMPACT_OBJECT_TYPE_LENGTH ? compact : undefined;
}

function toComment(value: string): string {
  return value.replaceAll('*/', '* /').replace(/\s+/g, ' ').trim();
}

function firstString(...values: unknown[]): string | undefined {
  return values.find(isString);
}

function schemaArray(value: unknown): JsonSchema[] | undefined {
  const values = asArray(value);
  if (values === undefined || !values.every(isRecord)) {
    return undefined;
  }
  return values;
}

function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return isRecord(value) && typeof value.then === 'function';
}
