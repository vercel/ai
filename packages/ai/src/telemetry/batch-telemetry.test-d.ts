import { expectTypeOf, it } from 'vitest';
import type {
  Experimental_BatchEndEvent,
  Experimental_BatchStartEvent,
  Experimental_StartBatchOptions,
  Experimental_GetBatchResultsOptions,
  Telemetry,
  TelemetryOptions,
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
