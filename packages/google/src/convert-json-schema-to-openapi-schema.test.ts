import {
  UnsupportedFunctionalityError,
  type JSONSchema7,
} from '@ai-sdk/provider';
import { convertJSONSchemaToOpenAPISchema } from './convert-json-schema-to-openapi-schema';
import { it, expect } from 'vitest';

it('should remove additionalProperties and $schema', () => {
  const input: JSONSchema7 = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    properties: {
      name: { type: 'string' },
      age: { type: 'number' },
    },
    additionalProperties: false,
  };

  const expected = {
    type: 'object',
    properties: {
      name: { type: 'string' },
      age: { type: 'number' },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should inline direct references to root-level $defs', () => {
  const input = {
    type: 'object',
    properties: {
      locale: {
        $ref: '#/$defs/Locale',
        description: 'Locale for formatting',
      },
    },
    required: ['locale'],
    $defs: {
      Locale: { type: 'string', enum: ['de', 'en'] },
    },
  } as JSONSchema7 & { $defs: Record<string, JSONSchema7> };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      locale: {
        type: 'string',
        enum: ['de', 'en'],
        description: 'Locale for formatting',
      },
    },
    required: ['locale'],
  });
});

it('should inline a root reference before checking for an empty object', () => {
  const input = {
    type: 'object',
    $ref: '#/$defs/Parameters',
    $defs: {
      Parameters: {
        type: 'object',
        properties: { value: { type: 'string' } },
      },
    },
  } as JSONSchema7 & { $defs: Record<string, JSONSchema7> };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: { value: { type: 'string' } },
  });
});

it('should inline nested references between root-level definitions', () => {
  const input = {
    type: 'object',
    properties: {
      settings: { $ref: '#/$defs/Settings' },
    },
    $defs: {
      Locale: { type: 'string', enum: ['de', 'en'] },
      Settings: {
        type: 'object',
        properties: {
          locale: { $ref: '#/$defs/Locale' },
        },
        required: ['locale'],
      },
    },
  } as JSONSchema7 & { $defs: Record<string, JSONSchema7> };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      settings: {
        type: 'object',
        properties: {
          locale: { type: 'string', enum: ['de', 'en'] },
        },
        required: ['locale'],
      },
    },
  });
});

it('should inline references to legacy root-level definitions', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      locale: { $ref: '#/definitions/Locale' },
    },
    definitions: {
      Locale: { type: 'string', enum: ['de', 'en'] },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      locale: { type: 'string', enum: ['de', 'en'] },
    },
  });
});

it('should reject unsupported or missing references', () => {
  expect(() =>
    convertJSONSchemaToOpenAPISchema({ $ref: '#/properties/value' }),
  ).toThrow(UnsupportedFunctionalityError);

  expect(() =>
    convertJSONSchemaToOpenAPISchema({
      $ref: '#/$defs/Missing',
    } as JSONSchema7),
  ).toThrow(UnsupportedFunctionalityError);
});

it('should reject recursive references', () => {
  const input = {
    type: 'object',
    properties: {
      node: { $ref: '#/$defs/Node' },
    },
    $defs: {
      Node: {
        type: 'object',
        properties: {
          child: { $ref: '#/$defs/Node' },
        },
      },
    },
  } as JSONSchema7 & { $defs: Record<string, JSONSchema7> };

  expect(() => convertJSONSchemaToOpenAPISchema(input)).toThrow(
    UnsupportedFunctionalityError,
  );
});

it.each(['properties', 'items', 'allOf', 'anyOf', 'oneOf'])(
  'should share the size budget across references in %s',
  keyword => {
    const reference = { $ref: '#/definitions/Value' };
    const pair = {
      [keyword]:
        keyword === 'properties'
          ? { first: reference, second: reference }
          : [reference, reference],
    };
    const input: JSONSchema7 = {
      type: 'object',
      properties: {
        first: { $ref: '#/definitions/Pair' },
        second: { $ref: '#/definitions/Pair' },
      },
      definitions: {
        Pair: pair,
        Value: { type: 'string', description: 'x'.repeat(48_000) },
      },
    };

    // Only four leaf occurrences: rejection does not require a large expansion.
    expect(() => convertJSONSchemaToOpenAPISchema(input)).toThrow(
      'Google schema conversion exceeded its node, size, or depth limit.',
    );
  },
);

it('should share the node budget across sibling schemas', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: Object.fromEntries(
      Array.from({ length: 3_000 }, (_, i) => [
        `value${i}`,
        { type: 'string' },
      ]),
    ),
  };

  expect(() => convertJSONSchemaToOpenAPISchema(input)).toThrow(
    'Google schema conversion exceeded its node, size, or depth limit.',
  );
});

it('should bound compact branching references with small leaves', () => {
  const definitions: NonNullable<JSONSchema7['definitions']> = {
    value11: { type: 'string' },
  };
  // Fixed depth: even without the guard this fixture has only 2,048 leaves.
  for (let i = 10; i >= 0; i--) {
    const reference = { $ref: `#/definitions/value${i + 1}` };
    definitions[`value${i}`] = {
      type: 'object',
      properties: { first: reference, second: reference },
    };
  }

  expect(() =>
    convertJSONSchemaToOpenAPISchema({
      $ref: '#/definitions/value0',
      definitions,
    }),
  ).toThrow(
    'Google schema conversion exceeded its node, size, or depth limit.',
  );
});

it.each([
  {
    name: '2,000 properties',
    schema: {
      type: 'object',
      properties: Object.fromEntries(
        Array.from({ length: 2_000 }, (_, i) => [
          `value${i}`,
          { type: 'string' },
        ]),
      ),
    },
  },
  {
    name: '5,000 enum values',
    schema: {
      type: 'string',
      enum: Array.from({ length: 5_000 }, (_, i) => `value${i}`),
    },
  },
  {
    name: '100 KB description',
    schema: { type: 'string', description: 'x'.repeat(100_000) },
  },
])(
  'should keep input and conversion budgets separate for $name',
  ({ schema }) => {
    expect(convertJSONSchemaToOpenAPISchema(schema as JSONSchema7)).toEqual(
      schema,
    );
  },
);

it.each([
  { name: 'description', metadata: { description: 'x'.repeat(170_000) } },
  { name: 'enum', metadata: { enum: ['x'.repeat(170_000)] } },
  { name: 'required', metadata: { required: ['x'.repeat(170_000)] } },
  {
    name: 'property names',
    metadata: { properties: { ['x'.repeat(170_000)]: { type: 'string' } } },
  },
])('should bound retained $name', ({ metadata }) => {
  expect(() =>
    convertJSONSchemaToOpenAPISchema(metadata as JSONSchema7),
  ).toThrow(UnsupportedFunctionalityError);
});

it('should preserve repeated acyclic references within the budget', () => {
  expect(
    convertJSONSchemaToOpenAPISchema({
      type: 'object',
      properties: {
        first: { $ref: '#/definitions/Value' },
        second: { $ref: '#/definitions/Value' },
      },
      definitions: { Value: { type: 'string', enum: ['a', 'b'] } },
    }),
  ).toEqual({
    type: 'object',
    properties: {
      first: { type: 'string', enum: ['a', 'b'] },
      second: { type: 'string', enum: ['a', 'b'] },
    },
  });
});

it('should bound conversion depth through acyclic references', () => {
  const definitions: NonNullable<JSONSchema7['definitions']> = {
    value120: { type: 'string' },
  };
  for (let i = 119; i >= 0; i--) {
    definitions[`value${i}`] = { $ref: `#/definitions/value${i + 1}` };
  }

  expect(() =>
    convertJSONSchemaToOpenAPISchema({
      $ref: '#/definitions/value0',
      definitions,
    }),
  ).toThrow(
    'Google schema conversion exceeded its node, size, or depth limit.',
  );
});

it('should use a fresh budget for each conversion', () => {
  expect(() =>
    convertJSONSchemaToOpenAPISchema({ description: 'x'.repeat(170_000) }),
  ).toThrow(UnsupportedFunctionalityError);
  expect(convertJSONSchemaToOpenAPISchema({ type: 'string' })).toEqual({
    type: 'string',
  });
});

it('should remove additionalProperties object from nested object schemas', function () {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      keys: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Description for the key',
      },
    },
    additionalProperties: false,
    $schema: 'http://json-schema.org/draft-07/schema#',
  };

  const expected = {
    type: 'object',
    properties: {
      keys: {
        type: 'object',
        description: 'Description for the key',
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle nested objects and arrays', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      users: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'number' },
            name: { type: 'string' },
          },
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  };

  const expected = {
    type: 'object',
    properties: {
      users: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'number' },
            name: { type: 'string' },
          },
        },
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should convert "const" to "enum" with a single value', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      status: { const: 'active' },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['active'] },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle allOf, anyOf, and oneOf', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      allOfProp: { allOf: [{ type: 'string' }, { minLength: 5 }] },
      anyOfProp: { anyOf: [{ type: 'string' }, { type: 'number' }] },
      oneOfProp: { oneOf: [{ type: 'boolean' }, { type: 'null' }] },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      allOfProp: {
        allOf: [{ type: 'string' }, { minLength: 5 }],
      },
      anyOfProp: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
      },
      oneOfProp: {
        oneOf: [{ type: 'boolean' }, { type: 'null' }],
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should convert "format: date-time" to "format: date-time"', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      timestamp: { type: 'string', format: 'date-time' },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      timestamp: { type: 'string', format: 'date-time' },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle required properties', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      id: { type: 'number' },
      name: { type: 'string' },
    },
    required: ['id'],
  };

  const expected = {
    type: 'object',
    properties: {
      id: { type: 'number' },
      name: { type: 'string' },
    },
    required: ['id'],
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should convert deeply nested "const" to "enum"', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      nested: {
        type: 'object',
        properties: {
          deeplyNested: {
            anyOf: [
              {
                type: 'object',
                properties: {
                  value: {
                    const: 'specific value',
                  },
                },
              },
              {
                type: 'string',
              },
            ],
          },
        },
      },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      nested: {
        type: 'object',
        properties: {
          deeplyNested: {
            anyOf: [
              {
                type: 'object',
                properties: {
                  value: {
                    type: 'string',
                    enum: ['specific value'],
                  },
                },
              },
              {
                type: 'string',
              },
            ],
          },
        },
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should correctly convert a complex schema with nested const and anyOf', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      name: {
        type: 'string',
      },
      age: {
        type: 'number',
      },
      contact: {
        anyOf: [
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                const: 'email',
              },
              value: {
                type: 'string',
              },
            },
            required: ['type', 'value'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                const: 'phone',
              },
              value: {
                type: 'string',
              },
            },
            required: ['type', 'value'],
            additionalProperties: false,
          },
        ],
      },
      occupation: {
        anyOf: [
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                const: 'employed',
              },
              company: {
                type: 'string',
              },
              position: {
                type: 'string',
              },
            },
            required: ['type', 'company', 'position'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                const: 'student',
              },
              school: {
                type: 'string',
              },
              grade: {
                type: 'number',
              },
            },
            required: ['type', 'school', 'grade'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                const: 'unemployed',
              },
            },
            required: ['type'],
            additionalProperties: false,
          },
        ],
      },
    },
    required: ['name', 'age', 'contact', 'occupation'],
    additionalProperties: false,
    $schema: 'http://json-schema.org/draft-07/schema#',
  };

  const expected = {
    type: 'object',
    properties: {
      name: {
        type: 'string',
      },
      age: {
        type: 'number',
      },
      contact: {
        anyOf: [
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['email'],
              },
              value: {
                type: 'string',
              },
            },
            required: ['type', 'value'],
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['phone'],
              },
              value: {
                type: 'string',
              },
            },
            required: ['type', 'value'],
          },
        ],
      },
      occupation: {
        anyOf: [
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['employed'],
              },
              company: {
                type: 'string',
              },
              position: {
                type: 'string',
              },
            },
            required: ['type', 'company', 'position'],
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['student'],
              },
              school: {
                type: 'string',
              },
              grade: {
                type: 'number',
              },
            },
            required: ['type', 'school', 'grade'],
          },
          {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['unemployed'],
              },
            },
            required: ['type'],
          },
        ],
      },
    },
    required: ['name', 'age', 'contact', 'occupation'],
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle null type correctly', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      nullableField: {
        type: ['string', 'null'],
      },
      explicitNullField: {
        type: 'null',
      },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      nullableField: {
        type: 'string',
        nullable: true,
      },
      explicitNullField: {
        type: 'null',
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle descriptions', () => {
  const input: JSONSchema7 = {
    type: 'object',
    description: 'A user object',
    properties: {
      id: {
        type: 'number',
        description: 'The user ID',
      },
      name: {
        type: 'string',
        description: "The user's full name",
      },
      email: {
        type: 'string',
        format: 'email',
        description: "The user's email address",
      },
    },
    required: ['id', 'name'],
  };

  const expected = {
    type: 'object',
    description: 'A user object',
    properties: {
      id: {
        type: 'number',
        description: 'The user ID',
      },
      name: {
        type: 'string',
        description: "The user's full name",
      },
      email: {
        type: 'string',
        format: 'email',
        description: "The user's email address",
      },
    },
    required: ['id', 'name'],
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should return undefined for empty object schemas at root level', () => {
  const emptyObjectSchemas = [
    { type: 'object' },
    { type: 'object', properties: {} },
  ] as const;

  emptyObjectSchemas.forEach(schema => {
    expect(convertJSONSchemaToOpenAPISchema(schema)).toBeUndefined();
  });
});

it('should preserve nested empty object schemas to avoid breaking required array validation', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL to navigate to' },
      launchOptions: {
        type: 'object',
        description: 'PuppeteerJS LaunchOptions',
      },
      allowDangerous: {
        type: 'boolean',
        description: 'Allow dangerous options',
      },
    },
    required: ['url', 'launchOptions'],
  };

  const expected = {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL to navigate to' },
      launchOptions: {
        type: 'object',
        description: 'PuppeteerJS LaunchOptions',
      },
      allowDangerous: {
        type: 'boolean',
        description: 'Allow dangerous options',
      },
    },
    required: ['url', 'launchOptions'],
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should preserve nested empty object schemas without descriptions', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      options: { type: 'object' },
    },
    required: ['options'],
  };

  const expected = {
    type: 'object',
    properties: {
      options: { type: 'object' },
    },
    required: ['options'],
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should handle non-empty object schemas', () => {
  const nonEmptySchema: JSONSchema7 = {
    type: 'object',
    properties: {
      name: { type: 'string' },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(nonEmptySchema)).toEqual({
    type: 'object',
    properties: {
      name: { type: 'string' },
    },
  });
});

it('should convert string enum properties', () => {
  const schemaWithEnumProperty: JSONSchema7 = {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: ['text', 'code', 'image'],
      },
    },
    required: ['kind'],
    additionalProperties: false,
    $schema: 'http://json-schema.org/draft-07/schema#',
  };

  expect(convertJSONSchemaToOpenAPISchema(schemaWithEnumProperty)).toEqual({
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: ['text', 'code', 'image'],
      },
    },
    required: ['kind'],
  });
});

it('should infer the type of an untyped string enum', () => {
  expect(
    convertJSONSchemaToOpenAPISchema({ enum: ['text', 'code', 'image'] }),
  ).toEqual({
    type: 'string',
    enum: ['text', 'code', 'image'],
  });
});

it('should convert non-string enum values to the Google enum format', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      numberValue: { type: 'number', const: 15 },
      integerValue: { type: 'integer', enum: [1, 2] },
      booleanValue: { type: 'boolean', const: true },
      nullValue: { const: null },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      numberValue: { type: 'number', format: 'enum', enum: ['15'] },
      integerValue: {
        type: 'integer',
        format: 'enum',
        enum: ['1', '2'],
      },
      booleanValue: { type: 'boolean', format: 'enum', enum: ['true'] },
      nullValue: { type: 'null' },
    },
  });
});

it('should convert nullable type-array and untyped primitive enums', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      nullableString: {
        type: ['string', 'null'],
        enum: ['a', 'b'],
      },
      nullableNumber: {
        type: ['number', 'null'],
        enum: [1, 2],
      },
      nullableBoolean: {
        type: ['boolean', 'null'],
        enum: [true, null],
      },
      untypedNumber: { enum: [1, 2] },
      untypedBoolean: { enum: [true, false] },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      nullableString: {
        type: 'string',
        nullable: true,
        enum: ['a', 'b'],
      },
      nullableNumber: {
        type: 'number',
        nullable: true,
        format: 'enum',
        enum: ['1', '2'],
      },
      nullableBoolean: {
        type: 'boolean',
        nullable: true,
        format: 'enum',
        enum: ['true'],
      },
      untypedNumber: {
        type: 'number',
        format: 'enum',
        enum: ['1', '2'],
      },
      untypedBoolean: {
        type: 'boolean',
        format: 'enum',
        enum: ['true', 'false'],
      },
    },
  });
});

it('should reject enum values with mixed types', () => {
  expect(() => convertJSONSchemaToOpenAPISchema({ enum: ['text', 1] })).toThrow(
    UnsupportedFunctionalityError,
  );
});

it('should convert nullable string enum', () => {
  const schemaWithEnumProperty: JSONSchema7 = {
    type: 'object',
    properties: {
      fieldD: {
        anyOf: [
          {
            type: 'string',
            enum: ['a', 'b', 'c'],
          },
          {
            type: 'null',
          },
        ],
      },
    },
    required: ['fieldD'],
    additionalProperties: false,
    $schema: 'http://json-schema.org/draft-07/schema#',
  };

  expect(convertJSONSchemaToOpenAPISchema(schemaWithEnumProperty)).toEqual({
    required: ['fieldD'],
    type: 'object',
    properties: {
      fieldD: {
        nullable: true,
        type: 'string',
        enum: ['a', 'b', 'c'],
      },
    },
  });
});

it('should keep sibling keywords on a single nullable type', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      tags: { type: ['array', 'null'], items: { type: 'string' } },
      at: { type: ['string', 'null'], format: 'date-time' },
      count: { type: ['integer', 'null'] },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      tags: { type: 'array', nullable: true, items: { type: 'string' } },
      at: { type: 'string', nullable: true, format: 'date-time' },
      count: { type: 'integer', nullable: true },
    },
  });
});

it('should convert a nullable object type array with its properties', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      address: {
        type: ['object', 'null'],
        properties: { city: { type: ['string', 'null'] } },
        required: ['city'],
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual({
    type: 'object',
    properties: {
      address: {
        type: 'object',
        nullable: true,
        required: ['city'],
        properties: { city: { type: 'string', nullable: true } },
      },
    },
  });
});

it('should convert a single-element type array to a plain type', () => {
  expect(
    convertJSONSchemaToOpenAPISchema({
      type: 'object',
      properties: { name: { type: ['string'], minLength: 1 } },
    }),
  ).toEqual({
    type: 'object',
    properties: { name: { type: 'string', minLength: 1 } },
  });
});

it('should convert a nullable type array with const', () => {
  expect(
    convertJSONSchemaToOpenAPISchema({
      type: 'object',
      properties: { fixed: { type: ['string', 'null'], const: 'a' } },
    }),
  ).toEqual({
    type: 'object',
    properties: { fixed: { type: 'string', nullable: true, enum: ['a'] } },
  });
});

it('should handle type arrays with multiple non-null types plus null', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      multiTypeField: {
        type: ['string', 'number', 'null'],
      },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      multiTypeField: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
        nullable: true,
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should convert multi-type arrays without null to anyOf', () => {
  const input: JSONSchema7 = {
    type: 'object',
    properties: {
      multiTypeField: {
        type: ['string', 'number'],
      },
    },
  };

  const expected = {
    type: 'object',
    properties: {
      multiTypeField: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
      },
    },
  };

  expect(convertJSONSchemaToOpenAPISchema(input)).toEqual(expected);
});

it('should drop constraints other than minLength by default', () => {
  expect(
    convertJSONSchemaToOpenAPISchema({
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          minItems: 1,
          maxItems: 16,
          items: { type: 'integer', minimum: 1, maximum: 500 },
        },
        label: {
          type: 'string',
          minLength: 1,
          maxLength: 20,
          pattern: '^[a-z-]+$',
        },
      },
    }),
  ).toEqual({
    type: 'object',
    properties: {
      pages: { type: 'array', items: { type: 'integer' } },
      label: { type: 'string', minLength: 1 },
    },
  });
});

it('should keep the constraints Google supports with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          pages: {
            type: 'array',
            minItems: 1,
            maxItems: 16,
            items: { type: 'integer', minimum: 1, maximum: 500 },
          },
          label: {
            type: 'string',
            minLength: 1,
            maxLength: 20,
            pattern: '^[a-z-]+$',
          },
          ratio: { type: 'number', minimum: 0.5, maximum: 1.5 },
          // Google's schema format has no exclusive bounds.
          level: { type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 5 },
        },
      },
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      pages: {
        type: 'array',
        minItems: 1,
        maxItems: 16,
        items: { type: 'integer', minimum: 1, maximum: 500 },
      },
      label: {
        type: 'string',
        minLength: 1,
        maxLength: 20,
        pattern: '^[a-z-]+$',
      },
      ratio: { type: 'number', minimum: 0.5, maximum: 1.5 },
      level: { type: 'integer' },
    },
  });
});

it('should keep constraints on nullable and referenced schemas with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          tags: { type: ['array', 'null'], maxItems: 3, items: {} },
          limit: { anyOf: [{ $ref: '#/$defs/Limit' }, { type: 'null' }] },
        },
        $defs: { Limit: { type: 'integer', minimum: 1, maximum: 20 } },
      } as JSONSchema7,
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      tags: { type: 'array', nullable: true, maxItems: 3, items: {} },
      limit: { type: 'integer', nullable: true, minimum: 1, maximum: 20 },
    },
  });
});

it('should only keep a constraint on a node of its own type with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          // Vertex AI rejects other fields beside anyOf.
          mixed: { type: ['integer', 'string'], minimum: 1, maxLength: 3 },
          label: { type: 'string', minimum: 1, maxItems: 3 },
          level: { type: 'integer', maxLength: 3, pattern: '^[0-9]+$' },
        },
      },
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      mixed: { anyOf: [{ type: 'integer' }, { type: 'string' }] },
      label: { type: 'string' },
      level: { type: 'integer' },
    },
  });
});

it('should drop counts that are not non-negative integers with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          pages: {
            type: 'array',
            minItems: -1,
            maxItems: 2.5,
            items: { type: 'integer' },
          },
          label: { type: 'string', maxLength: 2.5 },
        },
      },
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      pages: { type: 'array', items: { type: 'integer' } },
      label: { type: 'string' },
    },
  });
});

it('should drop the safe integer range with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          count: {
            type: 'integer',
            minimum: Number.MIN_SAFE_INTEGER,
            maximum: Number.MAX_SAFE_INTEGER,
          },
          page: {
            type: 'integer',
            minimum: 1,
            maximum: Number.MAX_SAFE_INTEGER,
          },
        },
      },
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      count: { type: 'integer' },
      page: { type: 'integer', minimum: 1 },
    },
  });
});

it('should keep the stricter constraint of a nullable anyOf and its branch with preserveConstraints', () => {
  expect(
    convertJSONSchemaToOpenAPISchema(
      {
        type: 'object',
        properties: {
          limit: {
            anyOf: [
              { type: 'integer', minimum: 5, maximum: 10 },
              { type: 'null' },
            ],
            minimum: 1,
            maximum: 20,
          },
          pages: {
            anyOf: [
              { type: 'array', minItems: 1, maxItems: 30, items: {} },
              { type: 'null' },
            ],
            minItems: 2,
            maxItems: 16,
          },
          label: {
            anyOf: [
              { type: 'string', maxLength: 40, pattern: '^[a-z]+$' },
              { type: 'null' },
            ],
            maxLength: 20,
            pattern: '^[a-z-]+$',
          },
        },
      },
      true,
      { preserveConstraints: true },
    ),
  ).toEqual({
    type: 'object',
    properties: {
      limit: { type: 'integer', nullable: true, minimum: 5, maximum: 10 },
      pages: {
        type: 'array',
        nullable: true,
        minItems: 2,
        maxItems: 16,
        items: {},
      },
      label: {
        type: 'string',
        nullable: true,
        maxLength: 20,
        pattern: '^[a-z]+$',
      },
    },
  });
});
