import { delay } from '@ai-sdk/provider-utils';
import { StreamProviderError } from 'ai';

export type CaseBudget = {
  signal: AbortSignal;
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
};

/** Rate-limit cooldowns have a separate budget from actual case execution. */
export async function withCaseTimeout<T>(
  run: (budget: CaseBudget) => Promise<T>,
  { executionMs = 300000, cooldownMs = 900000 } = {},
): Promise<T> {
  const controller = new AbortController();
  let remaining = executionMs;
  let remainingCooldown = cooldownMs;
  let finished = false;
  let started = Date.now();
  let timer: ReturnType<typeof setTimeout>;
  let rejectTimeout: (reason: unknown) => void;
  const expired = new Promise<never>((_, reject) => {
    rejectTimeout = reject;
  });
  const arm = () => {
    if (finished) return;
    started = Date.now();
    timer = setTimeout(
      () => {
        const error = new Error(
          `Case timed out after ${executionMs / 1000}s of execution, excluding cooldowns.`,
        );
        controller.abort(error);
        rejectTimeout(error);
      },
      Math.max(0, remaining),
    );
  };
  const wait = async (ms: number, signal: AbortSignal) => {
    clearTimeout(timer);
    remaining -= Date.now() - started;
    const waitStarted = Date.now();
    try {
      if (ms > remainingCooldown)
        throw new StreamProviderError({
          message: `OpenAI rate-limit cooldown budget of ${cooldownMs / 1000}s exhausted.`,
          statusCode: 429,
          isRetryable: false,
        });
      await delay(ms, { abortSignal: signal });
    } finally {
      remainingCooldown -= Date.now() - waitStarted;
      arm();
    }
  };
  arm();
  try {
    return await Promise.race([
      run({ signal: controller.signal, wait }),
      expired,
    ]);
  } finally {
    finished = true;
    clearTimeout(timer!);
    controller.abort();
  }
}
