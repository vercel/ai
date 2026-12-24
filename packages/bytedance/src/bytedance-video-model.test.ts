import type { Experimental_VideoModelV4 as VideoModelV4 } from '@ai-sdk/provider';
import { DownloadError, type FetchFunction } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { ByteDanceVideoModel } from './bytedance-video-model';

const prompt = 'A futuristic city with flying cars';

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
  seed: undefined,
  generateAudio: undefined,
  providerOptions: {},
} as const;

function createBasicModel({
  baseURL = 'https://ark.ap-southeast.bytepluses.com/api/v3',
  headers,
  fetch,
  currentDate,
  modelId = 'seedance-1-0-pro-250528',
}: {
  baseURL?: string;
  headers?: Record<string, string | undefined>;
  fetch?: FetchFunction;
  currentDate?: () => Date;
  modelId?: string;
} = {}) {
  return new ByteDanceVideoModel(modelId, {
    provider: 'bytedance.video',
    baseURL,
    headers: () => headers ?? { Authorization: 'Bearer test-key' },
    fetch,
    _internal: {
      currentDate,
    },
  });
}

describe('ByteDanceVideoModel', () => {
  const server = createTestServer({
    'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks':
      {
        response: {
          type: 'json-value',
          body: {
            id: 'test-task-id-123',
          },
        },
      },
    'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123':
      {
        response: {
          type: 'json-value',
          body: {
            id: 'test-task-id-123',
            model: 'seedance-1-0-pro-250528',
            status: 'succeeded',
            content: {
              video_url: 'https://bytedance.cdn/files/video-output.mp4',
              last_frame_url:
                'https://bytedance.cdn/files/video-output-last-frame.png',
            },
            usage: {
              completion_tokens: 100,
            },
            resolution: '720p',
            ratio: '16:9',
            duration: 5,
          },
        },
      },
    'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/abc%2F..%2F..%2Finternal':
      {
        response: {
          type: 'json-value',
          body: {
            id: 'test-task-id-123',
            model: 'seedance-1-0-pro-250528',
            status: 'succeeded',
            content: {
              video_url: 'https://bytedance.cdn/files/video-output.mp4',
              last_frame_url:
                'https://bytedance.cdn/files/video-output-last-frame.png',
            },
            usage: {
              completion_tokens: 100,
            },
          },
        },
      },
    'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/%252E':
      {
        response: {
          type: 'json-value',
          body: {
            id: 'test-task-id-123',
            model: 'seedance-1-0-pro-250528',
            status: 'succeeded',
            content: {
              video_url: 'https://bytedance.cdn/files/video-output.mp4',
              last_frame_url:
                'https://bytedance.cdn/files/video-output-last-frame.png',
            },
            usage: {
              completion_tokens: 100,
            },
          },
        },
      },
    'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/%252E%252E':
      {
        response: {
          type: 'json-value',
          body: {
            id: 'test-task-id-123',
            model: 'seedance-1-0-pro-250528',
            status: 'succeeded',
            content: {
              video_url: 'https://bytedance.cdn/files/video-output.mp4',
              last_frame_url:
                'https://bytedance.cdn/files/video-output-last-frame.png',
            },
            usage: {
              completion_tokens: 100,
            },
          },
        },
      },
  });

  describe('constructor', () => {
    it('should expose correct provider and model information', () => {
      const model = createBasicModel();

      expect(model.provider).toBe('bytedance.video');
      expect(model.modelId).toBe('seedance-1-0-pro-250528');
      expect(model.specificationVersion).toBe('v4');
      expect(model.maxVideosPerCall).toBe(1);
    });

    it('should support different model IDs', () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      expect(model.modelId).toBe('seedance-1-5-pro-251215');
    });

    it('should support custom model IDs', () => {
      const model = createBasicModel({
        modelId: 'custom-model-id',
      });

      expect(model.modelId).toBe('custom-model-id');
    });
  });

  describe('webhooks', () => {
    it('should leave the generic webhook hook undefined', () => {
      const model: VideoModelV4 = createBasicModel();
      expect(model.handleWebhookOption).toBeUndefined();
    });

    it.each([
      {
        name: 'explicit URL',
        webhookUrl: 'https://example.com/webhook',
        rawUrl: undefined,
        expected: 'https://example.com/webhook',
      },
      {
        name: 'no callback',
        webhookUrl: undefined,
        rawUrl: undefined,
        expected: undefined,
      },
      {
        name: 'raw passthrough',
        webhookUrl: undefined,
        rawUrl: 'https://example.com/raw',
        expected: 'https://example.com/raw',
      },
      {
        name: 'explicit URL overrides raw',
        webhookUrl: 'https://example.com/webhook',
        rawUrl: 'https://example.com/raw',
        expected: 'https://example.com/webhook',
      },
    ])('should submit $name', async ({ webhookUrl, rawUrl, expected }) => {
      await createBasicModel().doStart({
        ...defaultOptions,
        webhookUrl,
        providerOptions: {
          bytedance: rawUrl != null ? { callback_url: rawUrl } : {},
        },
      });

      const body = await server.calls[0].requestBodyJson;
      if (expected == null) {
        expect(body).not.toHaveProperty('callback_url');
      } else {
        expect(body).toHaveProperty('callback_url', expected);
      }
    });
  });

  describe('doStart', () => {
    it('should pass the correct parameters including prompt', async () => {
      const model = createBasicModel();

      await model.doStart({ ...defaultOptions });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
      });
    });

    it('should pass seed when provided', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        seed: 42,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        seed: 42,
      });
    });

    it('should pass seed when it is 0', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        seed: 0,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        seed: 0,
      });
    });

    it('should pass aspect ratio when provided', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        aspectRatio: '16:9',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        ratio: '16:9',
      });
    });

    it('should pass an adaptive aspect ratio through unchanged', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        aspectRatio: 'adaptive',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        ratio: 'adaptive',
      });
    });

    it('should pass duration when provided', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        duration: 5,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        duration: 5,
      });
    });

    it('should map WxH resolution to API format', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        resolution: '1080p',
      });
    });

    it('should map 720p resolution correctly', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        resolution: '1280x720',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        resolution: '720p',
      });
    });

    it('should map 480p resolution correctly', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        resolution: '864x480',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        resolution: '480p',
      });
    });

    it.each([
      ['3840x2160', '4k'],
      ['2160x3840', '4k'],
      ['3326x2494', '4k'],
      ['2494x3326', '4k'],
      ['2880x2880', '4k'],
      ['4398x1886', '4k'],
      ['854x480', '480p'],
      ['480x854', '480p'],
    ] as const)('should map %s resolution to %s', async (resolution, level) => {
      const model = createBasicModel();

      await model.doStart({ ...defaultOptions, resolution });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        resolution: level,
      });
    });

    it('should pass through unmapped resolution values', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        resolution: '640x480',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        resolution: '640x480',
      });
    });

    it('should pass headers', async () => {
      const modelWithHeaders = createBasicModel({
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await modelWithHeaders.doStart({
        ...defaultOptions,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toStrictEqual({
        'content-type': 'application/json',
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
    });

    it('should return operation with taskId', async () => {
      const model = createBasicModel();

      const result = await model.doStart({ ...defaultOptions });

      expect(result.operation).toStrictEqual({
        taskId: 'test-task-id-123',
        resolvedInputs: { videoCount: 0 },
      });
    });

    it('should return warnings array', async () => {
      const model = createBasicModel();

      const result = await model.doStart({ ...defaultOptions });

      expect(result.warnings).toStrictEqual([]);
    });
  });

  describe('warnings', () => {
    it('should warn when fps is provided', async () => {
      const model = createBasicModel();

      const result = await model.doStart({
        ...defaultOptions,
        fps: 30,
      });

      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'fps',
        details:
          'ByteDance video models do not support custom FPS. Frame rate is fixed at 24 fps.',
      });
    });

    it('should warn when n > 1', async () => {
      const model = createBasicModel();

      const result = await model.doStart({
        ...defaultOptions,
        n: 3,
      });

      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'n',
        details:
          'ByteDance video models do not support generating multiple videos per call. ' +
          'Only 1 video will be generated.',
      });
    });
  });

  describe('response metadata', () => {
    it('should include timestamp, headers and modelId in response', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      const model = createBasicModel({
        currentDate: () => testDate,
      });

      const result = await model.doStart({ ...defaultOptions });

      expect(result.response).toStrictEqual({
        timestamp: testDate,
        modelId: 'seedance-1-0-pro-250528',
        headers: expect.any(Object),
      });
    });
  });

  describe('providerMetadata', () => {
    // The operation lacks `resolvedInputs`, as one started by an earlier version does.
    it('should include task ID, usage, last frame URL and rendered output in completed status', async () => {
      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('completed');
      expect(
        result.status === 'completed' ? result.providerMetadata : undefined,
      ).toStrictEqual({
        bytedance: {
          taskId: 'test-task-id-123',
          usage: {
            completion_tokens: 100,
          },
          lastFrameUrl:
            'https://bytedance.cdn/files/video-output-last-frame.png',
          resolution: '720p',
          ratio: '16:9',
          duration: 5,
        },
      });
    });

    describe('resolvedInputs', () => {
      type StartOptions = Parameters<ByteDanceVideoModel['doStart']>[0];

      async function resolvedInputs(overrides: Partial<StartOptions>) {
        const start = await createBasicModel().doStart({
          ...defaultOptions,
          ...overrides,
        });
        const result = await createBasicModel().doStatus({
          operation: JSON.parse(JSON.stringify(start.operation)),
        });
        return result.status === 'completed'
          ? result.providerMetadata?.bytedance?.resolvedInputs
          : undefined;
      }

      const referenceVideo = 'https://example.com/reference.mp4';

      it.each<{
        name: string;
        overrides: Partial<StartOptions>;
        videoCount: number;
      }>([
        { name: 'a text-only request', overrides: {}, videoCount: 0 },
        {
          name: 'a reference video',
          overrides: {
            providerOptions: {
              bytedance: { referenceVideos: [referenceVideo] },
            },
          },
          videoCount: 1,
        },
        {
          name: 'frameImages dropping the reference video',
          overrides: {
            frameImages: [
              {
                image: { type: 'url', url: 'https://example.com/first.png' },
                frameType: 'first_frame',
              },
            ],
            providerOptions: {
              bytedance: { referenceVideos: [referenceVideo] },
            },
          },
          videoCount: 0,
        },
        {
          name: 'an inputReference with a bare video media type',
          overrides: {
            inputReferences: [
              { type: 'url', url: referenceVideo, mediaType: 'video' },
            ],
          },
          videoCount: 1,
        },
        {
          name: 'a raw content override with a video_url entry',
          overrides: {
            providerOptions: {
              bytedance: {
                content: [
                  { type: 'text', text: prompt },
                  {
                    type: 'video_url',
                    video_url: { url: referenceVideo },
                    role: 'reference_video',
                  },
                ],
              },
            },
          },
          videoCount: 1,
        },
        {
          name: 'a raw content override replacing the reference video',
          overrides: {
            providerOptions: {
              bytedance: {
                referenceVideos: [referenceVideo],
                content: [{ type: 'text', text: prompt }],
              },
            },
          },
          videoCount: 0,
        },
      ])(
        'should count the videos sent for $name',
        async ({ overrides, videoCount }) => {
          expect(await resolvedInputs(overrides)).toStrictEqual({ videoCount });
        },
      );
    });
  });

  describe('Image-to-Video', () => {
    it('should send image_url with file data', async () => {
      const model = createBasicModel();
      const imageData = new Uint8Array([137, 80, 78, 71]); // PNG magic bytes

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'file',
          data: imageData,
          mediaType: 'image/png',
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody).toMatchObject({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
          {
            type: 'image_url',
            image_url: {
              url: 'data:image/png;base64,iVBORw==',
            },
          },
        ],
      });
    });

    it('should send image_url with URL-based image', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/input-image.png',
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody).toMatchObject({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
          {
            type: 'image_url',
            image_url: {
              url: 'https://example.com/input-image.png',
            },
          },
        ],
      });
    });
  });

  describe('Provider Options', () => {
    it('should pass watermark option', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            watermark: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        watermark: true,
      });
    });

    it('should pass generateAudio as generate_audio', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            generateAudio: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        generate_audio: true,
      });
    });

    it('should map the top-level generateAudio option', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        generateAudio: true,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        generate_audio: true,
      });
    });

    it('should let the top-level generateAudio override the legacy provider option', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        generateAudio: false,
        providerOptions: {
          bytedance: {
            generateAudio: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        generate_audio: false,
      });
    });

    it('should pass cameraFixed as camera_fixed', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            cameraFixed: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        camera_fixed: true,
      });
    });

    it('should pass returnLastFrame as return_last_frame', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            returnLastFrame: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        return_last_frame: true,
      });
    });

    it('should pass serviceTier as service_tier', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            serviceTier: 'flex',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        service_tier: 'flex',
      });
    });

    it('should pass omniReferenceTaskType and outputFormat in snake_case', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            omniReferenceTaskType: 'edit',
            outputFormat: 'mov',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        omni_reference_task_type: 'edit',
        output_format: 'mov',
      });
    });

    it('should pass draft option', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            draft: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-5-pro-251215',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        draft: true,
      });
    });

    it('should add last frame image with role', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/first-frame.png',
        },
        providerOptions: {
          bytedance: {
            lastFrameImage: 'https://example.com/last-frame.png',
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/first-frame.png' },
          role: 'first_frame',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/last-frame.png' },
          role: 'last_frame',
        },
      ]);
    });

    it('should add last frame image from frameImages last_frame with role', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/first-frame.png',
        },
        frameImages: [
          {
            image: { type: 'url', url: 'https://example.com/last-frame.png' },
            frameType: 'last_frame',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/first-frame.png' },
          role: 'first_frame',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/last-frame.png' },
          role: 'last_frame',
        },
      ]);
    });

    it('should prefer frameImages last_frame over providerOptions.bytedance.lastFrameImage', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/first-frame.png',
        },
        frameImages: [
          {
            image: { type: 'url', url: 'https://example.com/new-last.png' },
            frameType: 'last_frame',
          },
        ],
        providerOptions: {
          bytedance: {
            lastFrameImage: 'https://example.com/legacy-last.png',
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toContainEqual({
        type: 'image_url',
        image_url: { url: 'https://example.com/new-last.png' },
        role: 'last_frame',
      });
    });

    it('should use frameImages first_frame as the starting image', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        frameImages: [
          {
            image: { type: 'url', url: 'https://example.com/first-frame.png' },
            frameType: 'first_frame',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/first-frame.png' },
        },
      ]);
    });

    it('should prefer frameImages first_frame over the legacy image option', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/legacy-image.png',
        },
        frameImages: [
          {
            image: { type: 'url', url: 'https://example.com/first-frame.png' },
            frameType: 'first_frame',
          },
          {
            image: { type: 'url', url: 'https://example.com/last-frame.png' },
            frameType: 'last_frame',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/first-frame.png' },
          role: 'first_frame',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/last-frame.png' },
          role: 'last_frame',
        },
      ]);
    });

    it('should send only last_frame when only last_frame is provided without a legacy image', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-5-pro-251215',
      });

      await model.doStart({
        ...defaultOptions,
        image: undefined,
        frameImages: [
          {
            image: { type: 'url', url: 'https://example.com/last-frame.png' },
            frameType: 'last_frame',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/last-frame.png' },
          role: 'last_frame',
        },
      ]);
    });

    it('should add reference images from inputReferences with role', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-0-lite-i2v-250428',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref1.png',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/ref2.png',
            mediaType: 'image/png',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/ref1.png' },
          role: 'reference_image',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/ref2.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should treat a start image as a reference image when combining it with inputReferences', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/reference.png',
            mediaType: 'image/png',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/start.png' },
          role: 'reference_image',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/reference.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should add a reference video from inputReferences with video media type', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/a.mp4',
            mediaType: 'video/mp4',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'video_url',
          video_url: { url: 'https://example.com/a.mp4' },
          role: 'reference_video',
        },
      ]);
    });

    it('should add a reference audio from inputReferences with audio media type', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-6-261215',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/a.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/a.mp3' },
          role: 'reference_audio',
        },
      ]);
    });

    it('should add a reference image from inputReferences with image media type', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/a.png',
            mediaType: 'image/png',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/a.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should route a mix of video and image inputReferences by media type', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/a.mp4',
            mediaType: 'video/mp4',
          },
          {
            type: 'url',
            url: 'https://example.com/b.png',
            mediaType: 'image/png',
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'video_url',
          video_url: { url: 'https://example.com/a.mp4' },
          role: 'reference_video',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/b.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should warn when a URL inputReference has no mediaType and treat it as an image reference', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      const result = await model.doStart({
        ...defaultOptions,
        inputReferences: [{ type: 'url', url: 'https://example.com/a.mp4' }],
      });

      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'inputReferences',
        details:
          'ByteDance requires an explicit mediaType to route URL references as ' +
          'video, audio or image. Pass { data: url, mediaType: "video/mp4" } for video ' +
          'references. The reference was treated as an image.',
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/a.mp4' },
          role: 'reference_image',
        },
      ]);
    });

    it('should prefer inputReferences over providerOptions.bytedance.referenceImages', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-0-lite-i2v-250428',
      });

      await model.doStart({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/new-ref.png' },
        ],
        providerOptions: {
          bytedance: {
            referenceImages: ['https://example.com/legacy-ref.png'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toContainEqual({
        type: 'image_url',
        image_url: { url: 'https://example.com/new-ref.png' },
        role: 'reference_image',
      });
      expect(requestBody.content).not.toContainEqual({
        type: 'image_url',
        image_url: { url: 'https://example.com/legacy-ref.png' },
        role: 'reference_image',
      });
    });

    it('should add reference images with role', async () => {
      const model = createBasicModel({
        modelId: 'seedance-1-0-lite-i2v-250428',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceImages: [
              'https://example.com/ref1.png',
              'https://example.com/ref2.png',
              'https://example.com/ref3.png',
            ],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/ref1.png' },
          role: 'reference_image',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/ref2.png' },
          role: 'reference_image',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/ref3.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should treat a start image as a reference image when combining it with referenceImages', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        providerOptions: {
          bytedance: {
            referenceImages: ['https://example.com/reference.png'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/start.png' },
          role: 'reference_image',
        },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/reference.png' },
          role: 'reference_image',
        },
      ]);
    });

    it('should add reference videos with role', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceVideos: [
              'https://example.com/ref1.mp4',
              'https://example.com/ref2.mp4',
            ],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'video_url',
          video_url: { url: 'https://example.com/ref1.mp4' },
          role: 'reference_video',
        },
        {
          type: 'video_url',
          video_url: { url: 'https://example.com/ref2.mp4' },
          role: 'reference_video',
        },
      ]);
    });

    it('should add reference audio with role', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceAudio: ['https://example.com/audio.mp3'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/audio.mp3' },
          role: 'reference_audio',
        },
      ]);
    });

    it('should add multiple reference audios', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceAudio: [
              'https://example.com/audio1.mp3',
              'https://example.com/audio2.mp3',
              'https://example.com/audio3.mp3',
            ],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/audio1.mp3' },
          role: 'reference_audio',
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/audio2.mp3' },
          role: 'reference_audio',
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/audio3.mp3' },
          role: 'reference_audio',
        },
      ]);
    });

    it('should support data URI for reference audio', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceAudio: ['data:audio/mp3;base64,SGVsbG8='],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'audio_url',
          audio_url: { url: 'data:audio/mp3;base64,SGVsbG8=' },
          role: 'reference_audio',
        },
      ]);
    });

    it('should support reference videos and audio together', async () => {
      const model = createBasicModel({
        modelId: 'dreamina-seedance-2-0-260128',
      });

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            referenceVideos: ['https://example.com/ref.mp4'],
            referenceAudio: ['https://example.com/audio.mp3'],
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.content).toStrictEqual([
        {
          type: 'text',
          text: prompt,
        },
        {
          type: 'video_url',
          video_url: { url: 'https://example.com/ref.mp4' },
          role: 'reference_video',
        },
        {
          type: 'audio_url',
          audio_url: { url: 'https://example.com/audio.mp3' },
          role: 'reference_audio',
        },
      ]);
    });

    it('should pass through additional options', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            custom_param: 'custom_value',
            another_param: 123,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
        custom_param: 'custom_value',
        another_param: 123,
      });
    });

    it('should not pass legacy poll options through to the request body', async () => {
      const model = createBasicModel();

      await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            pollIntervalMs: 1000,
            pollTimeoutMs: 600000,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'seedance-1-0-pro-250528',
        content: [
          {
            type: 'text',
            text: prompt,
          },
        ],
      });
    });

    it('should warn that legacy poll options are ignored', async () => {
      const model = createBasicModel();

      const result = await model.doStart({
        ...defaultOptions,
        providerOptions: {
          bytedance: {
            pollIntervalMs: 1000,
            pollTimeoutMs: 600000,
          },
        },
      });

      expect(result.warnings).toStrictEqual([
        {
          type: 'deprecated',
          setting: 'pollIntervalMs',
          message: expect.stringContaining('poll: { intervalMs, timeoutMs }'),
        },
        {
          type: 'deprecated',
          setting: 'pollTimeoutMs',
          message: expect.stringContaining('poll: { intervalMs, timeoutMs }'),
        },
      ]);
    });

    it('should not warn when no legacy poll options are provided', async () => {
      const model = createBasicModel();

      const result = await model.doStart({ ...defaultOptions });

      expect(result.warnings).toStrictEqual([]);
    });
  });

  describe('Error Handling', () => {
    it('should throw error when no task ID is returned', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks'
      ].response = {
        type: 'json-value',
        body: {},
      };

      const model = createBasicModel();

      await expect(model.doStart({ ...defaultOptions })).rejects.toMatchObject({
        message: 'No task ID returned from API',
      });
    });

    it('should return error status when task fails', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'failed',
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('error');
      expect(result.status === 'error' ? result.error : undefined).toContain(
        'Video generation failed. Task ID: test-task-id-123.',
      );
    });

    it('should surface the failure reason reported by the task', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'failed',
          error: {
            code: 'SensitiveContentDetected',
            message: 'The prompt was rejected by the content filter.',
          },
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status === 'error' ? result.error : undefined).toBe(
        'Video generation failed. Task ID: test-task-id-123. ' +
          'The prompt was rejected by the content filter.',
      );
    });

    it('should fall back to the error code when the task reports no message', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'failed',
          error: { code: 'InternalServiceError' },
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status === 'error' ? result.error : undefined).toBe(
        'Video generation failed. Task ID: test-task-id-123. InternalServiceError',
      );
    });

    it('should return error status when task is cancelled', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'cancelled',
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('error');
      expect(result.status === 'error' ? result.error : undefined).toContain(
        'Video generation cancelled',
      );
    });

    it('should return error status when task is canceled (single-l spelling)', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'canceled',
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('error');
      expect(result.status === 'error' ? result.error : undefined).toContain(
        'Video generation canceled',
      );
    });

    it.each([
      {
        name: 'structured message',
        error: { code: 'TaskExpired', message: 'The task has expired.' },
        expected: 'The task has expired.',
      },
      {
        name: 'missing-error fallback',
        error: undefined,
        expected: '{"id":"test-task-id-123","status":"expired"}',
      },
    ])(
      'should return an expired error with $name',
      async ({ error, expected }) => {
        server.urls[
          'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
        ].response = {
          type: 'json-value',
          body: { id: 'test-task-id-123', status: 'expired', error },
        };

        const result = await createBasicModel().doStatus({
          operation: { taskId: 'test-task-id-123' },
        });

        expect(result.status).toBe('error');
        expect(result.status === 'error' ? result.error : undefined).toBe(
          `Video generation expired. Task ID: test-task-id-123. ${expected}`,
        );
      },
    );

    it('should throw error when no video URL in response', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'succeeded',
          content: {},
        },
      };

      const model = createBasicModel();

      await expect(
        model.doStatus({ operation: { taskId: 'test-task-id-123' } }),
      ).rejects.toMatchObject({
        message: 'No video URL in response. Task ID: test-task-id-123',
      });
    });

    it('should handle API errors from task creation', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks'
      ].response = {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          error: {
            message: 'Invalid prompt',
          },
        }),
      };

      const model = createBasicModel();

      await expect(model.doStart({ ...defaultOptions })).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it('should handle API errors from the status endpoint', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'error',
        status: 404,
        body: JSON.stringify({
          error: {
            message: 'Task not found',
          },
        }),
      };

      const model = createBasicModel();

      await expect(
        model.doStatus({ operation: { taskId: 'test-task-id-123' } }),
      ).rejects.toMatchObject({
        statusCode: 404,
        message: 'Task not found',
      });
    });
  });

  describe('doStatus', () => {
    it('should encode the task ID as a single URL path segment', async () => {
      const model = createBasicModel();
      const taskId = 'abc/../../internal';

      await model.doStatus({ operation: { taskId } });

      expect(server.calls[0].requestUrl).toBe(
        `https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/${encodeURIComponent(
          taskId,
        )}`,
      );
    });

    it.each([
      { taskId: '.', encodedTaskId: '%252E' },
      { taskId: '..', encodedTaskId: '%252E%252E' },
    ])(
      'should preserve the $taskId task ID as a URL path segment',
      async ({ taskId, encodedTaskId }) => {
        const model = createBasicModel();

        await model.doStatus({ operation: { taskId } });

        expect(server.calls[0].requestUrl).toBe(
          `https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/${encodedTaskId}`,
        );
      },
    );

    it('should return completed with video data when succeeded', async () => {
      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('completed');

      if (result.status === 'completed') {
        expect(result.videos).toHaveLength(1);
        expect(result.videos[0]).toStrictEqual({
          type: 'url',
          url: 'https://bytedance.cdn/files/video-output.mp4',
          mediaType: 'video/mp4',
        });
        expect(result.warnings).toStrictEqual([]);
      }
    });

    it('should report video/quicktime for mov output', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'succeeded',
          output_format: 'mov',
          content: {
            video_url: 'https://bytedance.cdn/files/video-output.mov',
          },
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status === 'completed' && result.videos).toStrictEqual([
        {
          type: 'url',
          url: 'https://bytedance.cdn/files/video-output.mov',
          mediaType: 'video/quicktime',
        },
      ]);
    });

    it('should return pending when queued', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'queued',
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('pending');
    });

    it('should return pending when running', async () => {
      server.urls[
        'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks/test-task-id-123'
      ].response = {
        type: 'json-value',
        body: {
          id: 'test-task-id-123',
          status: 'running',
        },
      };

      const model = createBasicModel();

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.status).toBe('pending');
    });

    it('should include timestamp, modelId and headers in response', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      const model = createBasicModel({
        currentDate: () => testDate,
      });

      const result = await model.doStatus({
        operation: { taskId: 'test-task-id-123' },
      });

      expect(result.response).toStrictEqual({
        timestamp: testDate,
        modelId: 'seedance-1-0-pro-250528',
        headers: expect.any(Object),
      });
    });

    it('should pass headers', async () => {
      const modelWithHeaders = createBasicModel({
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await modelWithHeaders.doStatus({
        operation: { taskId: 'test-task-id-123' },
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
    });

    it('should validate redirects after trusting the configured origin', async () => {
      const calls: Array<{ url: string; init?: RequestInit }> = [];
      const fetch: FetchFunction = async (url, init) => {
        calls.push({ url: url.toString(), init });
        return new Response(null, {
          status: 302,
          headers: {
            Location: 'http://169.254.169.254/latest/meta-data/',
          },
        });
      };
      const model = createBasicModel({
        baseURL: 'http://localhost:3000/api/v3',
        fetch,
      });

      await expect(
        model.doStatus({ operation: { taskId: 'test-task-id-123' } }),
      ).rejects.toBeInstanceOf(DownloadError);

      expect(calls).toStrictEqual([
        {
          url: 'http://localhost:3000/api/v3/contents/generations/tasks/test-task-id-123',
          init: expect.objectContaining({ redirect: 'manual' }),
        },
      ]);
    });
  });
});
