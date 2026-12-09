import { DownloadError, type FetchFunction } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { KlingAIVideoModel } from './klingai-video-model';

const TEST_BASE_URL = 'https://api-singapore.klingai.com';

const createV4TaskResponse = {
  code: 0,
  message: 'SUCCEED',
  request_id: 'req-v4-001',
  data: {
    id: 'v4-task-987',
    status: 'submitted',
    create_time: 1790000000000,
    update_time: 1790000000000,
  },
};

const succeededV4TaskResponse = {
  code: 0,
  message: 'SUCCEED',
  request_id: 'req-v4-002',
  data: [
    {
      id: 'v4-task-987',
      status: 'succeeded',
      message: '',
      create_time: 1790000000000,
      update_time: 1790000015000,
      outputs: [
        {
          type: 'video',
          id: 'vid-001',
          url: 'https://cdn.klingai.example/output/video-4.0.mp4',
          watermark_url: 'https://cdn.klingai.example/output/video-4.0-wm.mp4',
          duration: '5.04',
        },
      ],
      usage: {
        input_duration: '6.25',
        output_duration: '5',
      },
      billing: [
        {
          charge_type: 'unit',
          amount: '10.125',
          package_type: 'video',
        },
      ],
    },
  ],
};

const baseOptions = {
  prompt: 'A golden retriever running through sunlit tall grass',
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

describe('KlingAIVideoModel (Kling 4.0+)', () => {
  const server = createTestServer({
    [`${TEST_BASE_URL}/text-to-video/kling-4.0`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/image-to-video/kling-4.0`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/omni-video/kling-4.0`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/text-to-video/kling-4.0-flash`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/image-to-video/kling-4.0-flash`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/omni-video/kling-4.0-flash`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/text-to-video/kling-4.5`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/tasks`]: {
      response: { type: 'json-value', body: succeededV4TaskResponse },
    },
    [`${TEST_BASE_URL}/v1/videos/text2video`]: {
      response: {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: { task_id: 'legacy-123' },
        },
      },
    },
  });

  function createModel(
    options: {
      modelId?: string;
      baseURL?: string;
      headers?: Record<string, string>;
      fetch?: FetchFunction;
      currentDate?: () => Date;
    } = {},
  ) {
    return new KlingAIVideoModel(options.modelId ?? 'kling-4.0', {
      provider: 'klingai.video',
      baseURL: options.baseURL ?? TEST_BASE_URL,
      headers: options.headers ?? { Authorization: 'Bearer test-api-key' },
      fetch: options.fetch,
      _internal: {
        currentDate:
          options.currentDate ?? (() => new Date('2026-12-01T00:00:00Z')),
      },
    });
  }

  describe('doStart', () => {
    it('routes text-only prompts to /text-to-video/kling-4.0 with integer duration and mapped resolution', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...baseOptions,
        duration: 8,
        resolution: '3840x2160',
        aspectRatio: '16:9',
        webhookUrl: 'https://example.com/webhook',
        providerOptions: {
          klingai: {
            externalTaskId: 'ext-v4-1',
            watermarkEnabled: true,
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: {
          resolution: '4k',
          duration: 8,
          aspect_ratio: '16:9',
        },
        options: {
          callback_url: 'https://example.com/webhook',
          external_task_id: 'ext-v4-1',
          watermark_info: { enabled: true },
        },
      });
      expect(result.operation).toStrictEqual({
        taskId: 'v4-task-987',
        endpointPath: '/text-to-video/kling-4.0',
        apiVersion: 'v4',
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('routes keyframes without aspectRatio to /image-to-video/kling-4.0', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        frameImages: [
          {
            frameType: 'first_frame',
            image: { type: 'url', url: 'https://example.com/first.png' },
          },
          {
            frameType: 'last_frame',
            image: {
              type: 'file',
              data: new Uint8Array([1, 2, 3]),
              mediaType: 'image/png',
            },
          },
        ],
        duration: 5,
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          {
            type: 'first_frame',
            url: 'https://example.com/first.png',
            id: 'frame_1',
          },
          { type: 'last_frame', url: 'AQID', id: 'last_frame' },
        ],
        settings: {
          duration: 5,
        },
      });
    });

    it('routes keyframes paired with aspectRatio to /omni-video/kling-4.0', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        image: { type: 'url', url: 'https://example.com/start.png' },
        aspectRatio: '9:16',
        duration: 5,
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/omni-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          {
            type: 'first_frame',
            url: 'https://example.com/start.png',
            id: 'frame_1',
          },
        ],
        settings: {
          duration: 5,
          aspect_ratio: '9:16',
        },
      });
    });

    it('routes Omni inputs (reference images, videos, elements) to /omni-video/kling-4.0', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref.png',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/motion.mp4',
            mediaType: 'video/mp4',
          },
        ],
        providerOptions: {
          klingai: {
            resolution: '1080p',
            aspectRatio: 'adaptive',
            audio: 'original',
            referenceVideoType: 'base',
            elements: [{ elementId: 'el-1', id: 'char_1' }],
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/omni-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          {
            type: 'refer_image',
            url: 'https://example.com/ref.png',
            id: 'image_1',
          },
          {
            type: 'base_video',
            url: 'https://example.com/motion.mp4',
            id: 'video_1',
          },
          { type: 'element', element_id: 'el-1', id: 'char_1' },
        ],
        settings: {
          resolution: '1080p',
          audio: 'original',
          aspect_ratio: 'adaptive',
        },
      });
    });

    it('supports explicit contents with middle_frame and custom @ids', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            contents: [
              {
                type: 'first_frame',
                url: 'https://example.com/f1.png',
                id: 'f1',
              },
              {
                type: 'middle_frame',
                url: 'https://example.com/f2.png',
                id: 'f2',
              },
              {
                type: 'last_frame',
                url: 'https://example.com/f3.png',
                id: 'f3',
              },
            ],
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          { type: 'first_frame', url: 'https://example.com/f1.png', id: 'f1' },
          { type: 'middle_frame', url: 'https://example.com/f2.png', id: 'f2' },
          { type: 'last_frame', url: 'https://example.com/f3.png', id: 'f3' },
        ],
      });
    });

    it('routes kling-4.0-flash and warns on unsupported top-level 1080p resolution', async () => {
      const model = createModel({ modelId: 'kling-4.0-flash' });

      const result = await model.doStart({
        ...baseOptions,
        resolution: '1920x1080',
        duration: 5,
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: { duration: 5 },
      });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({ type: 'unsupported', feature: 'resolution' }),
      );
    });

    it('routes future v4+ model IDs through the v4 protocol', async () => {
      const model = createModel({ modelId: 'kling-4.5' });

      const result = await model.doStart({ ...baseOptions, duration: 5 });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5`,
      );
      expect(result.operation).toMatchObject({ apiVersion: 'v4' });
    });

    it('warns on generateAudio: false, legacy options, and does not forward unknown keys', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...baseOptions,
        generateAudio: false,
        providerOptions: {
          klingai: {
            mode: 'pro',
            dynamicRange: 'hdr',
            settings: { dynamic_range: 'hdr' },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'generateAudio',
        }),
      );
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.klingai.mode',
        }),
      );
    });
  });

  describe('doStatus', () => {
    it('queries /tasks?task_ids=... and surfaces videos, usage, and billing metadata', async () => {
      const model = createModel();

      const result = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/omni-video/kling-4.0',
          apiVersion: 'v4',
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/tasks?task_ids=v4-task-987`,
      );
      expect(result.status).toBe('completed');
      if (result.status === 'completed') {
        expect(result.videos).toStrictEqual([
          {
            type: 'url',
            url: 'https://cdn.klingai.example/output/video-4.0.mp4',
            mediaType: 'video/mp4',
          },
        ]);
        expect(result.providerMetadata).toStrictEqual({
          klingai: {
            taskId: 'v4-task-987',
            videos: [
              {
                id: 'vid-001',
                url: 'https://cdn.klingai.example/output/video-4.0.mp4',
                watermarkUrl:
                  'https://cdn.klingai.example/output/video-4.0-wm.mp4',
                duration: '5.04',
              },
            ],
            usage: {
              inputDuration: 6.25,
              outputDuration: 5,
            },
            billing: [
              {
                chargeType: 'unit',
                amount: '10.125',
                packageType: 'video',
              },
            ],
          },
        });
      }
    });

    it('returns pending for submitted and processing tasks', async () => {
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [{ id: 'v4-task-987', status: 'processing' }],
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.0',
          apiVersion: 'v4',
        },
      });

      expect(result.status).toBe('pending');
    });

    it('returns error when task status is failed', async () => {
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [
            {
              id: 'v4-task-987',
              status: 'failed',
              message: 'Content moderation failed',
            },
          ],
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.0',
          apiVersion: 'v4',
        },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toContain('Content moderation failed');
      }
    });

    it('validates redirects on v4 task status requests', async () => {
      const fetch: FetchFunction = async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: 'http://169.254.169.254/latest/meta-data/',
          },
        });

      const model = createModel({
        baseURL: 'http://localhost:3000',
        fetch,
      });

      await expect(
        model.doStatus({
          operation: {
            taskId: 'v4-task-987',
            endpointPath: '/text-to-video/kling-4.0',
            apiVersion: 'v4',
          },
        }),
      ).rejects.toBeInstanceOf(DownloadError);
    });

    it('returns error when /tasks returns empty data or a mismatched task id', async () => {
      const model = createModel();

      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [],
        },
      };

      const emptyResult = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.0',
          apiVersion: 'v4',
        },
      });
      expect(emptyResult.status).toBe('error');
      if (emptyResult.status === 'error') {
        expect(emptyResult.error).toContain('v4-task-987');
      }

      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [{ id: 'other-task-id', status: 'succeeded' }],
        },
      };

      const mismatchResult = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.0',
          apiVersion: 'v4',
        },
      });

      expect(mismatchResult.status).toBe('error');
      if (mismatchResult.status === 'error') {
        expect(mismatchResult.error).toContain('v4-task-987');
      }
    });

    it('returns error when /tasks returns an unexpected status', async () => {
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [{ id: 'v4-task-987', status: 'cancelled' }],
        },
      };

      const model = createModel();
      const result = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.0',
          apiVersion: 'v4',
        },
      });

      expect(result.status).toBe('error');
      if (result.status === 'error') {
        expect(result.error).toContain('cancelled');
        expect(result.error).toContain('v4-task-987');
      }
    });
  });

  describe('additional v4 validations and edge cases', () => {
    it('omits id from first_frame on kling-4.0-flash image-to-video', async () => {
      const model = createModel({ modelId: 'kling-4.0-flash' });

      const result = await model.doStart({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.0-flash`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          { type: 'first_frame', url: 'https://example.com/start.png' },
        ],
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('warns and omits last_frame, imageTail, and middle_frame on kling-4.0-flash', async () => {
      const model = createModel({ modelId: 'kling-4.0-flash' });

      const r1 = await model.doStart({
        ...baseOptions,
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'url',
              url: 'https://example.com/start.png',
              mediaType: 'image/png',
            },
          },
          {
            frameType: 'last_frame',
            image: {
              type: 'url',
              url: 'https://example.com/end.png',
              mediaType: 'image/png',
            },
          },
        ],
      });
      expect(r1.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'frameImages',
        }),
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          { type: 'first_frame', url: 'https://example.com/start.png' },
        ],
      });

      const r2 = await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            contents: [
              { type: 'prompt', text: 'Flash prompt' },
              { type: 'first_frame', url: 'https://example.com/start.png' },
              { type: 'middle_frame', url: 'https://example.com/mid.png' },
              { type: 'last_frame', url: 'https://example.com/end.png' },
            ],
          },
        },
      });
      expect(r2.warnings).toHaveLength(2);
      expect(await server.calls[1].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: 'Flash prompt' },
          { type: 'first_frame', url: 'https://example.com/start.png' },
        ],
      });

      const r3 = await model.doStart({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        providerOptions: {
          klingai: {
            imageTail: 'https://example.com/end.png',
          },
        },
      });
      expect(r3.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.klingai.imageTail',
        }),
      );
      expect(await server.calls[2].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          { type: 'first_frame', url: 'https://example.com/start.png' },
        ],
      });
    });

    it('preserves explicit contents prompt on text-to-video over top-level prompt', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        prompt: 'top-level prompt',
        providerOptions: {
          klingai: {
            endpoint: 'text-to-video',
            contents: [{ type: 'prompt', text: 'explicit contents prompt' }],
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: 'explicit contents prompt',
      });
    });

    it('routes top-level aspectRatio "adaptive" to /omni-video without dropping it', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...baseOptions,
        aspectRatio: 'adaptive',
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/omni-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        contents: [{ type: 'prompt', text: baseOptions.prompt }],
        settings: {
          aspect_ratio: 'adaptive',
        },
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('warns and omits unsupported top-level video aspectRatio', async () => {
      const model = createModel();

      const result = await model.doStart({
        ...baseOptions,
        aspectRatio: '3:2',
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
    });

    it('supports providerOptions.klingai.callbackUrl on v4 video', async () => {
      const model = createModel();

      await model.doStart({
        ...baseOptions,
        webhookUrl: 'https://example.com/top-level',
        providerOptions: {
          klingai: {
            callbackUrl: 'https://example.com/override',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        options: {
          callback_url: 'https://example.com/override',
        },
      });
    });

    it('rejects kling-image-4.0 passed to video()', async () => {
      const model = createModel({ modelId: 'kling-image-4.0' });

      await expect(model.doStart(baseOptions)).rejects.toThrow(
        /No such videoModel/,
      );
    });

    it('keeps legacy passthrough options untouched for legacy v1-v3 models', async () => {
      server.urls[`${TEST_BASE_URL}/v1/videos/text2video`] = {
        response: {
          type: 'json-value',
          body: {
            code: 0,
            message: 'SUCCEED',
            data: { task_id: 'legacy-123' },
          },
        },
      };

      const model = createModel({ modelId: 'kling-v3.0-t2v' });
      await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            resolution: 'custom-legacy-value',
            audio: 'custom',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model_name: 'kling-v3',
        prompt: baseOptions.prompt,
        resolution: 'custom-legacy-value',
        audio: 'custom',
      });
    });
  });
});
