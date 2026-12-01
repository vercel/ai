import { APICallError, StreamProviderError } from 'ai';
import { delay } from '@ai-sdk/provider-utils';
import { at, parseBody, unwrapRetryError } from './observations';

function durationInMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
  if (!parts.length || parts.map(part => part[0]).join('') !== value)
    return undefined;
  const units: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60000,
    h: 3600000,
  };
  return parts.reduce((sum, part) => sum + Number(part[1]) * units[part[2]], 0);
}

function retryDelay(headers: Headers, message: string, attempt: number) {
  const milliseconds = headers.get('retry-after-ms');
  if (
    milliseconds?.trim() &&
    Number.isFinite(Number(milliseconds)) &&
    Number(milliseconds) >= 0
  )
    return Number(milliseconds);
  const retryAfter = headers.get('retry-after');
  if (retryAfter?.trim()) {
    const delay = Number.isFinite(Number(retryAfter))
      ? Number(retryAfter) * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(delay) && delay >= 0) return delay;
  }
  // OpenAI often supplies the useful wait time only in the error message.
  const hint = message.match(/please try again in ([\d.hms]+)/i)?.[1];
  return (
    durationInMs(hint?.replace(/\.$/, '') ?? null) ??
    Math.min(2000 * 2 ** attempt, 60000)
  );
}

function permanentLimit(message: string, code: unknown) {
  return (
    code === 'insufficient_quota' ||
    /request too large|exceeded your current quota/i.test(message)
  );
}

function quotaResetDelay(headers: Headers, message: string) {
  // The small input bucket can be exhausted while the total token bucket is full.
  const resource =
    ['input-tokens', 'output-tokens', 'tokens', 'requests'].find(resource =>
      message.includes(`${resource} per min`),
    ) ?? 'tokens';
  return durationInMs(headers.get(`x-ratelimit-reset-${resource}`));
}

function cooldownDelay(
  headers: Headers,
  message: string,
  attempt: number,
  elapsedMs = 0,
) {
  // A short hint can become stale as other requests consume the same quota.
  // Back off further after repeated failures rather than hammering that minimum.
  const backoff = attempt < 2 ? 0 : Math.min(2000 * 2 ** (attempt - 2), 60000);
  const reset = quotaResetDelay(headers, message);
  const tokenWindow =
    reset == null && attempt > 0 && /tokens per min/i.test(message) ? 60000 : 0;
  return (
    Math.max(
      retryDelay(headers, message, attempt),
      backoff,
      tokenWindow,
      (reset ?? 0) - elapsedMs,
    ) +
    250 +
    Math.random() * 250
  );
}

/** One shared schedule for every HTTP request in an OpenAI audit run. */
export function createRateLimiter({
  requestIntervalMs = 1000,
  log = console.log,
}: {
  requestIntervalMs?: number;
  log?: (message: string) => void;
} = {}) {
  let nextRequestAt = 0;
  let pending: Promise<unknown> = Promise.resolve();
  let lastResponse: { headers: Headers; receivedAt: number } | undefined;

  const execute = async (
    request: Request,
    fetchImplementation: typeof fetch,
    waitForCooldown: (ms: number, signal: AbortSignal) => Promise<void>,
  ) => {
    let lastError: APICallError | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        request.signal.throwIfAborted();
        const wait = nextRequestAt - Date.now();
        if (wait > 0) await waitForCooldown(wait, request.signal);
      } catch (error) {
        // Preserve the rate-limit diagnosis if the case deadline ends a cooldown.
        throw request.signal.aborted && lastError ? lastError : error;
      }
      nextRequestAt = Date.now() + requestIntervalMs;
      const response = await fetchImplementation(request.clone());
      lastResponse = { headers: response.headers, receivedAt: Date.now() };
      if (response.status !== 429) {
        // Avoid starting another case while a successful response says the
        // request or token allowance is exhausted.
        for (const resource of [
          'requests',
          'tokens',
          'input-tokens',
          'output-tokens',
        ]) {
          const available = response.headers.get(
            `x-ratelimit-remaining-${resource}`,
          );
          const limit = response.headers.get(`x-ratelimit-limit-${resource}`);
          // Leave room for the next case, whose token estimate may be larger.
          if (
            available == null ||
            !(
              Number(available) === 0 ||
              (resource.endsWith('tokens') &&
                limit != null &&
                Number(available) < Number(limit) / 2)
            )
          )
            continue;
          const reset = durationInMs(
            response.headers.get(`x-ratelimit-reset-${resource}`),
          );
          if (reset != null) {
            nextRequestAt = Math.max(nextRequestAt, Date.now() + reset + 250);
            if (reset > 1000)
              log(
                `OpenAI quota: allowing ${Math.ceil(reset / 1000)}s for the ${resource} allowance to refill.`,
              );
          }
        }
        return response;
      }

      const responseBody = await response.clone().text();
      const body = await parseBody(responseBody);
      const message = String(
        at(body, 'error.message') ?? 'OpenAI rate limit reached.',
      );
      const code = at(body, 'error.code');
      lastError = new APICallError({
        message,
        url: request.url,
        requestBodyValues: undefined,
        statusCode: 429,
        responseHeaders: Object.fromEntries(response.headers),
        responseBody,
        data: body,
        // This wrapper owns 429 retries; prevent another round of SDK retries.
        isRetryable: false,
      });
      await response.body?.cancel();
      if (permanentLimit(message, code)) throw lastError;

      const wait = cooldownDelay(response.headers, message, attempt);
      nextRequestAt = Math.max(nextRequestAt, Date.now() + wait);
      if (attempt >= 6) throw lastError;
      log(
        `OpenAI rate limit: waiting ${Math.ceil(wait / 1000)}s before retry ${attempt + 1}/6.`,
      );
    }
  };

  const wrapFetch =
    (
      fetchImplementation: typeof fetch,
      waitForCooldown = (ms: number, signal: AbortSignal) =>
        delay(ms, { abortSignal: signal }),
    ): typeof fetch =>
    (input, init) => {
      const request = new Request(input, init);
      // Some SDK operations issue multiple requests concurrently. Queue starts
      // across all wrapped fetches so they cannot wake from a cooldown in a burst.
      const result = pending.then(() =>
        execute(request, fetchImplementation, waitForCooldown),
      );
      pending = result.catch(() => {});
      return result;
    };

  return Object.assign(wrapFetch, {
    retryStream(error: unknown, attempt: number): boolean {
      error = unwrapRetryError(error);
      if (
        (!StreamProviderError.isInstance(error) &&
          !APICallError.isInstance(error)) ||
        error.statusCode !== 429 ||
        !error.isRetryable ||
        permanentLimit(
          error.message,
          at(error, 'code') ??
            at(error, 'data.error.code') ??
            at(error, 'data.code'),
        )
      )
        return false;
      const headers = APICallError.isInstance(error)
        ? error.responseHeaders
        : lastResponse?.headers;
      const wait = cooldownDelay(
        new Headers(headers),
        error.message,
        attempt,
        lastResponse ? Date.now() - lastResponse.receivedAt : 0,
      );
      nextRequestAt = Math.max(nextRequestAt, Date.now() + wait);
      if (attempt >= 6) return false;
      log(
        `OpenAI stream rate limit: waiting ${Math.ceil((nextRequestAt - Date.now()) / 1000)}s before retry ${attempt + 1}/6.`,
      );
      return true;
    },
  });
}
