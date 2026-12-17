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
  size: '1280x720',
  seconds: '4',
};

// Text-only completed job with zero input usage.
const completedTextOnlyJob = {
  ...completedJobWithoutUsage,
  usage: {
    output_video_seconds: 4,
    input_video_seconds: 0,
    input_images: 0,
  },
};

// Completed job with both reference_videos and previous_video inputs.
const completedMultiVideoInputJob = {
  ...completedJobWithoutUsage,
  usage: {
    output_video_seconds: 4,
    input_video_seconds: 12,
    input_images: 1,
  },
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

function createTimedModel(testDate = new Date('2026-12-16T00:00:00Z')) {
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
        operation: {
          videoId: 'video_abc123',
          referenceVideoCount: 0,
          hasPreviousVideo: false,
        },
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
        server.urls[VIDEOS_URL].response = {
          type: 'json-value',
          body: queuedJob,
        };

        const result = await model.doStart({
          ...defaultOptions,
          resolution,
        });

        expect(result.warnings).toEqual([]);
        expect(await server.calls[0].requestBodyJson).toEqual({
          model: 'muse-video-2.0',
          prompt,
          resolution: '720p',
          ratio: expectedRatio,
        });
      },
    );

    it('maps camelCase Meta provider options to snake_case wire fields', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };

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
      expect(result.operation).toEqual({
        videoId: 'video_abc123',
        referenceVideoCount: 3,
        hasPreviousVideo: true,
      });
      expect(result.providerMetadata).toMatchObject({
        meta: {
          referenceVideoCount: 3,
          hasPreviousVideo: true,
        },
      });
    });

    it('maps standard image, frameImages, and inputReferences and preserves ordering before provider options', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };

      const result = await model.doStart({
        ...defaultOptions,
        image: {
          type: 'file',
          data: new Uint8Array([137, 80, 78, 71]),
          mediaType: 'image/png',
        },
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'file',
              data: new Uint8Array([137, 80, 78, 71]),
              mediaType: 'image/png',
            },
          },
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
          {
            type: 'url',
            url: 'https://example.com/untyped-ref.png',
          },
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
        videoId: 'video_abc123',
        referenceVideoCount: 2,
        hasPreviousVideo: false,
      });
      expect(result.warnings).toEqual([
        expect.objectContaining({
          type: 'unsupported',
          feature: 'frameImages',
        }),
        expect.objectContaining({
          type: 'compatibility',
          feature: 'inputReferences',
        }),
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      ]);
    });

    it('emits warnings for unsupported standard options and accepts fixed fps 24 and generateAudio true', async () => {
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };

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

      const body = await server.calls[1].requestBodyJson;
      expect(body).toEqual({
        model: 'muse-video-2.0',
        prompt,
      });
    });

    it('propagates create-time 400 content_policy_violation errors without retrying', async () => {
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
            type: 'invalid_request_error',
            param: 'reference_images',
            message: 'Reference image rejected by content policy.',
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
    const baseOperation = {
      videoId: 'video_abc123',
      referenceVideoCount: 0,
      hasPreviousVideo: false,
    };

    it.each(['queued', 'in_progress'] as const)(
      'maps %s status to pending',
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

    it('downloads MP4 bytes with auth headers and reports text-only zero-input usage and videos array', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        headers: { 'x-request-id': 'req_status_1' },
        body: completedTextOnlyJob,
      };
      server.urls[CONTENT_URL].response = {
        type: 'binary',
        headers: { 'content-type': 'video/mp4' },
        body: Buffer.from(MP4_BYTES),
      };
      const testDate = new Date('2026-12-16T00:01:00Z');

      const result = await createTimedModel(testDate).doStatus({
        operation: baseOperation,
      });

      expect(server.calls).toHaveLength(2);
      expect(server.calls[0].requestUrl).toBe(STATUS_URL);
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
        usage: {
          outputVideoSeconds: 4,
          inputVideoSeconds: 0,
          inputImages: 0,
        },
      };

      expect(result).toEqual({
        status: 'completed',
        videos: [
          {
            type: 'binary',
            data: MP4_BYTES,
            mediaType: 'video/mp4',
          },
        ],
        warnings: [],
        providerMetadata: {
          meta: {
            ...expectedJobMeta,
            videos: [expectedJobMeta],
          },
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

    it('supports completed jobs without usage (matching Meta published docs)', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: completedJobWithoutUsage,
      };
      server.urls[CONTENT_URL].response = {
        type: 'binary',
        headers: { 'content-type': 'video/mp4' },
        body: Buffer.from(MP4_BYTES),
      };

      const result = await model.doStatus({ operation: baseOperation });

      const expectedJobMeta = {
        id: 'video_abc123',
        status: 'completed',
        seconds: 4,
        size: '1280x720',
        createdAt: 1797465600,
        completedAt: 1797465655,
        referenceVideoCount: 0,
        hasPreviousVideo: false,
      };

      expect(result).toMatchObject({
        status: 'completed',
        providerMetadata: {
          meta: {
            ...expectedJobMeta,
            videos: [expectedJobMeta],
          },
        },
      });
      expect(result.providerMetadata?.meta).not.toHaveProperty('usage');
    });

    it('reports metadata for jobs with both reference_videos and previous_video', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: completedMultiVideoInputJob,
      };
      server.urls[CONTENT_URL].response = {
        type: 'binary',
        headers: { 'content-type': 'video/mp4' },
        body: Buffer.from(MP4_BYTES),
      };

      const result = await model.doStatus({
        operation: {
          videoId: 'video_abc123',
          referenceVideoCount: 2,
          hasPreviousVideo: true,
        },
      });

      const expectedJobMeta = {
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

      expect(result).toMatchObject({
        status: 'completed',
        providerMetadata: {
          meta: {
            ...expectedJobMeta,
            videos: [expectedJobMeta],
          },
        },
      });
    });

    it.each([
      'malformed-string',
      42,
      [],
      { output_video_seconds: '4', input_video_seconds: 0 },
      { output_video_seconds: -1, input_video_seconds: 0 },
      { input_images: '1' },
    ])(
      'omits malformed undocumented usage (%j) without failing a completed job',
      async malformedUsage => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: {
            ...completedJobWithoutUsage,
            usage: malformedUsage,
          },
        };
        server.urls[CONTENT_URL].response = {
          type: 'binary',
          headers: { 'content-type': 'video/mp4' },
          body: Buffer.from(MP4_BYTES),
        };

        const result = await model.doStatus({ operation: baseOperation });

        expect(result.status).toBe('completed');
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
      async invalidSeconds => {
        server.urls[STATUS_URL].response = {
          type: 'json-value',
          body: {
            ...completedJobWithoutUsage,
            seconds: invalidSeconds,
          },
        };

        await expect(
          model.doStatus({ operation: baseOperation }),
        ).rejects.toBeInstanceOf(InvalidResponseDataError);
        expect(server.calls).toHaveLength(1);
      },
    );

    it('follows a multi-hop cross-origin redirect chain on /content without leaking auth or custom headers', async () => {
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

      const result = await model.doStatus({
        operation: baseOperation,
        headers: { 'x-custom-header': 'secret-header' },
      });

      expect(result.status).toBe('completed');
      if (result.status === 'completed') {
        expect(result.videos).toEqual([
          { type: 'binary', data: MP4_BYTES, mediaType: 'video/mp4' },
        ]);
      }
      expect(server.calls[1].requestUrl).toBe(CONTENT_URL);
      expect(server.calls[1].requestHeaders.authorization).toBe(
        'Bearer test-api-key',
      );
      expect(server.calls[1].requestHeaders['x-custom-header']).toBe(
        'secret-header',
      );
      expect(server.calls[2].requestUrl).toBe(CDN_URL);
      expect(server.calls[2].requestHeaders.authorization).toBeUndefined();
      expect(server.calls[2].requestHeaders['x-custom-header']).toBeUndefined();
      expect(server.calls[3].requestUrl).toBe(STORAGE_URL);
      expect(server.calls[3].requestHeaders.authorization).toBeUndefined();
      expect(server.calls[3].requestHeaders['x-custom-header']).toBeUndefined();
    });

    it('maps failed content_policy_violation job to error with code, retryable, and blockReasons', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: {
          ...queuedJob,
          status: 'failed',
          error: {
            code: 'content_policy_violation',
            message: 'The generated video was blocked by content policy.',
            retryable: false,
            block_reasons: [
              { rule: 'known_entity', content_type: 'known_character' },
            ],
          },
        },
      };

      const result = await model.doStatus({ operation: baseOperation });

      expect(result).toMatchObject({
        status: 'error',
        error:
          'Meta video generation failed (code: content_policy_violation, retryable: false): ' +
          'The generated video was blocked by content policy. ' +
          '[block reasons: known_entity/known_character]',
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            status: 'failed',
            referenceVideoCount: 0,
            hasPreviousVideo: false,
            error: {
              code: 'content_policy_violation',
              message: 'The generated video was blocked by content policy.',
              retryable: false,
              blockReasons: [
                { rule: 'known_entity', contentType: 'known_character' },
              ],
            },
          },
        },
      });
    });

    it('maps failed service_overloaded job with retryable: true', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: {
          ...queuedJob,
          status: 'failed',
          error: {
            code: 'service_overloaded',
            message: 'The service is too busy to start the render.',
            retryable: true,
          },
        },
      };

      const result = await model.doStatus({ operation: baseOperation });

      expect(result).toMatchObject({
        status: 'error',
        error:
          'Meta video generation failed (code: service_overloaded, retryable: true): ' +
          'The service is too busy to start the render.',
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            status: 'failed',
            error: {
              code: 'service_overloaded',
              message: 'The service is too busy to start the render.',
              retryable: true,
            },
          },
        },
      });
    });

    it('throws InvalidResponseDataError on unexpected job status', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: { ...queuedJob, status: 'cancelled' },
      };

      await expect(
        model.doStatus({ operation: baseOperation }),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);
    });

    it('throws MetaVideoContentDeliveryError preserving completed job metadata when /content returns 404', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: completedMultiVideoInputJob,
      };
      server.urls[CONTENT_URL].response = {
        type: 'error',
        status: 404,
        body: JSON.stringify({
          error: {
            message: 'Video content has expired.',
            type: 'invalid_request_error',
            code: 'video_not_found',
          },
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

      expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        name: 'AI_MetaVideoContentDeliveryError',
        code: 'content_unavailable',
        videoId: 'video_abc123',
        statusCode: 404,
        isRetryable: false,
        videoMetadata: {
          id: 'video_abc123',
          status: 'completed',
          seconds: 4,
          size: '1280x720',
          referenceVideoCount: 2,
          hasPreviousVideo: true,
          usage: {
            outputVideoSeconds: 4,
            inputVideoSeconds: 12,
            inputImages: 1,
          },
        },
        providerMetadata: {
          meta: {
            id: 'video_abc123',
            status: 'completed',
            seconds: 4,
            size: '1280x720',
            referenceVideoCount: 2,
            hasPreviousVideo: true,
            usage: {
              outputVideoSeconds: 4,
              inputVideoSeconds: 12,
              inputImages: 1,
            },
            videos: [
              {
                id: 'video_abc123',
                status: 'completed',
                seconds: 4,
                size: '1280x720',
                referenceVideoCount: 2,
                hasPreviousVideo: true,
                usage: {
                  outputVideoSeconds: 4,
                  inputVideoSeconds: 12,
                  inputImages: 1,
                },
              },
            ],
          },
        },
      });
      expect(error.message).toContain('video_abc123');
      expect(error.message).toContain('Video content has expired.');
    });

    it('marks MetaVideoContentDeliveryError retryable on transient 503 from /content so status retries succeed', async () => {
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: completedTextOnlyJob,
      };
      server.urls[CONTENT_URL].response = {
        type: 'error',
        status: 503,
        body: JSON.stringify({
          error: { message: 'Temporary storage outage', type: 'server_error' },
        }),
      };

      const error = await model
        .doStatus({ operation: baseOperation })
        .catch(caught => caught);

      expect(MetaVideoContentDeliveryError.isInstance(error)).toBe(true);
      expect(APICallError.isInstance(error)).toBe(true);
      expect(error.statusCode).toBe(503);
      expect(error.isRetryable).toBe(true);
      expect(error.videoMetadata).toMatchObject({
        id: 'video_abc123',
        status: 'completed',
        seconds: 4,
      });
    });

    it('propagates the caller AbortError when aborted while the MP4 body is downloading', async () => {
      const callerController = new AbortController();
      const contentFetch = vi.fn<typeof globalThis.fetch>(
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
          // Headers arrive, then the body stalls until fetch's signal aborts it.
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(MP4_BYTES);
              init?.signal?.addEventListener(
                'abort',
                () =>
                  controller.error(
                    new DOMException(
                      'The operation was aborted.',
                      'AbortError',
                    ),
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
        },
      );
      const abortableModel = createMeta({
        apiKey: 'test-api-key',
        fetch: contentFetch,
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
      const fetchedUrls = contentFetch.mock.calls.map(([input]) =>
        String(input),
      );
      expect(fetchedUrls.filter(url => url === VIDEOS_URL)).toHaveLength(1);
      expect(fetchedUrls.filter(url => url === CONTENT_URL)).toHaveLength(1);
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
      server.urls[VIDEOS_URL].response = {
        type: 'json-value',
        body: queuedJob,
      };
      server.urls[STATUS_URL].response = {
        type: 'json-value',
        body: completedTextOnlyJob,
      };
      server.urls[CONTENT_URL].response = {
        type: 'binary',
        headers: { 'content-type': 'video/mp4' },
        body: Buffer.from(MP4_BYTES),
      };

      const started = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          meta: {
            previousVideo: { videoId: 'video_prev_1' },
          },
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
            seconds: 4,
            size: '1280x720',
            referenceVideoCount: 0,
            hasPreviousVideo: true,
            videos: [
              {
                id: 'video_abc123',
                seconds: 4,
                size: '1280x720',
                referenceVideoCount: 0,
                hasPreviousVideo: true,
              },
            ],
          },
        },
      });
    });
  });
});
