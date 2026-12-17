import { describe, expectTypeOf, it } from 'vitest';
import {
  asSchema as coreAsSchema,
  tool as coreTool,
  type FlexibleSchema as CoreFlexibleSchema,
  type InferSchema as CoreInferSchema,
  type Schema as CoreSchema,
  type Tool as CoreTool,
  type ToolSet as CoreToolSet,
} from '@ai-sdk/provider-utils-core';
import * as z3 from 'zod/v3';
import * as z4 from 'zod/v4';
import * as z4mini from 'zod/v4/mini';
import type { $ZodType } from 'zod/v4/core';
import {
  asSchema,
  zodSchema,
  type FlexibleSchema,
  type InferSchema,
  type Schema,
  type StandardSchema,
} from './schema';
import {
  tool,
  type Tool,
  type ToolSet,
  type InferToolInput,
  type InferToolOutput,
} from './index';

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

  it('shares canonical Schema, FlexibleSchema, Tool, and ToolSet types bidirectionally with @ai-sdk/provider-utils-core', () => {
    expectTypeOf<Schema<{ city: string }>>().toEqualTypeOf<
      CoreSchema<{ city: string }>
    >();
    expectTypeOf<FlexibleSchema<{ city: string }>>().toEqualTypeOf<
      CoreFlexibleSchema<{ city: string }>
    >();
    expectTypeOf<Tool<{ city: string }, string>>().toEqualTypeOf<
      CoreTool<{ city: string }, string>
    >();
    expectTypeOf<ToolSet>().toEqualTypeOf<CoreToolSet>();

    const z3Schema = z3.object({ city: z3.string() });
    const z4Schema = z4.object({ city: z4.string() });
    const miniSchema = z4mini.object({ city: z4mini.string() });

    expectTypeOf<CoreInferSchema<typeof z3Schema>>().toEqualTypeOf<{
      city: string;
    }>();
    expectTypeOf<CoreInferSchema<typeof z4Schema>>().toEqualTypeOf<{
      city: string;
    }>();
    expectTypeOf<CoreInferSchema<typeof miniSchema>>().toEqualTypeOf<{
      city: string;
    }>();

    const wrappedZodSchema = zodSchema(miniSchema);
    const asCoreFromZod: CoreSchema<{ city: string }> =
      coreAsSchema(wrappedZodSchema);
    const asFullFromCore: Schema<{ city: string }> = asCoreFromZod;
    expectTypeOf(asFullFromCore).toEqualTypeOf<CoreSchema<{ city: string }>>();

    const fullCreatedTool = tool({
      inputSchema: z3Schema,
      execute: async ({ city }) => city.toUpperCase(),
    });
    const coreCreatedTool = coreTool({
      inputSchema: z4Schema,
      execute: async ({ city }) => city.toLowerCase(),
    });

    const coreToolRef: CoreTool<{ city: string }, string> = fullCreatedTool;
    const fullToolRef: Tool<{ city: string }, string> = coreCreatedTool;
    const mixedCoreToolSet: CoreToolSet = { fullCreatedTool, coreCreatedTool };
    const mixedFullToolSet: ToolSet = mixedCoreToolSet;
    const backToCoreToolSet: CoreToolSet = mixedFullToolSet;

    expectTypeOf(coreToolRef).toExtend<Tool<{ city: string }, string>>();
    expectTypeOf(fullToolRef).toExtend<CoreTool<{ city: string }, string>>();
    expectTypeOf(backToCoreToolSet).toEqualTypeOf<ToolSet>();
  });
});
