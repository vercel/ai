import { wrapGatewayError } from '../prompt/wrap-gateway-error';
import { createTelemetryDispatcher } from '../telemetry/create-telemetry-dispatcher';
import { filterIncludedContext } from '../telemetry/filter-included-context';
import type { TelemetryOptions } from '../telemetry/telemetry-options';
import type { TelemetryTracingEventType } from '../telemetry/tracing-channel';
import type { Callback } from '../util/callback';
import { notify } from '../util/notify';
import type { BatchEndEvent, BatchStartEvent } from './batch-events';
import type { BatchStatus } from './batch-types';

export function pickBatchStatusSummary(status: BatchStatus): {
  readonly status: BatchStatus['status'];
  readonly requestCounts?: BatchStatus['requestCounts'];
} {
  return {
    status: status.status,
    ...(status.requestCounts != null
      ? {
          requestCounts: {
            total: status.requestCounts.total,
            pending: status.requestCounts.pending,
            completed: status.requestCounts.completed,
            failed: status.requestCounts.failed,
          },
        }
      : {}),
  };
}

export function summarizeBatchModels(
  requests: ReadonlyArray<{ readonly model: string }>,
): Array<{ readonly modelId: string; readonly requestCount: number }> {
  const counts = new Map<string, number>();

  for (const request of requests) {
    counts.set(request.model, (counts.get(request.model) ?? 0) + 1);
  }

  return Array.from(counts, ([modelId, requestCount]) => ({
    modelId,
    requestCount,
  }));
}

export async function runTracedBatchOperation<
  RESULT,
  START_EVENT extends BatchStartEvent,
  END_EVENT extends BatchEndEvent,
>({
  type,
  telemetry,
  createStartEvent,
  onStart,
  onEnd,
  execute,
  createEndEvent,
}: {
  type: TelemetryTracingEventType;
  telemetry?: TelemetryOptions;
  createStartEvent: () => START_EVENT;
  onStart?: Callback<START_EVENT>;
  onEnd?: Callback<END_EVENT>;
  execute: () => PromiseLike<RESULT>;
  createEndEvent: (startEvent: START_EVENT, result: RESULT) => END_EVENT;
}): Promise<RESULT> {
  // Skip event construction (including counting requests by model) when
  // neither telemetry nor application callbacks need an event.
  if (telemetry?.isEnabled === false && onStart == null && onEnd == null) {
    try {
      return await execute();
    } catch (error) {
      throw wrapGatewayError(error);
    }
  }

  const startEvent = createStartEvent();
  const telemetryDispatcher = createTelemetryDispatcher({ telemetry });
  const { experimental_onBatchStart, experimental_onBatchEnd } =
    telemetryDispatcher;
  const getFilteredContext = () =>
    filterIncludedContext({
      context: startEvent.runtimeContext,
      includeContext: telemetry?.includeRuntimeContext,
    });
  const runInTracingChannelSpan =
    telemetryDispatcher.runInTracingChannelSpan ??
    (async <T>({ execute }: { execute: () => PromiseLike<T> }) =>
      await execute());

  // The channel publishes the resolved value. Return only the summary there
  // and keep the full provider result for the application.
  let applicationResult!: RESULT;

  await runInTracingChannelSpan({
    type,
    event: startEvent,
    execute: async () => {
      await notify<START_EVENT>({
        event: startEvent,
        callbacks: [
          onStart,
          event =>
            experimental_onBatchStart?.({
              ...event,
              runtimeContext: getFilteredContext(),
            }),
        ],
      });

      try {
        applicationResult = await execute();
      } catch (error) {
        await telemetryDispatcher.onError?.({
          callId: startEvent.callId,
          error,
        });
        throw wrapGatewayError(error);
      }

      const endEvent = createEndEvent(startEvent, applicationResult);
      await notify<END_EVENT>({
        event: endEvent,
        callbacks: [
          onEnd,
          event =>
            experimental_onBatchEnd?.({
              ...event,
              runtimeContext: getFilteredContext(),
            }),
        ],
      });

      const { runtimeContext: _, ...summary } = endEvent;
      return summary;
    },
  });

  return applicationResult;
}
