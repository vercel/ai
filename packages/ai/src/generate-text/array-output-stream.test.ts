import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { tool } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import * as z3 from 'zod/v3';
import * as z4 from 'zod/v4';
import { streamObject } from '../generate-object/stream-object';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { ArrayOutputSnapshot } from '../util/array-output-stream';
import * as Output from './output';
import { isStepCount } from './stop-condition';
import { type EnrichedStreamPart, streamText } from './stream-text';

function modelFor(text: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
        { type: 'text-start', id: '1' },
        ...Array.from(text, delta => ({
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

it('publishes every element of a new step after a tool call', async () => {
  let step = 0;
  const result = streamText({
    model: new MockLanguageModelV4({
      doStream: async options => {
        if (step++ > 0) {
          return modelFor('{"elements":[3,4,5]}').doStream(options);
        }
        return {
          stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{"elements":[1,2]}' },
            { type: 'text-end', id: '1' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'lookup',
              input: '{}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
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
        };
      },
    }),
    tools: {
      lookup: tool({ inputSchema: z4.object({}), execute: async () => 'done' }),
    },
    stopWhen: isStepCount(2),
    prompt: 'Return numbers',
    output: Output.array({ element: z4.number() }),
  });

  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
    1, 2, 3, 4, 5,
  ]);
  expect(await result.output).toEqual([3, 4, 5]);
});

it('publishes every recovered element after a stream retry', async () => {
  let attempt = 0;
  const result = streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream<LanguageModelV4StreamPart>(
          attempt++ === 0
            ? [
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: '{"elements":[1,2,3' },
                { type: 'error', error: new Error('retry') },
              ]
            : [
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: '{"elements":[4,5,6]}' },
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
              ],
        ),
      }),
    }),
    prompt: 'Return numbers',
    output: Output.array({ element: z4.number() }),
    streamRetries: 1,
    onError: () => {},
  });

  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
    1, 2, 4, 5, 6,
  ]);
  expect(await result.output).toEqual([4, 5, 6]);
});

it('publishes every recovered element after reset-step', async () => {
  const output = Output.array({ element: z4.number() });
  const stream = convertArrayToReadableStream<EnrichedStreamPart<{}, number[]>>(
    [
      {
        part: { type: 'text-delta', id: '1', text: '{"elements":[1,2,3' },
        partialOutput: [1, 2],
      },
      { part: { type: 'reset-step' }, partialOutput: undefined },
      {
        part: { type: 'text-delta', id: '2', text: '{"elements":[4,5]}' },
        partialOutput: [4, 5],
      },
    ],
  );

  const elements = stream.pipeThrough(output.createElementStreamTransform()!);
  expect(await convertReadableStreamToArray(elements)).toEqual([1, 2, 4, 5]);
});

describe.each(['streamText', 'streamObject'] as const)(
  '%s array streaming',
  api => {
    it.each(['v3', 'v4'] as const)(
      'validates each completed element once, then validates the final output with Zod %s',
      async version => {
        const validate = vi.fn();
        const schema =
          version === 'v3'
            ? z3.object({ value: z3.string() }).superRefine(validate)
            : z4.object({ value: z4.string() }).superRefine(validate);
        const values = Array.from({ length: 20 }, (_, i) => ({
          value: `value ${i}`,
        }));
        const model = modelFor(JSON.stringify({ elements: values }));
        const result =
          api === 'streamText'
            ? streamText({
                model,
                prompt: 'Return elements',
                output: Output.array({ element: schema }),
              })
            : streamObject({
                model,
                prompt: 'Return elements',
                output: 'array',
                schema,
              });

        expect(await convertAsyncIterableToArray(result.elementStream)).toEqual(
          values,
        );
        expect(
          await (api === 'streamText'
            ? (result as ReturnType<typeof streamText>).output
            : (result as ReturnType<typeof streamObject>).object),
        ).toEqual(values);
        expect(validate).toHaveBeenCalledTimes(values.length * 2);
      },
    );

    it('hands published array state back to the existing parser without duplicate partials or text', async () => {
      const schema = z4.number();
      const createResult = () => {
        const model = modelFor('{"elements":[1,2],"other":3}');
        return api === 'streamText'
          ? streamText({
              model,
              prompt: 'Return elements',
              output: Output.array({ element: schema }),
            })
          : streamObject({
              model,
              prompt: 'Return elements',
              output: 'array',
              schema,
            });
      };
      // Legacy streamObject exposes a single-consumer stream.
      const partialResult = createResult();
      const partialStream =
        'partialOutputStream' in partialResult
          ? partialResult.partialOutputStream
          : partialResult.partialObjectStream;
      const [partials, elements, text] = await Promise.all([
        convertAsyncIterableToArray(partialStream),
        convertAsyncIterableToArray(createResult().elementStream),
        convertAsyncIterableToArray(createResult().textStream),
      ]);
      expect(partials).toEqual([[], [1], [1, 2]]);
      expect(elements).toEqual([1, 2]);
      expect(text.join('')).toBe(
        api === 'streamText' ? '{"elements":[1,2],"other":3}' : '[1,2]',
      );
    });

    it('retains compatibility with nonstandard envelopes through the existing parser', async () => {
      const schema = z4.object({ value: z4.number() });
      const model = modelFor(
        '{"other": [], "elements": [{"value":1}, {"value":2}]}',
      );
      const result =
        api === 'streamText'
          ? streamText({
              model,
              prompt: 'Return elements',
              output: Output.array({ element: schema }),
            })
          : streamObject({
              model,
              prompt: 'Return elements',
              output: 'array',
              schema,
            });
      expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
        { value: 1 },
        { value: 2 },
      ]);
    });
  },
);

it('isolates concurrent streams that reuse an Output.array specification', async () => {
  const output = Output.array({ element: z4.number() });
  const results = [1, 2].map(value =>
    streamText({
      model: modelFor(JSON.stringify({ elements: [value] })),
      prompt: 'Return elements',
      output,
    }),
  );
  expect(
    await Promise.all(
      results.map(result => convertAsyncIterableToArray(result.elementStream)),
    ),
  ).toEqual([[1], [2]]);
});

it('resets incremental parsing after a failed stream attempt', async () => {
  const successful = modelFor('{"elements":[2]}');
  let calls = 0;
  const result = streamText({
    model: new MockLanguageModelV4({
      doStream: async options =>
        calls++ === 0
          ? {
              stream: convertArrayToReadableStream<LanguageModelV4StreamPart>([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: '{"elements":[1,' },
                { type: 'error', error: new Error('retry') },
              ]),
            }
          : successful.doStream(options),
    }),
    prompt: 'Return elements',
    output: Output.array({ element: z4.number() }),
    streamRetries: 1,
    onError: () => {},
  });
  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([2]);
  expect(await result.output).toEqual([2]);
});

it('honors an overridden partial parser on a built-in array output', async () => {
  const output = Output.array({ element: z4.number() });
  output.parsePartialOutput = vi.fn(async () => ({ partial: [99] }));
  const result = streamText({
    model: modelFor('{"elements":[1]}'),
    prompt: 'Return elements',
    output,
  });
  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([99]);
  expect(output.parsePartialOutput).toHaveBeenCalled();
});

it('reads elements without materializing any partial arrays until replay', async () => {
  const partial = vi.spyOn(ArrayOutputSnapshot.prototype, 'partial', 'get');
  try {
    const result = streamText({
      model: modelFor('{"elements":[1,2,3]}'),
      prompt: 'Return elements',
      output: Output.array({ element: z4.number() }),
    });

    expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
      1, 2, 3,
    ]);
    expect(partial).not.toHaveBeenCalled();
    expect(
      await convertAsyncIterableToArray(result.partialOutputStream),
    ).toEqual([[], [1], [1, 2], [1, 2, 3]]);
    expect(partial).toHaveBeenCalledTimes(4);
  } finally {
    partial.mockRestore();
  }
});

it('replays the original array prefixes after consuming and editing partials', async () => {
  const result = streamText({
    model: modelFor('{"elements":[1,2,3]}'),
    prompt: 'Return elements',
    output: Output.array({ element: z4.number() }),
  });

  const partials = await convertAsyncIterableToArray(
    result.partialOutputStream,
  );
  expect(partials).toEqual([[], [1], [1, 2], [1, 2, 3]]);
  partials[1].push(99);
  partials[2].reverse();

  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
    1, 2, 3,
  ]);
  expect(await convertAsyncIterableToArray(result.partialOutputStream)).toEqual(
    [[], [1], [1, 2], [1, 2, 3]],
  );
  expect(await result.output).toEqual([1, 2, 3]);
});

it('reports only the prefix that exceeded maxItems when replaying elements', async () => {
  const result = streamText({
    model: modelFor('{"elements":[1,2,3,4]}'),
    prompt: 'Return elements',
    output: Output.array({ element: z4.number(), maxItems: 2 }),
  });

  await result.consumeStream();
  await expect(
    convertAsyncIterableToArray(result.elementStream),
  ).rejects.toMatchObject({
    name: 'AI_TypeValidationError',
    value: [1, 2, 3],
  });
});

it('exposes ordinary partial arrays to custom element transforms', async () => {
  const output = Output.array({ element: z4.number() });
  output.createElementStreamTransform = () =>
    new TransformStream({
      transform(chunk, controller) {
        const copy = { ...chunk };
        if (copy.partialOutput == null) return;

        const wrapped = new Proxy(chunk, {});
        expect(wrapped.partialOutput).toEqual(copy.partialOutput);
        controller.enqueue(copy.partialOutput.length);
      },
    });

  const result = streamText({
    model: modelFor('{"elements":[1,2]}'),
    prompt: 'Return elements',
    output,
  });
  expect(await convertAsyncIterableToArray(result.elementStream)).toEqual([
    0, 1, 2,
  ]);
});
