import { AISDKError } from '@ai-sdk/provider';
import { DownloadError, type FetchFunction } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { klingaiModelCapabilities } from './klingai-model-capabilities';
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
    [`${TEST_BASE_URL}/text-to-video/kling-4.5-preview`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/image-to-video/kling-4.5-preview`]: {
      response: { type: 'json-value', body: createV4TaskResponse },
    },
    [`${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`]: {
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
    [`${TEST_BASE_URL}/v1/videos/image2video`]: {
      response: {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: { task_id: 'legacy-i2v-123' },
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

    it.each([
      {
        label: 'legacy T2V + draftId',
        modelId: 'kling-v3.0-t2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        image: undefined,
        klingai: { draftId: 'draft-123' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          draftId: 'draft-123',
        },
      },
      {
        label: 'legacy T2V + promptMode',
        modelId: 'kling-v3.0-t2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        image: undefined,
        klingai: { promptMode: 'precision' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          promptMode: 'precision',
        },
      },
      {
        label: 'legacy T2V + resolution 480p',
        modelId: 'kling-v3.0-t2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        image: undefined,
        klingai: { resolution: '480p' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          resolution: '480p',
        },
      },
      {
        label: 'legacy T2V + endpoint draft-to-video',
        modelId: 'kling-v3.0-t2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        image: undefined,
        klingai: { endpoint: 'draft-to-video' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          endpoint: 'draft-to-video',
        },
      },
      {
        label: 'legacy I2V + draftId',
        modelId: 'kling-v3.0-i2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        image: {
          type: 'url' as const,
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        klingai: { draftId: 'draft-123' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          draftId: 'draft-123',
        },
      },
      {
        label: 'legacy I2V + promptMode',
        modelId: 'kling-v3.0-i2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        image: {
          type: 'url' as const,
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        klingai: { promptMode: 'precision' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          promptMode: 'precision',
        },
      },
      {
        label: 'legacy I2V + resolution 480p',
        modelId: 'kling-v3.0-i2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        image: {
          type: 'url' as const,
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        klingai: { resolution: '480p' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          resolution: '480p',
        },
      },
      {
        label: 'legacy I2V + endpoint draft-to-video',
        modelId: 'kling-v3.0-i2v',
        endpointUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        image: {
          type: 'url' as const,
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        klingai: { endpoint: 'draft-to-video' },
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          endpoint: 'draft-to-video',
        },
      },
    ])(
      'preserves byte-identical legacy passthrough for $label',
      async ({ modelId, endpointUrl, image, klingai, expectedBody }) => {
        const model = createModel({ modelId });

        const result = await model.doStart({
          ...baseOptions,
          image,
          providerOptions: { klingai },
        });

        expect(server.calls[0].requestUrl).toBe(endpointUrl);
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.warnings).toStrictEqual([]);
      },
    );

    it('still warns on aspectRatio "adaptive" when explicit text-to-video is used on kling-4.0', async () => {
      const model = createModel({ modelId: 'kling-4.0' });

      const result = await model.doStart({
        ...baseOptions,
        aspectRatio: 'adaptive',
        providerOptions: {
          klingai: {
            endpoint: 'text-to-video',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.0`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
    });

    it.each([
      {
        label: 'kling-4.0 T2V + draftId',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: { klingai: { draftId: 'draft-123' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.draftId',
      },
      {
        label: 'kling-4.0 T2V + empty draftId',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: { klingai: { draftId: '' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.draftId',
      },
      {
        label: 'kling-4.0-flash T2V + draftId',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: { klingai: { draftId: 'draft-123' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.draftId',
      },
      {
        label: 'kling-4.0-flash T2V + empty draftId',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: { klingai: { draftId: '' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.draftId',
      },
      {
        label: 'kling-4.0 T2V + promptMode',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: { klingai: { promptMode: 'precision' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.promptMode',
      },
      {
        label: 'kling-4.0 I2V + promptMode',
        modelId: 'kling-4.0',
        callOptions: {
          image: {
            type: 'url' as const,
            url: 'https://example.com/start.png',
            mediaType: 'image/png',
          },
          providerOptions: { klingai: { promptMode: 'precision' } },
        },
        expectedUrl: `${TEST_BASE_URL}/image-to-video/kling-4.0`,
        expectedBody: {
          contents: [
            { type: 'prompt', text: baseOptions.prompt },
            {
              type: 'first_frame',
              url: 'https://example.com/start.png',
              id: 'frame_1',
            },
          ],
        },
        expectedWarningFeature: 'providerOptions.klingai.promptMode',
      },
      {
        label: 'kling-4.0 Omni + promptMode',
        modelId: 'kling-4.0',
        callOptions: {
          inputReferences: [
            {
              type: 'url' as const,
              url: 'https://example.com/ref.png',
              mediaType: 'image/png',
            },
          ],
          providerOptions: { klingai: { promptMode: 'precision' } },
        },
        expectedUrl: `${TEST_BASE_URL}/omni-video/kling-4.0`,
        expectedBody: {
          contents: [
            { type: 'prompt', text: baseOptions.prompt },
            {
              type: 'refer_image',
              url: 'https://example.com/ref.png',
              id: 'image_1',
            },
          ],
        },
        expectedWarningFeature: 'providerOptions.klingai.promptMode',
      },
      {
        label: 'kling-4.0-flash T2V + promptMode',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: { klingai: { promptMode: 'precision' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.promptMode',
      },
      {
        label: 'kling-4.0 T2V + provider 480p (omits resolution)',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
      {
        label: 'kling-4.0 T2V + provider 480p falls through to top-level 720p',
        modelId: 'kling-4.0',
        callOptions: {
          resolution: '1280x720' as const,
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: {
          prompt: baseOptions.prompt,
          settings: { resolution: '720p' },
        },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
      {
        label: 'kling-4.0-flash T2V + provider 480p (omits resolution)',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
      {
        label:
          'kling-4.0-flash T2V + provider 480p falls through to top-level 720p',
        modelId: 'kling-4.0-flash',
        callOptions: {
          resolution: '1280x720' as const,
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: {
          prompt: baseOptions.prompt,
          settings: { resolution: '720p' },
        },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
    ])(
      'isolates 4.5-only options on non-4.5 models: $label',
      async ({
        modelId,
        callOptions,
        expectedUrl,
        expectedBody,
        expectedWarningFeature,
      }) => {
        const model = createModel({ modelId });

        const result = await model.doStart({
          ...baseOptions,
          ...callOptions,
        });

        expect(server.calls[0].requestUrl).toBe(expectedUrl);
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.warnings).toStrictEqual([
          expect.objectContaining({
            type: 'unsupported',
            feature: expectedWarningFeature,
          }),
        ]);
      },
    );

    it.each(['kling-4.0', 'kling-4.0-flash'])(
      'rejects explicit endpoint "draft-to-video" on %s before sending any HTTP call',
      async modelId => {
        const model = createModel({ modelId });

        const promise = model.doStart({
          ...baseOptions,
          providerOptions: {
            klingai: {
              endpoint: 'draft-to-video',
              draftId: 'draft-123',
            },
          },
        });

        await expect(promise).rejects.toBeInstanceOf(AISDKError);
        await expect(promise).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message:
            'The draft-to-video endpoint is only supported by kling-4.5-preview.',
        });
        expect(server.calls).toHaveLength(0);
      },
    );
  });

  describe('kling-4.5-preview', () => {
    it('routes T2V with 480p/1080p, adaptive aspectRatio, duration 45, and promptMode without warnings', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const r1 = await model.doStart({
        ...baseOptions,
        aspectRatio: 'adaptive',
        resolution: '848x480',
        duration: 45,
        providerOptions: {
          klingai: {
            promptMode: 'precision',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: {
          resolution: '480p',
          duration: 45,
          aspect_ratio: 'adaptive',
          prompt_mode: 'precision',
        },
      });
      expect(r1.operation).toStrictEqual({
        taskId: 'v4-task-987',
        endpointPath: '/text-to-video/kling-4.5-preview',
        apiVersion: 'v4',
      });
      expect(r1.warnings).toStrictEqual([]);

      const r2 = await model.doStart({
        ...baseOptions,
        resolution: '1920x1080',
        providerOptions: {
          klingai: {
            promptMode: 'director',
          },
        },
      });

      expect(server.calls[1].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[1].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: {
          resolution: '1080p',
          prompt_mode: 'director',
        },
      });
      expect(r2.warnings).toStrictEqual([]);

      const r3 = await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            resolution: '480p',
          },
        },
      });

      expect(await server.calls[2].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: {
          resolution: '480p',
        },
      });
      expect(r3.warnings).toStrictEqual([]);

      const r4 = await model.doStart({
        ...baseOptions,
        resolution: '1280x720',
      });

      expect(await server.calls[3].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
      expect(r4.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('routes I2V with first_frame, first_frame+last_frame, and keeps keyframes+aspectRatio on image-to-video with warning', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const r1 = await model.doStart({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        duration: 10,
        providerOptions: {
          klingai: {
            resolution: '1080p',
            promptMode: 'precision',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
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
          resolution: '1080p',
          duration: 10,
          prompt_mode: 'precision',
        },
      });
      expect(r1.warnings).toStrictEqual([]);

      const r2 = await model.doStart({
        ...baseOptions,
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'url',
              url: 'https://example.com/first.png',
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
        aspectRatio: '16:9',
        duration: 12,
      });

      expect(server.calls[1].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[1].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          {
            type: 'first_frame',
            url: 'https://example.com/first.png',
            id: 'frame_1',
          },
          {
            type: 'last_frame',
            url: 'https://example.com/last.png',
            id: 'last_frame',
          },
        ],
        settings: {
          duration: 12,
        },
      });
      expect(r2.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
    });

    it.each([
      {
        label: 'frameImages with last_frame alone',
        callOptions: {
          frameImages: [
            {
              frameType: 'last_frame' as const,
              image: {
                type: 'url' as const,
                url: 'https://example.com/last.png',
                mediaType: 'image/png',
              },
            },
          ],
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'imageTail without first_frame',
        callOptions: {
          providerOptions: {
            klingai: { imageTail: 'https://example.com/last.png' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'contents with last_frame without first_frame',
        callOptions: {
          providerOptions: {
            klingai: {
              contents: [
                { type: 'prompt', text: 'End frame only' },
                { type: 'last_frame', url: 'https://example.com/last.png' },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'explicit endpoint image-to-video without first_frame',
        callOptions: {
          providerOptions: {
            klingai: { endpoint: 'image-to-video' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires exactly one first frame.',
      },
      {
        label: 'explicit endpoint omni-video',
        callOptions: {
          providerOptions: {
            klingai: { endpoint: 'omni-video' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview does not support the omni-video endpoint.',
      },
      {
        label: 'provider resolution 720p',
        callOptions: {
          providerOptions: {
            klingai: { resolution: '720p' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'provider resolution 4k',
        callOptions: {
          providerOptions: {
            klingai: { resolution: '4k' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'raw contents with multiple first_frame items',
        callOptions: {
          providerOptions: {
            klingai: {
              contents: [
                { type: 'first_frame', url: 'https://example.com/f1.png' },
                { type: 'first_frame', url: 'https://example.com/f2.png' },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'raw contents with multiple last_frame items',
        callOptions: {
          providerOptions: {
            klingai: {
              contents: [
                { type: 'first_frame', url: 'https://example.com/f1.png' },
                { type: 'last_frame', url: 'https://example.com/l1.png' },
                { type: 'last_frame', url: 'https://example.com/l2.png' },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'raw contents with last_frame listed before first_frame',
        callOptions: {
          providerOptions: {
            klingai: {
              contents: [
                { type: 'last_frame', url: 'https://example.com/l1.png' },
                { type: 'first_frame', url: 'https://example.com/f1.png' },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'explicit endpoint draft-to-video without draftId',
        callOptions: {
          prompt: undefined,
          providerOptions: {
            klingai: { endpoint: 'draft-to-video' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
      {
        label: 'empty draftId',
        callOptions: {
          prompt: undefined,
          providerOptions: {
            klingai: { draftId: '' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
      {
        label: 'whitespace-only draftId',
        callOptions: {
          prompt: undefined,
          providerOptions: {
            klingai: { endpoint: 'draft-to-video', draftId: '   ' },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
    ])(
      'rejects invalid kling-4.5-preview request before sending HTTP call: $label',
      async ({ callOptions, expectedMessage }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });

        const promise = model.doStart({
          ...baseOptions,
          ...callOptions,
        });

        await expect(promise).rejects.toBeInstanceOf(AISDKError);
        await expect(promise).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message: expectedMessage,
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it('warns and drops Omni-only inputs (inputReferences, elements, middle_frame, refer_image, feature_video, base_video, audio, referenceVideoType)', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const r1 = await model.doStart({
        ...baseOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref.png',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/ref.mp4',
            mediaType: 'video/mp4',
          },
        ],
        providerOptions: {
          klingai: {
            elements: [{ elementId: 'el-1', id: 'char_1' }],
            audio: 'original',
            referenceVideoType: 'base',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
      expect(r1.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'unsupported',
            feature: 'inputReferences',
          }),
          expect.objectContaining({
            type: 'unsupported',
            feature: 'providerOptions.klingai.elements',
          }),
          expect.objectContaining({
            type: 'unsupported',
            feature: 'providerOptions.klingai.referenceVideoType',
          }),
          expect.objectContaining({
            type: 'unsupported',
            feature: 'providerOptions.klingai.audio',
          }),
        ]),
      );

      const r2 = await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            contents: [
              { type: 'prompt', text: 'Explicit contents' },
              { type: 'first_frame', url: 'https://example.com/first.png' },
              { type: 'middle_frame', url: 'https://example.com/mid.png' },
              { type: 'refer_image', url: 'https://example.com/ref.png' },
              { type: 'feature_video', url: 'https://example.com/feat.mp4' },
              { type: 'base_video', url: 'https://example.com/base.mp4' },
              { type: 'element', elementId: 'el-1', id: 'char_1' },
            ],
          },
        },
      });

      expect(server.calls[1].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[1].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: 'Explicit contents' },
          { type: 'first_frame', url: 'https://example.com/first.png' },
        ],
      });
      expect(r2.warnings).toHaveLength(5);
      expect(
        r2.warnings.map(w => w.type === 'unsupported' && w.feature),
      ).toStrictEqual([
        'providerOptions.klingai.contents.middle_frame',
        'providerOptions.klingai.contents.refer_image',
        'providerOptions.klingai.contents.feature_video',
        'providerOptions.klingai.contents.base_video',
        'providerOptions.klingai.contents.element',
      ]);
    });

    it.each([
      {
        label: 'trims surrounding whitespace on draftId',
        callOptions: {
          prompt: '',
          providerOptions: { klingai: { draftId: ' 123 ' } },
        },
        expectedBody: { draft_id: '123' },
        expectedWarningFeature: undefined,
      },
      {
        label: 'explicit provider 1080p with options',
        callOptions: {
          prompt: '',
          webhookUrl: 'https://example.com/hook',
          providerOptions: {
            klingai: {
              draftId: 'draft-out-123',
              resolution: '1080p',
              externalTaskId: 'ext-draft-1',
              watermarkEnabled: true,
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-out-123',
          settings: { resolution: '1080p' },
          options: {
            callback_url: 'https://example.com/hook',
            external_task_id: 'ext-draft-1',
            watermark_info: { enabled: true },
          },
        },
        expectedWarningFeature: undefined,
      },
      {
        label: 'top-level 1920x1080 maps to 1080p',
        callOptions: {
          prompt: '',
          resolution: '1920x1080' as const,
          providerOptions: { klingai: { draftId: 'draft-top-1080' } },
        },
        expectedBody: {
          draft_id: 'draft-top-1080',
          settings: { resolution: '1080p' },
        },
        expectedWarningFeature: undefined,
      },
      {
        label: 'provider 480p warns and omits settings',
        callOptions: {
          prompt: '',
          providerOptions: {
            klingai: { draftId: 'draft-480', resolution: '480p' },
          },
        },
        expectedBody: { draft_id: 'draft-480' },
        expectedWarningFeature: 'resolution',
      },
      {
        label: 'top-level 848x480 warns and omits settings',
        callOptions: {
          prompt: '',
          resolution: '848x480' as const,
          providerOptions: { klingai: { draftId: 'draft-top-480' } },
        },
        expectedBody: { draft_id: 'draft-top-480' },
        expectedWarningFeature: 'resolution',
      },
      {
        label: 'provider 4k warns and omits settings',
        callOptions: {
          prompt: '',
          providerOptions: {
            klingai: { draftId: 'draft-4k', resolution: '4k' },
          },
        },
        expectedBody: { draft_id: 'draft-4k' },
        expectedWarningFeature: 'resolution',
      },
    ])(
      'routes draft-to-video on kling-4.5-preview: $label',
      async ({ callOptions, expectedBody, expectedWarningFeature }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });

        const result = await model.doStart({
          ...baseOptions,
          ...callOptions,
        });

        expect(server.calls[0].requestUrl).toBe(
          `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
        );
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.operation).toStrictEqual({
          taskId: 'v4-task-987',
          endpointPath: '/draft-to-video/kling-4.5-preview',
          apiVersion: 'v4',
        });
        if (expectedWarningFeature == null) {
          expect(result.warnings).toStrictEqual([]);
        } else {
          expect(result.warnings).toStrictEqual([
            expect.objectContaining({
              type: 'unsupported',
              feature: expectedWarningFeature,
            }),
          ]);
        }
      },
    );

    it('omits disallowed reuse parameters on draft-to-video with warnings', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const withDisallowed = await model.doStart({
        ...baseOptions,
        prompt: 'Disallowed prompt',
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'url',
              url: 'https://example.com/start.png',
              mediaType: 'image/png',
            },
          },
        ],
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref.png',
            mediaType: 'image/png',
          },
        ],
        duration: 15,
        aspectRatio: '16:9',
        resolution: '1920x1080',
        providerOptions: {
          klingai: {
            draftId: 'draft-out-456',
            promptMode: 'precision',
            audio: 'native',
            referenceVideoType: 'base',
            contents: [{ type: 'prompt', text: 'Ignored' }],
            elements: [{ elementId: 'el-1', id: 'char_1' }],
            imageTail: 'https://example.com/end.png',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        draft_id: 'draft-out-456',
        settings: {
          resolution: '1080p',
        },
      });
      expect(
        withDisallowed.warnings.map(w => w.type === 'unsupported' && w.feature),
      ).toStrictEqual([
        'prompt',
        'image',
        'frameImages',
        'inputReferences',
        'providerOptions.klingai.contents',
        'providerOptions.klingai.elements',
        'providerOptions.klingai.imageTail',
        'duration',
        'aspectRatio',
        'providerOptions.klingai.promptMode',
        'providerOptions.klingai.audio',
        'providerOptions.klingai.referenceVideoType',
      ]);
    });

    it('surfaces usage.outputDuration, video id, expiresAt, and listPriceOriginal in doStatus across T2V (480p), I2V, and draft-to-video', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      // 1. Text-to-video at 480p (draft output carries draft id + expires_at + list_price_original)
      const t2vStart = await model.doStart({
        ...baseOptions,
        duration: 3,
        providerOptions: {
          klingai: {
            resolution: '480p',
          },
        },
      });
      expect(t2vStart.operation).toStrictEqual({
        taskId: 'v4-task-987',
        endpointPath: '/text-to-video/kling-4.5-preview',
        apiVersion: 'v4',
      });

      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-45-t2v',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000000000,
              update_time: 1790000060000,
              outputs: [
                {
                  type: 'video',
                  id: 'draft-output-t2v-001',
                  url: 'https://cdn.klingai.example/output/4.5-draft.mp4',
                  duration: '3.041',
                  expires_at: 1791209660000,
                },
              ],
              usage: {
                output_duration: '3',
              },
              billing: [
                {
                  charge_type: 'unit',
                  amount: '0.93',
                  package_type: 'video',
                  list_price_original: '1.26',
                },
              ],
            },
          ],
        },
      };

      const t2vStatus = await model.doStatus({ operation: t2vStart.operation });
      expect(t2vStatus.status).toBe('completed');
      if (t2vStatus.status === 'completed') {
        expect(t2vStatus.providerMetadata).toStrictEqual({
          klingai: {
            taskId: 'v4-task-987',
            videos: [
              {
                id: 'draft-output-t2v-001',
                url: 'https://cdn.klingai.example/output/4.5-draft.mp4',
                duration: '3.041',
                expiresAt: 1791209660000,
              },
            ],
            usage: {
              outputDuration: 3,
            },
            billing: [
              {
                chargeType: 'unit',
                amount: '0.93',
                packageType: 'video',
                listPriceOriginal: '1.26',
              },
            ],
          },
        });
      }

      // 2. Image-to-video
      const i2vStart = await model.doStart({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        duration: 3,
        providerOptions: {
          klingai: {
            resolution: '480p',
          },
        },
      });
      expect(i2vStart.operation).toStrictEqual({
        taskId: 'v4-task-987',
        endpointPath: '/image-to-video/kling-4.5-preview',
        apiVersion: 'v4',
      });

      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-45-i2v',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000100000,
              update_time: 1790000160000,
              outputs: [
                {
                  type: 'video',
                  id: 'draft-output-i2v-001',
                  url: 'https://cdn.klingai.example/output/4.5-i2v.mp4',
                  duration: '3.041',
                  expires_at: 1791209760000,
                },
              ],
              usage: {
                output_duration: '3',
              },
              billing: [
                {
                  charge_type: 'unit',
                  amount: '0.93',
                  package_type: 'video',
                  list_price_original: '1.26',
                },
              ],
            },
          ],
        },
      };

      const i2vStatus = await model.doStatus({ operation: i2vStart.operation });
      expect(i2vStatus.status).toBe('completed');
      if (i2vStatus.status === 'completed') {
        expect(i2vStatus.providerMetadata).toStrictEqual({
          klingai: {
            taskId: 'v4-task-987',
            videos: [
              {
                id: 'draft-output-i2v-001',
                url: 'https://cdn.klingai.example/output/4.5-i2v.mp4',
                duration: '3.041',
                expiresAt: 1791209760000,
              },
            ],
            usage: {
              outputDuration: 3,
            },
            billing: [
              {
                chargeType: 'unit',
                amount: '0.93',
                packageType: 'video',
                listPriceOriginal: '1.26',
              },
            ],
          },
        });
      }

      // 3. Draft-to-video (1080p render from 480p draft id; no expires_at on 1080p final output)
      const draftStart = await model.doStart({
        ...baseOptions,
        prompt: '',
        providerOptions: {
          klingai: {
            draftId: 'draft-output-t2v-001',
            resolution: '1080p',
          },
        },
      });
      expect(draftStart.operation).toStrictEqual({
        taskId: 'v4-task-987',
        endpointPath: '/draft-to-video/kling-4.5-preview',
        apiVersion: 'v4',
      });

      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-45-draft',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000200000,
              update_time: 1790000290000,
              outputs: [
                {
                  type: 'video',
                  id: 'final-output-1080p-001',
                  url: 'https://cdn.klingai.example/output/4.5-final-1080p.mp4',
                  duration: '3.041',
                },
              ],
              usage: {
                output_duration: '3',
              },
              billing: [
                {
                  charge_type: 'unit',
                  amount: '3.75',
                  package_type: 'video',
                  list_price_original: '4.71',
                },
              ],
            },
          ],
        },
      };

      const draftStatus = await model.doStatus({
        operation: draftStart.operation,
      });
      expect(draftStatus.status).toBe('completed');
      if (draftStatus.status === 'completed') {
        expect(draftStatus.providerMetadata).toStrictEqual({
          klingai: {
            taskId: 'v4-task-987',
            videos: [
              {
                id: 'final-output-1080p-001',
                url: 'https://cdn.klingai.example/output/4.5-final-1080p.mp4',
                duration: '3.041',
              },
            ],
            usage: {
              outputDuration: 3,
            },
            billing: [
              {
                chargeType: 'unit',
                amount: '3.75',
                packageType: 'video',
                listPriceOriginal: '4.71',
              },
            ],
          },
        });
        const draftVideos = draftStatus.providerMetadata?.klingai?.videos as
          | Array<Record<string, unknown>>
          | undefined;
        expect('expiresAt' in (draftVideos?.[0] ?? {})).toBe(false);
      }
    });

    it('declares accurate capabilities and providerOptions in klingaiModelCapabilities', () => {
      const capabilities = klingaiModelCapabilities('kling-4.5-preview');
      const video = capabilities?.endpoints.video;

      expect(video?.capabilities.inputs).toStrictEqual({
        text: true,
        image: true,
        firstFrame: true,
        lastFrame: {
          condition:
            'Requires a first frame; last frame alone is not supported.',
        },
        referenceImage: false,
        referenceVideo: false,
      });
      expect(video?.providerOptions?.resolution?.support).toBe(true);
      expect(video?.providerOptions?.aspectRatio?.support).toBe(true);
      expect(video?.providerOptions?.endpoint?.support).toBe(true);
      expect(video?.providerOptions?.contents?.support).toBe(true);
      expect(video?.providerOptions?.promptMode?.support).toBe(true);
      expect(video?.providerOptions?.draftId?.support).toBe(true);
      expect(video?.providerOptions?.imageTail?.support).toBe(true);
      expect(video?.providerOptions?.callbackUrl?.support).toBe(true);
      expect(video?.providerOptions?.externalTaskId?.support).toBe(true);
      expect(video?.providerOptions?.watermarkEnabled?.support).toBe(true);
      expect(video?.providerOptions?.audio?.support).toBe(false);
      expect(video?.providerOptions?.elements?.support).toBe(false);
      expect(video?.providerOptions?.referenceVideoType?.support).toBe(false);

      const kling40 = klingaiModelCapabilities('kling-4.0')?.endpoints.video;
      expect(kling40?.providerOptions?.promptMode?.support).toBe(false);
      expect(kling40?.providerOptions?.draftId?.support).toBe(false);

      const kling40Flash =
        klingaiModelCapabilities('kling-4.0-flash')?.endpoints.video;
      expect(kling40Flash?.providerOptions?.promptMode?.support).toBe(false);
      expect(kling40Flash?.providerOptions?.draftId?.support).toBe(false);
    });
  });
});
