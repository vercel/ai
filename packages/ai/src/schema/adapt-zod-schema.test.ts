import { asSchema as asCoreSchema } from '@ai-sdk/core';
import { MockLanguageModelV4 } from '@ai-sdk/core/test';
import {
  experimental_toolCaller,
  jsonSchema,
  lazySchema,
  tool,
  type FlexibleSchema,
  type StandardSchema,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { convertArrayToReadableStream } from '@ai-sdk/provider-utils/test';
import { describe, expect, it, vi } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4 from 'zod/v4';
import * as z4mini from 'zod/v4/mini';
import { generateText } from '../compat/generate-text';
import * as Output from '../compat/output';
import { parseToolCall } from '../compat/parse-tool-call';
import { streamText } from '../compat/stream-text';
import { fingerprintTools } from '../compat/tool-fingerprint';
import { validateToolContext } from '../compat/validate-tool-context';
import { prepareTools } from '../compat/prepare-tools';
import { adaptSchema, withToolSchemas } from '../compat/adapt-zod-schema';

const z3City = z3.object({ city: z3.string() });
const miniCity = z4mini.object({ city: z4mini.string() });
const zod41Like = (() => {
  const base = z4.object({ city: z4.string() });
  return Object.create(base, {
    '~standard': {
      value: {
        version: 1,
        vendor: 'zod',
        validate: base['~standard'].validate,
      },
      enumerable: true,
    },
  }) as FlexibleSchema<{ city: string }>;
})();
const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

describe('adaptSchema', () => {
  it.each([
    ['Zod 3', z3City],
    ['Zod Mini', miniCity],
    ['Zod 4.1 without ~standard.jsonSchema', zod41Like],
  ])('adapts %s for @ai-sdk/core', async (_label, input) => {
    const core = asCoreSchema(adaptSchema(input));
    expect(await core.jsonSchema).toMatchObject({
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    });
    expect(await core.validate?.({ city: 'NYC' })).toEqual({
      success: true,
      value: { city: 'NYC' },
    });
    expect((await core.validate?.({ city: 123 }))?.success).toBe(false);
  });

  it('passes non-Zod, lazy, and existing schemas through unchanged', () => {
    const json = jsonSchema<{ a: string }>({ type: 'object' });
    const factory = vi.fn(() => json);
    const lazy = lazySchema(factory);
    const external: StandardSchema<{ a: string }> = {
      '~standard': {
        version: 1,
        vendor: 'valibot',
        validate: v => ({ value: v as { a: string } }),
      },
    };
    expect(adaptSchema(undefined)).toBeUndefined();
    expect(adaptSchema(json)).toBe(json);
    expect(adaptSchema(lazy)).toBe(lazy);
    expect(factory).not.toHaveBeenCalled();
    expect(adaptSchema(external)).toBe(external);
  });
});

describe('withToolSchemas and ai wrappers', () => {
  it('preserves original tool identity in lifecycle hooks while supporting Zod 3, Mini, frozen tools, and local callers', async () => {
    const absent: { prompt: string; tools?: ToolSet } = { prompt: 'hi' };
    expect(withToolSchemas(absent)).toBe(absent);

    const frozenWeather = Object.freeze(
      tool({ inputSchema: z3City, contextSchema: miniCity }),
    );
    const localCaller = experimental_toolCaller(
      tool({ inputSchema: jsonSchema({ type: 'object' }) }),
      { type: 'local', bind: () => tool({ inputSchema: z3City }) },
    );
    const tools = { weather: frozenWeather, caller: localCaller };
    expect(withToolSchemas({ prompt: 'hi', tools }).tools).toBe(tools);

    let genStartTools: unknown;
    let genStepTools: unknown;
    await generateText({
      model: new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'ok' }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
          warnings: [],
        }),
      }),
      prompt: 'hi',
      tools,
      toolsContext: { weather: { city: 'NYC' } },
      experimental_toolCallers: { weather: ['caller'] },
      onStart: event => {
        genStartTools = event.tools;
      },
      onStepStart: event => {
        genStepTools = event.tools;
      },
    });
    expect(genStartTools).toBe(tools);
    expect(genStepTools).toBe(tools);
    expect(frozenWeather.inputSchema).toBe(z3City);

    let streamStartTools: unknown;
    let streamStepTools: unknown;
    const streamResult = streamText({
      model: new MockLanguageModelV4({
        doStream: async () => ({
          stream: convertArrayToReadableStream([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: 'ok' },
            { type: 'text-end', id: '1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage,
            },
          ]),
        }),
      }),
      prompt: 'hi',
      tools,
      toolsContext: { weather: { city: 'NYC' } },
      onStart: event => {
        streamStartTools = event.tools;
      },
      onStepStart: event => {
        streamStepTools = event.tools;
      },
    });
    await streamResult.consumeStream();
    expect(streamStartTools).toBe(tools);
    expect(streamStepTools).toBe(tools);
  });

  it('adapts Output factories and plain tool helpers with Zod 3 and Zod Mini', async () => {
    expect(
      await Output.object({ schema: z3City }).responseFormat,
    ).toMatchObject({ type: 'json', schema: { required: ['city'] } });
    expect(
      await Output.array({ element: miniCity }).responseFormat,
    ).toMatchObject({ type: 'json', schema: { required: ['elements'] } });

    const tools = {
      weather: {
        description: 'Weather',
        inputSchema: z3City,
        contextSchema: miniCity,
      },
    };
    expect(await prepareTools({ tools })).toMatchObject([
      { name: 'weather', inputSchema: { required: ['city'] } },
    ]);
    let repairedTools: unknown;
    expect(
      await parseToolCall({
        toolCall: {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'weather',
          input: '{}',
        },
        tools,
        repairToolCall: async ({ tools: t, inputSchema }) => {
          repairedTools = t;
          expect(await inputSchema({ toolName: 'weather' })).toMatchObject({
            required: ['city'],
          });
          return {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'weather',
            input: '{"city":"Boston"}',
          };
        },
        messages: [],
        instructions: undefined,
      }),
    ).toMatchObject({ toolName: 'weather', input: { city: 'Boston' } });
    expect(repairedTools).toBe(tools);
    expect(typeof (await fingerprintTools(tools)).weather).toBe('string');
    await expect(
      validateToolContext({
        toolName: 'weather',
        context: { city: 'Boston' },
        contextSchema: tools.weather.contextSchema,
      }),
    ).resolves.toEqual({ city: 'Boston' });
  });
});
