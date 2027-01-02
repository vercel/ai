import {
  APICallError,
  type LanguageModelV4StreamPart,
  type LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { GatewayInternalServerError } from '@ai-sdk/gateway';
import { delay, tool, type ModelMessage } from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertAsyncIterableToArray,
} from '@ai-sdk/provider-utils/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { ToolLoopAgent } from '../agent/tool-loop-agent';
import { RetryError } from '../util/retry-error';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { generateText } from './generate-text';
import {
  applyRetryOverrides,
  type PrepareRetryOptions,
  type RetryAttempt,
  type StepAttemptState,
} from './prepare-retry';
import { createStepToolPreparer } from './prepare-step-tools';
import { isStepCount } from './stop-condition';
import { streamText, streamTextLowMemory } from './stream-text';

const testUsage: LanguageModelV4Usage = {
  inputTokens: {
    total: 3,
    noCache: 3,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 10,
    text: 10,
    reasoning: undefined,
  },
};

const dummyResponse = {
  finishReason: { unified: 'stop' as const, raw: 'stop' },
  usage: testUsage,
  warnings: [],
};

const successStreamParts: LanguageModelV4StreamPart[] = [
  { type: 'text-start', id: 'text-1' },
  { type: 'text-delta', id: 'text-1', delta: 'recovered' },
  { type: 'text-end', id: 'text-1' },
  {
    type: 'finish',
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: testUsage,
  },
];

function createApiError({
  statusCode,
  isRetryable,
  headers,
  message = `HTTP ${statusCode}`,
}: {
  statusCode: number;
  isRetryable: boolean;
  headers?: Record<string, string>;
  message?: string;
}) {
  return new APICallError({
    message,
    url: 'https://example.com',
    requestBodyValues: {},
    statusCode,
    isRetryable,
    responseHeaders: headers,
  });
}

describe('prepareRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('generateText', () => {
    it('should switch to a fallback model with delay 0 and reset to outer model on next step', async () => {
      const primaryStepModels: string[] = [];
      let primaryCalls = 0;

      const primaryModel = new MockLanguageModelV4({
        provider: 'primary-provider',
        modelId: 'primary-model',
        doGenerate: async () => {
          primaryCalls++;
          primaryStepModels.push(`primary-${primaryCalls}`);
          if (primaryCalls === 1) {
            throw createApiError({ statusCode: 529, isRetryable: false });
          }
          return {
            ...dummyResponse,
            content: [{ type: 'text', text: 'step 1 from primary' }],
          };
        },
      });

      const fallbackModel = new MockLanguageModelV4({
        provider: 'fallback-provider',
        modelId: 'fallback-model',
        doGenerate: async () => ({
          ...dummyResponse,
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'weather',
              input: '{"city":"NYC"}',
            },
          ],
        }),
      });

      const prepareStepCalls: Array<{ stepNumber: number; modelId: string }> =
        [];

      const result = await generateText({
        model: primaryModel,
        tools: {
          weather: tool({
            inputSchema: z.object({ city: z.string() }),
            execute: async ({ city }) => `sunny in ${city}`,
          }),
          unusedTool: tool({
            inputSchema: z.object({}),
            execute: async () => 'unused',
          }),
        },
        prompt: 'What is the weather?',
        maxRetries: 3,
        stopWhen: isStepCount(2),
        prepareStep: ({ stepNumber, model }) => {
          prepareStepCalls.push({
            stepNumber,
            modelId: typeof model === 'string' ? model : model.modelId,
          });
        },
        prepareRetry: ({ errorSource }) => {
          expect(errorSource).toBe('request');
          return {
            model: fallbackModel,
            activeTools: ['weather'],
            delay: 0,
          };
        },
      });

      expect(result.text).toBe('step 1 from primary');
      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].model).toEqual({
        provider: 'fallback-provider',
        modelId: 'fallback-model',
      });
      expect(result.steps[1].model).toEqual({
        provider: 'primary-provider',
        modelId: 'primary-model',
      });
      expect(prepareStepCalls).toEqual([
        { stepNumber: 0, modelId: 'primary-model' },
        { stepNumber: 1, modelId: 'primary-model' },
      ]);
    });

    it('should pass accurate attempt history, timings, flags, and runtimeContext across multiple fallbacks', async () => {
      const error0 = createApiError({
        statusCode: 429,
        isRetryable: true,
        headers: { 'retry-after-ms': '250' },
      });
      const error1 = new GatewayInternalServerError({
        message: 'gateway down',
        statusCode: 503,
      });

      const model0 = new MockLanguageModelV4({
        provider: 'p0',
        modelId: 'm0',
        doGenerate: async () => {
          await delay(100);
          throw error0;
        },
      });
      const model1 = new MockLanguageModelV4({
        provider: 'p1',
        modelId: 'm1',
        doGenerate: async () => {
          await delay(150);
          throw error1;
        },
      });
      const model2 = new MockLanguageModelV4({
        provider: 'p2',
        modelId: 'm2',
        doGenerate: async () => ({
          ...dummyResponse,
          content: [{ type: 'text', text: 'ok' }],
        }),
      });

      const received: Array<PrepareRetryOptions<any, { traceId: string }>> = [];
      const fallbacks = [model1, model2];

      const promise = generateText({
        model: model0,
        prompt: 'hello',
        maxRetries: fallbacks.length,
        runtimeContext: { traceId: 'abc-123' },
        prepareRetry: options => {
          received.push({
            ...options,
            attempts: options.attempts.map(a => ({ ...a })),
          });
          return {
            model: fallbacks[options.attemptNumber],
            delay: options.attemptNumber === 0 ? undefined : 0,
          };
        },
      });

      await vi.advanceTimersByTimeAsync(100);
      await vi.advanceTimersByTimeAsync(250);
      await vi.advanceTimersByTimeAsync(150);

      const result = await promise;
      expect(result.text).toBe('ok');
      expect(received).toHaveLength(2);

      expect(received[0]).toMatchObject({
        attemptNumber: 0,
        error: error0,
        errorSource: 'request',
        isRetryable: true,
        defaultDelay: 250,
        model: model0,
        attemptTimeMs: 100,
        stepTimeMs: 100,
        stepNumber: 0,
        steps: [],
        runtimeContext: { traceId: 'abc-123' },
      });
      expect(received[0].attempts).toEqual([
        {
          attemptNumber: 0,
          model: model0,
          error: error0,
          errorSource: 'request',
          delayMs: 0,
          attemptTimeMs: 100,
        },
      ]);

      expect(received[1]).toMatchObject({
        attemptNumber: 1,
        error: error1,
        errorSource: 'request',
        isRetryable: true,
        defaultDelay: 4000,
        model: model1,
        attemptTimeMs: 150,
        stepTimeMs: 500,
        stepNumber: 0,
        steps: [],
        runtimeContext: { traceId: 'abc-123' },
      });
      expect(received[1].attempts).toEqual([
        {
          attemptNumber: 0,
          model: model0,
          error: error0,
          errorSource: 'request',
          delayMs: 0,
          attemptTimeMs: 100,
        },
        {
          attemptNumber: 1,
          model: model1,
          error: error1,
          errorSource: 'request',
          delayMs: 250,
          attemptTimeMs: 150,
        },
      ]);
    });

    it('should stop immediately when prepareRetry returns { retry: false }', async () => {
      const error0 = createApiError({ statusCode: 400, isRetryable: false });
      const prepareRetry = vi.fn(() => ({ retry: false as const }));

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          throw error0;
        },
      });

      await expect(
        generateText({
          model,
          prompt: 'hello',
          maxRetries: 3,
          prepareRetry,
        }),
      ).rejects.toBe(error0);

      expect(prepareRetry).toHaveBeenCalledTimes(1);
    });

    it('should wrap errors in RetryError when { retry: false } is returned after a prior retry', async () => {
      const error0 = createApiError({ statusCode: 503, isRetryable: true });
      const error1 = createApiError({ statusCode: 400, isRetryable: false });
      let call = 0;

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          if (call++ === 0) throw error0;
          throw error1;
        },
      });

      const rejected = await generateText({
        model,
        prompt: 'hello',
        maxRetries: 3,
        prepareRetry: ({ isRetryable }) =>
          isRetryable ? { delay: 0 } : { retry: false },
      }).catch(e => e);

      expect(RetryError.isInstance(rejected)).toBe(true);
      expect(rejected.reason).toBe('errorNotRetryable');
      expect(rejected.errors).toEqual([error0, error1]);
    });

    it('should enforce maxRetries limit and throw RetryError without calling prepareRetry on the final failure', async () => {
      let calls = 0;
      const prepareRetry = vi.fn(() => ({ delay: 0 }));

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          calls++;
          throw new Error(`fail-${calls}`);
        },
      });

      const rejected = await generateText({
        model,
        prompt: 'hello',
        maxRetries: 2,
        prepareRetry,
      }).catch(e => e);

      expect(calls).toBe(3);
      expect(prepareRetry).toHaveBeenCalledTimes(2);
      expect(RetryError.isInstance(rejected)).toBe(true);
      expect(rejected.reason).toBe('maxRetriesExceeded');
      expect(rejected.errors.map((e: Error) => e.message)).toEqual([
        'fail-1',
        'fail-2',
        'fail-3',
      ]);
    });

    it('should support maxRetries: Infinity for time-window retries', async () => {
      let calls = 0;
      const error = createApiError({ statusCode: 429, isRetryable: true });
      const prepareRetry = vi.fn(
        ({ isRetryable, defaultDelay, stepTimeMs }) => {
          if (!isRetryable) return { retry: false as const };
          if (stepTimeMs + defaultDelay > 10_000) {
            return { retry: false as const };
          }
        },
      );

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          calls++;
          throw error;
        },
      });

      const promise = generateText({
        model,
        prompt: 'hello',
        maxRetries: Infinity,
        prepareRetry,
      }).catch(e => e);

      // attempt 0 fails -> delay 2000ms (stepTimeMs=0 + 2000 <= 10000)
      await vi.advanceTimersByTimeAsync(2000);
      // attempt 1 fails -> delay 4000ms (stepTimeMs=2000 + 4000 <= 10000)
      await vi.advanceTimersByTimeAsync(4000);
      // attempt 2 fails -> stepTimeMs=6000 + defaultDelay=8000 = 14000 > 10000 -> stop!
      const rejected = await promise;

      expect(calls).toBe(3);
      expect(prepareRetry).toHaveBeenCalledTimes(3);
      expect(RetryError.isInstance(rejected)).toBe(true);
      expect(rejected.reason).toBe('errorNotRetryable');
    });

    it('should apply per-retry overrides (instructions, messages, toolChoice, activeTools, providerOptions, callSettings) to that step only', async () => {
      const seenCalls: Array<{
        prompt: unknown;
        toolChoice: unknown;
        tools: unknown;
        temperature: unknown;
        providerOptions: unknown;
      }> = [];
      let calls = 0;

      const model = new MockLanguageModelV4({
        doGenerate: async options => {
          calls++;
          seenCalls.push({
            prompt: options.prompt,
            toolChoice: options.toolChoice,
            tools: options.tools?.map(t => t.name),
            temperature: options.temperature,
            providerOptions: options.providerOptions,
          });
          if (calls === 1) {
            throw createApiError({ statusCode: 500, isRetryable: true });
          }
          if (calls === 2) {
            return {
              ...dummyResponse,
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'call-1',
                  toolName: 'search',
                  input: '{"q":"ai"}',
                },
              ],
            };
          }
          return {
            ...dummyResponse,
            content: [{ type: 'text', text: 'done' }],
          };
        },
      });

      const result = await generateText({
        model,
        instructions: 'outer-inst',
        temperature: 0.7,
        providerOptions: { shared: { keep: true } },
        tools: {
          search: tool({
            inputSchema: z.object({ q: z.string() }),
            execute: async ({ q }) => `result:${q}`,
          }),
          other: tool({
            inputSchema: z.object({}),
            execute: async () => 'other',
          }),
        },
        prompt: 'initial prompt',
        stopWhen: isStepCount(2),
        prepareRetry: ({ messages }) => ({
          delay: 0,
          instructions: 'retry-inst',
          messages: [
            ...messages,
            { role: 'user', content: 'please use search' },
          ],
          activeTools: ['search'],
          toolChoice: { type: 'tool', toolName: 'search' },
          temperature: 0,
          providerOptions: { fallback: { mode: 'fast' } },
        }),
      });

      expect(result.text).toBe('done');
      expect(seenCalls).toHaveLength(3);
      // Attempt 1 (retry of step 0): has overrides
      expect(seenCalls[1].temperature).toBe(0);
      expect(seenCalls[1].toolChoice).toEqual({
        type: 'tool',
        toolName: 'search',
      });
      expect(seenCalls[1].tools).toEqual(['search']);
      expect(seenCalls[1].providerOptions).toEqual({
        shared: { keep: true },
        fallback: { mode: 'fast' },
      });
      expect(seenCalls[1].prompt).toEqual(
        expect.arrayContaining([
          { role: 'system', content: 'retry-inst' },
          expect.objectContaining({ role: 'user' }),
        ]),
      );

      // Step 1 starts fresh with outer settings
      expect(seenCalls[2].temperature).toBe(0.7);
      expect(seenCalls[2].toolChoice).toEqual({ type: 'auto' });
      expect(seenCalls[2].tools).toEqual(['search', 'other']);
      expect(seenCalls[2].providerOptions).toEqual({ shared: { keep: true } });
      expect(seenCalls[2].prompt).toEqual(
        expect.arrayContaining([{ role: 'system', content: 'outer-inst' }]),
      );
    });

    it('should abort during retry delay without calling model again', async () => {
      let calls = 0;
      const abortController = new AbortController();

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          calls++;
          throw createApiError({ statusCode: 429, isRetryable: true });
        },
      });

      const promise = generateText({
        model,
        prompt: 'hello',
        abortSignal: abortController.signal,
        prepareRetry: () => ({ delay: 5000 }),
      }).catch(e => e);

      await vi.advanceTimersByTimeAsync(100);
      abortController.abort();
      const error = await promise;
      await vi.advanceTimersByTimeAsync(10000);

      expect(calls).toBe(1);
      expect(error).toMatchObject({ name: 'AbortError' });
    });
  });

  describe('streamText', () => {
    it('should handle stream errors, exclude failed partial output, and switch model', async () => {
      let primaryCalls = 0;
      const primaryModel = new MockLanguageModelV4({
        provider: 'primary',
        modelId: 'primary-stream',
        doStream: async () => {
          primaryCalls++;
          return {
            response: { headers: { 'retry-after-ms': '150' } },
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: 'p-1' },
              { type: 'text-delta', id: 'p-1', delta: 'partial ' },
              {
                type: 'error',
                error: createApiError({ statusCode: 503, isRetryable: true }),
              },
            ]),
          };
        },
      });

      const fallbackModel = new MockLanguageModelV4({
        provider: 'fallback',
        modelId: 'fallback-stream',
        doStream: async () => ({
          stream: convertArrayToReadableStream(successStreamParts),
        }),
      });

      const seenOptions: Array<PrepareRetryOptions<any, any>> = [];

      const result = streamText({
        model: primaryModel,
        prompt: 'hello',
        maxRetries: 2,
        prepareRetry: options => {
          seenOptions.push(options);
          return { model: fallbackModel, delay: 0 };
        },
      });

      const textChunks = await convertAsyncIterableToArray(result.textStream);
      expect(textChunks).toEqual(['partial ', 'recovered']);
      expect(primaryCalls).toBe(1);
      expect(seenOptions).toHaveLength(1);
      expect(seenOptions[0]).toMatchObject({
        attemptNumber: 0,
        errorSource: 'stream',
        isRetryable: true,
        defaultDelay: 150,
        model: primaryModel,
      });
      expect(await result.text).toBe('recovered');
      expect((await result.finalStep).model).toEqual({
        provider: 'fallback',
        modelId: 'fallback-stream',
      });
    });

    it('should share a single maxRetries budget across request and stream errors', async () => {
      const calls: string[] = [];
      const primaryModel = new MockLanguageModelV4({
        provider: 'p1',
        modelId: 'm1',
        doStream: async () => {
          calls.push('m1');
          throw createApiError({ statusCode: 500, isRetryable: true });
        },
      });
      const secondaryModel = new MockLanguageModelV4({
        provider: 'p2',
        modelId: 'm2',
        doStream: async () => {
          calls.push('m2');
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'error',
                error: createApiError({ statusCode: 503, isRetryable: true }),
              },
            ]),
          };
        },
      });
      const finalModel = new MockLanguageModelV4({
        provider: 'p3',
        modelId: 'm3',
        doStream: async () => {
          calls.push('m3');
          return {
            stream: convertArrayToReadableStream(successStreamParts),
          };
        },
      });

      const recordedAttempts: Array<RetryAttempt[]> = [];
      const models = [secondaryModel, finalModel];

      const result = streamText({
        model: primaryModel,
        prompt: 'hello',
        maxRetries: 2,
        onError: () => {},
        prepareRetry: ({ attemptNumber, attempts }) => {
          recordedAttempts.push(attempts.map(a => ({ ...a })));
          return { model: models[attemptNumber], delay: 0 };
        },
      });

      await result.consumeStream();
      expect(calls).toEqual(['m1', 'm2', 'm3']);
      expect(recordedAttempts).toHaveLength(2);
      expect(recordedAttempts[0].map(a => a.errorSource)).toEqual(['request']);
      expect(recordedAttempts[1].map(a => a.errorSource)).toEqual([
        'request',
        'stream',
      ]);
      expect(await result.text).toBe('recovered');
    });

    it('should ignore streamRetries with a warning and treat onError as observer only', async () => {
      const onWarning = vi.fn();
      const onError = vi.fn(() => ({ retry: true as const }));
      const prepareRetry = vi.fn(() => ({ retry: false as const }));
      let calls = 0;

      const model = new MockLanguageModelV4({
        provider: 'mock-provider',
        modelId: 'mock-model',
        doStream: async () => {
          calls++;
          return {
            stream: convertArrayToReadableStream([
              { type: 'error', error: new Error('stream failure') },
            ]),
          };
        },
      });

      const result = streamText({
        model,
        prompt: 'hello',
        streamRetries: 3,
        onWarning,
        onError,
        prepareRetry,
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);

      expect(calls).toBe(1);
      expect(prepareRetry).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          warnings: [
            expect.objectContaining({
              type: 'unsupported',
              feature: 'streamRetries',
            }),
          ],
        }),
      );
      expect(parts).toContainEqual({
        type: 'error',
        error: new Error('stream failure'),
      });
    });

    it('should apply updated activeTools and messages on stream retry', async () => {
      let calls = 0;
      const seenMessages: unknown[] = [];

      const model = new MockLanguageModelV4({
        doStream: async options => {
          calls++;
          seenMessages.push(options.prompt);
          if (calls === 1) {
            return {
              stream: convertArrayToReadableStream([
                { type: 'error', error: new Error('stream failure') },
              ]),
            };
          }
          return {
            stream: convertArrayToReadableStream([
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'allowedTool',
                input: '{"value":"ok"}',
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: testUsage,
              },
            ]),
          };
        },
      });

      const allowedExecute = vi.fn(async ({ value }) => `ran:${value}`);

      const result = streamText({
        model,
        prompt: 'hello',
        tools: {
          allowedTool: tool({
            inputSchema: z.object({ value: z.string() }),
            execute: allowedExecute,
          }),
          otherTool: tool({
            inputSchema: z.object({}),
            execute: async () => 'other',
          }),
        },
        toolChoice: 'none',
        prepareRetry: ({ messages }) => ({
          delay: 0,
          activeTools: ['allowedTool'],
          toolChoice: 'auto',
          messages: [...messages, { role: 'user', content: 'retry prompt' }],
        }),
        onError: () => {},
      });

      await result.consumeStream();
      expect(calls).toBe(2);
      expect(allowedExecute).toHaveBeenCalledWith(
        { value: 'ok' },
        expect.objectContaining({
          messages: expect.arrayContaining([
            expect.objectContaining({ role: 'user', content: 'retry prompt' }),
          ]),
        }),
      );
    });

    it('should cancel stream retry wait when consumer cancels stream or abortSignal aborts', async () => {
      let calls = 0;
      const model = new MockLanguageModelV4({
        doStream: async () => {
          calls++;
          return {
            stream: convertArrayToReadableStream([
              { type: 'text-start', id: 't1' },
              { type: 'text-delta', id: 't1', delta: 'hi' },
              { type: 'error', error: new Error('fail') },
            ]),
          };
        },
      });

      const result = streamTextLowMemory({
        model,
        prompt: 'hello',
        prepareRetry: () => ({ delay: 5000 }),
        onError: () => {},
      });

      const reader = result.stream.getReader();
      await reader.read();
      await vi.advanceTimersByTimeAsync(100);
      await reader.cancel();
      await vi.advanceTimersByTimeAsync(10000);

      expect(calls).toBe(1);

      let abortedCalls = 0;
      const abortController = new AbortController();
      const abortModel = new MockLanguageModelV4({
        doStream: async () => {
          abortedCalls++;
          return {
            stream: convertArrayToReadableStream([
              { type: 'error', error: new Error('fail') },
            ]),
          };
        },
      });

      const abortedResult = streamText({
        model: abortModel,
        prompt: 'hello',
        abortSignal: abortController.signal,
        prepareRetry: () => ({ delay: 5000 }),
        onError: () => {},
      });

      const consuming = abortedResult.consumeStream();
      await vi.advanceTimersByTimeAsync(100);
      abortController.abort();
      await consuming;
      await vi.advanceTimersByTimeAsync(10000);

      expect(abortedCalls).toBe(1);
    });
  });

  describe('ToolLoopAgent', () => {
    it('should pass prepareRetry through ToolLoopAgent.generate and ToolLoopAgent.stream', async () => {
      let genCalls = 0;
      const primary = new MockLanguageModelV4({
        doGenerate: async () => {
          genCalls++;
          throw new Error('primary failed');
        },
        doStream: async () => {
          throw new Error('stream primary failed');
        },
      });

      const fallback = new MockLanguageModelV4({
        doGenerate: async () => ({
          ...dummyResponse,
          content: [{ type: 'text', text: 'agent generate fallback' }],
        }),
        doStream: async () => ({
          stream: convertArrayToReadableStream(successStreamParts),
        }),
      });

      const agent = new ToolLoopAgent({
        model: primary,
        prepareRetry: () => ({ model: fallback, delay: 0 }),
      });

      const genResult = await agent.generate({ prompt: 'hi' });
      expect(genCalls).toBe(1);
      expect(genResult.text).toBe('agent generate fallback');

      const streamResult = await agent.stream({ prompt: 'hi' });
      await streamResult.consumeStream();
      expect(await streamResult.text).toBe('recovered');
    });
  });

  describe('stream terminal RetryError and toolCallerMessages overrides', () => {
    it('should emit RetryError on fullStream when stream retries stop after a prior retry', async () => {
      let attempt = 0;
      const err1 = new Error('first stream failure');
      const err2 = new Error('second stream failure');
      const onErrorErrors: unknown[] = [];

      const model = new MockLanguageModelV4({
        doStream: async () => {
          attempt++;
          return {
            stream: convertArrayToReadableStream([
              { type: 'error', error: attempt === 1 ? err1 : err2 },
            ]),
          };
        },
      });

      const result = streamText({
        model,
        prompt: 'hello',
        maxRetries: 5,
        prepareRetry: ({ attemptNumber }) =>
          attemptNumber === 0 ? { delay: 0 } : { retry: false },
        onError: ({ error }) => {
          onErrorErrors.push(error);
        },
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);
      const errorParts = parts.filter(part => part.type === 'error');

      expect(errorParts).toHaveLength(1);
      expect(RetryError.isInstance(errorParts[0].error)).toBe(true);
      expect((errorParts[0].error as RetryError).errors).toEqual([err1, err2]);
      expect((errorParts[0].error as RetryError).reason).toBe(
        'errorNotRetryable',
      );
      expect(onErrorErrors).toEqual([err1, err2]);
    });

    it('should emit RetryError on fullStream when stream retries exhaust maxRetries', async () => {
      let attempt = 0;
      const err1 = new Error('stream failure 1');
      const err2 = new Error('stream failure 2');

      const model = new MockLanguageModelV4({
        doStream: async () => {
          attempt++;
          return {
            stream: convertArrayToReadableStream([
              { type: 'error', error: attempt === 1 ? err1 : err2 },
            ]),
          };
        },
      });

      const result = streamText({
        model,
        prompt: 'hello',
        maxRetries: 1,
        prepareRetry: () => ({ delay: 0 }),
        onError: () => {},
      });

      const parts = await convertAsyncIterableToArray(result.fullStream);
      const errorParts = parts.filter(part => part.type === 'error');

      expect(errorParts).toHaveLength(1);
      expect(RetryError.isInstance(errorParts[0].error)).toBe(true);
      expect((errorParts[0].error as RetryError).reason).toBe(
        'maxRetriesExceeded',
      );
      expect((errorParts[0].error as RetryError).errors).toEqual([err1, err2]);
    });

    it('should not duplicate or retain stale toolCallerMessages when overrides.messages edits attempt messages', async () => {
      const model = new MockLanguageModelV4({});
      const callerMessage = {
        role: 'user' as const,
        content: 'Use caller instructions for alphaTool.',
      };
      const baseMessages: ModelMessage[] = [
        { role: 'user', content: 'original question' },
      ];
      const current: StepAttemptState<Record<string, never>> = {
        model,
        instructions: undefined,
        baseMessages,
        messages: [...baseMessages, callerMessage],
        activeTools: undefined,
        allExecutionTools: undefined,
        executionTools: undefined,
        modelTools: undefined,
        toolCallerMessages: [callerMessage],
        tools: undefined,
        toolOrder: undefined,
        rawToolChoice: undefined,
        toolChoice: { type: 'auto' },
        providerOptions: undefined,
        callSettings: {},
      };

      const next = await applyRetryOverrides({
        current,
        overrides: {
          messages: [
            ...current.messages.map(message => ({ ...message })),
            { role: 'user', content: 'retry hint' },
          ],
          activeTools: [],
        },
        toolsContext: {},
        stepSandbox: undefined,
        prepareStepTools: createStepToolPreparer<Record<string, never>>({
          tools: undefined,
        }),
        onWarning: undefined,
      });

      expect(next.baseMessages).toEqual([
        { role: 'user', content: 'original question' },
        { role: 'user', content: 'retry hint' },
      ]);
      expect(next.messages).toEqual([
        { role: 'user', content: 'original question' },
        { role: 'user', content: 'retry hint' },
      ]);
    });
  });
});
