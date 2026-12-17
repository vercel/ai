import { APICallError } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { experimental_generateVideo as generateVideo, RetryError } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMeta } from './meta-provider';
import { MetaVideoContentDeliveryError } from './meta-video-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const MP4_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
]);

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function mp4Response(bytes = MP4_BYTES) {
  return new Response(bytes, {
    status: 200,
    headers: { 'content-type': 'video/mp4' },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

describe('Meta experimental_generateVideo integration', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries 429 on status poll without sending a second POST /v1/videos', async () => {
    let createCount = 0;
    let pollCount = 0;
    let contentCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_poll_retry',
          status: 'queued',
          progress: 0,
          created_at: 1797465600,
          size: '1280x720',
          seconds: '4',
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_poll_retry') {
        pollCount++;
        if (pollCount === 1) {
          return jsonResponse(
            {
              error: {
                message: 'Rate limit exceeded',
                type: 'rate_limit_error',
                code: 'rate_limit_exceeded',
              },
            },
            429,
            { 'retry-after-ms': '1' },
          );
        }
        return jsonResponse({
          id: 'video_poll_retry',
          status: 'completed',
          progress: 100,
          created_at: 1797465600,
          completed_at: 1797465620,
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_poll_retry/content') {
        contentCount++;
        return mp4Response();
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A paper boat on a quiet stream.',
      duration: 4,
      poll: { delay: async () => {} },
    });

    expect(createCount).toBe(1);
    expect(pollCount).toBe(2);
    expect(contentCount).toBe(1);
    expect(result.video.mediaType).toBe('video/mp4');
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
    expect(result.providerMetadata.meta).toMatchObject({
      id: 'video_poll_retry',
      seconds: 4,
      size: '1280x720',
      referenceVideoCount: 0,
      hasPreviousVideo: false,
      usage: { outputVideoSeconds: 4, inputVideoSeconds: 0, inputImages: 0 },
      videos: [{ id: 'video_poll_retry', seconds: 4, size: '1280x720' }],
    });
  });

  it('retries 429 on /content download as a status retry without sending a second POST /v1/videos', async () => {
    let createCount = 0;
    let pollCount = 0;
    let contentCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_download_retry',
          status: 'queued',
          progress: 0,
          created_at: 1797465600,
          size: '1280x720',
          seconds: '4',
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_download_retry') {
        pollCount++;
        return jsonResponse({
          id: 'video_download_retry',
          status: 'completed',
          progress: 100,
          created_at: 1797465600,
          completed_at: 1797465620,
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }

      if (
        url === 'https://api.meta.ai/v1/videos/video_download_retry/content'
      ) {
        contentCount++;
        if (contentCount === 1) {
          return jsonResponse(
            {
              error: {
                message: 'Rate limit exceeded',
                type: 'rate_limit_error',
                code: 'rate_limit_exceeded',
              },
            },
            429,
            { 'retry-after-ms': '1' },
          );
        }
        return mp4Response();
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A paper boat on a quiet stream.',
      duration: 4,
      poll: { delay: async () => {} },
    });

    expect(createCount).toBe(1);
    expect(pollCount).toBe(2);
    expect(contentCount).toBe(2);
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
    expect(result.providerMetadata.meta).toMatchObject({
      id: 'video_download_retry',
      seconds: 4,
    });
  });

  it('uses the start/status flow with default options (no poll argument) and sends only one POST on poll 429', async () => {
    vi.useFakeTimers();

    let createCount = 0;
    let pollCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_default_flow',
          status: 'queued',
          progress: 0,
          created_at: 1797465600,
          size: '1280x720',
          seconds: '4',
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_default_flow') {
        pollCount++;
        if (pollCount === 1) {
          return jsonResponse(
            {
              error: {
                message: 'Rate limit exceeded',
                type: 'rate_limit_error',
                code: 'rate_limit_exceeded',
              },
            },
            429,
            { 'retry-after-ms': '10' },
          );
        }
        return jsonResponse({
          id: 'video_default_flow',
          status: 'completed',
          progress: 100,
          created_at: 1797465600,
          completed_at: 1797465620,
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_default_flow/content') {
        return mp4Response();
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const promise = generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A lighthouse at dawn.',
      duration: 4,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    const result = await promise;

    expect(createCount).toBe(1);
    expect(pollCount).toBe(2);
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
  });

  it('concatenates providerMetadata.meta.videos across n > 1 calls while preserving per-response metadata', async () => {
    let createCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        const id = `video_batch_${createCount}`;
        return jsonResponse({
          id,
          status: 'queued',
          progress: 0,
          created_at: 1797465600 + createCount,
          size: '1280x720',
          seconds: '4',
        });
      }

      const statusMatch = url.match(
        /^https:\/\/api\.meta\.ai\/v1\/videos\/(video_batch_\d+)$/,
      );
      if (statusMatch) {
        const id = statusMatch[1];
        const index = Number(id.split('_').at(-1));
        return jsonResponse({
          id,
          status: 'completed',
          progress: 100,
          created_at: 1797465600 + index,
          completed_at: 1797465620 + index,
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }

      if (url.endsWith('/content')) {
        return mp4Response();
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A sailboat on calm water.',
      duration: 4,
      n: 2,
      poll: { delay: async () => {} },
    });

    expect(createCount).toBe(2);
    expect(result.videos).toHaveLength(2);
    expect(result.responses).toHaveLength(2);
    expect(result.providerMetadata.meta).toMatchObject({
      videos: [
        {
          id: 'video_batch_1',
          seconds: 4,
          size: '1280x720',
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 0,
            inputImages: 0,
          },
        },
        {
          id: 'video_batch_2',
          seconds: 4,
          size: '1280x720',
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 0,
            inputImages: 0,
          },
        },
      ],
    });
    expect(result.responses[0].providerMetadata?.meta).toMatchObject({
      id: 'video_batch_1',
      seconds: 4,
    });
    expect(result.responses[1].providerMetadata?.meta).toMatchObject({
      id: 'video_batch_2',
      seconds: 4,
    });
  });

  it('surfaces failed async job details and create-time 400 errors without extra POST retries', async () => {
    let createCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        if (createCount === 1) {
          return jsonResponse({
            id: 'video_blocked',
            status: 'queued',
            progress: 0,
            created_at: 1797465600,
            size: '1280x720',
            seconds: '4',
          });
        }
        return jsonResponse(
          {
            error: {
              message: 'Reference image rejected by content policy.',
              type: 'invalid_request_error',
              param: 'reference_images',
              code: 'content_policy_violation',
            },
          },
          400,
        );
      }

      if (url === 'https://api.meta.ai/v1/videos/video_blocked') {
        return jsonResponse({
          id: 'video_blocked',
          status: 'failed',
          progress: 0,
          created_at: 1797465600,
          size: '1280x720',
          seconds: '4',
          error: {
            code: 'content_policy_violation',
            message: 'Blocked by safety check.',
            retryable: false,
            block_reasons: [
              { rule: 'known_entity', content_type: 'known_character' },
            ],
          },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });

    await expect(
      generateVideo({
        model: meta.video('muse-video-2.0'),
        prompt: 'Blocked scene.',
        poll: { delay: async () => {} },
      }),
    ).rejects.toThrow(
      'Meta video generation failed (code: content_policy_violation, retryable: false): ' +
        'Blocked by safety check. [block reasons: known_entity/known_character]',
    );
    expect(createCount).toBe(1);

    const createError = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Create-time 400.',
      poll: { delay: async () => {} },
    }).catch(caught => caught);

    expect(createCount).toBe(2);
    expect(APICallError.isInstance(createError)).toBe(true);
    expect(createError).toMatchObject({
      statusCode: 400,
      isRetryable: false,
      message: 'Reference image rejected by content policy.',
    });
  });

  it('preserves completed job metadata via MetaVideoContentDeliveryError when /content fails permanently (404) or exhausts retries (429)', async () => {
    let createCount = 0;
    let contentCount = 0;

    const fetch404 = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_delivered_404',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_delivered_404') {
        return jsonResponse({
          id: 'video_delivered_404',
          status: 'completed',
          created_at: 1797465600,
          completed_at: 1797465620,
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 4,
            input_images: 0,
          },
        });
      }
      contentCount++;
      return jsonResponse(
        {
          error: {
            message: 'Content missing',
            code: 'video_not_found',
            type: 'invalid_request_error',
          },
        },
        404,
      );
    });

    const meta404 = createMeta({ apiKey: 'test-api-key', fetch: fetch404 });
    const err404 = await generateVideo({
      model: meta404.video('muse-video-2.0'),
      prompt: 'Continue scene.',
      duration: 4,
      providerOptions: { meta: { previousVideo: { videoId: 'video_prev_1' } } },
      poll: { delay: async () => {} },
    }).catch(caught => caught);

    expect(createCount).toBe(1);
    expect(contentCount).toBe(1);
    expect(MetaVideoContentDeliveryError.isInstance(err404)).toBe(true);
    expect(err404).toMatchObject({
      code: 'content_unavailable',
      videoId: 'video_delivered_404',
      statusCode: 404,
      isRetryable: false,
      providerMetadata: {
        meta: {
          id: 'video_delivered_404',
          status: 'completed',
          seconds: 4,
          size: '1280x720',
          referenceVideoCount: 0,
          hasPreviousVideo: true,
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 4,
            inputImages: 0,
          },
          videos: [{ id: 'video_delivered_404', seconds: 4 }],
        },
      },
    });

    let retryCreateCount = 0;
    let retryContentCount = 0;
    const fetch429 = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        retryCreateCount++;
        return jsonResponse({
          id: 'video_delivered_429',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_delivered_429') {
        return jsonResponse({
          id: 'video_delivered_429',
          status: 'completed',
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }
      retryContentCount++;
      return jsonResponse(
        {
          error: { message: 'Still rate limited', code: 'rate_limit_exceeded' },
        },
        429,
        { 'retry-after-ms': '1' },
      );
    });

    const meta429 = createMeta({ apiKey: 'test-api-key', fetch: fetch429 });
    const err429 = await generateVideo({
      model: meta429.video('muse-video-2.0'),
      prompt: 'Quiet lake.',
      duration: 4,
      poll: { delay: async () => {} },
    }).catch(caught => caught);

    expect(retryCreateCount).toBe(1);
    expect(retryContentCount).toBe(3); // initial + 2 core status retries
    expect(RetryError.isInstance(err429)).toBe(true);
    expect(MetaVideoContentDeliveryError.isInstance(err429.lastError)).toBe(
      true,
    );
    expect(err429.lastError).toMatchObject({
      code: 'content_unavailable',
      videoId: 'video_delivered_429',
      statusCode: 429,
      providerMetadata: {
        meta: {
          id: 'video_delivered_429',
          status: 'completed',
          seconds: 4,
          size: '1280x720',
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 0,
            inputImages: 0,
          },
        },
      },
    });
  });

  it('follows /content 302 redirect to CDN without forwarding Authorization cross-origin', async () => {
    let createCount = 0;
    const seenHeaders: Record<string, Headers> = {};

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';
      seenHeaders[url] = new Headers(init?.headers);

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_redirect',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_redirect') {
        return jsonResponse({
          id: 'video_redirect',
          status: 'completed',
          size: '1280x720',
          seconds: '4',
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_redirect/content') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example.com/signed/video.mp4' },
        });
      }
      if (url === 'https://cdn.example.com/signed/video.mp4') {
        return mp4Response();
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Redirected clip.',
      duration: 4,
      poll: { delay: async () => {} },
    });

    expect(createCount).toBe(1);
    expect(result.video.mediaType).toBe('video/mp4');
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
    expect(
      seenHeaders['https://api.meta.ai/v1/videos/video_redirect/content'].get(
        'authorization',
      ),
    ).toBe('Bearer test-api-key');
    expect(
      seenHeaders['https://cdn.example.com/signed/video.mp4'].get(
        'authorization',
      ),
    ).toBeNull();
  });
});
