import { describe, expectTypeOf, it } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4 from 'zod/v4';
import type { $ZodType } from 'zod/v4/core';
import {
  asSchema,
  zodSchema,
  type InferSchema,
  type StandardSchema,
} from './schema';
import { tool } from './types/tool';
import type { InferToolInput } from './types/infer-tool-input';
import type { InferToolOutput } from './types/infer-tool-output';

describe('InferSchema type', () => {
  it('should work with StandardSchema', () => {
    type MySchema = StandardSchema<number>;
    type Result = InferSchema<MySchema>;

    expectTypeOf<Result>().toMatchTypeOf<number>();
  });

  it('infers transformed Zod 3 output through Standard Schema', () => {
    const schema = z3.object({
      value: z3.string().transform(value => value.length),
      label: z3.string().optional(),
    });

    expectTypeOf<InferSchema<typeof schema>>().toEqualTypeOf<{
      value: number;
      label?: string;
    }>();
    expectTypeOf(asSchema(schema)._type).toEqualTypeOf<{
      value: number;
      label?: string;
    }>();
    expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<{
      value: number;
      label?: string;
    }>();
  });

  describe('infers Zod 3 output when it differs from the input', () => {
    it('top-level transform', () => {
      const schema = z3.string().transform(value => value.length);

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number>();
    });

    it('optional transform', () => {
      const schema = z3
        .string()
        .transform(value => value.length)
        .optional();

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number | undefined>();
    });

    it('union with a transform', () => {
      const schema = z3.union([
        z3.string().transform(value => value.length),
        z3.boolean(),
      ]);

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number | boolean>();
    });

    it('pipe', () => {
      const schema = z3.string().pipe(z3.coerce.number());

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number>();
    });

    it('default', () => {
      const schema = z3.object({ value: z3.string().default('x') });

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<{ value: string }>();
    });

    it('preprocess', () => {
      const schema = z3.preprocess(value => Number(value), z3.number());

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number>();
    });

    it('catch', () => {
      const schema = z3.number().catch(1);

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number>();
    });

    it('brand', () => {
      const schema = z3.string().brand<'id'>();

      expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<
        string & z3.BRAND<'id'>
      >();
    });
  });

  it('infers transformed Zod 4 output', () => {
    const schema = z4.string().transform(value => value.length);

    expectTypeOf<InferSchema<typeof schema>>().toEqualTypeOf<number>();
    expectTypeOf(asSchema(schema)._type).toEqualTypeOf<number>();
    expectTypeOf(zodSchema(schema)._type).toEqualTypeOf<number>();
  });

  it('supports Zod core schemas without the classic methods', () => {
    type CoreSchema = $ZodType<{ value: number }, { value: string }>;
    expectTypeOf<InferSchema<CoreSchema>>().toEqualTypeOf<{ value: number }>();
  });

  it('infers Zod 3 tool inputs and generator yields', () => {
    const weather = tool({
      inputSchema: z3.object({ city: z3.string() }),
      async *execute({ city }) {
        expectTypeOf(city).toEqualTypeOf<string>();
        yield { state: 'loading' as const };
        yield { state: 'ready' as const, weather: city };
      },
    });

    expectTypeOf<InferToolInput<typeof weather>>().toEqualTypeOf<{
      city: string;
    }>();
    expectTypeOf<InferToolOutput<typeof weather>>().toEqualTypeOf<
      | { state: 'loading'; weather?: never }
      | { state: 'ready'; weather: string }
    >();
  });
});
