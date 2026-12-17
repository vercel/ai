import { MockLanguageModelV4 } from '@ai-sdk/core/test';
import {
  experimental_toolCaller,
  jsonSchema,
  lazySchema,
  tool,
} from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it, vi } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4mini from 'zod/v4/mini';
import {
  parseToolCall,
  prepareTools,
  validateToolContext,
} from '../../internal/index';
import {
  fingerprintTools,
  generateObject,
  generateText,
  InvalidArgumentError,
  Output,
  streamObject,
  streamText,
} from '../index';

const z3City = z3.object({ city: z3.string() });
const miniCity = z4mini.object({ city: z4mini.string() });
const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function createCityModel(text = '{"city":"NYC"}') {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    },
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: text },
        { type: 'text-end', id: '1' },
        {
          type: 'finish',
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        },
      ]),
    }),
  });
}

describe('Zod schema compatibility wrappers', () => {
  it('preserves original tool identity and prototype lifecycle hooks for frozen Zod 3, Mini, and local callers', async () => {
    const frozenWeather = Object.freeze(
      tool({ inputSchema: z3City, contextSchema: miniCity }),
    );
    const localCaller = experimental_toolCaller(
      tool({ inputSchema: jsonSchema({ type: 'object' }) }),
      { type: 'local', bind: () => tool({ inputSchema: z3City }) },
    );
    const tools = { weather: frozenWeather, caller: localCaller };
    const seenTools: unknown[] = [];

    class LifecycleOptions {
      readonly #model = createCityModel('ok');
      get model() {
        return this.#model;
      }
      readonly prompt = 'hi';
      readonly _internal = undefined;
      readonly tools = tools;
      readonly toolsContext = { weather: { city: 'NYC' } };
      readonly experimental_toolCallers: { weather: ['caller'] } = {
        weather: ['caller'],
      };
      onStart(event: { tools?: unknown }) {
        seenTools.push(event.tools);
      }
      onStepStart(event: { tools?: unknown }) {
        seenTools.push(event.tools);
      }
    }

    await generateText(Object.freeze(new LifecycleOptions()));
    await streamText(Object.freeze(new LifecycleOptions())).consumeStream();

    expect(seenTools).toHaveLength(4);
    for (const seen of seenTools) {
      expect(seen).toBe(tools);
    }
    expect(frozenWeather.inputSchema).toBe(z3City);
  });

  it('adapts Zod 3 and Mini across Output, generateObject, and streamObject while preserving validation order', async () => {
    expect(
      await Output.object({ schema: z3City }).responseFormat,
    ).toMatchObject({
      type: 'json',
      schema: { properties: { city: { type: 'string' } }, required: ['city'] },
    });
    expect(
      await Output.array({ element: miniCity }).responseFormat,
    ).toMatchObject({ type: 'json', schema: { required: ['elements'] } });

    const factory = vi.fn(() =>
      jsonSchema<{ city: string }>({ type: 'object' }),
    );
    expect(() =>
      Output.array({ element: lazySchema(factory), minItems: -1 }),
    ).toThrow(InvalidArgumentError);
    expect(factory).not.toHaveBeenCalled();

    const model = createCityModel();
    expect(
      (await generateObject({ model, schema: miniCity, prompt: 'hi' })).object,
    ).toEqual({ city: 'NYC' });
    const result = streamObject({ model, schema: z3City, prompt: 'hi' });
    await convertAsyncIterableToArray(result.partialObjectStream);
    expect(await result.object).toEqual({ city: 'NYC' });
  });

  it('adapts internal tool helpers and fingerprintTools while preserving tool identity in repairToolCall', async () => {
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
