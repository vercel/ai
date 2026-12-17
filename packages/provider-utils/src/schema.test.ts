import { TypeValidationError } from '@ai-sdk/provider';
import {
  asSchema as coreAsSchema,
  safeValidateTypes as coreSafeValidateTypes,
} from '@ai-sdk/provider-utils-core';
import { isSchema as coreIsSchema } from '@ai-sdk/provider-utils-core/internal';
import { describe, expect, it, vi } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4 from 'zod/v4';
import * as z4mini from 'zod/v4/mini';
import { safeParseJSON, safeValidateTypes } from './index';
import { asSchema, zodSchema, type StandardSchema } from './schema';

describe('asSchema', () => {
  it('should create an object schema when no schema is provided', async () => {
    const schema = asSchema(undefined);

    expect(await schema.jsonSchema).toStrictEqual({
      type: 'object',
      properties: {},
      additionalProperties: false,
    });
  });

  it('should validate with callable standard schemas', async () => {
    class CallableStandardSchema {
      static readonly '~standard' = {
        version: 1 as const,
        vendor: 'effect',
        validate: (value: unknown) =>
          typeof value === 'object' &&
          value !== null &&
          'model' in value &&
          typeof value.model === 'string'
            ? { value: { model: value.model } }
            : { issues: [{ message: 'model must be a string' }] },
      };
    }

    const schema = asSchema(CallableStandardSchema);

    await expect(schema.validate?.({ model: 'test-model' })).resolves.toEqual({
      success: true,
      value: { model: 'test-model' },
    });
  });
});

describe('zodSchema', () => {
  describe('zod/v4', () => {
    describe('json schema conversion', () => {
      it('should create a schema with simple types', () => {
        const schema = zodSchema(
          z4.object({
            text: z4.string(),
            number: z4.number(),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support optional fields in object', () => {
        const schema = zodSchema(
          z4.object({
            required: z4.string(),
            optional: z4.string().optional(),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support optional fields with descriptions in object', () => {
        const schema = zodSchema(
          z4.object({
            required: z4.string().describe('Required description'),
            optional: z4.string().optional().describe('Optional description'),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should preserve custom meta keywords such as propertyOrdering', () => {
        const schema = zodSchema(
          z4
            .object({
              zebra: z4.string(),
              apple: z4
                .object({
                  yellow: z4.string(),
                  banana: z4.string(),
                })
                .meta({ propertyOrdering: ['banana', 'yellow'] }),
            })
            .meta({ propertyOrdering: ['apple', 'zebra'] }),
        );

        expect(schema.jsonSchema).toEqual({
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: {
            zebra: { type: 'string' },
            apple: {
              type: 'object',
              properties: {
                yellow: { type: 'string' },
                banana: { type: 'string' },
              },
              required: ['yellow', 'banana'],
              additionalProperties: false,
              propertyOrdering: ['banana', 'yellow'],
            },
          },
          required: ['zebra', 'apple'],
          additionalProperties: false,
          propertyOrdering: ['apple', 'zebra'],
        });
      });

      it('should support arrays', () => {
        const schema = zodSchema(
          z4.object({
            items: z4.array(z4.string()),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support optional arrays', () => {
        const schema = zodSchema(
          z4.object({
            items: z4.array(z4.string()).optional(),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support required enums', () => {
        const schema = zodSchema(
          z4.object({
            type: z4.enum(['a', 'b', 'c']),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support optional enums', () => {
        const schema = zodSchema(
          z4.object({
            type: z4.enum(['a', 'b', 'c']).optional(),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should duplicate referenced schemas (and not use references) by default', () => {
        const Inner = z4.object({
          text: z4.string(),
          number: z4.number(),
        });

        const schema = zodSchema(
          z4.object({
            group1: z4.array(Inner),
            group2: z4.array(Inner),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should use references when useReferences is true', () => {
        const Inner = z4.object({
          text: z4.string(),
          number: z4.number(),
        });

        const schema = zodSchema(
          z4.object({
            group1: z4.array(Inner),
            group2: z4.array(Inner),
          }),
          { useReferences: true },
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should use recursive references with z.lazy when useReferences is true', () => {
        const baseCategorySchema = z4.object({
          name: z4.string(),
        });

        type Category = z4.infer<typeof baseCategorySchema> & {
          subcategories: Category[];
        };

        const categorySchema: z4.ZodType<Category> = baseCategorySchema.extend({
          subcategories: z4.lazy(() => categorySchema.array()),
        });

        const schema = zodSchema(
          z4.object({
            category: categorySchema,
          }),
          { useReferences: true },
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should support nullable', () => {
        const schema = zodSchema(
          z4.object({
            location: z4.string().nullable(),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('.literal and .enum', () => {
        const schema = zodSchema(
          z4.object({
            text: z4.literal('hello'),
            number: z4.enum(['one', 'two', 'three']),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should generate JSON schema for input when transform is used', async () => {
        const schema = zodSchema(
          z4.object({
            user: z4.object({
              id: z4
                .string()
                .transform(val => parseInt(val, 10))
                .pipe(z4.number()),
              name: z4.string(),
            }),
          }),
        );

        expect(schema.jsonSchema).toMatchSnapshot();
      });

      it('should preserve record value schemas', () => {
        const schema = zodSchema(
          z4.object({
            values: z4.record(z4.string(), z4.string()),
          }),
        );

        expect(schema.jsonSchema).toStrictEqual({
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          additionalProperties: false,
          properties: {
            values: {
              type: 'object',
              propertyNames: {
                type: 'string',
              },
              additionalProperties: {
                type: 'string',
              },
            },
          },
          required: ['values'],
        });
      });

      it('should preserve object catchall schemas', () => {
        const schema = zodSchema(
          z4.object({ known: z4.string() }).catchall(z4.number()),
        );

        expect(schema.jsonSchema).toStrictEqual({
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          additionalProperties: {
            type: 'number',
          },
          properties: {
            known: {
              type: 'string',
            },
          },
          required: ['known'],
        });
      });
    });

    describe('output validation', () => {
      it.each(['max', 'length'] as const)(
        'should reject an array exceeding its %s bound before validating elements',
        async bound => {
          const validateElement = vi.fn();
          const array = z4.array(z4.string().superRefine(validateElement));
          const schema = zodSchema(z4.object({ items: array[bound](2) }));

          const result = await schema.validate?.({ items: ['a', 'b', 'c'] });

          expect(result?.success).toBe(false);
          expect(validateElement).not.toHaveBeenCalled();

          if (result?.success !== false) {
            throw new Error('Expected validation to fail');
          }

          expect((result.error as z4.ZodError).issues).toEqual([
            expect.objectContaining({ code: 'too_big', path: ['items'] }),
          ]);
        },
      );

      it('should return a classic ZodError for invalid output', async () => {
        const schema = zodSchema(
          z4.object({
            text: z4.string(),
          }),
        );

        const result = await schema.validate?.({ text: 123 });

        expect(result?.success).toBe(false);

        if (result?.success !== false) {
          throw new Error('Expected validation to fail');
        }

        expect(result.error).toBeInstanceOf(z4.ZodError);
        const error = result.error as z4.ZodError;
        expect(error.name).toBe('ZodError');
        expect(typeof error.format).toBe('function');
        expect(typeof error.flatten).toBe('function');
      });

      it('preserves default error messages for Mini schemas', async () => {
        const localeError = z4.core.config().localeError;
        try {
          z4.core.config({ localeError: undefined });
          const schema = zodSchema(z4mini.object({ text: z4mini.string() }));
          const result = await schema.validate?.({ text: 123 });

          expect(result?.success).toBe(false);
          if (result?.success !== false) {
            throw new Error('Expected validation to fail');
          }
          expect(result.error).toBeInstanceOf(z4.ZodError);
          expect((result.error as z4.ZodError).issues[0].message).toBe(
            'Invalid input: expected string, received number',
          );
        } finally {
          z4.core.config({ localeError });
        }
      });

      it('preserves a configured locale for Mini schemas', async () => {
        const localeError = z4.core.config().localeError;
        try {
          z4.core.config({ localeError: () => 'Configured error message' });
          const schema = zodSchema(z4mini.object({ text: z4mini.string() }));
          const result = await schema.validate?.({ text: 123 });

          expect(result?.success).toBe(false);
          if (result?.success !== false) {
            throw new Error('Expected validation to fail');
          }
          expect((result.error as z4.ZodError).issues[0].message).toBe(
            'Configured error message',
          );
        } finally {
          z4.core.config({ localeError });
        }
      });

      it('should validate output with transform', async () => {
        const schema = zodSchema(
          z4.object({
            user: z4.object({
              id: z4
                .string()
                .transform(val => parseInt(val, 10))
                .pipe(z4.number()),
              name: z4.string(),
            }),
          }),
        );

        const result = await safeParseJSON({
          text: '{"user": {"id": "123", "name": "John"}}',
          schema,
        });

        expect(result).toStrictEqual({
          success: true,
          value: { user: { id: 123, name: 'John' } },
          rawValue: { user: { id: '123', name: 'John' } },
        });
      });
    });
  });
});

describe('StandardSchema (StandardJSONSchemaV1)', () => {
  // Helper to create a StandardSchema mock
  function createStandardSchema<T>(options: {
    jsonSchema: object;
    validate: StandardSchema<T>['~standard']['validate'];
  }): StandardSchema<T> {
    return {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: options.validate,
        jsonSchema: {
          input: () => options.jsonSchema,
          output: () => options.jsonSchema,
        },
      },
    } as StandardSchema<T>;
  }

  describe('json schema conversion', () => {
    it('should return the JSON schema from input()', async () => {
      const standardSchema = createStandardSchema<{
        name: string;
        age: number;
      }>({
        jsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            age: { type: 'number' },
          },
          required: ['name', 'age'],
        },
        validate: async value => ({
          value: value as { name: string; age: number },
        }),
      });

      const schema = asSchema(standardSchema);

      expect(await schema.jsonSchema).toStrictEqual({
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          age: { type: 'number' },
        },
        required: ['name', 'age'],
      });
    });

    it('should pass target draft-07 to jsonSchema.input()', async () => {
      let capturedTarget: string | undefined;

      const standardSchema: StandardSchema<{ text: string }> = {
        '~standard': {
          version: 1,
          vendor: 'custom',
          validate: async value => ({ value: value as { text: string } }),
          jsonSchema: {
            input: (options: { target?: string } = {}) => {
              capturedTarget = options.target;
              return {
                type: 'object',
                properties: { text: { type: 'string' } },
              };
            },
            output: () => ({
              type: 'object',
              properties: { text: { type: 'string' } },
            }),
          },
        },
      };

      const schema = asSchema(standardSchema);
      const jsonSchema = await schema.jsonSchema;

      expect(capturedTarget).toBe('draft-07');
      expect(jsonSchema).toStrictEqual({
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
      });
    });

    it('should support nested objects', async () => {
      const standardSchema = createStandardSchema<{
        user: { name: string; email: string };
      }>({
        jsonSchema: {
          type: 'object',
          properties: {
            user: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                email: { type: 'string' },
              },
              required: ['name', 'email'],
            },
          },
          required: ['user'],
        },
        validate: async value => ({
          value: value as { user: { name: string; email: string } },
        }),
      });

      const schema = asSchema(standardSchema);

      expect(await schema.jsonSchema).toStrictEqual({
        type: 'object',
        additionalProperties: false,
        properties: {
          user: {
            type: 'object',
            additionalProperties: false,
            properties: {
              name: { type: 'string' },
              email: { type: 'string' },
            },
            required: ['name', 'email'],
          },
        },
        required: ['user'],
      });
    });

    it('should support arrays', async () => {
      const standardSchema = createStandardSchema<{ items: string[] }>({
        jsonSchema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['items'],
        },
        validate: async value => ({ value: value as { items: string[] } }),
      });

      const schema = asSchema(standardSchema);

      expect(await schema.jsonSchema).toStrictEqual({
        type: 'object',
        additionalProperties: false,
        properties: {
          items: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['items'],
      });
    });
  });

  describe('output validation', () => {
    describe.each([false, true])('async validation: %s', asyncValidation => {
      it.each([
        { issues: [{ message: 'Invalid input' }], includeValue: false },
        { issues: [{ message: 'Invalid input' }], includeValue: true },
        { issues: [], includeValue: false },
        { issues: [], includeValue: true },
      ])(
        'should reject issues $issues with includeValue=$includeValue',
        async ({ issues, includeValue }) => {
          const input = { text: 123 };
          const failure = { issues, ...(includeValue ? { value: input } : {}) };
          const standardSchema = createStandardSchema<{ text: string }>({
            jsonSchema: { type: 'object' },
            validate: () =>
              asyncValidation ? Promise.resolve(failure) : failure,
          });

          const result = await asSchema(standardSchema).validate!(input);

          expect(result.success).toBe(false);
          if (result.success) {
            throw new Error('Expected validation to fail');
          }
          expect(result.error).toBeInstanceOf(TypeValidationError);
          expect(result.error).toMatchObject({ value: input, cause: issues });

          // JSON parsing must not turn a rejected schema result into success.
          const parsed = await safeParseJSON({
            text: JSON.stringify(input),
            schema: standardSchema,
          });
          expect(parsed.success).toBe(false);
        },
      );

      it('should accept an undefined value when issues are undefined', async () => {
        const success = { value: undefined, issues: undefined };
        const standardSchema = createStandardSchema<undefined>({
          jsonSchema: {},
          validate: () =>
            asyncValidation ? Promise.resolve(success) : success,
        });

        await expect(
          asSchema(standardSchema).validate!(undefined),
        ).resolves.toEqual({ success: true, value: undefined });
      });
    });

    it('should validate and return value for valid input', async () => {
      const standardSchema = createStandardSchema<{
        name: string;
        age: number;
      }>({
        jsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            age: { type: 'number' },
          },
        },
        validate: async value => {
          const obj = value as any;
          if (
            typeof obj === 'object' &&
            obj !== null &&
            typeof obj.name === 'string' &&
            typeof obj.age === 'number'
          ) {
            return { value: obj };
          }
          return { issues: [new Error('Invalid input')] };
        },
      });

      const schema = asSchema(standardSchema);
      const result = await schema.validate!({ name: 'John', age: 30 });

      expect(result).toStrictEqual({
        success: true,
        value: { name: 'John', age: 30 },
      });
    });

    it('should return error for invalid input', async () => {
      const standardSchema = createStandardSchema<{
        name: string;
        age: number;
      }>({
        jsonSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            age: { type: 'number' },
          },
        },
        validate: async value => {
          const obj = value as any;
          if (
            typeof obj === 'object' &&
            obj !== null &&
            typeof obj.name === 'string' &&
            typeof obj.age === 'number'
          ) {
            return { value: obj };
          }
          return { issues: [new Error('Invalid input')] };
        },
      });

      const schema = asSchema(standardSchema);
      const result = await schema.validate!({
        name: 'John',
        age: 'not a number',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBeInstanceOf(Error);
        expect(result.error.message).toContain('Type validation failed');
      }
    });

    it('should support transform in validation', async () => {
      const standardSchema = createStandardSchema<{ id: number; name: string }>(
        {
          jsonSchema: {
            type: 'object',
            properties: {
              id: { type: 'string' }, // Input is string
              name: { type: 'string' },
            },
          },
          validate: async value => {
            const obj = value as any;
            // Transform string id to number
            return {
              value: {
                id: parseInt(obj.id, 10),
                name: obj.name,
              },
            };
          },
        },
      );

      const schema = asSchema(standardSchema);
      const result = await schema.validate!({ id: '123', name: 'John' });

      expect(result).toStrictEqual({
        success: true,
        value: { id: 123, name: 'John' },
      });
    });
  });

  describe('asSchema detection', () => {
    it('should detect non-zod standard schema by vendor', async () => {
      const standardSchema: StandardSchema<{ text: string }> = {
        '~standard': {
          version: 1,
          vendor: 'valibot', // non-zod vendor
          validate: async value => ({ value: value as { text: string } }),
          jsonSchema: {
            input: () => ({
              type: 'object',
              properties: { text: { type: 'string' } },
            }),
            output: () => ({
              type: 'object',
              properties: { text: { type: 'string' } },
            }),
          },
        },
      };

      const schema = asSchema(standardSchema);

      expect(await schema.jsonSchema).toStrictEqual({
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
      });
    });
  });

  describe('core interoperability', () => {
    it.each([
      {
        label: 'zod/v3',
        schema: z3.object({ text: z3.string() }),
        expectedErrorCtor: z3.ZodError,
      },
      {
        label: 'zod/v4',
        schema: z4.object({ text: z4.string() }),
        expectedErrorCtor: z4.ZodError,
      },
      {
        label: 'zod/v4/mini',
        schema: z4mini.object({ text: z4mini.string() }),
        expectedErrorCtor: z4.core.$ZodError,
      },
    ])(
      'shares canonical Schema symbol and Zod validation semantics for $label',
      async ({ schema: inputSchema, expectedErrorCtor }) => {
        const adapted = asSchema(inputSchema);

        expect(coreIsSchema(adapted)).toBe(true);
        expect(coreAsSchema(adapted)).toBe(adapted);

        const coreValid = await coreSafeValidateTypes({
          value: { text: 'ok' },
          schema: adapted,
        });
        expect(coreValid).toStrictEqual({
          success: true,
          value: { text: 'ok' },
          rawValue: { text: 'ok' },
        });

        const fullInvalid = await safeValidateTypes({
          value: { text: 123 },
          schema: inputSchema,
        });
        expect(fullInvalid.success).toBe(false);
        if (fullInvalid.success) {
          throw new Error('Expected validation failure');
        }
        expect(fullInvalid.error).toBeInstanceOf(TypeValidationError);
        expect(fullInvalid.error.cause).toBeInstanceOf(expectedErrorCtor);
      },
    );
  });
});
