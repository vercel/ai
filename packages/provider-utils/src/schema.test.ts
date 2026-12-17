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

  it('should pass non-zod standard schemas through to core', async () => {
    const valibotSchema: StandardSchema<{ text: string }> = {
      '~standard': {
        version: 1,
        vendor: 'valibot',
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

    const adapted = asSchema(valibotSchema);
    expect(coreIsSchema(adapted)).toBe(true);
    expect(await adapted.jsonSchema).toStrictEqual({
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string' } },
    });
    await expect(adapted.validate?.({ text: 'ok' })).resolves.toStrictEqual({
      success: true,
      value: { text: 'ok' },
    });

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

    await expect(
      asSchema(CallableStandardSchema).validate?.({ model: 'test-model' }),
    ).resolves.toEqual({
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
