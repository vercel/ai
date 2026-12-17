import { APICallError } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { experimental_generateVideo as generateVideo } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { MetaVideoGenerationError } from './meta-error';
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

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

describe('Meta v6 experimental_generateVideo integration', () => {
  it('retries 429 on status poll internally with exactly one POST /v1/videos', async () => {
    let createCount = 0;
    let pollCount = 0;
    let contentCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_poll_429',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_poll_429') {
        pollCount++;
        if (pollCount === 1) {
          return jsonResponse(
            {
              error: {
                message: 'Rate limit exceeded',
                code: 'rate_limit_exceeded',
              },
            },
            429,
            { 'retry-after-ms': '1' },
          );
        }
        return jsonResponse({
          id: 'video_poll_429',
          status: 'completed',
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

      if (url === 'https://api.meta.ai/v1/videos/video_poll_429/content') {
        contentCount++;
        return new Response(MP4_BYTES, {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A quiet pond.',
      duration: 4,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    });

    expect(createCount).toBe(1);
    expect(pollCount).toBe(2);
    expect(contentCount).toBe(1);
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
    expect(result.providerMetadata.meta).toMatchObject({
      id: 'video_poll_429',
      seconds: 4,
      size: '1280x720',
      usage: { outputVideoSeconds: 4, inputVideoSeconds: 0, inputImages: 0 },
      videos: [{ id: 'video_poll_429', seconds: 4, size: '1280x720' }],
    });
  });

  it('retries 429 on /content download internally with exactly one POST /v1/videos', async () => {
    let createCount = 0;
    let pollCount = 0;
    let contentCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_dl_429',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }

      if (url === 'https://api.meta.ai/v1/videos/video_dl_429') {
        pollCount++;
        return jsonResponse({
          id: 'video_dl_429',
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

      if (url === 'https://api.meta.ai/v1/videos/video_dl_429/content') {
        contentCount++;
        if (contentCount === 1) {
          return jsonResponse(
            {
              error: {
                message: 'Rate limit exceeded',
                code: 'rate_limit_exceeded',
              },
            },
            429,
            { 'retry-after-ms': '1' },
          );
        }
        return new Response(MP4_BYTES, {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A quiet pond.',
      duration: 4,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    });

    expect(createCount).toBe(1);
    expect(pollCount).toBe(1);
    expect(contentCount).toBe(2);
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
  });

  it('never sends a second POST when post-submit 429s exhaust internal retries', async () => {
    let createCount = 0;
    let pollCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_exhaust',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }

      pollCount++;
      return jsonResponse(
        {
          error: {
            message: 'Persistent rate limit',
            code: 'rate_limit_exceeded',
          },
        },
        429,
        { 'retry-after-ms': '1' },
      );
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const error = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'A quiet pond.',
      duration: 4,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    }).catch(caught => caught);

    expect(createCount).toBe(1);
    expect(pollCount).toBe(4);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error.isRetryable).toBe(false);
    expect(error.message).toContain('video_exhaust');
  });

  it('never sends a second POST on a failed job and preserves code/retryable/blockReasons', async () => {
    let createCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_failed_1',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }

      return jsonResponse({
        id: 'video_failed_1',
        status: 'failed',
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
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const error = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Blocked scene.',
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    }).catch(caught => caught);

    expect(createCount).toBe(1);
    expect(MetaVideoGenerationError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      videoId: 'video_failed_1',
      code: 'content_policy_violation',
      retryable: false,
      blockReasons: [{ rule: 'known_entity', contentType: 'known_character' }],
    });
  });

  it('concatenates providerMetadata.meta.videos across n > 1 calls', async () => {
    let createCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: `video_v6_${createCount}`,
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }

      const match = url.match(/\/videos\/(video_v6_\d+)$/);
      if (match) {
        return jsonResponse({
          id: match[1],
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

      return new Response(MP4_BYTES, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Two clips.',
      duration: 4,
      n: 2,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    });

    expect(createCount).toBe(2);
    expect(result.videos).toHaveLength(2);
    expect(result.providerMetadata.meta).toMatchObject({
      videos: [
        { id: 'video_v6_1', seconds: 4, size: '1280x720' },
        { id: 'video_v6_2', seconds: 4, size: '1280x720' },
      ],
    });
  });

  it('throws non-retryable MetaVideoContentDeliveryError with completed metadata on /content 404 without a second POST', async () => {
    let createCount = 0;
    let contentCount = 0;

    const fetch = vi.fn<FetchFunction>(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? 'GET';

      if (method === 'POST' && url === 'https://api.meta.ai/v1/videos') {
        createCount++;
        return jsonResponse({
          id: 'video_v6_404',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_v6_404') {
        return jsonResponse({
          id: 'video_v6_404',
          status: 'completed',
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
        { error: { message: 'Content expired', code: 'video_not_found' } },
        404,
      );
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const error = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Continuation clip.',
      duration: 4,
      providerOptions: {
        meta: {
          pollIntervalMs: 1,
          pollTimeoutMs: 5_000,
          previousVideo: { videoId: 'video_prev_1' },
        },
      },
    }).catch(caught => caught);

    expect(createCount).toBe(1);
    expect(contentCount).toBe(1);
    expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      code: 'content_unavailable',
      videoId: 'video_v6_404',
      statusCode: 404,
      isRetryable: false,
      providerMetadata: {
        meta: {
          id: 'video_v6_404',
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
          videos: [{ id: 'video_v6_404', seconds: 4 }],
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
          id: 'video_v6_redir',
          status: 'queued',
          size: '1280x720',
          seconds: '4',
        });
      }
      if (url === 'https://api.meta.ai/v1/videos/video_v6_redir') {
        return jsonResponse({
          id: 'video_v6_redir',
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
      if (url === 'https://api.meta.ai/v1/videos/video_v6_redir/content') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example.com/signed/v6.mp4' },
        });
      }
      if (url === 'https://cdn.example.com/signed/v6.mp4') {
        return new Response(MP4_BYTES, {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    const meta = createMeta({ apiKey: 'test-api-key', fetch });
    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Redirected clip.',
      duration: 4,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    });

    expect(createCount).toBe(1);
    expect(result.video.mediaType).toBe('video/mp4');
    expect(result.video.uint8Array).toEqual(MP4_BYTES);
    expect(
      seenHeaders['https://api.meta.ai/v1/videos/video_v6_redir/content'].get(
        'authorization',
      ),
    ).toBe('Bearer test-api-key');
    expect(
      seenHeaders['https://cdn.example.com/signed/v6.mp4'].get('authorization'),
    ).toBeNull();
  });
});
