import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod/v4';
import { type InferToolInput, tool } from '../index';

describe('InferToolInput', () => {
  it('infers the input type from a tool with inputSchema', () => {
    const weatherTool = tool({
      inputSchema: z.object({
        city: z.string(),
        countryCode: z.string().length(2),
      }),
      execute: async () => ({ temperature: 72 }),
    });

    expectTypeOf<InferToolInput<typeof weatherTool>>().toEqualTypeOf<{
      city: string;
      countryCode: string;
    }>();
  });
});
