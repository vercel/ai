import { APICallError, InvalidResponseDataError } from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { createMeta } from './meta-provider';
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

const defaultOptions: Parameters<MetaVideoModel['doStart']>[0] = {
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
  providerOptions: {},
};

const baseOperation = {
  videoId: 'video_abc123',
  referenceVideoCount: 0,
  hasPreviousVideo: false,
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
  seconds: '10',
};

// Matches Meta's published docs example (no `usage` field).
const completedJobWithoutUsage = {
  ...queuedJob,
  status: 'completed',
  progress: 100,
  completed_at: 1797465655,
  prompt,
  seconds: '4',
};

const completedTextOnlyJob = {
  ...completedJobWithoutUsage,
  usage: { output_video_seconds: 4, input_video_seconds: 0, input_images: 0 },
};

const completedMultiVideoInputJob = {
  ...completedJobWithoutUsage,
  usage: { output_video_seconds: 4, input_video_seconds: 12, input_images: 1 },
};

const server = createTestServer({
  [VIDEOS_URL]: {},
  [STATUS_URL]: {},
  [CONTENT_URL]: {},
  [CDN_URL]: {},
  [STORAGE_URL]: {},
});

const provider = createMeta({ apiKey: 'test-api-key' });
const model = provider.video('muse-video-2.0') as MetaVideoModel;

function createTimedModel(testDate: Date) {
  return new MetaVideoModel('muse-video-2.0', {
    provider: 'meta.video',
    baseURL: 'https://api.meta.ai/v1',
    headers: {
      Authorization: 'Bearer test-api-key',
      'user-agent': 'ai-sdk-meta/0.0.0-test',
    },
    _internal: { currentDate: () => testDate },
  });
}

function respondWithQueuedJob() {
  server.urls[VIDEOS_URL].response = { type: 'json-value', body: queuedJob };
}

function respondWithCompletedJob(job: object) {
  server.urls[STATUS_URL].response = { type: 'json-value', body: job };
  server.urls[CONTENT_URL].response = {
    type: 'binary',
    headers: { 'content-type': 'video/mp4' },
    body: Buffer.from(MP4_BYTES),
  };
}

describe('MetaVideoModel', () => {
  it('exposes the model information and implements start/status only', () => {
    expect(model.provider).toBe('meta.video');
    expect(model.modelId).toBe('muse-video-2.0');
    expect(model.specificationVersion).toBe('v4');
    expect(model.maxVideosPerCall).toBe(1);
    expect('doGenerate' in model).toBe(false);
  });

  describe('doStart', () => {
    it('creates a video job and returns operation and initial metadata', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        headers: { 'x-request-id': 'req_create_1' },
        body: queuedJob,
      };
      const testDate = new Date('2026-12-16T00:00:00Z');

      const result = await createTimedModel(testDate).doStart({
        ...defaultOptions,
        duration: 4,
        aspectRatio: '16:9',
        headers: { 'x-custom-header': 'custom' },
      });

      expect(server.calls[0].requestUrl).toBe(VIDEOS_URL);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
        'content-type': 'application/json',
        'x-custom-header': 'custom',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        'ai-sdk-meta/0.0.0-test',
      );
      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-video-2.0',
        prompt,
        duration: 4,
        ratio: '16:9',
      });
      expect(result).toEqual({
        operation: baseOperation,
        warnings: [],
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            status: 'queued',
            seconds: 10,
            size: '1280x720',
            createdAt: 1797465600,
            referenceVideoCount: 0,
            hasPreviousVideo: false,
          },
        },
        response: {
          timestamp: testDate,
          modelId: 'muse-video-2.0',
          headers: {
            'content-length': expect.any(String),
            'content-type': 'application/json',
            'x-request-id': 'req_create_1',
          },
        },
      });
    });

    it.each([
      ['1280x720', '16:9'],
      ['720x1280', '9:16'],
      ['960x720', '4:3'],
      ['720x960', '3:4'],
      ['720x720', '1:1'],
      ['1680x720', '21:9'],
    ] as const)(
      'maps documented 720p resolution %s to resolution 720p and ratio %s',
      async (resolution, expectedRatio) => {
        respondWithQueuedJob();

        const result = await model.doStart({ ...defaultOptions, resolution });

        expect(result.warnings).toEqual([]);
        expect(await server.calls[0].requestBodyJson).toEqual({
          model: 'muse-video-2.0',
          prompt,
          resolution: '720p',
          ratio: expectedRatio,
        });
      },
    );

    it('maps camelCase Meta provider options to snake_case wire fields, overriding standard options', async () => {
      respondWithQueuedJob();

      const result = await model.doStart({
        ...defaultOptions,
        duration: 6,
        aspectRatio: '16:9',
        resolution: '1280x720',
        providerOptions: {
          meta: {
            ratio: '9:16',
            resolution: '720p',
            safetyIdentifier: 'user-hash-123',
            referenceImages: [
              { fileId: 'file-img-1' },
              { imageUrl: 'https://example.com/cat.png' },
            ],
            referenceVideos: [
              { videoId: 'video_prev_1' },
              { fileId: 'file-vid-2' },
              { videoUrl: 'https://example.com/clip.mp4' },
            ],
            referenceAudios: [
              { fileId: 'file-aud-1' },
              { audioUrl: 'https://example.com/voice.wav' },
            ],
            previousVideo: { videoId: 'video_shot_1' },
          },
        },
      });

      expect(result.warnings).toEqual([]);
      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-video-2.0',
        prompt,
        duration: 6,
        ratio: '9:16',
        resolution: '720p',
        safety_identifier: 'user-hash-123',
        reference_images: [
          { file_id: 'file-img-1' },
          { image_url: 'https://example.com/cat.png' },
        ],
        reference_videos: [
          { video_id: 'video_prev_1' },
          { file_id: 'file-vid-2' },
          { video_url: 'https://example.com/clip.mp4' },
        ],
        reference_audios: [
          { file_id: 'file-aud-1' },
          { audio_url: 'https://example.com/voice.wav' },
        ],
        previous_video: { video_id: 'video_shot_1' },
      });
      const counts = { referenceVideoCount: 3, hasPreviousVideo: true };
      expect(result.operation).toEqual({ videoId: 'video_abc123', ...counts });
      expect(result.providerMetadata).toMatchObject({ meta: counts });
    });

    it('maps standard image, frameImages, and inputReferences before provider options and warns on unusable inputs', async () => {
      respondWithQueuedJob();
      const png = {
        type: 'file' as const,
        data: new Uint8Array([137, 80, 78, 71]),
        mediaType: 'image/png',
      };

      const result = await model.doStart({
        ...defaultOptions,
        image: png,
        frameImages: [
          { frameType: 'first_frame', image: png },
          {
            frameType: 'last_frame',
            image: {
              type: 'url',
              url: 'https://example.com/last.png',
              mediaType: 'image/png',
            },
          },
        ],
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref-img.png',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/ref-vid.mp4',
            mediaType: 'video/mp4',
          },
          {
            type: 'url',
            url: 'https://example.com/ref-aud.wav',
            mediaType: 'audio/wav',
          },
          { type: 'url', url: 'https://example.com/untyped-ref.png' },
          {
            type: 'url',
            url: 'https://example.com/doc.pdf',
            mediaType: 'application/pdf',
          },
        ],
        providerOptions: {
          meta: {
            referenceImages: [{ fileId: 'file-img-extra' }],
            referenceVideos: [{ videoId: 'video_extra' }],
            referenceAudios: [{ fileId: 'file-aud-extra' }],
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toEqual({
        model: 'muse-video-2.0',
        prompt,
        reference_images: [
          { image_url: 'data:image/png;base64,iVBORw==' },
          { image_url: 'https://example.com/ref-img.png' },
          { image_url: 'https://example.com/untyped-ref.png' },
          { file_id: 'file-img-extra' },
        ],
        reference_videos: [
          { video_url: 'https://example.com/ref-vid.mp4' },
          { video_id: 'video_extra' },
        ],
        reference_audios: [
          { audio_url: 'https://example.com/ref-aud.wav' },
          { file_id: 'file-aud-extra' },
        ],
      });
      expect(result.operation).toEqual({
        ...baseOperation,
        referenceVideoCount: 2,
      });
      expect(
        result.warnings.map(warning => [
          warning.type,
          'feature' in warning ? warning.feature : undefined,
        ]),
      ).toEqual([
        ['unsupported', 'frameImages'],
        ['compatibility', 'inputReferences'],
        ['unsupported', 'inputReferences'],
      ]);
    });

    it('warns on unsupported standard options and accepts fixed fps 24 and generateAudio true', async () => {
      respondWithQueuedJob();

      const fixedResult = await model.doStart({
        ...defaultOptions,
        fps: 24,
        generateAudio: true,
      });
      expect(fixedResult.warnings).toEqual([]);

      const unsupportedResult = await model.doStart({
        ...defaultOptions,
        n: 2,
        fps: 30,
        seed: 42,
        generateAudio: false,
        aspectRatio: 'adaptive',
        resolution: '1920x1080',
      });

      expect(
        unsupportedResult.warnings.map(warning =>
          warning.type === 'unsupported' ? warning.feature : undefined,
        ),
      ).toEqual([
        'n',
        'fps',
        'seed',
        'generateAudio',
        'resolution',
        'aspectRatio',
      ]);
      expect(await server.calls[1].requestBodyJson).toEqual({
        model: 'muse-video-2.0',
        prompt,
      });
    });

    it('propagates create-time 400 content_policy_violation errors as non-retryable', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          error: {
            message: 'Reference image rejected by content policy.',
            type: 'invalid_request_error',
            param: 'reference_images',
            code: 'content_policy_violation',
          },
        }),
      };

      const error = await model.doStart(defaultOptions).catch(caught => caught);

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        statusCode: 400,
        isRetryable: false,
        message: 'Reference image rejected by content policy.',
        data: {
          error: {
            code: 'content_policy_violation',
            param: 'reference_images',
          },
        },
      });
    });

    it('rejects create responses without an id', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: { status: 'queued' },
      };

      await expect(model.doStart(defaultOptions)).rejects.toBeInstanceOf(
        InvalidResponseDataError,
      );
    });
  });

  describe('doStatus', () => {
    it.each(['queued', 'in_progress'] as const)(
      'maps %s status to pending without downloading',
      async status => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: { ...queuedJob, status },
        };

        const result = await model.doStatus({ operation: baseOperation });

        expect(result.status).toBe('pending');
        expect(result.providerMetadata).toEqual({
          meta: {
            id: 'video_abc123',
            status,
            seconds: 10,
            size: '1280x720',
            createdAt: 1797465600,
            referenceVideoCount: 0,
            hasPreviousVideo: false,
          },
        });
        expect(server.calls).toHaveLength(1);
      },
    );

    it('downloads MP4 bytes with auth headers and reports zero-input usage and videos array', async () => {
      respondWithCompletedJob(completedTextOnlyJob);
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        headers: { 'x-request-id': 'req_status_1' },
        body: completedTextOnlyJob,
      };
      const testDate = new Date('2026-12-16T00:01:00Z');

      const result = await createTimedModel(testDate).doStatus({
        operation: baseOperation,
      });

      expect(server.calls[1].requestUrl).toBe(CONTENT_URL);
      expect(server.calls[1].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
      const expectedJobMeta = {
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
      expect(result).toEqual({
        status: 'completed',
        videos: [{ type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' }],
        warnings: [],
        providerMetadata: {
          meta: { ...expectedJobMeta, videos: [expectedJobMeta] },
        },
        response: {
          timestamp: testDate,
          modelId: 'muse-video-2.0',
          headers: {
            'content-length': expect.any(String),
            'content-type': 'application/json',
            'x-request-id': 'req_status_1',
          },
        },
      });
    });

    it.each([
      undefined, // Meta's published docs example has no usage field.
      'malformed-string',
      42,
      [],
      { output_video_seconds: '4', input_video_seconds: 0 },
      { output_video_seconds: -1, input_video_seconds: 0 },
      { input_images: '1' },
    ])(
      'omits missing or malformed usage (%j) without failing a completed job',
      async usage => {
        respondWithCompletedJob({ ...completedJobWithoutUsage, usage });

        const result = await model.doStatus({ operation: baseOperation });

        expect(result.status).toBe('completed');
        expect(result.providerMetadata?.meta).toMatchObject({
          id: 'video_abc123',
          seconds: 4,
        });
        expect(result.providerMetadata?.meta).not.toHaveProperty('usage');
      },
    );

    it.each([
      '0',
      '-4',
      '4.5',
      '0x10',
      '1e2',
      '04',
      ' 4 ',
      '',
      'abc',
      0,
      -4,
      4.5,
    ])(
      'rejects invalid seconds value (%j) with InvalidResponseDataError before downloading',
      async seconds => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: { ...completedJobWithoutUsage, seconds },
        };

        await expect(
          model.doStatus({ operation: baseOperation }),
        ).rejects.toBeInstanceOf(InvalidResponseDataError);
        expect(server.calls).toHaveLength(1);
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

      const result = await model.doStatus({
        operation: baseOperation,
        headers: { 'x-custom-header': 'secret-header' },
      });

      expect(result).toMatchObject({
        status: 'completed',
        videos: [{ type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' }],
      });
      expect(
        server.calls
          .slice(1)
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

    it.each([
      {
        name: 'content policy block',
        error: {
          code: 'content_policy_violation',
          message: 'The generated video was blocked by content policy.',
          retryable: false,
          block_reasons: [
            { rule: 'known_entity', content_type: 'known_character' },
          ],
        },
        expectedMessage:
          'Meta video generation failed (code: content_policy_violation, retryable: false): ' +
          'The generated video was blocked by content policy. ' +
          '[block reasons: known_entity/known_character]',
        expectedError: {
          code: 'content_policy_violation',
          message: 'The generated video was blocked by content policy.',
          retryable: false,
          blockReasons: [
            { rule: 'known_entity', contentType: 'known_character' },
          ],
        },
      },
      {
        name: 'retryable service overload',
        error: {
          code: 'service_overloaded',
          message: 'The service is too busy to start the render.',
          retryable: true,
        },
        expectedMessage:
          'Meta video generation failed (code: service_overloaded, retryable: true): ' +
          'The service is too busy to start the render.',
        expectedError: {
          code: 'service_overloaded',
          message: 'The service is too busy to start the render.',
          retryable: true,
        },
      },
    ])(
      'maps a failed job ($name) to an error result with job error metadata',
      async ({ error, expectedMessage, expectedError }) => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: { ...queuedJob, status: 'failed', error },
        };

        const result = await model.doStatus({ operation: baseOperation });

        expect(result).toMatchObject({
          status: 'error',
          error: expectedMessage,
          providerMetadata: {
            meta: {
              id: 'video_abc123',
              status: 'failed',
              referenceVideoCount: 0,
              hasPreviousVideo: false,
              error: expectedError,
            },
          },
        });
      },
    );

    it('throws InvalidResponseDataError on unexpected job status', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: { ...queuedJob, status: 'cancelled' },
      };

      await expect(
        model.doStatus({ operation: baseOperation }),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);
    });

    it.each([
      {
        statusCode: 404,
        isRetryable: false,
        message: 'Video content expired.',
      },
      { statusCode: 503, isRetryable: true, message: 'Storage outage.' },
    ])(
      'throws MetaVideoContentDeliveryError with completed job metadata when /content returns $statusCode',
      async ({ statusCode, isRetryable, message }) => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: completedMultiVideoInputJob,
        };
        server.urls[CONTENT_URL].response = {
          type: 'error',
          status: statusCode,
          body: JSON.stringify({
            error: { message, type: 'invalid_request_error' },
          }),
        };

        const error = await model
          .doStatus({
            operation: {
              videoId: 'video_abc123',
              referenceVideoCount: 2,
              hasPreviousVideo: true,
            },
          })
          .catch(caught => caught);

        const videoMetadata = {
          id: 'video_abc123',
          status: 'completed',
          seconds: 4,
          size: '1280x720',
          createdAt: 1797465600,
          completedAt: 1797465655,
          referenceVideoCount: 2,
          hasPreviousVideo: true,
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 12,
            inputImages: 1,
          },
        };
        expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
        expect(APICallError.isInstance(error)).toBe(true);
        expect(error).toMatchObject({
          name: 'AI_MetaVideoContentDeliveryError',
          code: 'content_unavailable',
          videoId: 'video_abc123',
          statusCode,
          isRetryable,
          videoMetadata,
          providerMetadata: {
            meta: { ...videoMetadata, videos: [videoMetadata] },
          },
        });
        expect(error.message).toContain('video_abc123');
        expect(error.message).toContain(message);
      },
    );

    it('propagates the caller AbortError when aborted while the MP4 body is downloading', async () => {
      const callerController = new AbortController();
      const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
        const url = String(input);
        if (url === VIDEOS_URL || url === STATUS_URL) {
          return new Response(
            JSON.stringify(
              url === VIDEOS_URL ? queuedJob : completedTextOnlyJob,
            ),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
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
      const abortableModel = createMeta({
        apiKey: 'test-api-key',
        fetch,
      }).video('muse-video-2.0') as MetaVideoModel;

      const started = await abortableModel.doStart(defaultOptions);
      const error = await abortableModel
        .doStatus({
          operation: started.operation,
          abortSignal: callerController.signal,
        })
        .catch(caught => caught);

      expect(APICallError.isInstance(error)).toBe(false);
      expect(error).toBe(callerController.signal.reason);
      expect(error?.name).toBe('AbortError');
      expect(fetch.mock.calls.map(([input]) => String(input))).toEqual([
        VIDEOS_URL,
        STATUS_URL,
        CONTENT_URL,
      ]);
    });

    it.each([null, {}, { videoId: '' }])(
      'rejects invalid operation %j before making requests',
      async invalidOperation => {
        await expect(
          model.doStatus({ operation: invalidOperation }),
        ).rejects.toThrow();
        expect(server.calls).toHaveLength(0);
      },
    );
  });

  describe('workflow serialization', () => {
    it('restores a model that preserves the operation across doStart and doStatus', async () => {
      respondWithQueuedJob();
      respondWithCompletedJob(completedTextOnlyJob);

      const started = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          meta: { previousVideo: { videoId: 'video_prev_1' } },
        },
      });

      const serialized = MetaVideoModel[WORKFLOW_SERIALIZE](model);
      expect(serialized).toEqual({
        modelId: 'muse-video-2.0',
        config: {
          provider: 'meta.video',
          baseURL: 'https://api.meta.ai/v1',
          headers: {
            authorization: 'Bearer test-api-key',
            'user-agent': 'ai-sdk-meta/0.0.0-test',
          },
        },
      });

      const restored = MetaVideoModel[WORKFLOW_DESERIALIZE](
        JSON.parse(JSON.stringify(serialized)),
      );
      const status = await restored.doStatus({
        operation: JSON.parse(JSON.stringify(started.operation)),
      });

      expect(status).toMatchObject({
        status: 'completed',
        videos: [{ type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' }],
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            referenceVideoCount: 0,
            hasPreviousVideo: true,
            videos: [{ id: 'video_abc123', hasPreviousVideo: true }],
          },
        },
      });
    });
  });
});
