import type { Context } from '@ai-sdk/provider-utils';
import type { BatchStatus } from './batch-types';

type BatchEvent = {
  /** Identifies one SDK call, including any retries. */
  readonly callId: string;
  /** Provider that handles this batch. */
  readonly provider: string;
  /** User-defined context for this call. */
  readonly runtimeContext: Context;
};

type Submission = {
  readonly operationId: 'ai.startBatch';
  readonly requestCount: number;
  /** Counts grouped by requested model, in order of first appearance. */
  readonly models: ReadonlyArray<{
    readonly modelId: string;
    readonly requestCount: number;
  }>;
};

type Listing = {
  readonly operationId: 'ai.listBatches';
  readonly limit?: number;
};

type BatchOperation<OPERATION extends string> = {
  readonly operationId: OPERATION;
  readonly batchId: string;
};

/** Summary available before an experimental batch operation begins. */
export type BatchStartEvent = BatchEvent &
  (
    | Submission
    | Listing
    | BatchOperation<'ai.getBatchStatus'>
    | BatchOperation<'ai.getBatchResults'>
    | BatchOperation<'ai.cancelBatch'>
  );

type StatusSummary = Pick<BatchStatus, 'status' | 'requestCounts'>;

/** Summary of a successful SDK call, even when the batch itself failed. */
export type BatchEndEvent = BatchEvent &
  (
    | (Submission & { readonly batchId: string } & StatusSummary)
    | (Listing & { readonly batchCount: number; readonly hasMore: boolean })
    | (BatchOperation<'ai.getBatchStatus'> & StatusSummary)
    | (BatchOperation<'ai.getBatchResults'> & {
        /** Terminal item counts when the results stream closes. */
        readonly resultCounts: {
          readonly succeeded: number;
          readonly failed: number;
          readonly cancelled: number;
          readonly expired: number;
        };
      })
    | BatchOperation<'ai.cancelBatch'>
  );
