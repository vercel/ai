import { expectTypeOf, it } from 'vitest';
import {
  experimental_startBatch as startBatch,
  experimental_cancelBatch as cancelBatch,
  experimental_listBatches as listBatches,
  experimental_getBatchStatus as getBatchStatus,
  experimental_getBatchResults as getBatchResults,
  type Experimental_BatchReference,
  type Experimental_BatchEndEvent,
  type Experimental_BatchStartEvent,
  type Experimental_StartBatchOptions,
  type Experimental_GetBatchResultsOptions,
  type Telemetry,
  type TelemetryOptions,
} from '../index';

it('keeps batch events separate from stable lifecycle callbacks', () => {
  type Start = Parameters<NonNullable<Telemetry['onStart']>>[0];
  type End = Parameters<NonNullable<Telemetry['onEnd']>>[0];
  expectTypeOf<Extract<Start, Experimental_BatchStartEvent>>().toBeNever();
  expectTypeOf<Extract<End, Experimental_BatchEndEvent>>().toBeNever();
  expectTypeOf<Experimental_StartBatchOptions['telemetry']>().toEqualTypeOf<
    TelemetryOptions | undefined
  >();
});

it('narrows application callbacks to the requested operation', () => {
  type Start = Parameters<
    NonNullable<Experimental_StartBatchOptions['onStart']>
  >[0];
  type Results = Parameters<
    NonNullable<Experimental_GetBatchResultsOptions['onEnd']>
  >[0];
  expectTypeOf<Start['operationId']>().toEqualTypeOf<'ai.startBatch'>();
  expectTypeOf<Results['resultCounts']['succeeded']>().toEqualTypeOf<number>();
});

it('narrows batch summaries by operation ID', () => {
  const integration: Telemetry = {
    experimental_onBatchStart(event) {
      if (event.operationId === 'ai.startBatch') {
        expectTypeOf(event.models[0].modelId).toEqualTypeOf<string>();
        expectTypeOf(event.models[0].requestCount).toEqualTypeOf<number>();
        expectTypeOf<'requests'>().not.toMatchTypeOf<keyof typeof event>();
      }
    },
    experimental_onBatchEnd(event) {
      if (event.operationId === 'ai.getBatchResults') {
        expectTypeOf(event.resultCounts.succeeded).toEqualTypeOf<number>();
        expectTypeOf<'results'>().not.toMatchTypeOf<keyof typeof event>();
      }
    },
  };
  expectTypeOf(integration).toMatchTypeOf<Telemetry>();
});

it('infers runtime context for all batch callbacks and telemetry inclusion', () => {
  const runtimeContext = { jobId: 'job', attempt: 1 };
  const batch: Experimental_BatchReference = {
    version: 2,
    id: 'batch',
    provider: 'test',
  };
  startBatch({
    requests: [{ id: 'one', type: 'text', model: 'test', prompt: 'hello' }],
    runtimeContext,
    telemetry: { includeRuntimeContext: { jobId: true } },
    onStart(event) {
      expectTypeOf(event.runtimeContext).toEqualTypeOf<typeof runtimeContext>();
    },
    onEnd(event) {
      expectTypeOf(event.runtimeContext).toEqualTypeOf<typeof runtimeContext>();
    },
  });
  getBatchStatus({
    batch,
    runtimeContext,
    telemetry: {
      // @ts-expect-error Only keys from runtimeContext can be selected.
      includeRuntimeContext: { unknownKey: true },
    },
    onEnd(event) {
      expectTypeOf(event.runtimeContext.attempt).toEqualTypeOf<number>();
    },
  });
  getBatchResults({
    batch,
    runtimeContext,
    onEnd(event) {
      expectTypeOf(event.runtimeContext.jobId).toEqualTypeOf<string>();
      expectTypeOf(event.resultCounts.failed).toEqualTypeOf<number>();
    },
  });
  cancelBatch({
    batch,
    runtimeContext,
    onStart(event) {
      expectTypeOf(event.runtimeContext).toEqualTypeOf<typeof runtimeContext>();
    },
  });
  listBatches({
    runtimeContext,
    onEnd(event) {
      expectTypeOf(event.runtimeContext).toEqualTypeOf<typeof runtimeContext>();
    },
  });
});
