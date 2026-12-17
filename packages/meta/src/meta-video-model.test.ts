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
};

const completedTextOnlyJob = {
  ...completedJobWithoutUsage,
  usage: { output_video_seconds: 4, input_video_seconds: 0, input_images: 0 },
};

const server = createTestServer({
  [VIDEOS_URL]: {},
  [STATUS_URL]: {},
  [CONTENT_URL]: {},
  [CDN_URL]: {},
  [STORAGE_URL]: {},
});

function createModel({
  testDate = new Date('2026-12-16T00:00:00Z'),
  fetch,
}: { testDate?: Date; fetch?: typeof globalThis.fetch } = {}) {
  return new MetaVideoModel('muse-video-2.0', {
    provider: 'meta.video',
    baseURL: 'https://api.meta.ai/v1',
    headers: {
      Authorization: 'Bearer test-api-key',
      'user-agent': 'ai-sdk-meta/0.0.0-test',
    },
    fetch,
    _internal: {
      currentDate: () => testDate,
      initialRetryDelayMs: 1,
    },
  });
}

function respondWithCompletedJob(job: object) {
  server.urls[VIDEOS_URL].response = { type: 'json-value', body: queuedJob };
  server.urls[STATUS_URL].response = { type: 'json-value', body: job };
  server.urls[CONTENT_URL].response = {
    type: 'binary',
    headers: { 'content-type': 'video/mp4' },
    body: Buffer.from(MP4_BYTES),
  };
}

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
}

/**
 * Fetch that creates a queued job, reports it completed, and stalls at
 * `stallUrl` until the request signal aborts. With `stallBody`, the stalled
 * request returns headers and stalls while the body downloads.
 */
function createStallingFetch({
  stallUrl,
  stallBody = false,
  onStall,
}: {
  stallUrl: string;
  stallBody?: boolean;
  onStall?: (signal: AbortSignal | null | undefined) => void;
}) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = String(input);
    const abortError = () =>
      new DOMException('The operation was aborted.', 'AbortError');

    if (url !== stallUrl) {
      return url === VIDEOS_URL
        ? jsonResponse(queuedJob)
        : jsonResponse(completedTextOnlyJob);
    }

    onStall?.(init?.signal);
    if (stallBody) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(MP4_BYTES);
          init?.signal?.addEventListener(
            'abort',
            () => controller.error(abortError()),
            { once: true },
          );
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    }
    return await new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(abortError()), {
        once: true,
      });
    });
  });
  return fetch;
}

describe('MetaVideoModel (v6)', () => {
  it('creates, polls queued/in_progress/completed, downloads MP4, and reports metadata with videos array', async () => {
    respondWithCompletedJob(completedTextOnlyJob);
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

    const testDate = new Date('2026-12-16T00:00:00Z');
    const result = await createModel({ testDate }).doGenerate({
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
      usage: { outputVideoSeconds: 4, inputVideoSeconds: 0, inputImages: 0 },
    };
    expect(result.providerMetadata).toEqual({
      meta: { ...expectedJob, videos: [expectedJob] },
    });
    expect(result.response).toMatchObject({
      timestamp: testDate,
      modelId: 'muse-video-2.0',
      headers: { 'x-request-id': 'req_status_1' },
    });
  });

  it('maps options, references, previous_video, and warnings accurately', async () => {
    respondWithCompletedJob({
      ...completedJobWithoutUsage,
      usage: {
        output_video_seconds: 4,
        input_video_seconds: 12,
        input_images: 1,
      },
    });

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
      usage: { outputVideoSeconds: 4, inputVideoSeconds: 12, inputImages: 1 },
    });
  });

  it.each([
    undefined,
    'bad',
    [],
    { output_video_seconds: '4' },
    { output_video_seconds: -1 },
  ])(
    'omits missing or malformed usage (%j) without failing a completed job',
    async usage => {
      respondWithCompletedJob({ ...completedJobWithoutUsage, usage });

      const result = await createModel().doGenerate(defaultOptions);

      expect(result.videos).toHaveLength(1);
      expect(result.providerMetadata?.meta).not.toHaveProperty('usage');
    },
  );

  it.each(['0', '-4', '4.5', '0x10', '1e2', '04', '', 0, -4, 4.5])(
    'rejects invalid seconds (%j) with InvalidResponseDataError',
    async seconds => {
      respondWithCompletedJob({ ...completedJobWithoutUsage, seconds });

      await expect(
        createModel().doGenerate(defaultOptions),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);
      expect(server.calls.map(c => c.requestUrl)).not.toContain(CONTENT_URL);
    },
  );

  it('follows a multi-hop cross-origin redirect chain on /content without leaking auth or custom headers', async () => {
    respondWithCompletedJob(completedTextOnlyJob);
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

    expect(result.videos).toEqual([
      { type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' },
    ]);
    expect(
      server.calls
        .slice(2)
        .map(call => [
          call.requestUrl,
          call.requestHeaders.authorization,
          call.requestHeaders['x-custom-header'],
        ]),
    ).toEqual([
      [CONTENT_URL, 'Bearer test-api-key', 'secret-header'],
      [CDN_URL, undefined, undefined],
      [STORAGE_URL, undefined, undefined],
    ]);
  });

  it('throws non-retryable MetaVideoGenerationError with videoId, code, retryable, and blockReasons on failed job', async () => {
    server.urls[VIDEOS_URL].response = { type: 'json-value', body: queuedJob };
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

  it('throws non-retryable MetaVideoContentDeliveryError carrying completed metadata when /content exhausts internal retries', async () => {
    respondWithCompletedJob({
      ...completedJobWithoutUsage,
      usage: {
        output_video_seconds: 4,
        input_video_seconds: 4,
        input_images: 0,
      },
    });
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

    const videoMetadata = {
      id: 'video_abc123',
      status: 'completed',
      seconds: 4,
      size: '1280x720',
      referenceVideoCount: 0,
      hasPreviousVideo: true,
      usage: { outputVideoSeconds: 4, inputVideoSeconds: 4, inputImages: 0 },
    };
    expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      name: 'AI_MetaVideoContentDeliveryError',
      code: 'content_unavailable',
      videoId: 'video_abc123',
      statusCode: 429,
      isRetryable: false,
      videoMetadata,
      providerMetadata: {
        meta: { ...videoMetadata, videos: [{ id: 'video_abc123' }] },
      },
    });
    expect(error.message).toContain('video_abc123');
    // 1 create + 1 status + 4 content attempts (initial + 3 internal retries)
    expect(server.calls.map(c => c.requestUrl)).toEqual([
      VIDEOS_URL,
      STATUS_URL,
      ...Array(4).fill(CONTENT_URL),
    ]);
  });

  it('honors pollTimeoutMs shorter than pollIntervalMs without issuing a late status GET', async () => {
    server.urls[VIDEOS_URL].response = { type: 'json-value', body: queuedJob };

    const start = Date.now();
    const error = await createModel()
      .doGenerate({
        ...defaultOptions,
        providerOptions: { meta: { pollIntervalMs: 5_000, pollTimeoutMs: 25 } },
      })
      .catch(caught => caught);

    expect(Date.now() - start).toBeLessThan(500);
    expect(MetaVideoGenerationError.isInstance(error)).toBe(true);
    expect(error.videoId).toBe('video_abc123');
    expect(error.message).toContain('timed out');
    expect(server.calls.map(c => c.requestUrl)).toEqual([VIDEOS_URL]);
  });

  it.each([
    {
      phase: 'status',
      stallUrl: STATUS_URL,
      isExpectedError: MetaVideoGenerationError.isInstance,
      expectedError: { videoId: 'video_abc123' },
    },
    {
      phase: '/content',
      stallUrl: CONTENT_URL,
      isExpectedError: MetaVideoContentDeliveryError.isInstance,
      expectedError: {
        videoId: 'video_abc123',
        isRetryable: false,
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            status: 'completed',
            seconds: 4,
            size: '1280x720',
          },
        },
      },
    },
  ])(
    'bounds an in-flight slow $phase GET by pollTimeoutMs and aborts the fetch',
    async ({ stallUrl, isExpectedError, expectedError }) => {
      let stalledFetchAborted = false;
      const fetch = createStallingFetch({
        stallUrl,
        onStall: signal =>
          signal?.addEventListener('abort', () => {
            stalledFetchAborted = true;
          }),
      });

      const start = Date.now();
      const error = await createModel({ fetch })
        .doGenerate({
          ...defaultOptions,
          providerOptions: { meta: { pollIntervalMs: 5, pollTimeoutMs: 40 } },
        })
        .catch(caught => caught);

      expect(Date.now() - start).toBeLessThan(500);
      expect(stalledFetchAborted).toBe(true);
      expect(isExpectedError(error)).toBe(true);
      expect(error).toMatchObject(expectedError);
      expect(error.message).toContain('timed out');
    },
  );

  it.each([
    { name: 'an in-flight status GET', stallUrl: STATUS_URL, stallBody: false },
    { name: 'the MP4 body download', stallUrl: CONTENT_URL, stallBody: true },
  ])(
    'propagates the caller AbortError when aborted during $name',
    async ({ stallUrl, stallBody }) => {
      const callerController = new AbortController();
      const fetch = createStallingFetch({
        stallUrl,
        stallBody,
        onStall: () => setTimeout(() => callerController.abort(), 10),
      });

      const error = await createModel({ fetch })
        .doGenerate({
          ...defaultOptions,
          abortSignal: callerController.signal,
        })
        .catch(caught => caught);

      expect(APICallError.isInstance(error)).toBe(false);
      expect(MetaVideoGenerationError.isInstance(error)).toBe(false);
      expect(error).toBe(callerController.signal.reason);
      expect(error?.name).toBe('AbortError');
      const urls = fetch.mock.calls.map(([input]) => String(input));
      expect(urls.filter(url => url === VIDEOS_URL)).toHaveLength(1);
      expect(urls.filter(url => url === stallUrl)).toHaveLength(1);
    },
  );

  it('honors Retry-After header when retrying transient status 429s', async () => {
    const pollTimestamps: number[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(async input => {
      const url = String(input);
      if (url === VIDEOS_URL) {
        return jsonResponse(queuedJob);
      }
      if (url === STATUS_URL) {
        pollTimestamps.push(Date.now());
        return pollTimestamps.length === 1
          ? jsonResponse(
              {
                error: { message: 'Slow down', code: 'rate_limit_exceeded' },
              },
              { status: 429, headers: { 'retry-after-ms': '35' } },
            )
          : jsonResponse(completedTextOnlyJob);
      }
      return new Response(MP4_BYTES, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    });

    const result = await createModel({ fetch }).doGenerate(defaultOptions);

    expect(pollTimestamps).toHaveLength(2);
    expect(pollTimestamps[1] - pollTimestamps[0]).toBeGreaterThanOrEqual(25);
    expect(result.videos).toEqual([
      { type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' },
    ]);
  });
});
