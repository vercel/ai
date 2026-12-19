import type { JSONObject } from '@ai-sdk/provider';
import {
  convertUint8ArrayToBase64,
  createJsonResponseHandler,
  getFromApi,
  lazySchema,
  zodSchema,
  type FetchFunction,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { klingaiFailedResponseHandler } from './klingai-error';

export const klingaiV4CreateTaskSchema = lazySchema(() =>
  zodSchema(
    z.object({
      code: z.number(),
      message: z.string(),
      request_id: z.string().nullish(),
      data: z
        .object({
          id: z.string(),
          status: z.string().nullish(),
          create_time: z.number().nullish(),
          update_time: z.number().nullish(),
          external_id: z.string().nullish(),
        })
        .nullish(),
    }),
  ),
);

export const klingaiV4TaskQuerySchema = lazySchema(() =>
  zodSchema(
    z.object({
      code: z.number(),
      message: z.string(),
      request_id: z.string().nullish(),
      data: z
        .array(
          z.object({
            id: z.string(),
            status: z.string(),
            message: z.string().nullish(),
            create_time: z.number().nullish(),
            update_time: z.number().nullish(),
            external_id: z.string().nullish(),
            outputs: z
              .array(
                z.object({
                  type: z.string(),
                  id: z.string().nullish(),
                  url: z.string().nullish(),
                  watermark_url: z.string().nullish(),
                  duration: z.string().nullish(),
                  group_id: z.string().nullish(),
                  expires_at: z.number().nullish(),
                }),
              )
              .nullish(),
            usage: z
              .object({
                input_duration: z.string().nullish(),
                output_duration: z.string().nullish(),
              })
              .nullish(),
            billing: z
              .array(
                z.object({
                  charge_type: z.string().nullish(),
                  cash_type: z.string().nullish(),
                  amount: z.string().nullish(),
                  currency: z.string().nullish(),
                  package_type: z.string().nullish(),
                  list_price: z.string().nullish(),
                  list_price_original: z.string().nullish(),
                }),
              )
              .nullish(),
          }),
        )
        .nullish(),
    }),
  ),
);

export type KlingAIV4TaskQueryResponse = InferSchema<
  typeof klingaiV4TaskQuerySchema
>;
export type KlingAIV4TaskItem = NonNullable<
  KlingAIV4TaskQueryResponse['data']
>[number];

export function fileToKlingBase64OrUrl(
  file:
    | { type: 'url'; url: string }
    | { type: 'file'; data: string | Uint8Array },
): string {
  if (file.type === 'url') {
    return file.url;
  }
  return typeof file.data === 'string'
    ? file.data
    : convertUint8ArrayToBase64(file.data);
}

function parseFiniteNonNegativeNumber(
  value: string | null | undefined,
): number | undefined {
  if (value == null || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function formatKlingV4UsageMetadata(
  usage: KlingAIV4TaskItem['usage'],
): JSONObject | undefined {
  if (usage == null) {
    return undefined;
  }

  const inputDuration = parseFiniteNonNegativeNumber(usage.input_duration);
  const outputDuration = parseFiniteNonNegativeNumber(usage.output_duration);

  if (inputDuration == null && outputDuration == null) {
    return undefined;
  }

  return {
    ...(inputDuration != null ? { inputDuration } : {}),
    ...(outputDuration != null ? { outputDuration } : {}),
  };
}

export function formatKlingV4BillingMetadata(
  billing: KlingAIV4TaskItem['billing'],
): Array<JSONObject> | undefined {
  if (billing == null || billing.length === 0) {
    return undefined;
  }

  return billing.map(item => ({
    ...(item.charge_type != null ? { chargeType: item.charge_type } : {}),
    ...(item.cash_type != null ? { cashType: item.cash_type } : {}),
    ...(item.amount != null ? { amount: item.amount } : {}),
    ...(item.currency != null ? { currency: item.currency } : {}),
    ...(item.package_type != null ? { packageType: item.package_type } : {}),
    ...(item.list_price != null ? { listPrice: item.list_price } : {}),
    ...(item.list_price_original != null
      ? { listPriceOriginal: item.list_price_original }
      : {}),
  }));
}

export const KLING_V4_PENDING_STATUSES = new Set(['submitted', 'processing']);

/**
 * Consecutive missing-task responses tolerated on `GET /tasks` before failing,
 * protecting against brief read-after-write lag immediately after task creation.
 */
export const MAX_KLING_MISSING_TASK_POLLS = 3;

/**
 * Maximum allowed download size per generated image (100 MiB).
 * Accommodates large 8K PNG outputs while preventing unbounded memory growth.
 */
export const MAX_KLING_IMAGE_DOWNLOAD_BYTES = 100 * 1024 * 1024;

export function isKlingAbortError(error: unknown): boolean {
  return (
    (error instanceof Error ||
      (typeof DOMException === 'function' && error instanceof DOMException)) &&
    (error.name === 'AbortError' ||
      error.name === 'ResponseAborted' ||
      error.name === 'TimeoutError')
  );
}

/**
 * Creates a portable combined timeout + caller abort signal without relying on
 * `AbortSignal.any`, which may be unavailable in older runtimes.
 */
export function createTimeoutAbortSignal(
  abortSignal: AbortSignal | undefined,
  timeoutMs: number,
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(abortSignal?.reason);
  };

  if (abortSignal?.aborted) {
    controller.abort(abortSignal.reason);
  } else if (abortSignal != null) {
    abortSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timeoutId);
      abortSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

export async function queryKlingV4Task({
  baseURL,
  taskId,
  headers,
  abortSignal,
  fetch,
}: {
  baseURL: string;
  taskId: string;
  headers: Record<string, string | undefined>;
  abortSignal?: AbortSignal;
  fetch?: FetchFunction;
}) {
  const url = new URL(`${baseURL}/tasks`);
  url.searchParams.set('task_ids', taskId);

  const { value, responseHeaders } = await getFromApi({
    url: url.toString(),
    validateUrl: true,
    trustedOrigin: baseURL,
    headers,
    successfulResponseHandler: createJsonResponseHandler(
      klingaiV4TaskQuerySchema,
    ),
    failedResponseHandler: klingaiFailedResponseHandler,
    abortSignal,
    fetch,
  });

  const task = value.data?.find(item => item.id === taskId);

  return {
    response: value,
    task,
    responseHeaders,
  };
}
