import { APICallError, InvalidArgumentError } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { XaiVideoModel } from './xai-video-model';

const prompt = 'A chicken flying into the sunset';

const TEST_BASE_URL = 'https://api.example.com';

const createVideoResponse = {
  request_id: 'req-123',
};

const doneStatusResponse = {
  status: 'done',
  video: {
    url: 'https://vidgen.x.ai/output/video-001.mp4',
    duration: 5,
    respect_moderation: true,
  },
  model: 'grok-imagine-video',
  progress: 100,
};

const defaultOptions = {
  prompt,
  n: 1,
  image: undefined,
  frameImages: undefined,
  inputReferences: undefined,
  aspectRatio: undefined,
  resolution: undefined,
  duration: undefined,
  fps: undefined,
  generateAudio: undefined,
  seed: undefined,
  providerOptions: {},
} as const;

function createModel({
  headers,
  currentDate,
  modelId = 'grok-imagine-video',
}: {
  headers?: () => Record<string, string>;
  currentDate?: () => Date;
  modelId?: string;
} = {}) {
  return new XaiVideoModel(modelId, {
    provider: 'xai.video',
    baseURL: TEST_BASE_URL,
    headers: headers ?? (() => ({ 'api-key': 'test-key' })),
    _internal: {
      currentDate,
    },
  });
}

describe('XaiVideoModel', () => {
  const server = createTestServer({
    [`${TEST_BASE_URL}/videos/generations`]: {
      response: {
        type: 'json-value',
        body: createVideoResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/edits`]: {
      response: {
        type: 'json-value',
        body: createVideoResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/extensions`]: {
      response: {
        type: 'json-value',
        body: createVideoResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/req-123`]: {
      response: {
        type: 'json-value',
        body: doneStatusResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/abc%2F..%2F..%2Finternal`]: {
      response: {
        type: 'json-value',
        body: doneStatusResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/%252E`]: {
      response: {
        type: 'json-value',
        body: doneStatusResponse,
      },
    },
    [`${TEST_BASE_URL}/videos/%252E%252E`]: {
      response: {
        type: 'json-value',
        body: doneStatusResponse,
      },
    },
  });

  describe('constructor', () => {
    it('should expose correct provider and model information', () => {
      const model = createModel();

      expect(model.provider).toBe('xai.video');
      expect(model.modelId).toBe('grok-imagine-video');
      expect(model.specificationVersion).toBe('v4');
      expect(model.maxVideosPerCall).toBe(1);
    });

    it('should send the grok-imagine-video-1.5 model id in the request body', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({ ...defaultOptions });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ model: 'grok-imagine-video-1.5' });
    });
  });

  describe('upload delivery', () => {
    it('sends output.upload_url', async () => {
      const result = await createModel().doStart({
        ...defaultOptions,
        providerOptions: {
          xai: { output: { uploadUrl: 'https://example.com/dest.mp4' } },
        },
      });
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        output: { upload_url: 'https://example.com/dest.mp4' },
      });
      expect(result.operation).toMatchObject({ hasUploadUrl: true });
    });
    it('completes without a video URL when upload was requested', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: { status: 'done', video: null },
      };
      const result = await createModel().doStatus({
        operation: { requestId: 'req-123', hasUploadUrl: true },
      });
      expect(result).toMatchObject({
        status: 'completed',
        videos: [{ type: 'uploaded', mediaType: 'video/mp4' }],
      });
    });
    it('does not expose or download a video URL returned in upload mode', async () => {
      const result = await createModel().doStatus({
        operation: { requestId: 'req-123', hasUploadUrl: true },
      });
      expect(result).toMatchObject({
        status: 'completed',
        videos: [{ type: 'uploaded', mediaType: 'video/mp4' }],
      });
      if (result.status === 'completed') {
        expect(result.providerMetadata?.xai).not.toHaveProperty('videoUrl');
      }
      expect(server.calls).toHaveLength(1);
    });

    it.each([
      ['generation', {}, 'generations'],
      [
        'editing',
        { mode: 'edit-video', videoUrl: 'https://example.com/source.mp4' },
        'edits',
      ],
      [
        'legacy editing',
        { videoUrl: 'https://example.com/source.mp4' },
        'edits',
      ],
      [
        'extension',
        { mode: 'extend-video', videoUrl: 'https://example.com/source.mp4' },
        'extensions',
      ],
    ])(
      'forwards upload delivery for %s without persisting the signed URL',
      async (_name, modeOptions, endpoint) => {
        const uploadUrl =
          'https://storage.example.com/video.mp4?signature=test-secret';
        const result = await createModel().doStart({
          ...defaultOptions,
          providerOptions: { xai: { ...modeOptions, output: { uploadUrl } } },
        });
        expect(server.calls[0].requestUrl).toBe(
          `${TEST_BASE_URL}/videos/${endpoint}`,
        );
        expect(await server.calls[0].requestBodyJson).toMatchObject({
          output: { upload_url: uploadUrl },
        });
        expect(result.operation).toStrictEqual({
          requestId: 'req-123',
          hasUploadUrl: true,
        });
        expect(JSON.stringify(result)).not.toContain('test-secret');
      },
    );

    it.each([
      [
        'moderation',
        { status: 'done', video: { respect_moderation: false } },
        'content policy violation',
      ],
      [
        'failure',
        { status: 'failed', error: { message: 'upload failed' } },
        'Video generation failed',
      ],
      ['expiry', { status: 'expired' }, 'expired'],
    ])('preserves %s failures in upload mode', async (_name, body, error) => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body,
      };
      const result = await createModel().doStatus({
        operation: { requestId: 'req-123', hasUploadUrl: true },
      });
      expect(result).toMatchObject({
        status: 'error',
        error: expect.stringContaining(error),
      });
    });

    it('keeps a pending upload pending', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: { status: 'pending' },
      };
      expect(
        await createModel().doStatus({
          operation: { requestId: 'req-123', hasUploadUrl: true },
        }),
      ).toMatchObject({ status: 'pending' });
    });

    it('keeps Files storage options independent of upload delivery', async () => {
      await createModel().doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            output: {
              uploadUrl:
                'https://storage.example.com/dest.mp4?signature=secret',
            },
            storageOptions: { filename: 'copy.mp4', publicUrl: true },
          },
        },
      });
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        output: { upload_url: expect.any(String) },
        storage_options: { filename: 'copy.mp4', public_url: true },
      });
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'done',
          video: {
            respect_moderation: true,
            storage_error: 'Files persistence failed',
            file_output: {
              file_id: 'file-1',
              filename: 'copy.mp4',
              public_url: 'https://files.x.ai/copy.mp4',
            },
          },
        },
      };
      const result = await createModel().doStatus({
        operation: { requestId: 'req-123', hasUploadUrl: true },
      });
      expect(result).toMatchObject({
        status: 'completed',
        videos: [{ type: 'uploaded', mediaType: 'video/mp4' }],
        providerMetadata: {
          xai: {
            storageError: 'Files persistence failed',
            fileOutput: {
              fileId: 'file-1',
              publicUrl: 'https://files.x.ai/copy.mp4',
            },
          },
        },
      });
    });

    it.each([
      { uploadUrl: '' },
      { uploadUrl: 'not-a-url' },
      { uploadUrl: 'http://example.com/video.mp4?signature=secret' },
      { uploadUrl: 'https://user:password@example.com/video.mp4' },
      { uploadUrl: 'https://example.com/video.mp4#fragment' },
      { upload_url: 'https://example.com/video.mp4' },
      { uploadUrl: 42 },
      {},
      null,
    ])('rejects invalid upload configuration before HTTP: %j', async output => {
      await expect(
        createModel().doStart({
          ...defaultOptions,
          providerOptions: { xai: { output } },
        }),
      ).rejects.toThrow(
        'Invalid xAI video provider options for upload delivery.',
      );
      expect(server.calls).toHaveLength(0);
    });

    it('omits signed URLs from validation error causes', async () => {
      let caught: unknown;
      try {
        await createModel().doStart({
          ...defaultOptions,
          providerOptions: {
            xai: {
              output: {
                uploadUrl:
                  'https://storage.example.com/video.mp4?signature=secret',
              },
              resolution: 'invalid',
            },
          },
        });
      } catch (error) {
        caught = error;
      }
      expect(InvalidArgumentError.isInstance(caught)).toBe(true);
      expect(caught).toMatchObject({ cause: undefined });
      expect(String(caught)).not.toContain('signature=secret');
      expect(server.calls).toHaveLength(0);
    });

    it('redacts signed URLs from start API errors while preserving retryability', async () => {
      const uploadUrl =
        'https://storage.example.com/video.mp4?signature=secret';
      server.urls[`${TEST_BASE_URL}/videos/generations`].response = {
        type: 'error',
        status: 429,
        body: JSON.stringify({
          error: { message: `Failed to upload to ${uploadUrl}` },
        }),
      };
      let caught: unknown;
      try {
        await createModel().doStart({
          ...defaultOptions,
          providerOptions: { xai: { output: { uploadUrl } } },
        });
      } catch (error) {
        caught = error;
      }
      expect(APICallError.isInstance(caught)).toBe(true);
      expect(caught).toMatchObject({
        statusCode: 429,
        isRetryable: true,
        requestBodyValues: { output: { upload_url: '[REDACTED]' } },
        responseBody: undefined,
        cause: undefined,
        data: undefined,
      });
      expect(JSON.stringify(caught)).not.toContain('signature=secret');
      expect(String(caught)).not.toContain('signature=secret');
    });

    it('omits provider error bodies from upload status request failures', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'error',
        status: 500,
        body: JSON.stringify({
          error: {
            message: 'https://storage.example.com/video.mp4?signature=secret',
          },
        }),
      };
      await expect(
        createModel().doStatus({
          operation: { requestId: 'req-123', hasUploadUrl: true },
        }),
      ).rejects.toMatchObject({
        message: 'xAI video upload status request failed.',
        statusCode: 500,
        isRetryable: true,
        requestBodyValues: undefined,
        responseBody: undefined,
        data: undefined,
        cause: undefined,
      });
    });

    it('does not echo signed destinations from terminal upload failures', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'failed',
          error: {
            message: 'https://storage.example.com/video.mp4?signature=secret',
          },
        },
      };
      expect(
        await createModel().doStatus({
          operation: { requestId: 'req-123', hasUploadUrl: true },
        }),
      ).toMatchObject({ status: 'error', error: 'Video generation failed.' });
    });

    it('preserves the missing URL error otherwise', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: { status: 'done', video: null },
      };
      const result = await createModel().doStatus({
        operation: { requestId: 'req-123' },
      });
      expect(result).toMatchObject({
        status: 'error',
        error: 'Video generation completed but no video URL was returned.',
      });
    });
  });

  describe('doStart', () => {
    it('should return operation with requestId', async () => {
      const model = createModel();

      const result = await model.doStart({ ...defaultOptions });

      expect(result.operation).toStrictEqual({ requestId: 'req-123' });
    });

    it('should pass correct request body', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/generations`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'grok-imagine-video',
        prompt,
      });
    });

    it('should map current xAI generation options', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        generateAudio: false,
        frameImages: [
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/end.png' },
          },
        ],
        providerOptions: {
          xai: {
            storageOptions: {
              filename: 'result.mp4',
              expiresAfter: 86_400,
              publicUrl: { expiresAfter: 3_600 },
            },
            keyframes: [
              {
                imageUrl: 'https://example.com/middle.png',
                timestampSeconds: 2.5,
              },
            ],
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        generate_audio: false,
        last_frame: { url: 'https://example.com/end.png' },
        storage_options: {
          filename: 'result.mp4',
          expires_after: 86_400,
          public_url: { expires_after: 3_600 },
        },
        keyframes: [
          {
            image: { url: 'https://example.com/middle.png' },
            timestamp_s: 2.5,
          },
        ],
      });
      expect(result.operation).toStrictEqual({ requestId: 'req-123' });
    });

    it('should warn and omit last_frame for grok-imagine-video', async () => {
      const model = createModel({ modelId: 'grok-imagine-video' });

      const result = await model.doStart({
        ...defaultOptions,
        frameImages: [
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/end.png' },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'last_frame',
      );
      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'frameImages',
        details:
          'xAI only supports last_frame with "grok-imagine-video-1.5". The last frame was ignored.',
      });
    });

    it('should warn and omit last_frame and keyframes for grok-imagine-video-1.5-lite', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5-lite' });

      const result = await model.doStart({
        ...defaultOptions,
        frameImages: [
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/end.png' },
          },
        ],
        providerOptions: {
          xai: {
            keyframes: [
              {
                imageUrl: 'https://example.com/middle.png',
                timestampSeconds: 2.5,
              },
            ],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ model: 'grok-imagine-video-1.5-lite' });
      expect(body).not.toHaveProperty('last_frame');
      expect(body).not.toHaveProperty('keyframes');
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "xAI only supports keyframes with "grok-imagine-video-1.5".",
            "feature": "keyframes",
            "type": "unsupported",
          },
          {
            "details": "xAI only supports last_frame with "grok-imagine-video-1.5". The last frame was ignored.",
            "feature": "frameImages",
            "type": "unsupported",
          },
        ]
      `);
    });

    it('should pass headers', async () => {
      const model = createModel({
        headers: () => ({
          Authorization: 'Bearer custom-token',
          'X-Custom': 'value',
        }),
      });

      await model.doStart({
        ...defaultOptions,
        headers: {
          'X-Request-Header': 'request-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer custom-token',
        'x-custom': 'value',
        'x-request-header': 'request-value',
      });
    });

    it('should throw when no request_id returned', async () => {
      server.urls[`${TEST_BASE_URL}/videos/generations`].response = {
        type: 'json-value',
        body: {},
      };

      const model = createModel();

      await expect(model.doStart({ ...defaultOptions })).rejects.toThrow(
        'No request_id',
      );

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/generations`].response = {
        type: 'json-value',
        body: createVideoResponse,
      };
    });

    it('should use edits endpoint for video editing (legacy videoUrl without mode)', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(`${TEST_BASE_URL}/videos/edits`);
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        video: { url: 'https://example.com/source-video.mp4' },
      });
    });

    it('should use edits endpoint for video editing with explicit mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'edit-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(`${TEST_BASE_URL}/videos/edits`);
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        video: { url: 'https://example.com/source-video.mp4' },
      });
    });

    it('should use extensions endpoint for extend-video mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/extensions`,
      );
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        video: { url: 'https://example.com/source-video.mp4' },
      });
    });

    it('should include response metadata', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      const model = createModel({
        currentDate: () => testDate,
      });

      const result = await model.doStart({ ...defaultOptions });

      expect(result.response).toStrictEqual({
        timestamp: testDate,
        modelId: 'grok-imagine-video',
        headers: expect.any(Object),
      });
    });

    it('should return warnings for unsupported features', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        fps: 30,
        seed: 42,
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'fps',
        }),
      );
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'seed',
        }),
      );
    });

    it('should send duration in request body', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions, duration: 10 });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ duration: 10 });
    });

    it('should send aspect_ratio in request body', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions, aspectRatio: '9:16' });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ aspect_ratio: '9:16' });
    });

    it('should map SDK resolution 1280x720 to 720p', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions, resolution: '1280x720' });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '720p' });
    });

    it('should map SDK resolution 854x480 to 480p', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions, resolution: '854x480' });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '480p' });
    });

    it('should map SDK resolution 640x480 to 480p', async () => {
      const model = createModel();

      await model.doStart({ ...defaultOptions, resolution: '640x480' });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '480p' });
    });

    it('should map SDK resolution 1920x1080 to 1080p', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({ ...defaultOptions, resolution: '1920x1080' });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '1080p' });
    });

    it('should pass through provider option resolution 1080p', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            resolution: '1080p',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '1080p' });
    });

    it('should warn when SDK resolution 1920x1080 is used with grok-imagine-video', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '1080p' });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
          details: expect.stringContaining('does not support 1080p'),
        }),
      );
    });

    it('should warn when provider resolution 1080p is used with grok-imagine-video', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            resolution: '1080p',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '1080p' });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
          details: expect.stringContaining('does not support 1080p'),
        }),
      );
    });

    it('should not warn about 1080p with grok-imagine-video-1.5', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      expect(result.warnings).toEqual([]);
    });

    it('should not warn about 1080p with grok-imagine-video-1.5-lite', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5-lite' });

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        resolution: '1080p',
      });
      expect(result.warnings).toEqual([]);
    });

    it('should prefer provider option resolution over SDK resolution', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        resolution: '1280x720',
        providerOptions: {
          xai: {
            resolution: '480p',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '480p' });
    });

    it('should warn for unrecognized resolution format', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '2560x1440',
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should warn and omit body resolution for completely unknown format', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '3840x2160',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('resolution');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({ type: 'unsupported', feature: 'resolution' }),
      );
    });

    it('should send image object from URL-based image input', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/image.png',
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        image: { url: 'https://example.com/image.png' },
      });
    });

    it('should send image object with data URI from file data', async () => {
      const model = createModel();
      const imageData = new Uint8Array([137, 80, 78, 71]); // PNG magic bytes

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'file',
          data: imageData,
          mediaType: 'image/png',
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        image: { url: 'data:image/png;base64,iVBORw==' },
      });
    });

    it('should send image object with data URI from base64 string', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'file',
          data: 'aGVsbG8=',
          mediaType: 'image/jpeg',
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        image: { url: 'data:image/jpeg;base64,aGVsbG8=' },
      });
    });

    it('should warn about duration in edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        duration: 10,
        providerOptions: {
          xai: {
            mode: 'edit-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'duration',
        }),
      );
    });

    it('should warn about aspectRatio in edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        aspectRatio: '16:9',
        providerOptions: {
          xai: {
            mode: 'edit-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
    });

    it('should warn about resolution in edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1280x720',
        providerOptions: {
          xai: {
            mode: 'edit-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should not warn about duration outside edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        duration: 10,
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({
          feature: 'duration',
        }),
      );
    });

    it('should not warn about aspectRatio outside edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        aspectRatio: '16:9',
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({
          feature: 'aspectRatio',
        }),
      );
    });

    it('should not warn about resolution outside edit mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1280x720',
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({
          feature: 'resolution',
        }),
      );
    });

    it('should omit duration, aspect_ratio, and resolution from body in edit mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        duration: 10,
        aspectRatio: '16:9',
        resolution: '1280x720',
        providerOptions: {
          xai: {
            mode: 'edit-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('duration');
      expect(body).not.toHaveProperty('aspect_ratio');
      expect(body).not.toHaveProperty('resolution');
    });

    it('should return empty warnings for supported features', async () => {
      const model = createModel();

      const result = await model.doStart({ ...defaultOptions });

      expect(result.warnings).toStrictEqual([]);
    });

    it('should warn when n > 1', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        n: 3,
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'n',
        }),
      );
    });

    it('should not warn when n is 1', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        n: 1,
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({
          feature: 'n',
        }),
      );
    });

    it('should allow duration in extension mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        duration: 6,
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ duration: 6 });
    });

    it('should warn about aspectRatio in extension mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        aspectRatio: '16:9',
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
    });

    it('should warn about resolution in extension mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1280x720',
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should omit aspect_ratio and resolution from body in extension mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        aspectRatio: '16:9',
        resolution: '1280x720',
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('aspect_ratio');
      expect(body).not.toHaveProperty('resolution');
    });

    it('should not warn about duration in extension mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        duration: 6,
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
          },
        },
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'duration' }),
      );
    });

    it('should warn about provider-level resolution in extension mode', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'extend-video',
            videoUrl: 'https://example.com/source-video.mp4',
            resolution: '720p',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('resolution');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should send reference_images array to /videos/generations with explicit mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: [
              'https://example.com/ref1.jpg',
              'https://example.com/ref2.jpg',
            ],
          },
        },
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/generations`,
      );
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_images: [
          { url: 'https://example.com/ref1.jpg' },
          { url: 'https://example.com/ref2.jpg' },
        ],
      });
    });

    it('should downgrade R2V 1080p to 720p with a warning', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
            resolution: '1080p',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '720p' });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should downgrade R2V 1920x1080 from the SDK resolution to 720p', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        resolution: '1920x1080',
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ resolution: '720p' });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should separate image and audio inputReferences', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/ref1.jpg' },
          {
            type: 'url',
            url: 'https://example.com/voice.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_images: [{ url: 'https://example.com/ref1.jpg' }],
        reference_audios: [{ url: 'https://example.com/voice.mp3' }],
      });
      expect(body.reference_images).toHaveLength(1);
      expect(result.warnings).toStrictEqual([]);
    });

    it('should support audio-only reference-to-video', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/voice.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_audios: [{ url: 'https://example.com/voice.mp3' }],
      });
      expect(body).not.toHaveProperty('reference_images');
      expect(result.warnings).toStrictEqual([]);
    });

    it('should not send an empty reference_images array for video-only inputReferences', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/clip.mp4',
            mediaType: 'video/mp4',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('reference_images');
    });

    it('should combine a pinned first frame with an audio reference', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.jpg',
          mediaType: 'image/jpeg',
        },
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/voice.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        image: { url: 'https://example.com/start.jpg' },
        reference_audios: [{ url: 'https://example.com/voice.mp3' }],
      });
      expect(body).not.toHaveProperty('reference_images');
      expect(result.warnings).toStrictEqual([]);
    });

    it('should support explicit audio-only R2V without reference_images', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/voice.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('reference_images');
      expect(body).toMatchObject({
        reference_audios: [{ url: 'https://example.com/voice.mp3' }],
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('should warn when explicit R2V has no references at all', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('reference_images');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'referenceImages',
          details: expect.stringContaining('without reference images'),
        }),
      );
    });

    it('should fallback to reference-to-video mode when referenceImageUrls is set without mode', async () => {
      const model = createModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            referenceImageUrls: ['https://example.com/ref1.jpg'],
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/generations`,
      );
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_images: [{ url: 'https://example.com/ref1.jpg' }],
      });
    });

    it('should allow duration and aspectRatio with reference images', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...defaultOptions,
        duration: 8,
        aspectRatio: '16:9',
        providerOptions: {
          xai: {
            referenceImageUrls: ['https://example.com/ref.jpg'],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ duration: 8, aspect_ratio: '16:9' });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'duration' }),
      );
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'aspectRatio' }),
      );
    });

    it('should send reference_audios for preset reference voices', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
            referenceVoiceIds: ['eve'],
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/generations`,
      );
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_images: [{ url: 'https://example.com/ref1.jpg' }],
        reference_audios: [{ voice_id: 'eve' }],
      });
    });

    it('should send up to 3 preset reference voices in order', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
            referenceVoiceIds: ['eve', 'leo', 'rex'],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        reference_audios: [
          { voice_id: 'eve' },
          { voice_id: 'leo' },
          { voice_id: 'rex' },
        ],
      });
    });

    it('should reject more than 3 preset reference voices', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await expect(
        model.doStart({
          ...defaultOptions,
          providerOptions: {
            xai: {
              mode: 'reference-to-video',
              referenceImageUrls: ['https://example.com/ref1.jpg'],
              referenceVoiceIds: ['ara', 'eve', 'leo', 'rex'],
            },
          },
        }),
      ).rejects.toThrow(InvalidArgumentError);
    });

    it('should reject empty-string preset reference voice ids', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await expect(
        model.doStart({
          ...defaultOptions,
          providerOptions: {
            xai: {
              mode: 'reference-to-video',
              referenceImageUrls: ['https://example.com/ref1.jpg'],
              referenceVoiceIds: [''],
            },
          },
        }),
      ).rejects.toThrow(InvalidArgumentError);
    });

    it('should omit reference_audios for an empty referenceVoiceIds array', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
            referenceVoiceIds: [],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('reference_audios');
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'referenceVoiceIds' }),
      );
    });

    it('should warn and omit referenceVoiceIds outside reference-to-video', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            referenceVoiceIds: ['eve'],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('reference_audios');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'referenceVoiceIds',
        }),
      );
    });

    it('should never forward referenceVoiceIds as a raw body key', async () => {
      const model = createModel({ modelId: 'grok-imagine-video-1.5' });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          xai: {
            mode: 'reference-to-video',
            referenceImageUrls: ['https://example.com/ref1.jpg'],
            referenceVoiceIds: ['eve'],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).not.toHaveProperty('referenceVoiceIds');
    });
  });

  describe('doStatus', () => {
    it('should encode the request ID as a single URL path segment', async () => {
      const model = createModel();
      const requestId = 'abc/../../internal';

      await model.doStatus({
        operation: { requestId },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/videos/${encodeURIComponent(requestId)}`,
      );
    });

    it.each([
      { requestId: '.', encodedRequestId: '%252E' },
      { requestId: '..', encodedRequestId: '%252E%252E' },
    ])(
      'should preserve the $requestId request ID as a URL path segment',
      async ({ requestId, encodedRequestId }) => {
        const model = createModel();

        await model.doStatus({
          operation: { requestId },
        });

        expect(server.calls[0].requestUrl).toBe(
          `${TEST_BASE_URL}/videos/${encodedRequestId}`,
        );
      },
    );

    it('should return completed with video data when done', async () => {
      const model = createModel();

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('completed');
      if (result.status === 'completed') {
        expect(result.videos).toHaveLength(1);
        expect(result.videos[0]).toStrictEqual({
          type: 'url',
          url: 'https://vidgen.x.ai/output/video-001.mp4',
          mediaType: 'video/mp4',
        });
        expect(result.providerMetadata).toStrictEqual({
          xai: {
            requestId: 'req-123',
            videoUrl: 'https://vidgen.x.ai/output/video-001.mp4',
            duration: 5,
            progress: 100,
          },
        });
      }
    });

    it('should return pending when status is pending', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: { status: 'pending' },
      };

      const model = createModel();

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('pending');

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should return error status on expired', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'expired',
          model: 'grok-imagine-video',
        },
      };

      const model = createModel({
        currentDate: () => testDate,
      });

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toBe('Video generation request expired.');
        expect(result.response).toStrictEqual({
          timestamp: testDate,
          modelId: 'grok-imagine-video',
          headers: expect.any(Object),
        });
      }

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should return error status on failed', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'failed',
          model: 'grok-imagine-video',
          progress: 0,
          error: {
            message: 'Content policy violation',
          },
        },
      };

      const model = createModel({
        currentDate: () => testDate,
      });

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toBe(
          'Video generation failed: Content policy violation',
        );
      }

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should report an error status when video URL missing on done', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'done',
          video: null,
          model: 'grok-imagine-video',
        },
      };

      const model = createModel();

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toBe(
          'Video generation completed but no video URL was returned.',
        );
      }

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should report an error status when respect_moderation is false', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'done',
          video: {
            url: '',
            respect_moderation: false,
          },
          model: 'grok-imagine-video',
        },
      };

      const model = createModel();

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toBe(
          'Video generation was blocked due to a content policy violation.',
        );
      }

      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should include response metadata', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      const model = createModel({
        currentDate: () => testDate,
      });

      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.response).toStrictEqual({
        timestamp: testDate,
        modelId: 'grok-imagine-video',
        headers: expect.any(Object),
      });
    });

    it('should pass headers to request', async () => {
      const model = createModel({
        headers: () => ({
          Authorization: 'Bearer custom-token',
        }),
      });

      await model.doStatus({
        operation: { requestId: 'req-123' },
        headers: {
          'X-Request-Header': 'request-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer custom-token',
        'x-request-header': 'request-value',
      });
    });

    it('should include costInUsdTicks when returned in usage', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          ...doneStatusResponse,
          usage: { cost_in_usd_ticks: 4000000000 },
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      expect(result.status).toBe('completed');
      if (result.status === 'completed') {
        expect(result.providerMetadata).toStrictEqual({
          xai: {
            requestId: 'req-123',
            videoUrl: 'https://vidgen.x.ai/output/video-001.mp4',
            duration: 5,
            progress: 100,
            costInUsdTicks: 4000000000,
          },
        });
      }

      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should omit duration from metadata when absent in response', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'done',
          video: {
            url: 'https://vidgen.x.ai/output/video-001.mp4',
            respect_moderation: true,
            // duration intentionally absent
          },
          model: 'grok-imagine-video',
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      if (result.status === 'completed') {
        expect(result.providerMetadata?.xai).not.toHaveProperty('duration');
      }

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });

    it('should omit progress from metadata when absent in response', async () => {
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: {
          status: 'done',
          video: {
            url: 'https://vidgen.x.ai/output/video-001.mp4',
            duration: 5,
            respect_moderation: true,
          },
          model: 'grok-imagine-video',
          // progress intentionally absent
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: { requestId: 'req-123' },
      });

      if (result.status === 'completed') {
        expect(result.providerMetadata?.xai).not.toHaveProperty('progress');
      }

      // Reset
      server.urls[`${TEST_BASE_URL}/videos/req-123`].response = {
        type: 'json-value',
        body: doneStatusResponse,
      };
    });
  });
});
