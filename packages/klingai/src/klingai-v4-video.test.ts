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

  describe('kling-4.5-preview', () => {
    const img = (name: string) => ({
      type: 'url' as const,
      url: `https://example.com/${name}`,
      mediaType: 'image/png',
    });

    const lastRequest = async () => {
      const call = server.calls.at(-1);
      return {
        url: call?.requestUrl,
        body: (await call?.requestBodyJson) as Record<string, unknown>,
      };
    };

    const warningFeatures = (
      warnings: ReadonlyArray<{ type: string; feature?: string }>,
    ) => warnings.map(w => (w.type === 'unsupported' ? w.feature : w.type));

    const mockKlingV4Task = (task: {
      outputs: Array<Record<string, unknown>>;
      usage?: Record<string, unknown>;
      billing?: Array<Record<string, unknown>>;
    }) => {
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: [{ id: 'v4-task-987', status: 'succeeded', ...task }],
        },
      };
    };

    it.each([
      {
        label: '848x480 + adaptive + duration 45 + promptMode precision',
        opts: {
          aspectRatio: 'adaptive' as const,
          resolution: '848x480' as const,
          duration: 45,
          providerOptions: { klingai: { promptMode: 'precision' } },
        },
        expectedSettings: {
          resolution: '480p',
          duration: 45,
          aspect_ratio: 'adaptive',
          prompt_mode: 'precision',
        },
        expectedWarnings: [],
      },
      {
        label: 'provider 480p tier',
        opts: { providerOptions: { klingai: { resolution: '480p' } } },
        expectedSettings: { resolution: '480p' },
        expectedWarnings: [],
      },
      {
        label: 'provider 1080p tier + promptMode director',
        opts: {
          providerOptions: {
            klingai: { resolution: '1080p', promptMode: 'director' },
          },
        },
        expectedSettings: { resolution: '1080p', prompt_mode: 'director' },
        expectedWarnings: [],
      },
      {
        label: 'unmapped top-level size warns and omits resolution',
        opts: { resolution: '1280x720' as const },
        expectedSettings: undefined,
        expectedWarnings: ['resolution'],
      },
    ])(
      'routes 4.5 T2V: $label',
      async ({ opts, expectedSettings, expectedWarnings }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });
        const result = await model.doStart({ ...baseOptions, ...opts });
        const req = await lastRequest();

        expect(req.url).toBe(
          `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
        );
        expect(req.body.prompt).toBe(baseOptions.prompt);
        expect(req.body.settings).toStrictEqual(expectedSettings);
        expect(warningFeatures(result.warnings)).toStrictEqual(
          expectedWarnings,
        );
      },
    );

    it.each([
      {
        label: 'first_frame only',
        opts: {
          image: img('start.png'),
          providerOptions: { klingai: { resolution: '1080p' } },
        },
        expectedFrames: [
          {
            type: 'first_frame',
            url: 'https://example.com/start.png',
            id: 'frame_1',
          },
        ],
        expectedWarnings: [],
      },
      {
        label: 'first_frame + last_frame + aspectRatio never routes to omni',
        opts: {
          frameImages: [
            { frameType: 'first_frame' as const, image: img('first.png') },
            { frameType: 'last_frame' as const, image: img('last.png') },
          ],
          aspectRatio: '16:9' as const,
        },
        expectedFrames: [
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
        expectedWarnings: ['aspectRatio'],
      },
    ])(
      'routes 4.5 I2V: $label',
      async ({ opts, expectedFrames, expectedWarnings }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });
        const result = await model.doStart({ ...baseOptions, ...opts });
        const req = await lastRequest();

        expect(req.url).toBe(
          `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
        );
        expect(req.body.contents).toEqual(
          expect.arrayContaining(expectedFrames),
        );
        expect(
          (req.body.settings as Record<string, unknown> | undefined)
            ?.aspect_ratio,
        ).toBeUndefined();
        expect(warningFeatures(result.warnings)).toStrictEqual(
          expectedWarnings,
        );
      },
    );

    it('drops Omni-only inputs with warnings without routing to omni-video', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const topLevel = await model.doStart({
        ...baseOptions,
        inputReferences: [img('ref.png')],
        providerOptions: {
          klingai: {
            elements: [{ elementId: 'el-1', id: 'char_1' }],
            audio: 'original',
            referenceVideoType: 'base',
          },
        },
      });
      const req1 = await lastRequest();
      expect(req1.url).toBe(`${TEST_BASE_URL}/text-to-video/kling-4.5-preview`);
      expect(req1.body).toStrictEqual({ prompt: baseOptions.prompt });
      expect(warningFeatures(topLevel.warnings)).toStrictEqual([
        'inputReferences',
        'providerOptions.klingai.elements',
        'providerOptions.klingai.referenceVideoType',
        'providerOptions.klingai.audio',
      ]);

      const rawContents = await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            contents: [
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
      const req2 = await lastRequest();
      expect(req2.url).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(req2.body.contents).toStrictEqual([
        { type: 'prompt', text: baseOptions.prompt },
        { type: 'first_frame', url: 'https://example.com/first.png' },
      ]);
      expect(warningFeatures(rawContents.warnings)).toStrictEqual([
        'providerOptions.klingai.contents.middle_frame',
        'providerOptions.klingai.contents.refer_image',
        'providerOptions.klingai.contents.feature_video',
        'providerOptions.klingai.contents.base_video',
        'providerOptions.klingai.contents.element',
      ]);
    });

    it.each([
      {
        label: 'last_frame alone',
        opts: {
          providerOptions: {
            klingai: { imageTail: 'https://example.com/last.png' },
          },
        },
        message:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'explicit I2V without first_frame',
        opts: { providerOptions: { klingai: { endpoint: 'image-to-video' } } },
        message:
          'Kling 4.5 Preview image-to-video requires exactly one first frame.',
      },
      {
        label: 'invalid raw frame sequence',
        opts: {
          providerOptions: {
            klingai: {
              contents: [
                { type: 'last_frame', url: 'https://example.com/l1.png' },
                { type: 'first_frame', url: 'https://example.com/f1.png' },
              ],
            },
          },
        },
        message:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'explicit omni-video',
        opts: { providerOptions: { klingai: { endpoint: 'omni-video' } } },
        message: 'Kling 4.5 Preview does not support the omni-video endpoint.',
      },
      {
        label: 'provider 720p',
        opts: { providerOptions: { klingai: { resolution: '720p' } } },
        message: 'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'provider 4k',
        opts: { providerOptions: { klingai: { resolution: '4k' } } },
        message: 'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'missing draftId',
        opts: {
          prompt: undefined,
          providerOptions: { klingai: { endpoint: 'draft-to-video' } },
        },
        message:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
      {
        label: 'blank draftId',
        opts: {
          prompt: undefined,
          providerOptions: { klingai: { draftId: '   ' } },
        },
        message:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
    ])(
      'rejects invalid 4.5 request with zero HTTP calls: $label',
      async ({ opts, message }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });
        const promise = model.doStart({ ...baseOptions, ...opts });

        await expect(promise).rejects.toBeInstanceOf(AISDKError);
        await expect(promise).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message,
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it.each([
      {
        label: 'trimmed draftId + options',
        opts: {
          prompt: '',
          webhookUrl: 'https://example.com/hook',
          providerOptions: {
            klingai: {
              draftId: ' 123 ',
              externalTaskId: 'ext-1',
              watermarkEnabled: true,
            },
          },
        },
        expectedBody: {
          draft_id: '123',
          options: {
            callback_url: 'https://example.com/hook',
            external_task_id: 'ext-1',
            watermark_info: { enabled: true },
          },
        },
        expectedWarnings: [],
      },
      {
        label: 'explicit provider 1080p',
        opts: {
          prompt: '',
          providerOptions: {
            klingai: { draftId: 'draft-1', resolution: '1080p' },
          },
        },
        expectedBody: {
          draft_id: 'draft-1',
          settings: { resolution: '1080p' },
        },
        expectedWarnings: [],
      },
      {
        label: 'top-level 1920x1080',
        opts: {
          prompt: '',
          resolution: '1920x1080' as const,
          providerOptions: { klingai: { draftId: 'draft-1' } },
        },
        expectedBody: {
          draft_id: 'draft-1',
          settings: { resolution: '1080p' },
        },
        expectedWarnings: [],
      },
      {
        label: 'provider 480p warns and omits settings',
        opts: {
          prompt: '',
          providerOptions: {
            klingai: { draftId: 'draft-1', resolution: '480p' },
          },
        },
        expectedBody: { draft_id: 'draft-1' },
        expectedWarnings: ['resolution'],
      },
      {
        label: 'top-level 848x480 warns and omits settings',
        opts: {
          prompt: '',
          resolution: '848x480' as const,
          providerOptions: { klingai: { draftId: 'draft-1' } },
        },
        expectedBody: { draft_id: 'draft-1' },
        expectedWarnings: ['resolution'],
      },
    ])(
      'routes draft-to-video: $label',
      async ({ opts, expectedBody, expectedWarnings }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });
        const result = await model.doStart({ ...baseOptions, ...opts });
        const req = await lastRequest();

        expect(req.url).toBe(
          `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
        );
        expect(req.body).toStrictEqual(expectedBody);
        expect(warningFeatures(result.warnings)).toStrictEqual(
          expectedWarnings,
        );
      },
    );

    it('drops reused parameters on draft-to-video with warnings', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });
      const result = await model.doStart({
        ...baseOptions,
        prompt: 'Disallowed',
        image: img('start.png'),
        frameImages: [{ frameType: 'first_frame', image: img('start.png') }],
        inputReferences: [img('ref.png')],
        duration: 15,
        aspectRatio: '16:9',
        providerOptions: {
          klingai: {
            draftId: 'draft-2',
            promptMode: 'precision',
            audio: 'native',
            referenceVideoType: 'base',
            contents: [{ type: 'prompt', text: 'Ignored' }],
            elements: [{ elementId: 'el-1', id: 'char_1' }],
            imageTail: 'https://example.com/end.png',
          },
        },
      });
      const req = await lastRequest();

      expect(req.url).toBe(`${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`);
      expect(req.body).toStrictEqual({ draft_id: 'draft-2' });
      expect(warningFeatures(result.warnings)).toStrictEqual([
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

    it.each([
      {
        label: 'kling-4.0 + empty draftId',
        modelId: 'kling-4.0',
        opts: { providerOptions: { klingai: { draftId: '' } } },
        expectedSettings: undefined,
        expectedWarnings: ['providerOptions.klingai.draftId'],
      },
      {
        label: 'kling-4.0 + promptMode',
        modelId: 'kling-4.0',
        opts: { providerOptions: { klingai: { promptMode: 'precision' } } },
        expectedSettings: undefined,
        expectedWarnings: ['providerOptions.klingai.promptMode'],
      },
      {
        label: 'kling-4.0 + provider 480p',
        modelId: 'kling-4.0',
        opts: { providerOptions: { klingai: { resolution: '480p' } } },
        expectedSettings: undefined,
        expectedWarnings: ['providerOptions.klingai.resolution'],
      },
      {
        label: 'kling-4.0 + provider 480p falls back to top-level 720p',
        modelId: 'kling-4.0',
        opts: {
          resolution: '1280x720' as const,
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedSettings: { resolution: '720p' },
        expectedWarnings: ['providerOptions.klingai.resolution'],
      },
      {
        label:
          'kling-4.0-flash + provider 480p falls back to 720p-only tier and warns on 1080p',
        modelId: 'kling-4.0-flash',
        opts: {
          resolution: '1920x1080' as const,
          providerOptions: { klingai: { resolution: '480p' } },
        },
        expectedSettings: undefined,
        expectedWarnings: ['providerOptions.klingai.resolution', 'resolution'],
      },
    ])(
      'isolates 4.5-only options on non-4.5 models: $label',
      async ({ modelId, opts, expectedSettings, expectedWarnings }) => {
        const model = createModel({ modelId });
        const result = await model.doStart({ ...baseOptions, ...opts });
        const req = await lastRequest();

        expect(req.url).toBe(`${TEST_BASE_URL}/text-to-video/${modelId}`);
        expect(req.body.draft_id).toBeUndefined();
        expect(req.body.settings).toStrictEqual(expectedSettings);
        expect(warningFeatures(result.warnings)).toStrictEqual(
          expectedWarnings,
        );
      },
    );

    it('rejects explicit draft-to-video on non-4.5 models with zero HTTP calls', async () => {
      const model = createModel({ modelId: 'kling-4.0' });
      const promise = model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: { endpoint: 'draft-to-video', draftId: 'draft-1' },
        },
      });

      await expect(promise).rejects.toMatchObject({
        name: 'KLINGAI_VIDEO_GENERATION_ERROR',
        message:
          'The draft-to-video endpoint is only supported by kling-4.5-preview.',
      });
      expect(server.calls).toHaveLength(0);
    });

    it('preserves byte-identical legacy passthrough for Kling 4.5 options', async () => {
      const model = createModel({ modelId: 'kling-v3.0-t2v' });
      const result = await model.doStart({
        ...baseOptions,
        providerOptions: {
          klingai: {
            draftId: 'draft-123',
            promptMode: 'precision',
            resolution: '480p',
            endpoint: 'draft-to-video',
          },
        },
      });
      const req = await lastRequest();

      expect(req.url).toBe(`${TEST_BASE_URL}/v1/videos/text2video`);
      expect(req.body).toStrictEqual({
        model_name: 'kling-v3',
        prompt: baseOptions.prompt,
        draftId: 'draft-123',
        promptMode: 'precision',
        resolution: '480p',
        endpoint: 'draft-to-video',
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('surfaces 480p draft metadata (outputDuration, id, expiresAt, listPriceOriginal) and omits expiresAt on 1080p final', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      mockKlingV4Task({
        outputs: [
          {
            type: 'video',
            id: 'draft-output-001',
            url: 'https://cdn.klingai.example/output/4.5-draft.mp4',
            duration: '3.041',
            expires_at: 1791209660000,
          },
        ],
        usage: { output_duration: '3' },
        billing: [
          {
            charge_type: 'unit',
            amount: '0.93',
            package_type: 'video',
            list_price_original: '1.26',
          },
        ],
      });

      const draftStatus = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/text-to-video/kling-4.5-preview',
          apiVersion: 'v4',
        },
      });
      expect(draftStatus.status).toBe('completed');
      if (draftStatus.status === 'completed') {
        expect(draftStatus.providerMetadata?.klingai).toMatchObject({
          usage: { outputDuration: 3 },
          videos: [
            {
              id: 'draft-output-001',
              duration: '3.041',
              expiresAt: 1791209660000,
            },
          ],
          billing: [
            {
              chargeType: 'unit',
              amount: '0.93',
              packageType: 'video',
              listPriceOriginal: '1.26',
            },
          ],
        });
      }

      mockKlingV4Task({
        outputs: [
          {
            type: 'video',
            id: 'final-output-001',
            url: 'https://cdn.klingai.example/output/4.5-final.mp4',
            duration: '3.041',
          },
        ],
        usage: { output_duration: '3' },
        billing: [
          {
            charge_type: 'unit',
            amount: '3.75',
            package_type: 'video',
            list_price_original: '4.71',
          },
        ],
      });

      const finalStatus = await model.doStatus({
        operation: {
          taskId: 'v4-task-987',
          endpointPath: '/draft-to-video/kling-4.5-preview',
          apiVersion: 'v4',
        },
      });
      expect(finalStatus.status).toBe('completed');
      if (finalStatus.status === 'completed') {
        const meta = finalStatus.providerMetadata?.klingai as {
          usage?: { outputDuration?: number };
          videos?: Array<Record<string, unknown>>;
          billing?: Array<Record<string, unknown>>;
        };
        expect(meta.usage?.outputDuration).toBe(3);
        expect(meta.videos?.[0]).toMatchObject({
          id: 'final-output-001',
          duration: '3.041',
        });
        expect('expiresAt' in (meta.videos?.[0] ?? {})).toBe(false);
        expect(meta.billing?.[0]).toMatchObject({
          amount: '3.75',
          listPriceOriginal: '4.71',
        });
      }
    });

    it('declares kling-4.5-preview capabilities and isolates 4.5 options in catalog', () => {
      const v45 =
        klingaiModelCapabilities('kling-4.5-preview')?.endpoints.video;
      expect(v45?.capabilities.inputs).toMatchObject({
        firstFrame: true,
        referenceImage: false,
        referenceVideo: false,
      });
      expect(v45?.providerOptions?.promptMode?.support).toBe(true);
      expect(v45?.providerOptions?.draftId?.support).toBe(true);
      expect(v45?.providerOptions?.audio?.support).toBe(false);
      expect(v45?.providerOptions?.elements?.support).toBe(false);
      expect(v45?.providerOptions?.referenceVideoType?.support).toBe(false);

      const v40 = klingaiModelCapabilities('kling-4.0')?.endpoints.video;
      expect(v40?.providerOptions?.promptMode?.support).toBe(false);
      expect(v40?.providerOptions?.draftId?.support).toBe(false);
    });
  });
});
