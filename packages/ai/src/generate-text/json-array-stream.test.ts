import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray as collect,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod/v4';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { JsonArraySnapshot } from '../util/json-array-stream';
import * as Output from './output';
import { streamText, streamTextLowMemory } from './stream-text';

function modelFor(deltas: string[]) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
        { type: 'text-start', id: '1' },
        ...deltas.map(delta => ({
          type: 'text-delta' as const,
          id: '1',
          delta,
        })),
        { type: 'text-end', id: '1' },
        {
          type: 'finish',
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: {
            inputTokens: {
              total: 1,
              noCache: 1,
              cacheRead: undefined,
              cacheWrite: undefined,
            },
            outputTokens: { total: 1, text: 1, reasoning: undefined },
          },
        },
      ]),
    }),
  });
}

const prompt = 'List items';

describe.each(['json', 'object'] as const)('Output.%s', mode => {
  const output =
    mode === 'json' ? Output.json() : Output.object({ schema: z.unknown() });

  it.each([1, 2, 7, 21, 1000])(
    'matches the stateless parser at chunk size %i',
    async size => {
      for (const text of [
        '[1,12,-3.14e-2,true,false,null,"hello",[],{}]',
        ' { "items" : [ {"id":1,"tags":["a,]", "b\\\"c", "\\u1234", "🌍"]}, {"id":2} ] } ',
        '{"items":[1,2], "next":true}',
        '{"items":[1],"items":[3]}',
        '{"other": 1, "items": [1,2]}',
        '{"items":[1,]}',
        '{"items":[{"x":1}, {"x":2} invalid]}',
        '{"items":[{"__proto__":1}]}',
        '{"__proto__":[1,2]}',
        '{"items":[]} trailing',
      ]) {
        const deltas = [];
        for (let i = 0; i < text.length; i += size)
          deltas.push(text.slice(i, i + size));
        const options = { model: modelFor(deltas), output, prompt };
        // Wrapping the built-in parser opts out of the incremental path.
        const wrapped: Output.Output<unknown, unknown, never> = {
          ...output,
          parsePartialOutput: options => output.parsePartialOutput(options),
        };
        const reference = streamText({ ...options, output: wrapped });
        const result = streamText(options);
        const expected = await collect(reference.partialOutputStream);
        expect(await collect(result.partialOutputStream), text).toEqual(
          expected,
        );
        expect(await collect(result.partialOutputStream), text).toEqual(
          expected,
        );
        expect(await collect(result.textStream), text).toEqual(
          await collect(reference.textStream),
        );
      }
    },
  );

  it('keeps partial arrays lazy until read and isolates concurrent readers', async () => {
    const getter = vi.spyOn(JsonArraySnapshot.prototype, 'partial', 'get');
    try {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const text = JSON.stringify({ rows });
      const result = streamText({
        model: modelFor(['{"rows":[', '{"id":1}', ',{"id":2}', ',{"id":3}]}']),
        prompt,
        output,
      });
      expect((await collect(result.textStream)).join('')).toBe(text);
      expect(getter).not.toHaveBeenCalled();
      const [left, right] = await Promise.all([
        collect(result.partialOutputStream),
        collect(result.partialOutputStream),
      ]);
      const expected = rows.map((_, i) => ({ rows: rows.slice(0, i + 1) }));
      expected.unshift({ rows: [] });
      expect(left).toEqual(expected);
      expect(right).toEqual(expected);
      expect(getter).toHaveBeenCalledTimes(8);
      expect(left[1]).not.toBe(right[1]);
      expect(await result.output).toEqual({ rows });
    } finally {
      getter.mockRestore();
    }
  });

  it('honors overridden parsers', async () => {
    const custom =
      mode === 'json' ? Output.json() : Output.object({ schema: z.unknown() });
    custom.parsePartialOutput = vi.fn(async () => ({ partial: 'override' }));
    const result = streamText({
      model: modelFor(['[1', ',2]']),
      prompt,
      output: custom,
    });
    expect(await collect(result.partialOutputStream)).toEqual(['override']);
    expect(custom.parsePartialOutput).toHaveBeenCalledTimes(2);
  });
});

it('isolates edits to flat rows and nested arrays across snapshots and replays', async () => {
  const output = Output.object({
    schema: z.object({
      rows: z.array(
        z.object({ id: z.number(), tags: z.array(z.string()).optional() }),
      ),
    }),
  });
  const result = streamText({
    prompt,
    output,
    model: modelFor([
      '{"rows":[{"id":1}',
      ',{"id":2}',
      ',{"id":3,"tags":["a"]}',
      ',{"id":4}]}',
    ]),
  });
  const parts = await collect(result.partialOutputStream);
  parts[0].rows![0]!.id = 99;
  parts[2].rows![2]!.tags!.push('b');
  parts[2].rows!.reverse();
  const final = {
    rows: [{ id: 1 }, { id: 2 }, { id: 3, tags: ['a'] }, { id: 4 }],
  };
  expect(parts[1].rows![0]).toEqual({ id: 1 });
  expect(parts.at(-1)).toEqual(final);
  expect((await collect(result.partialOutputStream))[2]).toEqual({
    rows: final.rows.slice(0, 3),
  });
  expect(await result.output).toEqual(final);
});

it('keeps a shared specification independent across streams and supports single-consumer mode', async () => {
  const output = Output.json();
  const options = (id: number) => ({
    model: modelFor(['[', String(id), ']']),
    prompt,
    output,
  });
  const a = streamText(options(1));
  const b = streamText(options(2));
  const c = streamTextLowMemory(options(3));
  expect(
    await Promise.all([a, b, c].map(r => collect(r.partialOutputStream))),
  ).toEqual([
    [[], [1]],
    [[], [2]],
    [[], [3]],
  ]);
  expect(() => c.partialOutputStream).toThrow();
});

it('does not drain the replay stream again to return settled results', async () => {
  const result = streamText({
    prompt,
    output: Output.json(),
    model: modelFor(['[1,2]']),
  });
  await result.consumeStream();
  const consume = vi.spyOn(result, 'consumeStream');
  await Promise.all([
    result.finishReason,
    result.rawFinishReason,
    result.totalUsage,
    result.stoppedBy,
    result.steps,
  ]);
  expect(consume).not.toHaveBeenCalled();
});

it('returns independent ordinary objects for small, wide and inherited key names', async () => {
  for (const row of [
    { a: 0, b: false, c: null, d: '', e: 5 },
    { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 },
    { constructor: 'value', toString: 'text' },
  ]) {
    const result = streamText({
      model: modelFor([
        '[' + JSON.stringify(row),
        ',' + JSON.stringify(row) + ']',
      ]),
      output: Output.json(),
      prompt,
    });
    await result.consumeStream();
    const reader = result.partialOutputStream.getReader();
    const first = (await reader.read()).value;
    const second = (await reader.read()).value;
    await reader.closed;
    expect(first).toStrictEqual([row]);
    expect(second).toStrictEqual([row, row]);
    if (!Array.isArray(first) || !Array.isArray(second)) {
      throw new Error('Expected array partials');
    }
    expect(Object.getPrototypeOf(first[0])).toBe(Object.prototype);
    expect(first[0]).not.toBe(second[0]);
  }
});

it('keeps the original partials when a stream retries with a different array', async () => {
  const success = modelFor(['{"next":[2]}']);
  let attempts = 0;
  const result = streamText({
    model: new MockLanguageModelV4({
      doStream: async options =>
        attempts++ === 0
          ? {
              stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: '{"first":[1,' },
                { type: 'error', error: new Error('retry') },
              ]),
            }
          : success.doStream(options),
    }),
    prompt,
    output: Output.json(),
    streamRetries: 1,
    onError: () => {},
  });
  const live = await collect(result.partialOutputStream);
  expect(live).toEqual([{ first: [1] }, { next: [2] }]);
  expect(await collect(result.partialOutputStream)).toEqual(live);
  expect(await result.output).toEqual({ next: [2] });
});
