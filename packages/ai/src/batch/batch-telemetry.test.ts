import * as diagnosticsChannel from 'node:diagnostics_channel';
import {
  APICallError,
  type Experimental_BatchV4 as BatchV4,
  type Experimental_BatchV4ItemResult as BatchV4ItemResult,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4Usage,
} from '@ai-sdk/provider';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { registerTelemetry } from '../telemetry/telemetry-registry';
import { AI_SDK_TELEMETRY_TRACING_CHANNEL } from '../telemetry/tracing-channel';
import { isNodeRuntime } from '../util/is-node-runtime';
import {
  cancelBatch,
  getBatchResults,
  getBatchStatus,
  listBatches,
  startBatch,
} from './batch';
import type { BatchReference } from './batch-types';

const batchReference: BatchReference = {
  version: 2,
  id: 'batch-123',
  provider: 'mock-provider',
};

const testUsage: LanguageModelV4Usage = {
  inputTokens: {
    total: 3,
    noCache: 2,
    cacheRead: 1,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 5,
    text: 4,
    reasoning: 1,
  },
};

const sampleTextResult: LanguageModelV4GenerateResult = {
  content: [{ type: 'text', text: 'secret-model-output' }],
  finishReason: { unified: 'stop', raw: 'stop' },
  usage: testUsage,
  warnings: [],
  providerMetadata: { mock: { secretMeta: 'hidden-result-meta' } },
};

const requests = [
  { id: 'secret-1', type: 'text', model: 'alpha', prompt: 'secret text' },
  { id: 'secret-2', type: 'image', model: 'beta', prompt: 'secret image' },
  { id: 'secret-3', type: 'text', model: 'alpha', prompt: 'secret text' },
] as const;

const models = [
  { modelId: 'alpha', requestCount: 2 },
  { modelId: 'beta', requestCount: 1 },
];
const counts = { total: 3, pending: 0, completed: 2, failed: 1 };
const providerMetadata = { mock: { value: 'secret metadata' } };
const items: BatchV4ItemResult[] = [
  {
    type: 'text',
    id: 'secret-1',
    status: 'succeeded',
    result: sampleTextResult,
  },
  {
    type: 'image',
    id: 'secret-2',
    status: 'failed',
    error: { message: 'secret error' },
  },
  { type: 'text', id: 'secret-3', status: 'cancelled' },
  { type: 'text', id: 'secret-4', status: 'expired' },
];
const resultCounts = { succeeded: 1, failed: 1, cancelled: 1, expired: 1 };

function createMockBatchApi(overrides: Partial<BatchV4> = {}): BatchV4 {
  return {
    specificationVersion: 'v4',
    provider: batchReference.provider,
    supportedUrls: {},
    doStartBatch: async () => ({
      batchId: batchReference.id,
      status: 'pending',
      rawStatus: 'secret status',
      warnings: [],
      providerMetadata,
    }),
    doGetBatchStatus: async () => ({
      status: 'failed',
      requestCounts: counts,
      error: { message: 'secret status error' },
      providerMetadata,
    }),
    doGetBatchResults: async () => convertArrayToReadableStream(items),
    doCancelBatch: async () => ({ providerMetadata }),
    doListBatches: async () => ({
      batches: [{ batchId: 'secret listed id', status: 'completed' }],
      nextCursor: 'secret cursor',
      providerMetadata,
    }),
    ...overrides,
  };
}

function observeBatch() {
  const onStart = vi.fn();
  const onEnd = vi.fn();
  const onError = vi.fn();
  registerTelemetry({
    experimental_onBatchStart: onStart,
    experimental_onBatchEnd: onEnd,
    onError,
  });
  return { onStart, onEnd, onError };
}

function subscribe() {
  const channel = diagnosticsChannel.tracingChannel(
    AI_SDK_TELEMETRY_TRACING_CHANNEL,
  );
  const subscriber = {
    start: vi.fn(),
    end() {},
    asyncStart() {},
    asyncEnd: vi.fn(),
    error: vi.fn(),
  };
  channel.subscribe(subscriber);
  onTestFinished(() => channel.unsubscribe(subscriber));
  return subscriber;
}

afterEach(() => {
  globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = undefined;
});

describe('batch telemetry', () => {
  it('groups requests by model and filters context only for telemetry', async () => {
    const { onStart, onEnd } = observeBatch();
    const appStart = vi.fn();
    const appEnd = vi.fn();
    const runtimeContext = { tenant: 'one', hidden: 'secret context' };
    const result = await startBatch({
      provider: createMockBatchApi(),
      requests,
      headers: { authorization: 'secret header' },
      webhookUrl: 'https://example.com/secret',
      runtimeContext,
      onStart: appStart,
      onEnd: appEnd,
      telemetry: {
        functionId: 'nightly',
        includeRuntimeContext: { tenant: true },
      },
    });
    expect(result.providerMetadata).toEqual(providerMetadata);
    expect(appStart.mock.calls[0][0].runtimeContext).toEqual(runtimeContext);
    expect(appEnd.mock.calls[0][0].runtimeContext).toEqual(runtimeContext);
    expect(onStart).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
    const start = onStart.mock.calls[0][0];
    expect(start).toMatchObject({
      callId: expect.any(String),
      operationId: 'ai.startBatch',
      provider: batchReference.provider,
      models,
      requestCount: 3,
      functionId: 'nightly',
      runtimeContext: { tenant: 'one' },
    });
    expect(onEnd.mock.calls[0][0]).toMatchObject({
      ...start,
      batchId: result.id,
      status: 'pending',
    });
    expect(
      JSON.stringify([onStart.mock.calls, onEnd.mock.calls]),
    ).not.toContain('secret');
  });

  it('reports a failed status, page size and cancellation as successful SDK calls', async () => {
    const { onStart, onEnd, onError } = observeBatch();
    const provider = createMockBatchApi();
    const batch = batchReference;
    await getBatchStatus({ provider, batch });
    await listBatches({ provider, limit: 10, cursor: 'secret cursor' });
    await cancelBatch({ provider, batch });
    const starts = onStart.mock.calls.map(([event]) => event);
    const ends = onEnd.mock.calls.map(([event]) => event);
    expect(starts).toMatchObject([
      { operationId: 'ai.getBatchStatus', batchId: batch.id },
      { operationId: 'ai.listBatches', limit: 10 },
      { operationId: 'ai.cancelBatch', batchId: batch.id },
    ]);
    expect(new Set(starts.map(e => e.callId)).size).toBe(3);
    expect(ends).toMatchObject([
      { ...starts[0], status: 'failed', requestCounts: counts },
      { ...starts[1], batchCount: 1, hasMore: true },
      starts[2],
    ]);
    expect(JSON.stringify([starts, ends])).not.toContain('secret');
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports only aggregate counts when the results stream completes', async () => {
    const { onStart, onEnd } = observeBatch();
    const reader = getBatchResults({
      provider: createMockBatchApi(),
      batch: batchReference,
      runtimeContext: { hidden: 'secret context' },
    }).getReader();
    expect((await reader.read()).value).toMatchObject({
      text: 'secret-model-output',
    });
    expect(onStart).toHaveBeenCalledOnce();
    expect(onEnd).not.toHaveBeenCalled();
    for (const item of items.slice(1)) {
      expect((await reader.read()).value?.status).toBe(item.status);
    }
    expect((await reader.read()).done).toBe(true);
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
    expect(onEnd.mock.calls[0][0]).toMatchObject({
      ...onStart.mock.calls[0][0],
      operationId: 'ai.getBatchResults',
      batchId: batchReference.id,
      resultCounts,
    });
    expect(
      JSON.stringify([onStart.mock.calls, onEnd.mock.calls]),
    ).not.toContain('secret');
  });

  it.each(['status', 'list', 'results'] as const)(
    'keeps retries inside the %s operation',
    async operation => {
      const { onStart, onEnd, onError } = observeBatch();
      const retry = vi.fn().mockRejectedValueOnce(
        new APICallError({
          message: 'retry',
          url: 'https://example.com',
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { 'retry-after-ms': '0' },
          isRetryable: true,
        }),
      );
      const provider = createMockBatchApi();
      const options = { provider, batch: batchReference, maxRetries: 1 };
      switch (operation) {
        case 'status':
          provider.doGetBatchStatus = retry.mockImplementation(
            provider.doGetBatchStatus,
          );
          await getBatchStatus(options);
          break;
        case 'list':
          provider.doListBatches = retry.mockImplementation(
            provider.doListBatches!,
          );
          await listBatches(options);
          break;
        case 'results':
          provider.doGetBatchResults = retry.mockImplementation(
            provider.doGetBatchResults,
          );
          await convertReadableStreamToArray(getBatchResults(options));
          break;
      }
      await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce());
      expect(retry).toHaveBeenCalledTimes(2);
      expect(onStart).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
    },
  );

  it.each(['start', 'status', 'cancel', 'list', 'results'] as const)(
    'reports the original %s error by default',
    async operation => {
      const { onStart, onEnd, onError } = observeBatch();
      const error = new Error('provider failure');
      const fail = async () => {
        throw error;
      };
      const provider = createMockBatchApi({
        doStartBatch: fail,
        doGetBatchStatus: fail,
        doListBatches: fail,
        doCancelBatch: fail,
        doGetBatchResults: fail,
      });
      const options = { provider, batch: batchReference, maxRetries: 0 };
      const call = {
        start: () => startBatch({ provider, requests }),
        status: () => getBatchStatus(options),
        cancel: () => cancelBatch(options),
        list: () => listBatches(options),
        results: () => convertReadableStreamToArray(getBatchResults(options)),
      };
      await expect(call[operation]()).rejects.toBe(error);
      expect(onError).toHaveBeenCalledOnce();
      expect(onError.mock.calls[0][0].callId).toBe(
        onStart.mock.calls[0][0].callId,
      );
      expect(onError.mock.calls[0][0].error).toBe(error);
      expect(onEnd).not.toHaveBeenCalled();
    },
  );

  it.each(['cancel', 'error'])(
    'settles once on mid-stream %s',
    async action => {
      const { onEnd, onError } = observeBatch();
      const source = new TransformStream<BatchV4ItemResult>();
      const writer = source.writable.getWriter();
      const provider = createMockBatchApi({
        doGetBatchResults: async () => source.readable,
      });
      const reader = getBatchResults({
        provider,
        batch: batchReference,
      }).getReader();
      await Promise.all([writer.write(items[0]), reader.read()]);
      if (action === 'cancel') {
        await reader.cancel();
      } else {
        const failure = new Error('secret stream failure');
        await writer.abort(failure);
        await expect(reader.read()).rejects.toBe(failure);
      }
      await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
      expect(onEnd).not.toHaveBeenCalled();
    },
  );

  it('skips the model summary when telemetry and callbacks are off', async () => {
    const getModel = vi.fn(() => 'alpha');
    await startBatch({
      provider: createMockBatchApi(),
      requests: [
        {
          ...requests[0],
          get model() {
            return getModel();
          },
        },
      ],
      telemetry: { isEnabled: false },
    });

    // Only request normalization needs the model.
    expect(getModel).toHaveBeenCalledOnce();
  });

  it('preserves application callbacks when telemetry is disabled', async () => {
    const global = observeBatch();
    const app = { onStart: vi.fn(), onEnd: vi.fn() };
    const local = vi.fn();
    const readContext = vi.fn(() => 'private');
    const runtimeContext = {
      get tenant() {
        return readContext();
      },
    };
    await getBatchStatus({
      runtimeContext,
      provider: createMockBatchApi(),
      batch: batchReference,
      ...app,
      telemetry: {
        isEnabled: false,
        integrations: { experimental_onBatchStart: local },
      },
    });
    expect(global.onStart).not.toHaveBeenCalled();
    expect(global.onEnd).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
    expect(app.onStart).toHaveBeenCalledOnce();
    expect(app.onEnd).toHaveBeenCalledOnce();
    expect(app.onStart.mock.calls[0][0].runtimeContext).toBe(runtimeContext);
    expect(app.onEnd.mock.calls[0][0].runtimeContext).toBe(runtimeContext);
    expect(readContext).not.toHaveBeenCalled();
  });
});

describe.runIf(isNodeRuntime())('batch tracing channel', () => {
  it('publishes one summary per operation without an integration', async () => {
    const { start, asyncEnd } = subscribe();
    const provider = createMockBatchApi();
    const batch = await startBatch({
      provider,
      requests,
      runtimeContext: { tenant: 'one', hidden: 'secret context' },
      telemetry: { includeRuntimeContext: { tenant: true } },
    });
    await getBatchStatus({ provider, batch });
    await cancelBatch({ provider, batch });
    await listBatches({ provider });
    await convertReadableStreamToArray(getBatchResults({ provider, batch }));
    await vi.waitFor(() => expect(asyncEnd).toHaveBeenCalledTimes(5));
    const types = [
      'experimental_startBatch',
      'experimental_getBatchStatus',
      'experimental_cancelBatch',
      'experimental_listBatches',
      'experimental_getBatchResults',
    ];
    expect(start.mock.calls.map(([message]) => message.type)).toEqual(types);
    expect(asyncEnd.mock.calls.map(([message]) => message.type)).toEqual(types);
    expect(start.mock.calls[0][0].event).toMatchObject({
      models,
      runtimeContext: { tenant: 'one' },
    });
    expect(
      asyncEnd.mock.calls.map(([message]) => message.result),
    ).toMatchObject([
      { batchId: batch.id, status: 'pending' },
      { status: 'failed', requestCounts: counts },
      { batchId: batch.id },
      { batchCount: 1, hasMore: true },
      { resultCounts },
    ]);
    expect(JSON.stringify(asyncEnd.mock.calls)).not.toContain('secret');
  });

  it('respects recording flags and opt-out', async () => {
    const { start, asyncEnd } = subscribe();
    for (const telemetry of [
      { recordInputs: false },
      { recordOutputs: false },
      { isEnabled: false },
    ]) {
      await getBatchStatus({
        provider: createMockBatchApi(),
        batch: batchReference,
        telemetry,
      });
    }
    expect(start).toHaveBeenCalledTimes(2);
    expect(asyncEnd.mock.calls.map(([event]) => event.result)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it.each([{}, { recordInputs: false }, { recordOutputs: false }])(
    'applies the shared recording settings to provider errors with %o',
    async telemetry => {
      const { onError } = observeBatch();
      const channel = subscribe();
      const failure = new APICallError({
        message: 'invalid request',
        url: 'https://example.com/batches',
        requestBodyValues: { requests },
        statusCode: 400,
      });
      const provider = createMockBatchApi({
        doStartBatch: async () => {
          throw failure;
        },
      });

      await expect(startBatch({ provider, requests, telemetry })).rejects.toBe(
        failure,
      );
      for (const error of [
        onError.mock.calls[0][0].error,
        channel.error.mock.calls[0][0].error,
      ]) {
        if (
          telemetry.recordInputs === false ||
          telemetry.recordOutputs === false
        ) {
          expect(error.message).toBe('AI SDK operation failed');
          expect(error).not.toHaveProperty('requestBodyValues');
        } else {
          expect(error).toBe(failure);
        }
      }
    },
  );

  it('keeps the span open until cancellation and reports the reason', async () => {
    const { start, asyncEnd, error } = subscribe();
    const reader = getBatchResults({
      provider: createMockBatchApi(),
      batch: batchReference,
    }).getReader();
    await reader.read();
    expect(start).toHaveBeenCalledOnce();
    expect(asyncEnd).not.toHaveBeenCalled();
    const reason = new Error('consumer cancelled');
    await reader.cancel(reason);
    await vi.waitFor(() => expect(asyncEnd).toHaveBeenCalledOnce());
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0][0].error).toBe(reason);
  });
});
