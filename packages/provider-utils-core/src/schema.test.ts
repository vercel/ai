import { TypeValidationError, type JSONSchema7 } from '@ai-sdk/provider';
import { describe, expect, it, vi } from 'vitest';
import { safeParseJSON } from './parse-json';
import {
  asSchema,
  isSchema,
  jsonSchema,
  lazySchema,
  type StandardSchema,
} from './schema';

function createStandardSchema<T>({
  jsonSchema: schema,
  validate,
  vendor = 'custom',
}: {
  jsonSchema?:
    | Record<string, unknown>
    | ((options: { target: string }) => Record<string, unknown>);
  validate?: StandardSchema<T>['~standard']['validate'];
  vendor?: string;
}): StandardSchema<T> {
  return {
    '~standard': {
      version: 1,
      vendor,
      validate: validate ?? (value => ({ value: value as T })),
      ...(schema != null
        ? {
            jsonSchema: {
              input: typeof schema === 'function' ? schema : () => schema,
              output: typeof schema === 'function' ? schema : () => schema,
            },
          }
        : {}),
    },
  };
}

describe('schema (core)', () => {
  it('returns an empty object schema for undefined', async () => {
    const schema = asSchema(undefined);

    expect(isSchema(schema)).toBe(true);
    expect(await schema.jsonSchema).toStrictEqual({
      type: 'object',
      properties: {},
      additionalProperties: false,
    });
  });

  it('caches lazy jsonSchema factories and preserves validate', async () => {
    const createJsonSchema = vi.fn<() => JSONSchema7>(() => ({
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    }));
    const schema = jsonSchema<{ text: string }>(createJsonSchema, {
      validate: value =>
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { text?: unknown }).text === 'string'
          ? { success: true, value: value as { text: string } }
          : { success: false, error: new Error('Invalid text') },
    });

    expect(isSchema(schema)).toBe(true);
    expect(asSchema(schema)).toBe(schema);
    expect(createJsonSchema).not.toHaveBeenCalled();

    const first = await schema.jsonSchema;
    const second = await schema.jsonSchema;
    expect(first).toBe(second);
    expect(createJsonSchema).toHaveBeenCalledTimes(1);

    expect(await schema.validate!({ text: 'ok' })).toStrictEqual({
      success: true,
      value: { text: 'ok' },
    });
    expect(await schema.validate!({ text: 123 })).toStrictEqual({
      success: false,
      error: expect.any(Error),
    });
  });

  it('defers and caches lazySchema creation', () => {
    const inner = jsonSchema<{ count: number }>({ type: 'object' });
    const createSchema = vi.fn(() => inner);
    const lazy = lazySchema(createSchema);

    expect(isSchema(lazy)).toBe(false);
    expect(createSchema).not.toHaveBeenCalled();

    expect(asSchema(lazy)).toBe(inner);
    expect(asSchema(lazy)).toBe(inner);
    expect(createSchema).toHaveBeenCalledTimes(1);
  });

  it('converts Standard JSON Schema with target draft-07 and recursive additionalProperties: false', async () => {
    const input = vi.fn((_options: { target: string }) => ({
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
        tags: {
          type: 'array',
          items: { type: 'string' },
        },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'number' } },
            required: ['id'],
          },
        },
      },
      required: ['user', 'tags', 'entries'],
    }));
    const standard = createStandardSchema<{
      user: { name: string; email: string };
      tags: string[];
      entries: Array<{ id: number }>;
    }>({
      vendor: 'valibot',
      jsonSchema: input,
    });

    const schema = asSchema(standard);
    expect(input).not.toHaveBeenCalled();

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
        tags: {
          type: 'array',
          items: { type: 'string' },
        },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { id: { type: 'number' } },
            required: ['id'],
          },
        },
      },
      required: ['user', 'tags', 'entries'],
    });
    expect(input).toHaveBeenCalledTimes(1);
    expect(input).toHaveBeenCalledWith({ target: 'draft-07' });
  });

  it('throws when a Standard Schema does not support JSON Schema conversion', () => {
    const standard = createStandardSchema<{ text: string }>({
      vendor: 'no-json-schema',
    });

    const schema = asSchema(standard);
    expect(() => schema.jsonSchema).toThrow(
      "Standard schema vendor 'no-json-schema' does not support JSON Schema conversion.",
    );
  });

  it('validates with callable standard schemas', async () => {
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

    await expect(schema.validate!({ model: 'test-model' })).resolves.toEqual({
      success: true,
      value: { model: 'test-model' },
    });

    const invalid = await schema.validate!({ model: 123 });
    expect(invalid.success).toBe(false);
    if (invalid.success) {
      throw new Error('Expected validation to fail');
    }
    expect(invalid.error).toBeInstanceOf(TypeValidationError);
  });

  describe.each([false, true])('async validation: %s', asyncValidation => {
    it.each([
      { issues: [{ message: 'Invalid input' }], includeValue: false },
      { issues: [{ message: 'Invalid input' }], includeValue: true },
      { issues: [], includeValue: false },
      { issues: [], includeValue: true },
    ])(
      'rejects issues $issues with includeValue=$includeValue',
      async ({ issues, includeValue }) => {
        const input = { text: 123 };
        const failure = { issues, ...(includeValue ? { value: input } : {}) };
        const standard = createStandardSchema<{ text: string }>({
          jsonSchema: { type: 'object' },
          validate: () =>
            asyncValidation ? Promise.resolve(failure) : failure,
        });

        const result = await asSchema(standard).validate!(input);
        expect(result.success).toBe(false);
        if (result.success) {
          throw new Error('Expected validation to fail');
        }
        expect(result.error).toBeInstanceOf(TypeValidationError);
        expect(result.error.message).toContain('Type validation failed');
        expect(result.error).toMatchObject({ value: input, cause: issues });

        const parsed = await safeParseJSON({
          text: JSON.stringify(input),
          schema: standard,
        });
        expect(parsed.success).toBe(false);
      },
    );

    it('accepts an undefined value when issues are undefined', async () => {
      const success = { value: undefined, issues: undefined };
      const standard = createStandardSchema<undefined>({
        jsonSchema: {},
        validate: () => (asyncValidation ? Promise.resolve(success) : success),
      });

      await expect(asSchema(standard).validate!(undefined)).resolves.toEqual({
        success: true,
        value: undefined,
      });
    });
  });

  it('supports transforms in Standard Schema validation', async () => {
    const standard = createStandardSchema<{ id: number }>({
      jsonSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
      validate: value => ({
        value: { id: Number.parseInt((value as { id: string }).id, 10) },
      }),
    });

    expect(await asSchema(standard).validate!({ id: '42' })).toStrictEqual({
      success: true,
      value: { id: 42 },
    });
  });
});
