import {
  AISDKError,
  APICallError,
  InvalidResponseDataError,
} from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { MetaVideoGenerationError } from './meta-error';
import {
  MetaVideoContentDeliveryError,
  MetaVideoModel,
} from './meta-video-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const VIDEOS_URL = 'https://api.meta.ai/v1/videos';
const STATUS_URL = 'https://api.meta.ai/v1/videos/video_abc123';
const CONTENT_URL = 'https://api.meta.ai/v1/videos/video_abc123/content';
const CDN_URL = 'https://cdn.example.com/videos/video_abc123.mp4';
const STORAGE_URL = 'https://storage.example.net/blobs/video_abc123.mp4';

const MP4_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
]);

const prompt = 'A lighthouse keeper climbs the spiral stairs at dawn.';

const defaultOptions: Parameters<MetaVideoModel['doGenerate']>[0] = {
  prompt,
  n: 1,
  aspectRatio: undefined,
  resolution: undefined,
  duration: undefined,
  fps: undefined,
  seed: undefined,
  image: undefined,
  frameImages: undefined,
  inputReferences: undefined,
  generateAudio: undefined,
  providerOptions: {
    meta: {
      pollIntervalMs: 1,
      pollTimeoutMs: 5_000,
    },
  },
};

const queuedJob = {
  type: 'video',
  id: 'video_abc123',
  object: 'video',
  model: 'muse-video-2.0',
  status: 'queued',
  progress: 0,
  created_at: 1797465600,
  size: '1280x720',
  seconds: '4',
};

const completedJobWithoutUsage = {
  ...queuedJob,
  status: 'completed',
  progress: 100,
  completed_at: 1797465655,
  prompt,
  size: '1280x720',
  seconds: '4',
};

const completedTextOnlyJob = {
  ...completedJobWithoutUsage,
  usage: {
    output_video_seconds: 4,
    input_video_seconds: 0,
    input_images: 0,
  },
};

const server = createTestServer({
  [VIDEOS_URL]: {},
  [STATUS_URL]: {},
  [CONTENT_URL]: {},
  [CDN_URL]: {},
  [STORAGE_URL]: {},
});

function createModel(testDate = new Date('2026-12-16T00:00:00Z')) {
  return new MetaVideoModel('muse-video-2.0', {
    provider: 'meta.video',
    baseURL: 'https://api.meta.ai/v1',
    headers: {
      Authorization: 'Bearer test-api-key',
      'user-agent': 'ai-sdk-meta/0.0.0-test',
    },
    _internal: {
      currentDate: () => testDate,
      initialRetryDelayMs: 1,
    },
  });
}

describe('MetaVideoModel (v6)', () => {
  it('creates, polls queued/in_progress/completed, downloads MP4, and reports metadata with videos array', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    let statusPollCount = 0;
    const statusResponses = [
      { type: 'json-value' as const, body: { ...queuedJob, status: 'queued' } },
      {
        type: 'json-value' as const,
        body: { ...queuedJob, status: 'in_progress' },
      },
      {
        type: 'json-value' as const,
        headers: { 'x-request-id': 'req_status_1' },
        body: completedTextOnlyJob,
      },
    ];
    server.urls[STATUS_URL].response = () =>
      statusResponses[statusPollCount++] ?? statusResponses.at(-1);
    server.urls[CONTENT_URL].response = {
      type: 'binary',
      headers: { 'content-type': 'video/mp4' },
      body: Buffer.from(MP4_BYTES),
    };

    const testDate = new Date('2026-12-16T00:00:00Z');
    const result = await createModel(testDate).doGenerate({
      ...defaultOptions,
      duration: 4,
      aspectRatio: '16:9',
      fps: 24,
      generateAudio: true,
    });

    expect(server.calls.map(c => c.requestUrl)).toEqual([
      VIDEOS_URL,
      STATUS_URL,
      STATUS_URL,
      STATUS_URL,
      CONTENT_URL,
    ]);
    expect(await server.calls[0].requestBodyJson).toEqual({
      model: 'muse-video-2.0',
      prompt,
      duration: 4,
      ratio: '16:9',
    });
    expect(result.warnings).toEqual([]);
    expect(result.videos).toEqual([
      { type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' },
    ]);

    const expectedJob = {
      id: 'video_abc123',
      status: 'completed',
      seconds: 4,
      size: '1280x720',
      createdAt: 1797465600,
      completedAt: 1797465655,
      referenceVideoCount: 0,
      hasPreviousVideo: false,
      usage: {
        outputVideoSeconds: 4,
        inputVideoSeconds: 0,
        inputImages: 0,
      },
    };
    expect(result.providerMetadata).toEqual({
      meta: {
        ...expectedJob,
        videos: [expectedJob],
      },
    });
    expect(result.response).toMatchObject({
      timestamp: testDate,
      modelId: 'muse-video-2.0',
      headers: { 'x-request-id': 'req_status_1' },
    });
  });

  it('maps options, references, previous_video, and warnings accurately', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    server.urls[STATUS_URL].response = {
      type: 'json-value',
      body: {
        ...completedJobWithoutUsage,
        usage: {
          output_video_seconds: 4,
          input_video_seconds: 12,
          input_images: 1,
        },
      },
    };
    server.urls[CONTENT_URL].response = {
      type: 'binary',
      headers: { 'content-type': 'video/mp4' },
      body: Buffer.from(MP4_BYTES),
    };

    const result = await createModel().doGenerate({
      ...defaultOptions,
      n: 2,
      fps: 30,
      seed: 9,
      generateAudio: false,
      resolution: '720x1280',
      inputReferences: [
        {
          type: 'url',
          url: 'https://example.com/clip1.mp4',
          mediaType: 'video/mp4',
        },
        {
          type: 'url',
          url: 'https://example.com/voice.wav',
          mediaType: 'audio/wav',
        },
      ],
      providerOptions: {
        meta: {
          pollIntervalMs: 1,
          pollTimeoutMs: 5_000,
          safetyIdentifier: 'user-hash',
          referenceImages: [{ fileId: 'file-img-1' }],
          referenceVideos: [{ videoId: 'video_ref_2' }],
          previousVideo: { videoId: 'video_prev_1' },
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toEqual({
      model: 'muse-video-2.0',
      prompt,
      ratio: '9:16',
      resolution: '720p',
      safety_identifier: 'user-hash',
      reference_images: [{ file_id: 'file-img-1' }],
      reference_videos: [
        { video_url: 'https://example.com/clip1.mp4' },
        { video_id: 'video_ref_2' },
      ],
      reference_audios: [{ audio_url: 'https://example.com/voice.wav' }],
      previous_video: { video_id: 'video_prev_1' },
    });
    expect(
      result.warnings.map(w => (w.type === 'unsupported' ? w.feature : null)),
    ).toEqual(['n', 'fps', 'seed', 'generateAudio']);
    expect(result.providerMetadata?.meta).toMatchObject({
      referenceVideoCount: 2,
      hasPreviousVideo: true,
      usage: {
        outputVideoSeconds: 4,
        inputVideoSeconds: 12,
        inputImages: 1,
      },
    });
  });

  it('supports completed jobs without usage and omits malformed usage', async () => {
    for (const usage of [
      undefined,
      'bad',
      [],
      { output_video_seconds: '4' },
      { output_video_seconds: -1 },
    ]) {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body:
          usage === undefined
            ? completedJobWithoutUsage
            : { ...completedJobWithoutUsage, usage },
      };
      server.urls[CONTENT_URL].response = {
        type: 'binary',
        headers: { 'content-type': 'video/mp4' },
        body: Buffer.from(MP4_BYTES),
      };

      const result = await createModel().doGenerate(defaultOptions);
      expect(result.providerMetadata?.meta).not.toHaveProperty('usage');
    }
  });

  it.each(['0', '-4', '4.5', '0x10', '1e2', '04', '', 0, -4, 4.5])(
    'rejects invalid seconds (%j) with InvalidResponseDataError',
    async invalidSeconds => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: { ...completedJobWithoutUsage, seconds: invalidSeconds },
      };

      await expect(
        createModel().doGenerate(defaultOptions),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);
    },
  );

  it('follows a multi-hop cross-origin redirect chain on /content without leaking auth or custom headers', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    server.urls[STATUS_URL].response = {
      type: 'json-value',
      body: completedTextOnlyJob,
    };
    server.urls[CONTENT_URL].response = {
      type: 'error',
      status: 302,
      headers: { location: CDN_URL },
      body: '',
    };
    server.urls[CDN_URL].response = {
      type: 'error',
      status: 302,
      headers: { location: STORAGE_URL },
      body: '',
    };
    server.urls[STORAGE_URL].response = {
      type: 'binary',
      headers: { 'content-type': 'video/mp4' },
      body: Buffer.from(MP4_BYTES),
    };

    const result = await createModel().doGenerate({
      ...defaultOptions,
      headers: { 'x-custom-header': 'secret-header' },
    });
    expect(result.videos[0]).toEqual({
      type: 'binary',
      data: MP4_BYTES,
      mediaType: 'video/mp4',
    });
    expect(server.calls[2].requestUrl).toBe(CONTENT_URL);
    expect(server.calls[2].requestHeaders.authorization).toBe(
      'Bearer test-api-key',
    );
    expect(server.calls[2].requestHeaders['x-custom-header']).toBe(
      'secret-header',
    );
    expect(server.calls[3].requestUrl).toBe(CDN_URL);
    expect(server.calls[3].requestHeaders.authorization).toBeUndefined();
    expect(server.calls[3].requestHeaders['x-custom-header']).toBeUndefined();
    expect(server.calls[4].requestUrl).toBe(STORAGE_URL);
    expect(server.calls[4].requestHeaders.authorization).toBeUndefined();
    expect(server.calls[4].requestHeaders['x-custom-header']).toBeUndefined();
  });

  it('throws non-retryable MetaVideoGenerationError with videoId, code, retryable, and blockReasons on failed job', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    server.urls[STATUS_URL].response = {
      type: 'json-value',
      body: {
        ...queuedJob,
        status: 'failed',
        error: {
          code: 'content_policy_violation',
          message: 'Blocked by safety check.',
          retryable: false,
          block_reasons: [
            { rule: 'known_entity', content_type: 'known_character' },
          ],
        },
      },
    };

    const error = await createModel()
      .doGenerate(defaultOptions)
      .catch(caught => caught);

    expect(MetaVideoGenerationError.isInstance(error)).toBe(true);
    expect(AISDKError.isInstance(error)).toBe(true);
    expect(APICallError.isInstance(error)).toBe(false);
    expect(error).toMatchObject({
      videoId: 'video_abc123',
      code: 'content_policy_violation',
      retryable: false,
      blockReasons: [{ rule: 'known_entity', contentType: 'known_character' }],
    });
    expect(error.message).toContain('content_policy_violation');
    expect(error.message).toContain('retryable: false');
  });

  it('throws non-retryable MetaVideoContentDeliveryError carrying completed metadata when /content exhausts retries or returns 404', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    server.urls[STATUS_URL].response = {
      type: 'json-value',
      body: {
        ...completedJobWithoutUsage,
        usage: {
          output_video_seconds: 4,
          input_video_seconds: 4,
          input_images: 0,
        },
      },
    };
    server.urls[CONTENT_URL].response = {
      type: 'error',
      status: 429,
      headers: { 'retry-after-ms': '1' },
      body: JSON.stringify({
        error: { message: 'Still rate limited', code: 'rate_limit_exceeded' },
      }),
    };

    const error = await createModel()
      .doGenerate({
        ...defaultOptions,
        providerOptions: {
          meta: {
            pollIntervalMs: 1,
            pollTimeoutMs: 5_000,
            previousVideo: { videoId: 'video_prev_1' },
          },
        },
      })
      .catch(caught => caught);

    expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      name: 'AI_MetaVideoContentDeliveryError',
      code: 'content_unavailable',
      videoId: 'video_abc123',
      statusCode: 429,
      isRetryable: false,
      videoMetadata: {
        id: 'video_abc123',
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
      },
      providerMetadata: {
        meta: {
          id: 'video_abc123',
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
          videos: [{ id: 'video_abc123', seconds: 4 }],
        },
      },
    });
    expect(error.message).toContain('video_abc123');
    // 1 create + 1 status + 4 content attempts (initial + 3 internal retries)
    expect(server.calls.filter(c => c.requestUrl === VIDEOS_URL)).toHaveLength(
      1,
    );
    expect(server.calls.filter(c => c.requestUrl === CONTENT_URL)).toHaveLength(
      4,
    );
  });

  it('honors pollTimeoutMs shorter than pollIntervalMs without issuing a late status GET', async () => {
    server.urls[VIDEOS_URL].response = {
      type: 'json-value',
      body: queuedJob,
    };
    server.urls[STATUS_URL].response = {
      type: 'json-value',
      body: { ...queuedJob, status: 'in_progress' },
    };

    const start = Date.now();
    const error = await createModel()
      .doGenerate({
        ...defaultOptions,
        providerOptions: {
          meta: {
            pollIntervalMs: 5_000,
            pollTimeoutMs: 25,
          },
        },
      })
      .catch(caught => caught);

    expect(Date.now() - start).toBeLessThan(500);
    expect(MetaVideoGenerationError.isInstance(error)).toBe(true);
    expect(error.videoId).toBe('video_abc123');
    expect(error.message).toContain('timed out');
    expect(server.calls.filter(c => c.requestUrl === VIDEOS_URL)).toHaveLength(
      1,
    );
    expect(server.calls.filter(c => c.requestUrl === STATUS_URL)).toHaveLength(
      0,
    );
  });

  it('bounds an in-flight slow status GET by pollTimeoutMs and aborts the fetch', async () => {
    let statusSignalAborted = false;
    const slowFetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (url === VIDEOS_URL) {
        return new Response(JSON.stringify(queuedJob), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            statusSignalAborted = true;
            reject(
              new DOMException('The operation was aborted.', 'AbortError'),
            );
          },
          { once: true },
        );
      });
    });

    const slowModel = new MetaVideoModel('muse-video-2.0', {
      provider: 'meta.video',
      baseURL: 'https://api.meta.ai/v1',
      headers: { Authorization: 'Bearer test-api-key' },
      fetch: slowFetch,
      _internal: { initialRetryDelayMs: 1 },
    });

    const start = Date.now();
    const error = await slowModel
      .doGenerate({
        ...defaultOptions,
        providerOptions: {
          meta: {
            pollIntervalMs: 5,
            pollTimeoutMs: 40,
          },
        },
      })
      .catch(caught => caught);

    expect(Date.now() - start).toBeLessThan(500);
    expect(statusSignalAborted).toBe(true);
    expect(MetaVideoGenerationError.isInstance(error)).toBe(true);
    expect(error.videoId).toBe('video_abc123');
    expect(error.message).toContain('timed out');
  });

  it('bounds an in-flight slow /content GET by pollTimeoutMs and preserves completed metadata', async () => {
    let contentSignalAborted = false;
    const slowContentFetch = vi.fn<typeof globalThis.fetch>(
      async (input, init) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === VIDEOS_URL) {
          return new Response(JSON.stringify(queuedJob), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === STATUS_URL) {
          return new Response(JSON.stringify(completedTextOnlyJob), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              contentSignalAborted = true;
              reject(
                new DOMException('The operation was aborted.', 'AbortError'),
              );
            },
            { once: true },
          );
        });
      },
    );

    const slowModel = new MetaVideoModel('muse-video-2.0', {
      provider: 'meta.video',
      baseURL: 'https://api.meta.ai/v1',
      headers: { Authorization: 'Bearer test-api-key' },
      fetch: slowContentFetch,
      _internal: { initialRetryDelayMs: 1 },
    });

    const error = await slowModel
      .doGenerate({
        ...defaultOptions,
        providerOptions: {
          meta: {
            pollIntervalMs: 5,
            pollTimeoutMs: 40,
          },
        },
      })
      .catch(caught => caught);

    expect(contentSignalAborted).toBe(true);
    expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
    expect(error.isRetryable).toBe(false);
    expect(error.code).toBe('content_unavailable');
    expect(error.videoId).toBe('video_abc123');
    expect(error.providerMetadata).toMatchObject({
      meta: {
        id: 'video_abc123',
        status: 'completed',
        seconds: 4,
        size: '1280x720',
      },
    });
  });

  it('honors Retry-After header when retrying transient status 429s', async () => {
    let pollCalls = 0;
    const pollTimestamps: number[] = [];

    const retryAfterFetch = vi.fn<typeof globalThis.fetch>(async input => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (url === VIDEOS_URL) {
        return new Response(JSON.stringify(queuedJob), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === STATUS_URL) {
        pollCalls++;
        pollTimestamps.push(Date.now());
        if (pollCalls === 1) {
          return new Response(
            JSON.stringify({
              error: { message: 'Slow down', code: 'rate_limit_exceeded' },
            }),
            {
              status: 429,
              headers: {
                'content-type': 'application/json',
                'retry-after-ms': '35',
              },
            },
          );
        }
        return new Response(JSON.stringify(completedTextOnlyJob), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(MP4_BYTES, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    });

    const model = new MetaVideoModel('muse-video-2.0', {
      provider: 'meta.video',
      baseURL: 'https://api.meta.ai/v1',
      headers: { Authorization: 'Bearer test-api-key' },
      fetch: retryAfterFetch,
      _internal: { initialRetryDelayMs: 1 },
    });

    const result = await model.doGenerate({
      ...defaultOptions,
      providerOptions: {
        meta: {
          pollIntervalMs: 1,
          pollTimeoutMs: 5_000,
        },
      },
    });

    expect(pollCalls).toBe(2);
    expect(pollTimestamps[1] - pollTimestamps[0]).toBeGreaterThanOrEqual(25);
    expect(result.videos[0]).toEqual({
      type: 'binary',
      data: MP4_BYTES,
      mediaType: 'video/mp4',
    });
  });

  it('aborts an in-flight status GET immediately when caller abortSignal fires', async () => {
    const callerController = new AbortController();
    const abortableFetch = vi.fn<typeof globalThis.fetch>(
      async (input, init) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url === VIDEOS_URL) {
          return new Response(JSON.stringify(queuedJob), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        setTimeout(() => callerController.abort(), 10);
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () =>
              reject(
                new DOMException('The operation was aborted.', 'AbortError'),
              ),
            { once: true },
          );
        });
      },
    );

    const model = new MetaVideoModel('muse-video-2.0', {
      provider: 'meta.video',
      baseURL: 'https://api.meta.ai/v1',
      headers: { Authorization: 'Bearer test-api-key' },
      fetch: abortableFetch,
    });

    const error = await model
      .doGenerate({
        ...defaultOptions,
        abortSignal: callerController.signal,
        providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
      })
      .catch(caught => caught);

    expect(MetaVideoGenerationError.isInstance(error)).toBe(false);
    expect(error?.name).toBe('AbortError');
  });

  it('propagates the caller AbortError when aborted while the MP4 body is downloading', async () => {
    const callerController = new AbortController();
    const contentFetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (url === VIDEOS_URL) {
        return new Response(JSON.stringify(queuedJob), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === STATUS_URL) {
        return new Response(JSON.stringify(completedTextOnlyJob), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      // Headers arrive, then the body stalls until fetch's signal aborts it.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(MP4_BYTES);
          init?.signal?.addEventListener(
            'abort',
            () =>
              controller.error(
                new DOMException('The operation was aborted.', 'AbortError'),
              ),
            { once: true },
          );
        },
      });
      setTimeout(() => callerController.abort(), 10);
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    });

    const model = new MetaVideoModel('muse-video-2.0', {
      provider: 'meta.video',
      baseURL: 'https://api.meta.ai/v1',
      headers: { Authorization: 'Bearer test-api-key' },
      fetch: contentFetch,
      _internal: { initialRetryDelayMs: 1 },
    });

    const error = await model
      .doGenerate({
        ...defaultOptions,
        abortSignal: callerController.signal,
        providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
      })
      .catch(caught => caught);

    expect(APICallError.isInstance(error)).toBe(false);
    expect(error).toBe(callerController.signal.reason);
    expect(error?.name).toBe('AbortError');
    const fetchedUrls = contentFetch.mock.calls.map(([input]) => String(input));
    expect(fetchedUrls.filter(url => url === VIDEOS_URL)).toHaveLength(1);
    expect(fetchedUrls.filter(url => url === CONTENT_URL)).toHaveLength(1);
  });
});
