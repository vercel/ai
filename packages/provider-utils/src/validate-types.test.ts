import { TypeValidationError } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { safeValidateTypes, validateTypes } from './validate-types';
import type { StandardSchema } from './schema';

const customSchema: StandardSchema<{ name: string; age: number }> = {
  '~standard': {
    version: 1,
    vendor: 'custom',
    validate: async (value: any) => {
      return typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        typeof value.name === 'string' &&
        'age' in value &&
        typeof value.age === 'number'
        ? { value }
        : { issues: [new Error('Invalid input')] };
    },
    jsonSchema: {
      input: () => ({
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'number' },
        },
      }),
      output: () => ({
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'number' },
        },
      }),
    },
  },
};

describe('validateTypes', () => {
  it('should return validated object for valid input', async () => {
    const input = { name: 'John', age: 30 };
    expect(await validateTypes({ value: input, schema: customSchema })).toEqual(
      input,
    );
  });

  it('should throw TypeValidationError for invalid input', async () => {
    const input = { name: 'John', age: '30' };

    try {
      await validateTypes({
        value: input,
        schema: customSchema,
      });
      expect.fail('Expected TypeValidationError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(TypeValidationError);

      const typedError = error as TypeValidationError;

      expect({
        name: typedError.name,
        value: typedError.value,
        cause: typedError.cause,
        message: typedError.message,
      }).toStrictEqual({
        name: 'AI_TypeValidationError',
        value: input,
        cause: [expect.any(Error)],
        message: expect.stringContaining('Type validation failed'),
      });
    }
  });
});

describe('safeValidateTypes', () => {
  it('should return validated object for valid input', async () => {
    const input = { name: 'John', age: 30 };
    const result = await safeValidateTypes({
      value: input,
      schema: customSchema,
    });
    expect(result).toEqual({ success: true, value: input, rawValue: input });
  });

  it('should return error object for invalid input', async () => {
    const input = { name: 'John', age: '30' };
    const result = await safeValidateTypes({
      value: input,
      schema: customSchema,
    });

    expect(result).toEqual({
      success: false,
      error: expect.any(TypeValidationError),
      rawValue: input,
    });

    if (!result.success) {
      expect(result.error).toBeInstanceOf(TypeValidationError);
      expect(result.error.value).toEqual(input);
      expect(result.error.message).toContain('Type validation failed');
    }
  });

  it('should fail closed when given an unrecognized or malformed schema', async () => {
    const invalidSchemas = [
      {} as any,
      null as any,
      undefined as any,
      (() => ({})) as any,
    ];

    for (const invalidSchema of invalidSchemas) {
      const result = await safeValidateTypes({
        value: { anything: true },
        schema: invalidSchema,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBeInstanceOf(TypeValidationError);
      }
    }
  });

  it('should validate callable Standard Schemas without invoking them as lazy factories', async () => {
    const callableStandardSchema: StandardSchema<string> = Object.assign(
      () => {
        throw new Error('Should not be invoked as a lazy schema factory');
      },
      {
        '~standard': {
          version: 1 as const,
          vendor: 'arktype',
          validate: (value: unknown) =>
            typeof value === 'string'
              ? { value }
              : { issues: [{ message: 'Expected string' }] },
        },
      },
    );

    const valid = await safeValidateTypes({
      value: 'hello',
      schema: callableStandardSchema,
    });
    expect(valid).toEqual({ success: true, value: 'hello', rawValue: 'hello' });

    const invalid = await safeValidateTypes({
      value: 123,
      schema: callableStandardSchema,
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error).toBeInstanceOf(TypeValidationError);
    }
  });
});
