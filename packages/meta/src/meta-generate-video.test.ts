import { APICallError } from '@ai-sdk/provider';
import type { FetchFunction } from '@ai-sdk/provider-utils';
import { experimental_generateVideo as generateVideo } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { createMeta } from './meta-provider';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const VIDEOS_URL = 'https://api.meta.ai/v1/videos';
const MP4_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
]);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });
}

function job(id: string, status: 'queued' | 'completed') {
  return {
    id,
    status,
    size: '1280x720',
    seconds: '4',
    ...(status === 'completed'
      ? {
          usage: {
            output_video_seconds: 4,
            input_video_seconds: 0,
            input_images: 0,
          },
        }
      : {}),
  };
}

/**
 * Fake Meta API that numbers created jobs `video_1`, `video_2`, ... and
 * answers the first status or content requests with the given HTTP error
 * codes before succeeding.
 */
function createMetaApi({
  statusFailures = [],
  contentFailures = [],
}: {
  statusFailures?: number[];
  contentFailures?: number[];
} = {}) {
  const counts = { create: 0, status: 0, content: 0 };
  const failure = (status: number) =>
    jsonResponse(
      { error: { message: `HTTP ${status}`, type: 'server_error' } },
      status,
    );

  const fetch = vi.fn<FetchFunction>(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method === 'POST' && url === VIDEOS_URL) {
      counts.create++;
      return jsonResponse(job(`video_${counts.create}`, 'queued'));
    }

    const [, id, content] =
      url.match(
        /^https:\/\/api\.meta\.ai\/v1\/videos\/(video_\d+)(\/content)?$/,
      ) ?? [];
    if (id != null && content == null) {
      const failureStatus = statusFailures[counts.status++];
      return failureStatus != null
        ? failure(failureStatus)
        : jsonResponse(job(id, 'completed'));
    }
    if (id != null) {
      const failureStatus = contentFailures[counts.content++];
      return failureStatus != null
        ? failure(failureStatus)
        : new Response(MP4_BYTES, {
            status: 200,
            headers: { 'content-type': 'video/mp4' },
          });
    }
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`);
  });

  return { counts, meta: createMeta({ apiKey: 'test-api-key', fetch }) };
}

const providerOptions = { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } };

describe('Meta experimental_generateVideo', () => {
  it.each([
    {
      name: '429 on the status poll',
      failures: { statusFailures: [429] },
      expected: { create: 1, status: 2, content: 1 },
      rejects: false,
    },
    {
      name: '429 on the content download',
      failures: { contentFailures: [429] },
      expected: { create: 1, status: 1, content: 2 },
      rejects: false,
    },
    {
      name: '503 on the content download',
      failures: { contentFailures: [503] },
      expected: { create: 1, status: 1, content: 2 },
      rejects: false,
    },
    {
      // Initial attempt plus 3 internal retries, then a non-retryable error.
      name: '429 on the status poll that outlasts internal retries',
      failures: { statusFailures: [429, 429, 429, 429] },
      expected: { create: 1, status: 4, content: 0 },
      rejects: true,
    },
  ])(
    'handles a transient $name without creating a second job',
    async ({ failures, expected, rejects }) => {
      const { counts, meta } = createMetaApi(failures);

      const outcome = await generateVideo({
        model: meta.video('muse-video-2.0'),
        prompt: 'A quiet pond.',
        duration: 4,
        providerOptions,
      }).catch(error => error);

      expect(counts).toEqual(expected);
      if (rejects) {
        expect(APICallError.isInstance(outcome)).toBe(true);
        expect(outcome.isRetryable).toBe(false);
        expect(outcome.message).toContain('video_1');
      } else {
        expect(outcome.video.uint8Array).toEqual(MP4_BYTES);
        expect(outcome.providerMetadata.meta).toMatchObject({
          id: 'video_1',
          seconds: 4,
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 0,
            inputImages: 0,
          },
          videos: [{ id: 'video_1', seconds: 4 }],
        });
      }
    },
  );

  it('concatenates providerMetadata.meta.videos across n > 1 calls', async () => {
    const { counts, meta } = createMetaApi();

    const result = await generateVideo({
      model: meta.video('muse-video-2.0'),
      prompt: 'Two clips.',
      duration: 4,
      n: 2,
      providerOptions,
    });

    expect(counts.create).toBe(2);
    expect(result.videos).toHaveLength(2);
    expect(result.providerMetadata.meta).toMatchObject({
      videos: [{ id: 'video_1' }, { id: 'video_2' }],
    });
  });
});
