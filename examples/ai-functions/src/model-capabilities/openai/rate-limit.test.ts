import { APICallError, RetryError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyError } from './observations';
import { createRateLimiter } from './rate-limit';

const url = 'https://api.openai.com/v1/responses';
const rateLimited = (
  message = 'Rate limit reached.',
  headers = {},
  code = 'rate_limit_exceeded',
) => Response.json({ error: { message, code } }, { status: 429, headers });

describe('OpenAI audit rate limits', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    [
      'milliseconds header',
      'Rate limit reached.',
      { 'retry-after-ms': '23280' },
      23280,
    ],
    ['seconds header', 'Rate limit reached.', { 'retry-after': '70' }, 70000],
    [
      'HTTP date header',
      'Rate limit reached.',
      { 'retry-after': 'Tue, 01 Dec 2026 12:01:10 GMT' },
      70000,
    ],
    ['seconds in body', 'Please try again in 23.28s.', {}, 23280],
    ['milliseconds in body', 'Please try again in 594ms.', {}, 594],
    ['fallback', 'Rate limit reached.', { 'retry-after': 'invalid' }, 2000],
  ])(
    'waits for %s before replaying the same request',
    async (_, message, headers, wait) => {
      const bodies: string[] = [];
      const fetchImplementation = vi.fn<typeof fetch>(async input => {
        bodies.push(await (input as Request).text());
        return bodies.length === 1
          ? rateLimited(message, headers)
          : Response.json({ ok: true });
      });
      const log = vi.fn();
      const fetch = createRateLimiter({ requestIntervalMs: 0, log })(
        fetchImplementation,
      );
      const result = fetch(url, {
        method: 'POST',
        body: '{"model":"gpt-5-pro"}',
      });
      await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(wait);
      expect(fetchImplementation).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(250);
      expect((await result).ok).toBe(true);
      expect(bodies).toEqual([
        '{"model":"gpt-5-pro"}',
        '{"model":"gpt-5-pro"}',
      ]);
    },
  );

  it('shares request spacing across cases and follow-up requests', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () =>
      Response.json({ ok: true }),
    );
    const limit = createRateLimiter({ requestIntervalMs: 1000 });
    await limit(fetchImplementation)(url);
    const next = limit(fetchImplementation)(url);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchImplementation).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await next;
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it('spaces concurrent requests instead of releasing them in a burst', async () => {
    const starts: number[] = [];
    const fetchImplementation = vi.fn<typeof fetch>(async () => {
      starts.push(Date.now());
      return Response.json({ ok: true });
    });
    const fetch = createRateLimiter({ requestIntervalMs: 1000 })(
      fetchImplementation,
    );
    const result = Promise.all([fetch(url), fetch(url), fetch(url)]);
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(starts.map(time => time - starts[0])).toEqual([0, 1000, 2000]);
  });

  it('replays multipart uploads without consuming the original request body', async () => {
    const files: string[] = [];
    const fetchImplementation = vi.fn<typeof fetch>(async input => {
      const data = await (input as Request).formData();
      files.push(await (data.get('file') as File).text());
      return files.length === 1
        ? rateLimited('Please try again in 0ms.')
        : Response.json({ ok: true });
    });
    const body = new FormData();
    body.set(
      'file',
      new Blob(['test audio'], { type: 'audio/mpeg' }),
      'audio.mp3',
    );
    const log = vi.fn();
    const fetch = createRateLimiter({ requestIntervalMs: 0, log })(
      fetchImplementation,
    );
    const result = fetch(url, { method: 'POST', body });
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(250);
    await result;
    expect(files).toEqual(['test audio', 'test audio']);
  });

  it('waits for an exhausted token allowance to reset after a successful response', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () =>
      Response.json(
        { ok: true },
        {
          headers: {
            'x-ratelimit-remaining-tokens': '0',
            'x-ratelimit-reset-tokens': '1m2.5s',
          },
        },
      ),
    );
    const limit = createRateLimiter({ requestIntervalMs: 0 });
    await limit(fetchImplementation)(url);
    const next = limit(fetchImplementation)(url);
    await vi.advanceTimersByTimeAsync(62749);
    expect(fetchImplementation).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await next;
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['Request too large: Limit 10000, Requested 10435.', 'rate_limit_exceeded'],
    ['You exceeded your current quota.', 'insufficient_quota'],
  ])('does not retry a permanent limit: %s', async (message, code) => {
    const fetchImplementation = vi.fn<typeof fetch>(async () =>
      rateLimited(message, {}, code),
    );
    const fetch = createRateLimiter()(fetchImplementation);
    const error = await fetch(url).catch(error => error);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error.isRetryable).toBe(false);
    expect(classifyError(error).decision).toBe('blocked');
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it('stops waiting when the case is aborted and preserves the 429 diagnosis', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () =>
      rateLimited('Please try again in 23.28s.'),
    );
    const log = vi.fn();
    const controller = new AbortController();
    const fetch = createRateLimiter({ log })(fetchImplementation);
    const result = fetch(url, { signal: controller.signal }).catch(
      error => error,
    );
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
    controller.abort();
    expect(classifyError(await result).decision).toBe('blocked');
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it('bounds retries and prevents the SDK from retrying another round', async () => {
    const log = vi.fn();
    const fetchImplementation = vi.fn<typeof fetch>(async () =>
      rateLimited('Please try again in 0ms.'),
    );
    const fetch = createRateLimiter({ requestIntervalMs: 0, log })(
      fetchImplementation,
    );
    const result = fetch(url).catch(error => error);
    for (let attempt = 1; attempt <= 6; attempt++) {
      await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(attempt));
      await vi.advanceTimersByTimeAsync(250);
    }
    const error = await result;
    expect(error.isRetryable).toBe(false);
    expect(classifyError(error).decision).toBe('blocked');
    expect(fetchImplementation).toHaveBeenCalledTimes(7);
  });

  it('does not retry unrelated API errors', async () => {
    const response = Response.json(
      { error: { message: 'Unsupported value.' } },
      { status: 400 },
    );
    const fetchImplementation = vi.fn<typeof fetch>(async () => response);
    expect(await createRateLimiter()(fetchImplementation)(url)).toBe(response);
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it('classifies an exhausted SDK retry error using its underlying HTTP error', () => {
    const error = new APICallError({
      message: 'Rate limit reached.',
      url,
      requestBodyValues: {},
      statusCode: 429,
    });
    expect(
      classifyError(
        new RetryError({
          message: 'Failed after 3 attempts.',
          reason: 'maxRetriesExceeded',
          errors: [error],
        }),
      ).decision,
    ).toBe('blocked');
  });
});
