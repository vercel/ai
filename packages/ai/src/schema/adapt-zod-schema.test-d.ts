import { tool, type FlexibleSchema } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4mini from 'zod/v4/mini';
import { adaptSchema, withToolSchemas } from '../compat/adapt-zod-schema';

describe('adapt-zod-schema types', () => {
  it('preserves FlexibleSchema and union options types', () => {
    expectTypeOf(adaptSchema(z3.object({ a: z3.string() }))).toEqualTypeOf<
      FlexibleSchema<{ a: string }>
    >();
    expectTypeOf(
      adaptSchema(z4mini.object({ b: z4mini.number() })),
    ).toEqualTypeOf<FlexibleSchema<{ b: number }>>();

    const weather = tool({
      inputSchema: z3.object({ city: z3.string() }),
      execute: async ({ city }) => city,
    });
    type UnionOpts = ({ prompt: string } | { messages: string[] }) & {
      tools?: { weather: typeof weather };
    };
    const opts = {} as UnionOpts;
    expectTypeOf(withToolSchemas(opts)).toEqualTypeOf<UnionOpts>();
  });
});
