import { describe, expectTypeOf, it } from 'vitest';
import {
  asSchema,
  jsonSchema,
  lazySchema,
  type FlexibleSchema,
  type InferSchema,
  type Schema,
  type StandardSchema,
} from './schema';
import type { InferToolInput } from './types/infer-tool-input';
import type { InferToolOutput } from './types/infer-tool-output';
import { dynamicTool, tool, type Tool } from './types/tool';
import type { ToolSet } from './types/tool-set';

describe('core schema and tool types', () => {
  it('infers Schema, LazySchema, and StandardSchema types', () => {
    type MyStandardSchema = StandardSchema<{ id: number }>;
    const myJsonSchema = jsonSchema<{ name: string }>({ type: 'object' });
    const myLazySchema = lazySchema(() => myJsonSchema);

    expectTypeOf<InferSchema<MyStandardSchema>>().toEqualTypeOf<{
      id: number;
    }>();
    expectTypeOf<InferSchema<typeof myJsonSchema>>().toEqualTypeOf<{
      name: string;
    }>();
    expectTypeOf<InferSchema<typeof myLazySchema>>().toEqualTypeOf<{
      name: string;
    }>();

    expectTypeOf(asSchema(myJsonSchema)).toEqualTypeOf<
      Schema<{ name: string }>
    >();
    expectTypeOf(asSchema(myLazySchema)).toEqualTypeOf<
      Schema<{ name: string }>
    >();
  });

  it('infers tool input and output with JSON Schema and Standard Schema', () => {
    const standardInput: StandardSchema<{ city: string }> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: value => ({ value: value as { city: string } }),
      },
    };

    const weatherTool = tool({
      inputSchema: standardInput,
      execute: async ({ city }) => {
        expectTypeOf(city).toEqualTypeOf<string>();
        return { temperature: 72 };
      },
    });

    expectTypeOf<InferToolInput<typeof weatherTool>>().toEqualTypeOf<{
      city: string;
    }>();
    expectTypeOf<InferToolOutput<typeof weatherTool>>().toEqualTypeOf<{
      temperature: number;
    }>();

    const flexible: FlexibleSchema<{ city: string }> = standardInput;
    const dyn = dynamicTool({
      inputSchema: flexible,
      execute: async input => input,
    });

    const tools: ToolSet = { weatherTool, dyn };
    expectTypeOf(tools).toExtend<ToolSet>();
    expectTypeOf(weatherTool).toExtend<
      Tool<{ city: string }, { temperature: number }>
    >();
  });
});
