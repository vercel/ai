import type { JSONSchema7, SharedV3Warning } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import {
  prepareStrictToolSchema,
  sanitizeJsonSchema,
} from './sanitize-json-schema';

describe('Claude 5.6 strict tools', () => {
  function prepare(inputSchema: JSONSchema7) {
    const warnings: SharedV3Warning[] = [];
    const schema = prepareStrictToolSchema(
      { type: 'function', name: 'lookup', strict: true, inputSchema },
      warnings,
    );
    return { schema, warnings };
  }

  it('adapts nested constraints and extensions without changing the original schema', () => {
    const input = {
      type: 'object',
      properties: {
        nullable: { type: 'string', nullable: false, 'x-order': 1 },
        choice: { oneOf: [{ required: ['a'] }, { required: ['b'] }] },
        tags: {
          type: 'array',
          uniqueItems: true,
          items: {
            oneOf: [
              { type: 'string', format: 'uri-reference' },
              { $ref: '#/$defs/code' },
            ],
          },
        },
      },
      $defs: {
        code: { type: 'string', pattern: '^(?!abc).*', description: 'Code' },
      },
      minProperties: 1,
      maxProperties: 2,
      not: { required: ['other'] },
    } as JSONSchema7;
    const original = structuredClone(input);
    const { schema, warnings } = prepare(input);
    expect(schema).toEqual({
      type: 'object',
      additionalProperties: false,
      description:
        'min properties: 1; max properties: 2; not: {"required":["other"]}.',
      properties: {
        nullable: { type: 'string' },
        choice: { anyOf: [{ required: ['a'] }, { required: ['b'] }] },
        tags: {
          type: 'array',
          description: 'unique items: true.',
          items: {
            anyOf: [
              { type: 'string', description: 'format: uri-reference.' },
              { $ref: '#/$defs/code' },
            ],
          },
        },
      },
      $defs: {
        code: { type: 'string', description: 'Code\npattern: ^(?!abc).*.' },
      },
    });
    expect(input).toEqual(original);
    expect(warnings).toMatchObject([
      { type: 'compatibility', feature: 'tools.lookup.inputSchema' },
    ]);
  });

  it('warns when closing maps and dropping unsupported schema keywords', () => {
    const input = {
      type: 'object',
      properties: {
        map: { type: 'object', additionalProperties: { type: 'string' } },
        free: { type: 'object' },
        keys: {
          type: 'object',
          patternProperties: { '^a': {} },
          propertyNames: {},
        },
        list: { type: 'array', items: {}, contains: {}, prefixItems: [{}] },
      },
      if: {},
      then: {},
      else: {},
    } as JSONSchema7;
    const { schema, warnings } = prepare(input);
    const closed = { type: 'object', additionalProperties: false };
    expect(schema).toEqual({
      ...closed,
      properties: {
        map: closed,
        free: closed,
        keys: closed,
        list: { type: 'array', items: {} },
      },
    });
    expect(warnings).toMatchObject([
      { details: expect.stringContaining('{}') },
    ]);
  });

  it('keeps allOf branches open to sibling keys, including referenced branches', () => {
    const input: JSONSchema7 = {
      definitions: {
        first: { type: 'object', properties: { a: { type: 'string' } } },
      },
      allOf: [
        { $ref: '#/definitions/first' },
        { type: 'object', properties: { b: { type: 'string' } } },
      ],
    };
    expect(prepare(input)).toEqual({ schema: input, warnings: [] });
  });

  it.each(['anyOf', 'oneOf'])(
    'allows required parent keys in %s branches',
    keyword => {
      const parent: JSONSchema7 = {
        type: 'object',
        properties: { mode: { type: 'string' } },
        required: ['mode'],
        definitions: {
          second: {
            type: 'object',
            properties: { b: { type: 'string' } },
            required: ['b'],
          },
        },
      };
      const branches = [
        {
          type: 'object',
          properties: { a: { type: 'string' } },
          required: ['a'],
        },
        { $ref: '#/definitions/second' },
      ];
      expect(prepare({ ...parent, [keyword]: branches }).schema).toEqual({
        ...parent,
        anyOf: branches,
      });
    },
  );

  it('still closes independent object alternatives', () => {
    const branch: JSONSchema7 = {
      type: 'object',
      properties: { a: { type: 'string' } },
    };
    expect(prepare({ anyOf: [branch, { type: 'null' }] }).schema).toEqual({
      anyOf: [{ ...branch, additionalProperties: false }, { type: 'null' }],
    });
  });

  it.each(['(?=abc)', '(?<code>abc)', '(a)\\1', '\\bword', '\\p{L}'])(
    'moves unsupported pattern %s into the description',
    pattern => {
      expect(prepare({ type: 'string', pattern }).schema).toEqual({
        type: 'string',
        description: `pattern: ${pattern}.`,
      });
    },
  );

  it('preserves supported constraints and literal values without a warning', () => {
    const input: JSONSchema7 = {
      type: 'object',
      additionalProperties: false,
      properties: {
        'x-order': {
          type: 'string',
          minLength: 1,
          maxLength: 30,
          pattern: '^\\(?[0-9]+\\)?$',
          examples: ['123'],
        },
        minimum: { type: 'string', format: 'date' },
        literal: { const: { 'x-order': 1, oneOf: [], minimum: 1 } },
        sizes: {
          type: 'array',
          minItems: 1,
          items: { type: 'integer', enum: [1, 2], minimum: 1 },
        },
      },
    };
    expect(prepare(input)).toEqual({ schema: input, warnings: [] });
  });
});

describe('sanitizeJsonSchema', () => {
  it('strips unsupported number constraints and adds readable descriptions', () => {
    const schema: JSONSchema7 = {
      type: 'object',
      properties: {
        recurringIntervalMinutes: {
          type: 'number',
          exclusiveMinimum: 0,
          minimum: 1,
          maximum: 60,
          exclusiveMaximum: 120,
        },
      },
      required: ['recurringIntervalMinutes'],
      additionalProperties: false,
    };

    expect(sanitizeJsonSchema(schema)).toMatchInlineSnapshot(`
      {
        "additionalProperties": false,
        "properties": {
          "recurringIntervalMinutes": {
            "description": "minimum: 1; maximum: 60; exclusive minimum: 0; exclusive maximum: 120.",
            "type": "number",
          },
        },
        "required": [
          "recurringIntervalMinutes",
        ],
        "type": "object",
      }
    `);
  });

  it('strips unsupported string constraints and unsupported formats', () => {
    const schema: JSONSchema7 = {
      type: 'object',
      properties: {
        slug: {
          type: 'string',
          description: 'A URL slug',
          minLength: 1,
          maxLength: 20,
          pattern: '^[a-z0-9-]+$',
          format: 'regex',
        },
      },
    };

    expect(sanitizeJsonSchema(schema)).toMatchInlineSnapshot(`
      {
        "additionalProperties": false,
        "properties": {
          "slug": {
            "description": "A URL slug
      min length: 1; max length: 20; pattern: ^[a-z0-9-]+$; format: regex.",
            "type": "string",
          },
        },
        "type": "object",
      }
    `);
  });

  it('recursively sanitizes arrays, definitions, and composition schemas', () => {
    const schema = {
      type: 'object',
      $defs: {
        PositiveInteger: {
          type: 'integer',
          minimum: 1,
        },
      },
      properties: {
        count: { $ref: '#/$defs/PositiveInteger' },
        tags: {
          type: 'array',
          minItems: 2,
          maxItems: 4,
          uniqueItems: true,
          items: {
            anyOf: [
              { type: 'string', minLength: 1 },
              { type: 'number', maximum: 10 },
            ],
          },
        },
      },
    } as JSONSchema7 & {
      $defs: Record<string, JSONSchema7>;
    };

    expect(sanitizeJsonSchema(schema)).toMatchInlineSnapshot(`
      {
        "$defs": {
          "PositiveInteger": {
            "description": "minimum: 1.",
            "type": "integer",
          },
        },
        "additionalProperties": false,
        "properties": {
          "count": {
            "$ref": "#/$defs/PositiveInteger",
          },
          "tags": {
            "description": "min items: 2; max items: 4; unique items: true.",
            "items": {
              "anyOf": [
                {
                  "description": "min length: 1.",
                  "type": "string",
                },
                {
                  "description": "maximum: 10.",
                  "type": "number",
                },
              ],
            },
            "type": "array",
          },
        },
        "type": "object",
      }
    `);
  });

  it('converts oneOf to anyOf', () => {
    const schema: JSONSchema7 = {
      oneOf: [
        { type: 'string', minLength: 1 },
        { type: 'number', minimum: 0 },
      ],
    };

    expect(sanitizeJsonSchema(schema)).toMatchInlineSnapshot(`
      {
        "anyOf": [
          {
            "description": "min length: 1.",
            "type": "string",
          },
          {
            "description": "minimum: 0.",
            "type": "number",
          },
        ],
      }
    `);
  });

  it('does not mutate the input schema', () => {
    const schema: JSONSchema7 = {
      type: 'object',
      properties: {
        value: { type: 'number', exclusiveMinimum: 0 },
      },
    };

    sanitizeJsonSchema(schema);

    expect(schema).toMatchInlineSnapshot(`
      {
        "properties": {
          "value": {
            "exclusiveMinimum": 0,
            "type": "number",
          },
        },
        "type": "object",
      }
    `);
  });

  it('keeps definitions next to a top-level $ref', () => {
    const schema = {
      $ref: '#/definitions/Answer',
      definitions: {
        Answer: {
          type: 'object',
          properties: { answer: { type: 'string', minLength: 1 } },
          required: ['answer'],
        },
      },
      $defs: { Unused: { type: 'string' } },
    } as JSONSchema7;

    expect(sanitizeJsonSchema(schema)).toMatchInlineSnapshot(`
      {
        "$defs": {
          "Unused": {
            "type": "string",
          },
        },
        "$ref": "#/definitions/Answer",
        "definitions": {
          "Answer": {
            "additionalProperties": false,
            "properties": {
              "answer": {
                "description": "min length: 1.",
                "type": "string",
              },
            },
            "required": [
              "answer",
            ],
            "type": "object",
          },
        },
      }
    `);
  });
});
