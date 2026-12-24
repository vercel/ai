import type { LanguageModelV4Usage } from '@ai-sdk/provider';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it } from 'vitest';
import { generateText, Output, streamText } from '../generate-text';
import type { TextStreamPart } from '../generate-text/stream-text-result';
import { wrapLanguageModel } from '../middleware/wrap-language-model';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { extractReasoningMiddleware } from './extract-reasoning-middleware';

const testUsage: LanguageModelV4Usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: 0,
    cacheWrite: 0,
  },
  outputTokens: {
    total: 10,
    text: 10,
    reasoning: 3,
  },
};

type ObjectPrototypeState = {
  afterSwitch?: unknown;
  buffer?: unknown;
  isFirstText?: unknown;
  providerMetadata?: unknown;
  text?: unknown;
};

function clearObjectPrototypeState() {
  const objectPrototype = Object.prototype as ObjectPrototypeState;
  delete objectPrototype.afterSwitch;
  delete objectPrototype.buffer;
  delete objectPrototype.isFirstText;
  delete objectPrototype.providerMetadata;
  delete objectPrototype.text;
}

function normalizeStreamPerformance(parts: Array<TextStreamPart<any>>) {
  return parts.map(part =>
    part.type === 'finish-step'
      ? {
          ...part,
          performance: {
            effectiveOutputTokensPerSecond: 0,
            outputTokensPerSecond: 0,
            inputTokensPerSecond: 0,
            effectiveTotalTokensPerSecond: 0,
            responseTimeMs: 0,
            stepTimeMs: 0,
            timeToFirstOutputMs: 0,
            toolExecutionMs: {},
          },
        }
      : part,
  );
}

describe('extractReasoningMiddleware', () => {
  describe('custom delimiters', () => {
    const gemmaTags = {
      opening: '<|channel>thought\n',
      closing: '<channel|>',
    };

    const cases = [
      {
        name: 'delimiters with repeated opening characters',
        options: { tagName: { opening: '[[think]]', closing: '[[/think]]' } },
        input: '[[think]]plan[[/think]]answer',
        reasoning: 'plan',
        text: 'answer',
      },
      {
        name: 'Gemma thought channel',
        options: { tagName: gemmaTags },
        input: '<|channel>thought\nChecking the sum.\nIt is four.<channel|>4',
        reasoning: 'Checking the sum.\nIt is four.',
        text: '4',
      },
      {
        name: 'empty Gemma thought channel',
        options: { tagName: gemmaTags },
        input: '<|channel>thought\n<channel|>4',
        reasoning: '',
        text: '4',
      },
      {
        name: 'omitted opening delimiter',
        options: { tagName: gemmaTags, startWithReasoning: true },
        input: 'Checking the sum.<channel|>4',
        reasoning: 'Checking the sum.',
        text: '4',
      },
      {
        name: 'literal regex metacharacters',
        options: {
          tagName: { opening: '[.*+?^${}()|\\]', closing: '(end.*+?^${}|\\)' },
        },
        input: '[.*+?^${}()|\\]Checking the sum.(end.*+?^${}|\\)4',
        reasoning: 'Checking the sum.',
        text: '4',
      },
      {
        name: 'multiple reasoning blocks and a custom separator',
        options: { tagName: gemmaTags, separator: ' / ' },
        input:
          'Before<|channel>thought\nFirst<channel|>Between<|channel>thought\nSecond<channel|>After',
        reasoning: 'First / Second',
        text: 'Before / Between / After',
      },
      {
        name: 'text without delimiters',
        options: { tagName: gemmaTags },
        input: '4',
        reasoning: undefined,
        text: '4',
      },
      {
        name: 'literal regex metacharacters in a string tag name',
        options: { tagName: 'think|reason' },
        input: '<think|reason>Checking the sum.</think|reason>4',
        reasoning: 'Checking the sum.',
        text: '4',
      },
    ];

    describe.each(cases)('$name', ({ options, input, reasoning, text }) => {
      it('extracts reasoning in generateText', async () => {
        const result = await generateText({
          model: wrapLanguageModel({
            model: new MockLanguageModelV4({
              doGenerate: {
                content: [{ type: 'text', text: input }],
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                warnings: [],
              },
            }),
            middleware: extractReasoningMiddleware(options),
          }),
          prompt: 'What is 2 + 2?',
        });

        expect(result.text).toBe(text);
        expect(result.reasoningText).toBe(
          reasoning === '' ? undefined : reasoning,
        );
        if (reasoning === '') {
          expect(result.reasoning).toEqual([{ type: 'reasoning', text: '' }]);
        }
      });

      it('extracts reasoning when every delimiter character is streamed separately', async () => {
        const result = streamText({
          model: wrapLanguageModel({
            model: new MockLanguageModelV4({
              doStream: {
                stream: convertArrayToReadableStream([
                  { type: 'text-start', id: 'text-0' },
                  ...Array.from(input, delta => ({
                    type: 'text-delta' as const,
                    id: 'text-0',
                    delta,
                  })),
                  { type: 'text-end', id: 'text-0' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: testUsage,
                  },
                ]),
              },
            }),
            middleware: extractReasoningMiddleware(options),
          }),
          prompt: 'What is 2 + 2?',
        });

        const parts = await convertAsyncIterableToArray(result.fullStream);
        expect(parts.filter(part => part.type === 'error')).toEqual([]);
        expect(await result.text).toBe(text);
        expect(await result.reasoningText).toBe(
          reasoning === '' ? undefined : reasoning,
        );
        if (reasoning !== undefined) {
          const starts = parts.filter(part => part.type === 'reasoning-start');
          const ends = parts.filter(part => part.type === 'reasoning-end');
          expect(starts.length).toBeGreaterThan(0);
          expect(ends.map(part => part.id)).toEqual(
            starts.map(part => part.id),
          );
        }
      });
    });

    it.each([
      { opening: '', closing: '<channel|>' },
      { opening: '<|channel>thought\n', closing: '' },
    ])('rejects empty delimiters: %j', tagName => {
      expect(() => extractReasoningMiddleware({ tagName })).toThrow(
        'Reasoning delimiters must not be empty.',
      );
    });
  });

  describe('wrapGenerate', () => {
    it.each([
      {
        name: 'reasoning tags',
        options: { tagName: 'think' },
        input: '<think>Checking</think>{"value":"final"}',
        text: '{"value":"final"}',
        reasoning: 'Checking',
      },
      {
        name: 'an omitted custom opening delimiter',
        options: {
          tagName: { opening: '<|channel>thought\n', closing: '<channel|>' },
          startWithReasoning: true,
        },
        input: 'Checking<channel|>{"value":"final"}',
        text: '{"value":"final"}',
        reasoning: 'Checking',
      },
      {
        name: 'multiple reasoning blocks with a custom separator',
        options: { tagName: 'think', separator: ' ' },
        input: '{<think>First</think>"value":"final"<think>Second</think>}',
        text: '{ "value":"final" }',
        reasoning: 'First Second',
      },
    ])(
      'should extract $name from structured output text without losing other content',
      async ({ options, input, text, reasoning }) => {
        const result = await generateText({
          model: wrapLanguageModel({
            model: new MockLanguageModelV4({
              doGenerate: {
                content: [
                  { type: 'text', text: '{"value":"draft"}' },
                  { type: 'text', text: input },
                ],
                structuredOutputText: input,
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
                warnings: [],
              },
            }),
            middleware: extractReasoningMiddleware(options),
          }),
          output: Output.json(),
          prompt: 'Generate JSON',
        });

        expect(result.output).toEqual({ value: 'final' });
        expect(result.text).toBe('{"value":"draft"}' + text);
        expect(result.reasoningText).toBe(reasoning);
        expect(result.content).toEqual([
          { type: 'text', text: '{"value":"draft"}' },
          { type: 'reasoning', text: reasoning },
          { type: 'text', text },
        ]);
      },
    );

    it('should extract reasoning from <think> tags', async () => {
      const mockModel = new MockLanguageModelV4({
        async doGenerate() {
          return {
            content: [
              {
                type: 'text',
                text: '<think>analyzing the request</think>Here is the response',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
            warnings: [],
          };
        },
      });

      const result = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request",
            "type": "reasoning",
          },
          {
            "text": "Here is the response",
            "type": "text",
          },
        ]
      `);
    });

    it('should extract reasoning from <think> tags when there is no text', async () => {
      const mockModel = new MockLanguageModelV4({
        async doGenerate() {
          return {
            content: [
              {
                type: 'text',
                text: '<think>analyzing the request\n</think>',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
            warnings: [],
          };
        },
      });

      const result = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request
        ",
            "type": "reasoning",
          },
          {
            "text": "",
            "type": "text",
          },
        ]
      `);
    });

    it('should extract reasoning from multiple <think> tags', async () => {
      const mockModel = new MockLanguageModelV4({
        async doGenerate() {
          return {
            content: [
              {
                type: 'text',
                text: '<think>analyzing the request</think>Here is the response<think>thinking about the response</think>more',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
            warnings: [],
          };
        },
      });

      const result = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request
        thinking about the response",
            "type": "reasoning",
          },
          {
            "text": "Here is the response
        more",
            "type": "text",
          },
        ]
      `);
    });

    it('should prepend <think> tag IFF startWithReasoning is true', async () => {
      const mockModel = new MockLanguageModelV4({
        async doGenerate() {
          return {
            content: [
              {
                type: 'text',
                text: 'analyzing the request</think>Here is the response',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
            warnings: [],
          };
        },
      });

      const resultTrue = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({
            tagName: 'think',
            startWithReasoning: true,
          }),
        }),
        prompt: 'Hello, how can I help?',
      });

      const resultFalse = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({
            tagName: 'think',
          }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(resultTrue.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request",
            "type": "reasoning",
          },
          {
            "text": "Here is the response",
            "type": "text",
          },
        ]
      `);

      expect(resultFalse.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request</think>Here is the response",
            "type": "text",
          },
        ]
      `);
    });

    it('should preserve reasoning property even when rest contains other properties', async () => {
      const mockModel = new MockLanguageModelV4({
        async doGenerate() {
          return {
            content: [
              {
                type: 'text',
                text: '<think>analyzing the request</think>Here is the response',
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: testUsage,
            reasoning: undefined,
            warnings: [],
          };
        },
      });

      const result = await generateText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "text": "analyzing the request",
            "type": "reasoning",
          },
          {
            "text": "Here is the response",
            "type": "text",
          },
        ]
      `);
    });
  });

  describe('wrapStream', () => {
    it('should not read Object.prototype for missing text part ids', async () => {
      clearObjectPrototypeState();
      const protoKey: string = '__proto__';

      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-delta', id: protoKey, delta: 'Hello' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
        onError: () => {},
      });

      try {
        await convertAsyncIterableToArray(result.stream);

        expect(Object.hasOwn(Object.prototype, 'afterSwitch')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'buffer')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'isFirstText')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'providerMetadata')).toBe(false);
        expect(Object.hasOwn(Object.prototype, 'text')).toBe(false);
      } finally {
        clearObjectPrototypeState();
      }
    });

    it('should extract reasoning from split <think> tags', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '<think>' },
              { type: 'text-delta', id: '1', delta: 'ana' },
              { type: 'text-delta', id: '1', delta: 'lyzing the request' },
              { type: 'text-delta', id: '1', delta: '</think>' },
              { type: 'text-delta', id: '1', delta: 'Here' },
              { type: 'text-delta', id: '1', delta: ' is the response' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(result.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-start",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "ana",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "lyzing the request",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "Here",
            "type": "text-delta",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": " is the response",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);
    });

    it('should extract reasoning from single chunk with multiple <think> tags', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              {
                type: 'text-delta',
                id: '1',
                delta:
                  '<think>analyzing the request</think>Here is the response<think>thinking about the response</think>more',
              },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(result.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-start",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "analyzing the request",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "Here is the response",
            "type": "text-delta",
          },
          {
            "id": "reasoning-1",
            "type": "reasoning-start",
          },
          {
            "id": "reasoning-1",
            "providerMetadata": undefined,
            "text": "
        thinking about the response",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-1",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "
        more",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);
    });

    it('should extract reasoning from <think> when there is no text', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '<think>' },
              { type: 'text-delta', id: '1', delta: 'ana' },
              { type: 'text-delta', id: '1', delta: 'lyzing the request\n' },
              { type: 'text-delta', id: '1', delta: '</think>' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(result.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-start",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "ana",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "lyzing the request
        ",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);
    });

    it('should prepend <think> tag if startWithReasoning is true', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'ana' },
              { type: 'text-delta', id: '1', delta: 'lyzing the request\n' },
              { type: 'text-delta', id: '1', delta: '</think>' },
              { type: 'text-delta', id: '1', delta: 'this is the response' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const resultTrue = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({
            tagName: 'think',
            startWithReasoning: true,
          }),
        }),
        prompt: 'Hello, how can I help?',
      });

      const resultFalse = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(resultTrue.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-start",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "ana",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "providerMetadata": undefined,
            "text": "lyzing the request
        ",
            "type": "reasoning-delta",
          },
          {
            "id": "reasoning-0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "this is the response",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(resultFalse.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "ana",
            "type": "text-delta",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "lyzing the request
        ",
            "type": "text-delta",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "</think>",
            "type": "text-delta",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "this is the response",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);
    });

    it('should keep original text when <think> tag is not present', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: 'this is the response' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      expect(
        normalizeStreamPerformance(
          await convertAsyncIterableToArray(result.stream),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "type": "start",
          },
          {
            "request": {
              "body": undefined,
              "messages": undefined,
            },
            "type": "start-step",
            "warnings": [],
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "id": "1",
            "providerMetadata": undefined,
            "text": "this is the response",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": "stop",
            "performance": {
              "effectiveOutputTokensPerSecond": 0,
              "effectiveTotalTokensPerSecond": 0,
              "inputTokensPerSecond": 0,
              "outputTokensPerSecond": 0,
              "responseTimeMs": 0,
              "stepTimeMs": 0,
              "timeToFirstOutputMs": 0,
              "toolExecutionMs": {},
            },
            "providerMetadata": undefined,
            "rawFinishReason": "stop",
            "response": {
              "headers": undefined,
              "id": "id-0",
              "modelId": "mock-model-id",
              "timestamp": 1970-01-01T00:00:00.000Z,
            },
            "type": "finish-step",
            "usage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "raw": undefined,
              "totalTokens": 15,
            },
          },
          {
            "finishReason": "stop",
            "rawFinishReason": "stop",
            "stoppedBy": "model",
            "totalUsage": {
              "inputTokenDetails": {
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
                "noCacheTokens": 5,
              },
              "inputTokens": 5,
              "outputTokenDetails": {
                "reasoningTokens": 3,
                "textTokens": 10,
              },
              "outputTokens": 10,
              "totalTokens": 15,
            },
            "type": "finish",
          },
        ]
      `);
    });

    it.each([
      {
        delta: 'Use the <th',
        expectedText: 'Use the <th',
        expectedReasoningText: undefined,
        location: 'text',
      },
      {
        delta: '<think>a </th',
        expectedText: '',
        expectedReasoningText: 'a </th',
        location: 'reasoning',
      },
    ])(
      'should preserve a partial tag in $location when the text part ends',
      async ({ delta, expectedText, expectedReasoningText }) => {
        const mockModel = new MockLanguageModelV4({
          async doStream() {
            return {
              stream: convertArrayToReadableStream([
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta },
                { type: 'text-end', id: '1' },
                {
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: testUsage,
                },
              ]),
            };
          },
        });

        const result = streamText({
          model: wrapLanguageModel({
            model: mockModel,
            middleware: extractReasoningMiddleware({ tagName: 'think' }),
          }),
          prompt: 'Test prompt',
        });

        expect(await result.text).toBe(expectedText);
        expect(await result.reasoningText).toBe(expectedReasoningText);
      },
    );

    it('should preserve overlapping text parts', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: 'a' },
              { type: 'text-start', id: 'b' },
              { type: 'text-delta', id: 'a', delta: 'Alpha.' },
              { type: 'text-delta', id: 'b', delta: 'Beta.' },
              { type: 'text-end', id: 'a' },
              { type: 'text-end', id: 'b' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const errors: unknown[] = [];
      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      for await (const event of result.fullStream) {
        if (event.type === 'error') {
          errors.push(event.error);
        }
      }

      expect(await result.text).toBe('Alpha.Beta.');
      expect(errors).toEqual([]);
    });

    it('should preserve reasoning from overlapping text parts', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: 'a' },
              { type: 'text-start', id: 'b' },
              { type: 'text-delta', id: 'a', delta: '<think>A' },
              { type: 'text-delta', id: 'b', delta: '<think>B' },
              { type: 'text-delta', id: 'a', delta: '1</think>Alpha.' },
              { type: 'text-delta', id: 'b', delta: '2</think>Beta.' },
              { type: 'text-end', id: 'a' },
              { type: 'text-end', id: 'b' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const errors: unknown[] = [];
      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Hello, how can I help?',
      });

      for await (const event of result.fullStream) {
        if (event.type === 'error') {
          errors.push(event.error);
        }
      }

      expect(await result.reasoningText).toBe('A1B2');
      expect(await result.text).toBe('Alpha.Beta.');
      expect(errors).toEqual([]);
    });

    it('should handle empty <think></think> tags without crashing', async () => {
      const mockModel = new MockLanguageModelV4({
        async doStream() {
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'response-metadata',
                id: 'id-0',
                modelId: 'mock-model-id',
                timestamp: new Date(0),
              },
              { type: 'text-start', id: '1' },
              { type: 'text-delta', id: '1', delta: '<think></think>' },
              { type: 'text-delta', id: '1', delta: ' This is the answer.' },
              { type: 'text-end', id: '1' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const result = streamText({
        model: wrapLanguageModel({
          model: mockModel,
          middleware: extractReasoningMiddleware({ tagName: 'think' }),
        }),
        prompt: 'Test prompt',
      });

      const stream = await convertAsyncIterableToArray(result.stream);

      // Find the reasoning events
      const reasoningStartIndex = stream.findIndex(
        part => part.type === 'reasoning-start' && part.id === 'reasoning-0',
      );
      const reasoningEndIndex = stream.findIndex(
        part => part.type === 'reasoning-end' && part.id === 'reasoning-0',
      );

      // Verify both events exist and are in the correct order
      expect(reasoningStartIndex).toBeGreaterThanOrEqual(0);
      expect(reasoningEndIndex).toBeGreaterThanOrEqual(0);
      expect(reasoningEndIndex).toBeGreaterThan(reasoningStartIndex);
    });

    it.each([
      {
        name: 'single delta after a non-empty reasoning block',
        startWithReasoning: false,
        deltas: ['<think>Reason.</think>Before.<think></think>After.'],
        expectedReasoning: 'Reason.',
        expectedText: 'Before.\nAfter.',
        expectedIds: ['reasoning-0', 'reasoning-1'],
      },
      {
        name: 'character-by-character deltas with startWithReasoning=true',
        startWithReasoning: true,
        deltas: Array.from('Reason.</think>Before.<think></think>After.'),
        expectedReasoning: 'Reason.',
        expectedText: 'Before.\nAfter.',
        expectedIds: ['reasoning-0', 'reasoning-1'],
      },
      {
        name: 'an empty reasoning block between two non-empty reasoning blocks',
        startWithReasoning: false,
        deltas: [
          '<think>First</think><think></think><think>Second</think>Answer',
        ],
        expectedReasoning: 'First\nSecond',
        expectedText: 'Answer',
        expectedIds: ['reasoning-0', 'reasoning-1', 'reasoning-2'],
      },
    ])(
      'should emit reasoning-start for subsequent empty reasoning blocks ($name)',
      async ({
        startWithReasoning,
        deltas,
        expectedReasoning,
        expectedText,
        expectedIds,
      }) => {
        const mockModel = new MockLanguageModelV4({
          async doStream() {
            return {
              stream: convertArrayToReadableStream([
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
                  usage: testUsage,
                },
              ]),
            };
          },
        });

        const result = streamText({
          model: wrapLanguageModel({
            model: mockModel,
            middleware: extractReasoningMiddleware({
              tagName: 'think',
              startWithReasoning,
            }),
          }),
          prompt: 'Test prompt',
        });

        const parts = await convertAsyncIterableToArray(result.fullStream);
        expect(parts.filter(part => part.type === 'error')).toEqual([]);

        const startIds = parts
          .filter(part => part.type === 'reasoning-start')
          .map(part => part.id);
        const endIds = parts
          .filter(part => part.type === 'reasoning-end')
          .map(part => part.id);

        expect(startIds).toEqual(expectedIds);
        expect(endIds).toEqual(expectedIds);
        expect(await result.reasoningText).toBe(expectedReasoning);
        expect(await result.text).toBe(expectedText);
      },
    );
  });
});
