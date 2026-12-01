import { APICallError } from 'ai';
import { delay } from '@ai-sdk/provider-utils';
import { at, parseBody } from './observations';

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

function retryDelay(response: Response, message: string, attempt: number) {
  const milliseconds = response.headers.get('retry-after-ms');
  if (
    milliseconds?.trim() &&
    Number.isFinite(Number(milliseconds)) &&
    Number(milliseconds) >= 0
  )
    return Number(milliseconds);
  const retryAfter = response.headers.get('retry-after');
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

  const execute = async (
    request: Request,
    fetchImplementation: typeof fetch,
  ) => {
    let lastError: APICallError | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        request.signal.throwIfAborted();
        const wait = nextRequestAt - Date.now();
        if (wait > 0) await delay(wait, { abortSignal: request.signal });
      } catch (error) {
        // Preserve the rate-limit diagnosis if the case deadline ends a cooldown.
        throw lastError ?? error;
      }
      nextRequestAt = Date.now() + requestIntervalMs;
      const response = await fetchImplementation(request.clone());
      if (response.status !== 429) {
        // Avoid starting another case while a successful response says the
        // request or token allowance is exhausted.
        for (const resource of ['requests', 'tokens']) {
          if (response.headers.get(`x-ratelimit-remaining-${resource}`) !== '0')
            continue;
          const reset = durationInMs(
            response.headers.get(`x-ratelimit-reset-${resource}`),
          );
          if (reset != null)
            nextRequestAt = Math.max(nextRequestAt, Date.now() + reset + 250);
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
      if (
        code === 'insufficient_quota' ||
        /request too large|exceeded your current quota/i.test(message)
      )
        throw lastError;

      const wait =
        retryDelay(response, message, attempt) + 250 + Math.random() * 250;
      nextRequestAt = Math.max(nextRequestAt, Date.now() + wait);
      if (attempt >= 6) throw lastError;
      log(
        `OpenAI rate limit: waiting ${Math.ceil(wait / 1000)}s before retry ${attempt + 1}/6.`,
      );
    }
  };

  return (fetchImplementation: typeof fetch): typeof fetch =>
    (input, init) => {
      const request = new Request(input, init);
      // Some SDK operations issue multiple requests concurrently. Queue starts
      // across all wrapped fetches so they cannot wake from a cooldown in a burst.
      const result = pending.then(() => execute(request, fetchImplementation));
      pending = result.catch(() => {});
      return result;
    };
}
