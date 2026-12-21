import type { JSONSchema7, SharedV3Warning } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { prepareStrictToolSchema } from './prepare-strict-tool-schema';

function prepare(inputSchema: JSONSchema7, rejectsCustomKeywords = false) {
  const warnings: SharedV3Warning[] = [];
  const schema = prepareStrictToolSchema({
    inputSchema,
    toolName: 'lookup',
    warnings,
    rejectsCustomKeywords,
  });
  return { schema, warnings };
}

describe('prepareStrictToolSchema', () => {
  it('keeps supported limits, patterns, formats and fixed values', () => {
    const schema: JSONSchema7 = {
      type: 'object',
      additionalProperties: false,
      properties: {
        code: {
          type: 'string',
          minLength: 1,
          maxLength: 6,
          pattern: '^(?:A|B)[0-9]+$',
        },
        date: { type: 'string', format: 'date' },
        sizes: {
          type: 'array',
          minItems: 1,
          items: { type: 'integer', enum: [1, 2], minimum: 1 },
        },
        literal: { const: { minimum: 1, 'x-order': 4 } },
        'x-order': { type: 'string' },
      },
    };
    expect(prepare(schema, true)).toEqual({ schema, warnings: [] });
  });

  it('moves rejected limits to descriptions throughout definitions, arrays and unions', () => {
    const input = {
      type: 'object',
      $defs: { count: { type: 'integer', minimum: 0, description: 'Count' } },
      definitions: { weight: { type: 'number', exclusiveMaximum: 1 } },
      properties: {
        counts: {
          type: 'array',
          minItems: 2,
          maxItems: 4,
          uniqueItems: true,
          items: {
            anyOf: [
              { $ref: '#/$defs/count' },
              { $ref: '#/definitions/weight' },
            ],
          },
        },
      },
    } satisfies JSONSchema7;
    const { schema, warnings } = prepare(input);
    expect(schema).toEqual({
      ...input,
      additionalProperties: false,
      $defs: { count: { type: 'integer', description: 'Count\nminimum: 0.' } },
      definitions: {
        weight: { type: 'number', description: 'exclusive maximum: 1.' },
      },
      properties: {
        counts: {
          type: 'array',
          description: 'min items: 2; max items: 4; unique items: true.',
          items: input.properties.counts.items,
        },
      },
    });
    expect(warnings).toHaveLength(1);
    expect(input.$defs.count.minimum).toBe(0);
    expect(input.properties.counts.maxItems).toBe(4);
  });

  it.each(['(?=abc)', '(?<name>abc)', '(a)\\1', '\\bword', '\\p{L}'])(
    'moves unsupported pattern %s and format into guidance',
    pattern => {
      const { schema, warnings } = prepare({
        type: 'string',
        pattern,
        format: 'slug',
      });
      expect(schema).toEqual({
        type: 'string',
        description: `pattern: ${pattern}; format: slug.`,
      });
      expect(warnings).toHaveLength(1);
    },
  );

  it('removes OpenAPI extensions only for models that reject them', () => {
    const input = { type: 'integer' as const, nullable: false, 'x-order': 1 };
    expect(prepare(input)).toEqual({ schema: input, warnings: [] });
    const { schema, warnings } = prepare(input, true);
    expect(schema).toEqual({ type: 'integer' });
    expect(warnings).toMatchObject([
      { details: expect.stringContaining('nullable') },
    ]);
  });

  it('retains exclusive unions and leaves allOf branches open to sibling keys', () => {
    const schema: JSONSchema7 = {
      allOf: [
        { type: 'object', properties: { a: { type: 'number' } } },
        {
          type: 'object',
          properties: {
            b: { oneOf: [{ type: 'integer' }, { type: 'number' }] },
          },
        },
      ],
    };
    expect(prepare(schema)).toEqual({ schema, warnings: [] });
  });

  it.each([
    { type: 'object', additionalProperties: true },
    { type: 'object', additionalProperties: { type: 'string' } },
    { type: 'object', patternProperties: { '^a': { type: 'number' } } },
    { type: 'object', properties: {} },
    { $ref: '#' },
  ] satisfies JSONSchema7[])(
    'rejects unrepresentable nested schemas (%j)',
    child => {
      expect(() => prepare({ type: 'object', properties: { child } })).toThrow(
        /strict mode for tool "lookup"/,
      );
    },
  );
});
