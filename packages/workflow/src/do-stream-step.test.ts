import { APICallError, type LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FatalError } from 'workflow';
import { doStreamStep } from './do-stream-step.js';
import { MODEL_STEP_MAX_RETRIES } from './model-step-retries.js';

const prompt = [
  { role: 'user' as const, content: [{ type: 'text' as const, text: 'test' }] },
];

function apiCallError({
  statusCode,
  responseHeaders,
}: {
  statusCode: number;
  responseHeaders?: Record<string, string>;
}) {
  return new APICallError({
    message: `model call failed with status ${statusCode}`,
    url: 'https://example.com/model',
    requestBodyValues: {},
    statusCode,
    responseHeaders,
  });
}

function successfulStream() {
  return {
    stream: convertArrayToReadableStream([
      { type: 'stream-start' as const, warnings: [] },
      {
        type: 'finish' as const,
        finishReason: { unified: 'stop' as const, raw: 'stop' },
        usage: {
          inputTokens: {
            total: 1,
            noCache: 1,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: 0,
            text: 0,
            reasoning: undefined,
          },
        },
      },
    ]),
  };
}

describe('doStreamStep', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('resets the current UI step before streaming model output', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: 'text-1' },
          {
            type: 'text-delta' as const,
            id: 'text-1',
            delta: 'Retried output',
          },
          { type: 'text-end' as const, id: 'text-1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: 'stop' },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });
    const writtenParts: unknown[] = [];

    await doStreamStep(
      [{ role: 'user', content: [{ type: 'text', text: 'Retry.' }] }],
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
    );

    expect(writtenParts[0]).toEqual({
      type: 'reset-step',
      attemptId: expect.any(String),
    });
    expect(writtenParts).toContainEqual(
      expect.objectContaining({
        type: 'text-delta',
        id: 'text-1',
        text: 'Retried output',
      }),
    );
  });

  it('keeps provisional usage out of final response metadata', async () => {
    const usage = {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 2, text: 2, reasoning: undefined },
    };
    const timestamp = new Date('2026-01-01T00:00:00Z');
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          {
            type: 'response-metadata',
            id: 'response-1',
            modelId: 'mock-model',
            timestamp,
            usage,
          },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model);
    if ('aborted' in result) throw new Error('Expected a completed model call');

    expect(result.raw?.responseMetadata).toEqual({
      id: 'response-1',
      timestamp,
      modelId: 'mock-model',
    });
    expect(result.raw?.responseMetadata).not.toHaveProperty('usage');
    expect(result.raw?.responseMetadata).not.toHaveProperty('type');
    expect(result.finish?.usage).toMatchObject({
      inputTokens: 10,
      outputTokens: 2,
      totalTokens: 12,
    });
  });

  it('uses model URL support when invoking a custom downloader', async () => {
    const fileUrl = new URL('https://example.com/file.pdf');
    const urlPrompt = [
      {
        role: 'user' as const,
        content: [
          {
            type: 'file' as const,
            data: { type: 'url' as const, url: fileUrl },
            mediaType: 'application/pdf',
          },
        ],
      },
    ];
    const download = vi.fn(async () => [null]);
    const model = new MockLanguageModelV4({
      doStream: async () => successfulStream(),
      supportedUrls: { 'application/pdf': [/.*/] },
    });

    await doStreamStep(urlPrompt, model, undefined, undefined, { download });

    expect(download).toHaveBeenCalledWith([
      { url: fileUrl, isUrlSupportedByModel: true },
    ]);
    expect(model.doStreamCalls[0].prompt).toEqual(urlPrompt);
  });

  it('preserves reasoning text and provider metadata as one content part', async () => {
    const providerMetadata = {
      anthropic: { signature: 'reasoning-signature' },
      openai: { reasoningEncryptedContent: 'encrypted-reasoning' },
    };
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'reasoning-start' as const,
            id: 'reasoning-1',
            providerMetadata,
          },
          {
            type: 'reasoning-delta' as const,
            id: 'reasoning-1',
            delta: 'Inspect the configuration.',
          },
          { type: 'reasoning-end' as const, id: 'reasoning-1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: 'stop' },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 0,
                reasoning: 1,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model);

    expect(result).toMatchObject({
      raw: {
        content: [{ type: 'reasoning', reasoningIndex: 0 }],
        reasoning: [
          {
            text: 'Inspect the configuration.',
            providerMetadata,
          },
        ],
      },
    });
  });

  it('preserves measured model call performance', async () => {
    let timestamp = 0;
    vi.spyOn(globalThis.performance, 'now').mockImplementation(
      () => (timestamp += 100),
    );
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: 'text-1' },
          {
            type: 'text-delta' as const,
            id: 'text-1',
            delta: 'Measured output',
          },
          { type: 'text-end' as const, id: 'text-1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: 'stop' },
            usage: {
              inputTokens: {
                total: 10,
                noCache: 10,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 20,
                text: 20,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model);

    if (result.aborted) {
      throw new Error('Expected the model call to complete.');
    }

    expect(result.raw.performance).toMatchObject({
      responseTimeMs: expect.any(Number),
      effectiveOutputTokensPerSecond: expect.any(Number),
      outputTokensPerSecond: expect.any(Number),
      inputTokensPerSecond: expect.any(Number),
      effectiveTotalTokensPerSecond: expect.any(Number),
      timeToFirstOutputMs: expect.any(Number),
    });
    expect(result.raw.performance?.responseTimeMs).toBeGreaterThan(0);
    expect(
      result.raw.performance?.effectiveOutputTokensPerSecond,
    ).toBeGreaterThan(0);
    expect(result.raw.performance?.outputTokensPerSecond).toBeGreaterThan(0);
    expect(result.raw.performance?.inputTokensPerSecond).toBeGreaterThan(0);
    expect(
      result.raw.performance?.effectiveTotalTokensPerSecond,
    ).toBeGreaterThan(0);
    expect(result.raw.performance?.timeToFirstOutputMs).toBeGreaterThan(0);
  });

  it('preserves provider metadata on provider-executed tool results', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'tool-call' as const,
            toolCallId: 'provider-call',
            toolName: 'providerTool',
            input: '{}',
            providerExecuted: true,
            dynamic: true,
          },
          {
            type: 'tool-result' as const,
            toolCallId: 'provider-call',
            toolName: 'providerTool',
            result: { value: 'result' },
            providerExecuted: true,
            dynamic: true,
            providerMetadata: {
              openai: { itemId: 'provider-result-item' },
            },
          },
          {
            type: 'finish' as const,
            finishReason: { unified: 'tool-calls' as const, raw: undefined },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model);

    expect(result).toMatchObject({
      providerExecutedToolResults: new Map([
        [
          'provider-call',
          {
            toolCallId: 'provider-call',
            toolName: 'providerTool',
            result: { value: 'result' },
            isError: false,
            dynamic: true,
            providerMetadata: {
              openai: { itemId: 'provider-result-item' },
            },
          },
        ],
      ]),
    });
  });

  it.each([
    { setting: 'zero retries', maxRetries: 0, expectedAttempts: 1 },
    { setting: 'two retries', maxRetries: 2, expectedAttempts: 3 },
    {
      setting: 'the default retry count',
      maxRetries: undefined,
      expectedAttempts: 3,
    },
  ])(
    '$setting makes $expectedAttempts model attempt(s)',
    async ({ maxRetries, expectedAttempts }) => {
      vi.useFakeTimers();
      const model = new MockLanguageModelV4({
        doStream: async () => {
          throw apiCallError({ statusCode: 500 });
        },
      });

      const result = doStreamStep(prompt, model, undefined, undefined, {
        maxRetries,
      });
      const rejection = expect(result).rejects.toThrow(
        'model call failed with status 500',
      );

      await vi.runAllTimersAsync();

      await rejection;
      expect(model.doStreamCalls).toHaveLength(expectedAttempts);
    },
  );

  it('retries rate-limit errors', async () => {
    vi.useFakeTimers();
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw apiCallError({ statusCode: 429 });
      },
    });

    const result = doStreamStep(prompt, model, undefined, undefined, {
      maxRetries: 1,
    });
    const rejection = expect(result).rejects.toThrow(
      'model call failed with status 429',
    );

    await vi.runAllTimersAsync();

    await rejection;
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it.each([400, 401, 403])(
    'does not retry non-retryable status %i errors',
    async statusCode => {
      const error = apiCallError({ statusCode });
      const model = new MockLanguageModelV4({
        doStream: async () => {
          throw error;
        },
      });

      const result = doStreamStep(prompt, model, undefined, undefined, {
        maxRetries: 2,
      });

      await expect(result).rejects.toBe(error);
      expect(model.doStreamCalls).toHaveLength(1);
    },
  );

  it('respects retry-after response headers', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    let attempt = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        attempt++;
        if (attempt === 1) {
          throw apiCallError({
            statusCode: 429,
            responseHeaders: { 'retry-after-ms': '25' },
          });
        }
        return successfulStream();
      },
    });

    const result = doStreamStep(prompt, model, undefined, undefined, {
      maxRetries: 1,
    });

    await vi.runAllTimersAsync();

    await expect(result).resolves.toMatchObject({
      finish: { finishReason: 'stop' },
    });
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 25);
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it('lets the workflow runtime run the step again after a lost execution', () => {
    expect(doStreamStep.maxRetries).toBe(MODEL_STEP_MAX_RETRIES);
    // A step with no retries is at-most-once: the runtime records its start
    // before running it, and fails it instead of running it again.
    expect(MODEL_STEP_MAX_RETRIES).toBeGreaterThan(0);
  });

  it('reports a failed model call as fatal so the workflow runtime does not retry it', async () => {
    const failure = new APICallError({
      message: 'bad request',
      url: 'https://example.com',
      requestBodyValues: {},
      statusCode: 400,
    });
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw failure;
      },
    });

    const error = await doStreamStep(prompt, model).catch(e => e);

    // The original error, not a wrapper.
    expect(error).toBe(failure);
    expect(FatalError.is(error)).toBe(true);
    // The marker is not part of the error's own data.
    expect(Object.keys(error)).not.toContain('fatal');
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('wraps a thrown value that is not an error object in a fatal error', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw 'plain failure';
      },
    });

    const error = await doStreamStep(prompt, model, undefined, undefined, {
      maxRetries: 0,
    }).catch(e => e);

    expect(FatalError.is(error)).toBe(true);
    expect(error.message).toBe('plain failure');
    expect(error.cause).toBe('plain failure');
  });

  it('tags every written part with the id of the execution and returns it', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => successfulStream(),
    });
    const writtenParts: Array<{ type: string; attemptId?: string }> = [];

    const result = await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
    );

    expect(result.aborted).not.toBe(true);
    if (result.aborted) return;
    expect(result.attemptId).toEqual(expect.any(String));
    expect(writtenParts.length).toBeGreaterThan(1);
    expect(
      writtenParts.every(part => part.attemptId === result.attemptId),
    ).toBe(true);
  });

  it('uses a different id for every execution', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => successfulStream(),
    });
    const run = async () => {
      const result = await doStreamStep(prompt, model, new WritableStream());
      return result.aborted ? undefined : result.attemptId;
    };

    expect(await run()).not.toBe(await run());
  });

  it('announces the execution before the model responds', async () => {
    const writtenParts: Array<{ type: string }> = [];
    let partsWrittenAtDispatch: number | undefined;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        // Let the queued write reach the sink.
        await new Promise(resolve => setTimeout(resolve, 0));
        partsWrittenAtDispatch = writtenParts.length;
        return successfulStream();
      },
    });

    await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
    );

    expect(partsWrittenAtDispatch).toBe(1);
    expect(writtenParts[0].type).toBe('reset-step');
  });

  it('writes the parts held by the workflow before it announces the execution', async () => {
    const writtenParts: Array<{ type: string }> = [];
    let typesWrittenAtDispatch: string[] | undefined;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        // Let the queued writes reach the sink.
        await new Promise(resolve => setTimeout(resolve, 0));
        typesWrittenAtDispatch = writtenParts.map(part => part.type);
        return successfulStream();
      },
    });
    const streamPrelude = [
      { type: 'finish-step' as const, writeId: 'w-0' },
      { type: 'start-step' as const, writeId: 'w-1' },
    ];

    await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
      undefined,
      { streamPrelude },
    );

    // Before the model responds, so the writes overlap the model call.
    expect(typesWrittenAtDispatch).toEqual([
      'finish-step',
      'start-step',
      'reset-step',
    ]);
    // As handed over: they belong to the workflow, not to this execution.
    expect(writtenParts.slice(0, 2)).toEqual(streamPrelude);
  });

  it('writes the parts held by the workflow when the call ends before it streams', async () => {
    const writtenParts: Array<{ type: string }> = [];
    const doStream = vi.fn();
    const model = new MockLanguageModelV4({ doStream });

    const result = await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
      undefined,
      {
        timeoutAt: Date.now() - 1,
        streamPrelude: [{ type: 'start-step', writeId: 'w-0' }],
      },
    );

    expect(result).toEqual({ aborted: true });
    expect(doStream).not.toHaveBeenCalled();
    expect(writtenParts[0]).toEqual({ type: 'start-step', writeId: 'w-0' });
  });

  it('releases the writable when the model call fails', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error('dispatch failed');
      },
    });
    const writable = new WritableStream();

    await expect(
      doStreamStep(prompt, model, writable, undefined, { maxRetries: 0 }),
    ).rejects.toThrow('dispatch failed');

    expect(writable.locked).toBe(false);
  });

  it('does not return an execution id without a writable', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => successfulStream(),
    });

    const result = await doStreamStep(prompt, model);

    expect(result).not.toHaveProperty('attemptId');
  });

  it('does not call the model after the absolute deadline has elapsed', async () => {
    const doStream = vi.fn();
    const model = new MockLanguageModelV4({ doStream });

    await expect(
      doStreamStep(prompt, model, undefined, undefined, {
        timeoutAt: Date.now(),
      }),
    ).resolves.toEqual({ aborted: true });
    expect(doStream).not.toHaveBeenCalled();
  });

  it('returns an aborted result when the deadline aborts the model call', async () => {
    const timeoutController = new AbortController();
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeoutController.signal);
    const model = new MockLanguageModelV4({
      doStream: async () => {
        timeoutController.abort(
          new DOMException('The operation timed out.', 'TimeoutError'),
        );
        throw timeoutController.signal.reason;
      },
    });

    try {
      await expect(
        doStreamStep(prompt, model, undefined, undefined, {
          timeoutAt: Date.now() + 5000,
        }),
      ).resolves.toEqual({ aborted: true });
      expect(model.doStreamCalls).toHaveLength(1);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it('returns model stream errors as terminal step data', async () => {
    const terminal = new Error('terminal model error');
    const streamedParts: unknown[] = [];
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          { type: 'error' as const, error: terminal },
          {
            type: 'finish' as const,
            finishReason: { unified: 'error' as const, raw: 'error' },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 0,
                text: 0,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          streamedParts.push(part);
        },
      }),
    );

    expect(result).toMatchObject({
      terminalError: terminal,
      finish: { finishReason: 'error' },
    });
    expect(streamedParts).toContainEqual(
      expect.objectContaining({ type: 'error', error: terminal }),
    );
  });

  it.each([
    {
      name: 'stream start only',
      parts: [{ type: 'stream-start', warnings: [] }],
    },
    {
      name: 'response metadata only',
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'response-metadata', id: 'response-1', modelId: 'mock-model' },
      ],
    },
    {
      name: 'bare text start',
      parts: [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 'text-1' },
      ],
    },
    {
      name: 'empty encrypted reasoning delta',
      parts: [
        { type: 'stream-start', warnings: [] },
        {
          type: 'reasoning-start',
          id: 'reasoning-1',
          providerMetadata: {
            openai: { reasoningEncryptedContent: 'encrypted-reasoning' },
          },
        },
        {
          type: 'reasoning-delta',
          id: 'reasoning-1',
          delta: '',
          providerMetadata: {
            openai: { reasoningEncryptedContent: 'encrypted-reasoning' },
          },
        },
      ],
    },
  ] satisfies Array<{
    name: string;
    parts: LanguageModelV4StreamPart[];
  }>)(
    'returns a no-output error when an incomplete stream contains $name',
    async ({ parts }) => {
      const model = new MockLanguageModelV4({
        doStream: async () => ({
          stream: convertArrayToReadableStream(
            parts as LanguageModelV4StreamPart[],
          ),
        }),
      });

      const result = await doStreamStep(prompt, model);

      expect(result).toMatchObject({
        terminalError: {
          name: 'AI_NoOutputGeneratedError',
          message:
            'No output generated. The model stream ended without a finish chunk.',
        },
      });
    },
  );

  it('retains partial output when the model stream ends without a finish part', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: 'text-1' },
          {
            type: 'text-delta' as const,
            id: 'text-1',
            delta: 'partial output',
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model);

    expect(result).not.toHaveProperty('terminalError');
    expect(result).toMatchObject({
      finish: undefined,
      raw: {
        content: [{ type: 'text', text: 'partial output' }],
      },
    });
  });

  it('records tool input lifecycle events for callbacks outside the step', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'tool-input-start' as const,
            id: 'call-1',
            toolName: 'search',
          },
          {
            type: 'tool-input-delta' as const,
            id: 'call-1',
            delta: '{"query":"docs"}',
          },
          { type: 'tool-input-end' as const, id: 'call-1' },
          {
            type: 'tool-call' as const,
            toolCallId: 'call-1',
            toolName: 'search',
            input: '{"query":"docs"}',
          },
          {
            type: 'finish' as const,
            finishReason: {
              unified: 'tool-calls' as const,
              raw: 'tool-calls',
            },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model, undefined, {
      search: {
        hasOnInputStart: true,
        hasOnInputDelta: true,
        hasOnInputAvailable: true,
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
    });

    expect(result).toMatchObject({
      toolInputLifecycleEvents: [
        ['start', 'call-1', 'search'],
        ['delta', 'call-1', '{"query":"docs"}'],
        ['available', 'call-1'],
      ],
    });
  });

  it('withholds tool calls with tool choice none', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'tool-input-start' as const,
            id: 'call-1',
            toolName: 'search',
          },
          { type: 'tool-input-delta' as const, id: 'call-1', delta: '{}' },
          { type: 'tool-input-end' as const, id: 'call-1' },
          {
            type: 'tool-call' as const,
            toolCallId: 'call-1',
            toolName: 'search',
            input: '{}',
          },
          {
            type: 'finish' as const,
            finishReason: {
              unified: 'tool-calls' as const,
              raw: 'tool-calls',
            },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });
    const repairToolCall = vi.fn();
    const writtenParts: Array<{ type: string }> = [];

    const result = await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
      {
        search: {
          hasOnInputStart: true,
          hasOnInputDelta: true,
          hasOnInputAvailable: true,
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
        },
      },
      { toolChoice: 'none', repairToolCall },
    );

    expect(result).toMatchObject({
      toolCalls: [],
      toolInputLifecycleEvents: [],
      terminalError: expect.objectContaining({
        name: 'AI_ToolChoiceViolationError',
        toolChoice: { type: 'none' },
      }),
    });
    expect(repairToolCall).not.toHaveBeenCalled();
    expect(writtenParts.filter(part => part.type.startsWith('tool-'))).toEqual(
      [],
    );
  });

  it('does not retain input deltas for tools without delta callbacks', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'tool-input-start' as const,
            id: 'call-1',
            toolName: 'search',
          },
          ...Array.from({ length: 1000 }, () => ({
            type: 'tool-input-delta' as const,
            id: 'call-1',
            delta: 'x',
          })),
          { type: 'tool-input-end' as const, id: 'call-1' },
          {
            type: 'tool-call' as const,
            toolCallId: 'call-1',
            toolName: 'search',
            input: '{"query":"docs"}',
          },
          {
            type: 'finish' as const,
            finishReason: {
              unified: 'tool-calls' as const,
              raw: 'tool-calls',
            },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: {
                total: 1,
                text: 1,
                reasoning: undefined,
              },
            },
          },
        ]),
      }),
    });

    const result = await doStreamStep(prompt, model, undefined, {
      search: {
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
    });

    expect(result).toMatchObject({ toolInputLifecycleEvents: [] });
  });
  it('defers tool-call and tool-error chunks of self-validating tools', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start' as const, warnings: [] },
          {
            type: 'tool-call' as const,
            toolCallId: 'call-1',
            toolName: 'validated',
            input: '{"value":',
          },
          {
            type: 'tool-call' as const,
            toolCallId: 'call-2',
            toolName: 'plain',
            input: '{"value":',
          },
          {
            type: 'finish' as const,
            finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 0, text: 0, reasoning: undefined },
            },
          },
        ]),
      }),
    });
    const inputSchema = {
      type: 'object' as const,
      properties: { value: { type: 'string' as const } },
      required: ['value'],
    };
    const writtenParts: Array<{ type: string; toolCallId?: string }> = [];

    await doStreamStep(
      prompt,
      model,
      new WritableStream({
        write(part) {
          writtenParts.push(part);
        },
      }),
      {
        validated: { inputSchema, hasOwnValidator: true },
        plain: { inputSchema },
      },
    );

    const forTool = (toolCallId: string) =>
      writtenParts
        .filter(part => part.toolCallId === toolCallId)
        .map(part => part.type);
    // the deferred writer is the sole emitter for self-validating tools
    expect(forTool('call-1')).toEqual([]);
    // other tools keep streaming their call and error from the step
    expect(forTool('call-2')).toEqual(['tool-call', 'tool-error']);
  });
});
