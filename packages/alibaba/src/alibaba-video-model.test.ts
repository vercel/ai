import type { Experimental_VideoModelV3File } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { AlibabaVideoModel } from './alibaba-video-model';

const prompt = 'A serene mountain lake at sunset with gentle ripples';

const TEST_BASE_URL = 'https://dashscope-intl.aliyuncs.com';
const CREATE_URL = `${TEST_BASE_URL}/api/v1/services/aigc/video-generation/video-synthesis`;
const TASK_URL = `${TEST_BASE_URL}/api/v1/tasks/task-abc-123`;

const createTaskResponse = {
  output: {
    task_status: 'PENDING',
    task_id: 'task-abc-123',
  },
  request_id: 'req-001',
};

const succeededTaskResponse = {
  output: {
    task_id: 'task-abc-123',
    task_status: 'SUCCEEDED',
    video_url: 'https://dashscope-result.oss.aliyuncs.com/output/video-001.mp4',
    submit_time: '2024-01-01 00:00:00.000',
    scheduled_time: '2024-01-01 00:00:01.000',
    end_time: '2024-01-01 00:01:00.000',
    orig_prompt: prompt,
    actual_prompt: 'An enhanced prompt with more cinematic details',
  },
  usage: {
    duration: 5.0,
    output_video_duration: 5,
    SR: 1080,
    size: '1920x1080',
  },
  request_id: 'req-002',
};

const defaultProviderOptions = {
  alibaba: {
    pollIntervalMs: 10, // Fast polling for tests
    pollTimeoutMs: 5000,
  },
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
  seed: undefined,
  generateAudio: undefined,
  providerOptions: defaultProviderOptions,
} as const;

function createModel({
  modelId = 'wan2.6-t2v',
  headers,
  currentDate,
}: {
  modelId?: string;
  headers?: Record<string, string | undefined>;
  currentDate?: () => Date;
} = {}) {
  return new AlibabaVideoModel(modelId, {
    provider: 'alibaba.video',
    baseURL: TEST_BASE_URL,
    headers: headers ?? { Authorization: 'Bearer test-api-key' },
    _internal: { currentDate },
  });
}

describe('AlibabaVideoModel', () => {
  const server = createTestServer({
    [`${TEST_BASE_URL}/api/v1/tasks/abc%2F..%2F..%2Finternal`]: {
      response: { type: 'json-value', body: succeededTaskResponse },
    },
    [`${TEST_BASE_URL}/api/v1/tasks/%252E`]: {
      response: { type: 'json-value', body: succeededTaskResponse },
    },
    [`${TEST_BASE_URL}/api/v1/tasks/%252E%252E`]: {
      response: { type: 'json-value', body: succeededTaskResponse },
    },
    [CREATE_URL]: {
      response: { type: 'json-value', body: createTaskResponse },
    },
    [TASK_URL]: {
      response: { type: 'json-value', body: succeededTaskResponse },
    },
  });

  it.each([
    { taskId: 'abc/../../internal', encodedTaskId: 'abc%2F..%2F..%2Finternal' },
    { taskId: '.', encodedTaskId: '%252E' },
    { taskId: '..', encodedTaskId: '%252E%252E' },
  ])(
    'encodes $taskId in the polling URL',
    async ({ taskId, encodedTaskId }) => {
      server.urls[CREATE_URL].response = {
        type: 'json-value',
        body: {
          ...createTaskResponse,
          output: { ...createTaskResponse.output, task_id: taskId },
        },
      };
      await createModel().doGenerate({ ...defaultOptions });
      expect(server.calls[1].requestUrl).toBe(
        `${TEST_BASE_URL}/api/v1/tasks/${encodedTaskId}`,
      );
    },
  );

  describe('constructor', () => {
    it('should expose correct provider and model information', () => {
      const model = createModel();

      expect(model.provider).toBe('alibaba.video');
      expect(model.modelId).toBe('wan2.6-t2v');
      expect(model.specificationVersion).toBe('v3');
      expect(model.maxVideosPerCall).toBe(1);
    });

    it('should accept custom model IDs', () => {
      const model = createModel({ modelId: 'wan2.6-i2v-flash' });
      expect(model.modelId).toBe('wan2.6-i2v-flash');
    });
  });

  describe('doGenerate - protocol selection', () => {
    it.each(['wan2.7-r2v', 'wan2.8-r2v', 'wan2.10-r2v'])(
      'should use the tiered reference protocol for %s',
      async modelId => {
        await createModel({ modelId }).doGenerate({
          ...defaultOptions,
          resolution: '1280x720',
          aspectRatio: '16:9',
          inputReferences: [
            { type: 'url', url: 'https://example.com/ref.jpg' },
          ],
        });
        const body = await server.calls[0].requestBodyJson;
        expect(body.input.media).toEqual([
          { type: 'reference_image', url: 'https://example.com/ref.jpg' },
        ]);
        expect(body.input.reference_urls).toBeUndefined();
        expect(body.parameters).toMatchObject({
          resolution: '720P',
          ratio: '16:9',
        });
        expect(body.parameters.size).toBeUndefined();
      },
    );

    it.each(['wan2.6-t2v', 'wan2.2-t2v-plus', 'wanx2.1-t2v-turbo'])(
      'should use the legacy size protocol for %s',
      async modelId => {
        await createModel({ modelId }).doGenerate({
          ...defaultOptions,
          resolution: '1280x720',
        });
        const body = await server.calls[0].requestBodyJson;
        expect(body.parameters.size).toBe('1280*720');
        expect(body.parameters.resolution).toBeUndefined();
      },
    );

    it.each(['wan4.0-video', 'wan10.0-video', 'wan-next-video'])(
      'should use the latest all-in-one protocol for %s',
      async modelId => {
        await createModel({ modelId }).doGenerate({
          ...defaultOptions,
          resolution: '832x480',
          aspectRatio: '16:9',
          generateAudio: false,
          image: { type: 'url', url: 'https://example.com/first.jpg' },
          inputReferences: [
            { type: 'url', url: 'https://example.com/ref.jpg' },
          ],
        });
        const body = await server.calls[0].requestBodyJson;
        expect(body.input.media).toEqual([
          { type: 'reference_image', url: 'https://example.com/ref.jpg' },
          { type: 'first_frame', url: 'https://example.com/first.jpg' },
        ]);
        expect(body.input.img_url).toBeUndefined();
        expect(body.input.reference_urls).toBeUndefined();
        expect(body.parameters).toMatchObject({
          resolution: '480P',
          ratio: '16:9',
          audio: false,
        });
        expect(body.parameters.size).toBeUndefined();
      },
    );
  });

  describe('doGenerate - text-to-video', () => {
    it('should send correct request body for T2V', async () => {
      const model = createModel();

      await model.doGenerate({ ...defaultOptions });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'wan2.6-t2v',
        input: { prompt },
        parameters: {},
      });
    });

    it('should send size parameter for T2V resolution (x converted to *)', async () => {
      const model = createModel();

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { size: '1920*1080' },
      });
    });

    it('should send duration parameter', async () => {
      const model = createModel();

      await model.doGenerate({
        ...defaultOptions,
        duration: 10,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { duration: 10 },
      });
    });

    it('should send seed parameter', async () => {
      const model = createModel();

      await model.doGenerate({
        ...defaultOptions,
        seed: 42,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { seed: 42 },
      });
    });

    it('should send provider options (negativePrompt, promptExtend, shotType, watermark)', async () => {
      const model = createModel();

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            negativePrompt: 'blurry, low quality',
            promptExtend: true,
            shotType: 'multi',
            watermark: false,
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          prompt,
          negative_prompt: 'blurry, low quality',
        },
        parameters: {
          prompt_extend: true,
          shot_type: 'multi',
          watermark: false,
        },
      });
    });

    it('should send audioUrl in input', async () => {
      const model = createModel();

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            audioUrl: 'https://example.com/audio.mp3',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: { prompt, audio_url: 'https://example.com/audio.mp3' },
      });
    });
  });

  describe('doGenerate - image-to-video', () => {
    it('should send img_url from URL-based image for I2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      await model.doGenerate({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/image.jpg',
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.6-i2v',
        input: {
          prompt,
          img_url: 'https://example.com/image.jpg',
        },
      });
    });

    describe('img_url from an inline or URL image', () => {
      const imageInputs = [
        {
          name: 'Uint8Array data',
          file: {
            type: 'file' as const,
            data: new Uint8Array([137, 80, 78, 71]), // PNG magic bytes
            mediaType: 'image/png',
          },
          imgUrl: 'data:image/png;base64,iVBORw==',
        },
        {
          name: 'base64 string data',
          file: {
            type: 'file' as const,
            data: '/9j/4AAQ',
            mediaType: 'image/jpeg',
          },
          imgUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        },
        {
          name: 'a URL',
          file: {
            type: 'url' as const,
            url: 'https://example.com/image.jpg',
          },
          imgUrl: 'https://example.com/image.jpg',
        },
      ];

      const cases = ['wan2.6-i2v', 'wan2.6-i2v-flash'].flatMap(modelId =>
        (['image', 'first frame'] as const).flatMap(via =>
          imageInputs.map(input => ({ modelId, via, ...input })),
        ),
      );

      it.each(cases)(
        'should send $name as img_url $imgUrl on $modelId via $via',
        async ({ modelId, via, file, imgUrl }) => {
          const model = createModel({ modelId });

          await model.doGenerate({
            ...defaultOptions,
            ...(via === 'image'
              ? { image: file }
              : { frameImages: [{ frameType: 'first_frame', image: file }] }),
          });

          const body = await server.calls[0].requestBodyJson;
          expect(body).toMatchObject({
            model: modelId,
            input: { prompt, img_url: imgUrl },
          });
        },
      );

      it.each([
        'data:image/png;base64,iVBORw==',
        'DATA:image/png;base64,iVBORw==',
        '  data:image/png;base64,iVBORw==',
        'https://example.com/image.png',
        'http://example.com/image.png',
        'HTTPS://example.com/image.png',
      ])('should send string data %j as given', async data => {
        const model = createModel({ modelId: 'wan2.6-i2v-flash' });

        await model.doGenerate({
          ...defaultOptions,
          image: { type: 'file', data, mediaType: 'image/png' },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.input.img_url).toBe(data);
      });

      it('should send a data URL for an unlisted image-to-video model ID', async () => {
        const model = createModel({ modelId: 'wan2.5-i2v-preview' });

        await model.doGenerate({
          ...defaultOptions,
          image: {
            type: 'file',
            data: new Uint8Array([137, 80, 78, 71]),
            mediaType: 'image/png',
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body).toMatchObject({
          model: 'wan2.5-i2v-preview',
          input: { img_url: 'data:image/png;base64,iVBORw==' },
        });
      });

      it('should keep media type parameters in the data URL', async () => {
        const model = createModel({ modelId: 'wan2.6-i2v-flash' });

        await model.doGenerate({
          ...defaultOptions,
          image: {
            type: 'file',
            data: new Uint8Array([137, 80, 78, 71]),
            mediaType: 'image/png; charset=binary',
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.input.img_url).toBe(
          'data:image/png; charset=binary;base64,iVBORw==',
        );
      });

      it('should send data:undefined for a file without mediaType, as input.media does', async () => {
        const file = {
          type: 'file',
          data: new Uint8Array([137, 80, 78, 71]),
        } as unknown as Experimental_VideoModelV3File;

        await createModel({ modelId: 'wan2.6-i2v-flash' }).doGenerate({
          ...defaultOptions,
          image: file,
        });
        await createModel({ modelId: 'wan3.0-video' }).doGenerate({
          ...defaultOptions,
          image: file,
        });

        // doGenerate also polls the task, so pick the two task creations.
        const [legacyCall, wan3Call] = server.calls.filter(
          call => call.requestUrl === CREATE_URL,
        );
        const legacyBody = await legacyCall.requestBodyJson;
        const wan3Body = await wan3Call.requestBodyJson;
        expect(legacyBody.input.img_url).toBe('data:undefined;base64,iVBORw==');
        expect(wan3Body.input.media[0].url).toBe(
          'data:undefined;base64,iVBORw==',
        );
      });
    });

    it('should map resolution to I2V format (WxH → "720P"/"1080P")', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { resolution: '1080P' },
      });
    });

    it('should map 720p resolution for I2V', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1280x720',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { resolution: '720P' },
      });
    });

    it('should not send img_url for T2V model even if image provided', async () => {
      const model = createModel({ modelId: 'wan2.6-t2v' });

      await model.doGenerate({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/image.jpg',
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('img_url');
    });

    it('should send audio provider option for I2V', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v-flash' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            audio: false,
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { audio: false },
      });
    });

    it('should use frameImages first_frame as img_url', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            image: {
              type: 'url',
              url: 'https://example.com/first-frame.png',
            },
            frameType: 'first_frame',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          prompt,
          img_url: 'https://example.com/first-frame.png',
        },
      });
    });

    it('should prefer frameImages first_frame over the legacy image option', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      await model.doGenerate({
        ...defaultOptions,
        image: {
          type: 'url',
          url: 'https://example.com/legacy-image.png',
        },
        frameImages: [
          {
            image: {
              type: 'url',
              url: 'https://example.com/first-frame.png',
            },
            frameType: 'first_frame',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          img_url: 'https://example.com/first-frame.png',
        },
      });
    });

    it('should send img_url as a data URL from frameImages first_frame file data', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v-flash' });
      const imageData = new Uint8Array([137, 80, 78, 71]);

      await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            image: {
              type: 'file',
              data: imageData,
              mediaType: 'image/png',
            },
            frameType: 'first_frame',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          img_url: 'data:image/png;base64,iVBORw==',
        },
      });
    });

    it('should warn when frameImages last_frame is provided', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            image: {
              type: 'url',
              url: 'https://example.com/last-frame.png',
            },
            frameType: 'last_frame',
          },
        ],
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'frameImages',
        }),
      );
    });

    it('should map the top-level generateAudio option', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v-flash' });

      await model.doGenerate({
        ...defaultOptions,
        generateAudio: true,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { audio: true },
      });
    });

    it('should let the top-level generateAudio override the legacy audio option', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v-flash' });

      await model.doGenerate({
        ...defaultOptions,
        generateAudio: false,
        providerOptions: {
          alibaba: {
            audio: true,
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { audio: false },
      });
    });
  });

  describe('doGenerate - reference-to-video', () => {
    it('should send reference_urls for R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v-flash' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            referenceUrls: [
              'https://example.com/ref-image.jpg',
              'https://example.com/ref-video.mp4',
            ],
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.6-r2v-flash',
        input: {
          prompt,
          reference_urls: [
            'https://example.com/ref-image.jpg',
            'https://example.com/ref-video.mp4',
          ],
        },
      });
    });

    it('should send size parameter for R2V resolution (x converted to *)', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1280x720',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { size: '1280*720' },
      });
    });

    it('should not send reference_urls for non-R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-t2v' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            referenceUrls: ['https://example.com/ref.jpg'],
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('reference_urls');
    });

    it('should send reference_urls from inputReferences for R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character-1.png' },
          { type: 'url', url: 'https://example.com/character-2.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.6-r2v',
        input: {
          prompt,
          reference_urls: [
            'https://example.com/character-1.png',
            'https://example.com/character-2.png',
          ],
        },
      });
    });

    it('should send video URL reference in reference_urls for R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/character-1.png',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/role.mp4',
            mediaType: 'video/mp4',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.6-r2v',
        input: {
          prompt,
          reference_urls: [
            'https://example.com/character-1.png',
            'https://example.com/role.mp4',
          ],
        },
      });
    });

    it('should prefer inputReferences over providerOptions.alibaba.referenceUrls', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v-flash' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/new-ref.png' },
        ],
        providerOptions: {
          alibaba: {
            referenceUrls: ['https://example.com/legacy-ref.png'],
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          reference_urls: ['https://example.com/new-ref.png'],
        },
      });
    });

    it('should warn and skip non-URL inputReferences for R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'file',
            data: new Uint8Array([137, 80, 78, 71]),
            mediaType: 'image/png',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('reference_urls');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      );
    });

    it('should warn when inputReferences are provided for non-R2V model', async () => {
      const model = createModel({ modelId: 'wan2.6-i2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [{ type: 'url', url: 'https://example.com/ref.png' }],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('reference_urls');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      );
    });
  });

  describe('doGenerate - reference-to-video (wan2.7 media protocol)', () => {
    it('should send input.media with reference_image for URL image refs', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character-1.png' },
          { type: 'url', url: 'https://example.com/character-2.jpg' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.7-r2v',
        input: {
          prompt,
          media: [
            {
              type: 'reference_image',
              url: 'https://example.com/character-1.png',
            },
            {
              type: 'reference_image',
              url: 'https://example.com/character-2.jpg',
            },
          ],
        },
      });
      expect(body.input).not.toHaveProperty('reference_urls');
    });

    it('should send reference_video for video URL refs', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.mp4' },
          { type: 'url', url: 'https://example.com/scene.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          media: [
            {
              type: 'reference_video',
              url: 'https://example.com/character.mp4',
            },
            { type: 'reference_image', url: 'https://example.com/scene.png' },
          ],
        },
      });
    });

    it('should send file image refs as base64 data URIs', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });
      const imageData = new Uint8Array([137, 80, 78, 71]); // PNG magic bytes

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'file', data: imageData, mediaType: 'image/png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          media: [
            {
              type: 'reference_image',
              url: 'data:image/png;base64,iVBORw==',
            },
          ],
        },
      });
    });

    it('should warn and skip non-URL video refs', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'file',
            data: new Uint8Array([0, 0, 0, 24]),
            mediaType: 'video/mp4',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('media');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      );
    });

    it('should include frameImages first_frame in media', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            image: {
              type: 'url',
              url: 'https://example.com/opening-frame.png',
            },
            frameType: 'first_frame',
          },
        ],
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          media: [
            {
              type: 'reference_image',
              url: 'https://example.com/character.png',
            },
            {
              type: 'first_frame',
              url: 'https://example.com/opening-frame.png',
            },
          ],
        },
      });
    });

    it('should send resolution tier and ratio instead of size', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1920x1080',
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: {
          resolution: '1080P',
          ratio: '16:9',
        },
      });
      expect(body.parameters).not.toHaveProperty('size');
    });

    it('should warn and skip unsupported resolutions', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        resolution: '832x480',
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('resolution');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should warn and skip the audio option', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        generateAudio: true,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('audio');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'generateAudio',
        }),
      );
    });

    it('should map aspectRatio to ratio without warning', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        aspectRatio: '9:16',
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { ratio: '9:16' },
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'aspectRatio' }),
      );
    });

    it('should prefer providerOptions ratio over aspectRatio', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        aspectRatio: '9:16',
        providerOptions: {
          alibaba: {
            ratio: '16:9',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { ratio: '16:9' },
      });
    });

    it('should use providerOptions.alibaba.media as override with reference_voice', async () => {
      const model = createModel({ modelId: 'wan2.7-r2v-2026-06-12' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/ignored.png' },
        ],
        providerOptions: {
          alibaba: {
            media: [
              {
                type: 'reference_video',
                url: 'https://example.com/character.mp4',
                referenceVoice: 'https://example.com/voice.mp3',
              },
              {
                type: 'first_frame',
                url: 'https://example.com/opening-frame.png',
              },
            ],
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.7-r2v-2026-06-12',
        input: {
          media: [
            {
              type: 'reference_video',
              url: 'https://example.com/character.mp4',
              reference_voice: 'https://example.com/voice.mp3',
            },
            {
              type: 'first_frame',
              url: 'https://example.com/opening-frame.png',
            },
          ],
        },
      });
    });

    it('should keep the legacy reference_urls protocol for wan2.6 models', async () => {
      const model = createModel({ modelId: 'wan2.6-r2v' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toHaveProperty('reference_urls');
      expect(body.input).not.toHaveProperty('media');
    });
  });

  describe('doGenerate - text-to-video (wan2.7)', () => {
    it('should send resolution tier and ratio instead of size', async () => {
      const model = createModel({ modelId: 'wan2.7-t2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.7-t2v',
        input: { prompt },
        parameters: {
          resolution: '1080P',
          ratio: '16:9',
        },
      });
      expect(body.parameters).not.toHaveProperty('size');
    });

    it('should map aspectRatio to ratio without warning', async () => {
      const model = createModel({ modelId: 'wan2.7-t2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        aspectRatio: '9:16',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { ratio: '9:16' },
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'aspectRatio' }),
      );
    });

    it('should warn and skip the shotType option', async () => {
      const model = createModel({ modelId: 'wan2.7-t2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            shotType: 'multi',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('shot_type');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'shotType',
        }),
      );
    });

    it('should warn and skip the audio option', async () => {
      const model = createModel({ modelId: 'wan2.7-t2v' });

      const result = await model.doGenerate({
        ...defaultOptions,
        generateAudio: true,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('audio');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'generateAudio',
        }),
      );
    });

    it('should still send audio_url', async () => {
      const model = createModel({ modelId: 'wan2.7-t2v-2026-06-12' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            audioUrl: 'https://example.com/soundtrack.mp3',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan2.7-t2v-2026-06-12',
        input: {
          audio_url: 'https://example.com/soundtrack.mp3',
        },
      });
    });

    it('should keep the legacy size parameter for wan2.6-t2v', async () => {
      const model = createModel({ modelId: 'wan2.6-t2v' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '1920x1080',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ size: '1920*1080' });
      expect(body.parameters).not.toHaveProperty('ratio');
    });
  });

  describe('doGenerate - wan3 (all-in-one)', () => {
    // wan3 ships one id for every mode, so the request's own media — not the
    // model id — decides text- vs image- vs reference-to-video.
    it('should send a bare prompt with no media for text-to-video', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({ ...defaultOptions });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'wan3.0-video',
        input: { prompt },
      });
      expect(body.input).not.toHaveProperty('media');
      expect(body.input).not.toHaveProperty('img_url');
    });

    it('should carry the start image in input.media instead of img_url', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        image: { type: 'url', url: 'https://example.com/first.jpg' },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [{ type: 'first_frame', url: 'https://example.com/first.jpg' }],
      });
      expect(body.input).not.toHaveProperty('img_url');
    });

    it('should send both frame images without warning', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            frameType: 'first_frame',
            image: { type: 'url', url: 'https://example.com/first.jpg' },
          },
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/last.jpg' },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          { type: 'first_frame', url: 'https://example.com/first.jpg' },
          { type: 'last_frame', url: 'https://example.com/last.jpg' },
        ],
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'frameImages' }),
      );
    });

    it('should map inputReferences to media without a dedicated r2v id', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/ref.jpg' },
          { type: 'url', url: 'https://example.com/ref.mp4' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          { type: 'reference_image', url: 'https://example.com/ref.jpg' },
          { type: 'reference_video', url: 'https://example.com/ref.mp4' },
        ],
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'inputReferences' }),
      );
    });

    it('should send resolution tiers, including 480P', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        resolution: '832x480',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({ parameters: { resolution: '480P' } });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'resolution' }),
      );
    });

    it('should warn on a resolution outside the three tiers', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        resolution: '3840x2160',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('resolution');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
        }),
      );
    });

    it('should send the audio toggle, adaptive ratio, and smart duration', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        generateAudio: false,
        duration: -1,
        providerOptions: {
          alibaba: {
            ratio: 'adaptive',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        parameters: { audio: false, ratio: 'adaptive', duration: -1 },
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'generateAudio' }),
      );
    });

    it('should pass through wan3-only media types from providerOptions', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
            media: [
              {
                type: 'reference_audio',
                url: 'https://example.com/voice.mp3',
              },
              { type: 'file', url: 'https://example.com/deck.pdf' },
              { type: 'link', url: 'https://example.com/article' },
            ],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          { type: 'reference_audio', url: 'https://example.com/voice.mp3' },
          { type: 'file', url: 'https://example.com/deck.pdf' },
          { type: 'link', url: 'https://example.com/article' },
        ],
      });
    });

    it('should map inputReferences to typed media, including audio', async () => {
      const result = await createModel({ modelId: 'happywan' }).doGenerate({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/cast',
            mediaType: 'image/png',
          },
          {
            type: 'url',
            url: 'https://example.com/scene',
            mediaType: 'video/mp4',
          },
          {
            type: 'url',
            url: 'https://example.com/voice',
            mediaType: 'audio/mpeg',
          },
          { type: 'url', url: 'https://example.com/theme.wav?sig=1' },
          { type: 'file', mediaType: 'audio/wav', data: 'UklGRg==' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input.media).toStrictEqual([
        { type: 'reference_image', url: 'https://example.com/cast' },
        { type: 'reference_video', url: 'https://example.com/scene' },
        { type: 'reference_audio', url: 'https://example.com/voice' },
        {
          type: 'reference_audio',
          url: 'https://example.com/theme.wav?sig=1',
        },
        { type: 'reference_audio', url: 'data:audio/wav;base64,UklGRg==' },
      ]);
      expect(result.warnings).toStrictEqual([]);
    });

    it('should skip audio references on wan2.7, which does not take them', async () => {
      const result = await createModel({ modelId: 'wan2.7-r2v' }).doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/ref.jpg' },
          { type: 'url', url: 'https://example.com/voice.mp3' },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input.media).toStrictEqual([
        { type: 'reference_image', url: 'https://example.com/ref.jpg' },
      ]);
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      );
    });

    it('should send the task type, last frame, and output format options', async () => {
      await createModel({ modelId: 'happywan' }).doGenerate({
        ...defaultOptions,
        duration: -1,
        inputReferences: [{ type: 'url', url: 'https://example.com/clip.mp4' }],
        providerOptions: {
          alibaba: {
            ...defaultProviderOptions.alibaba,
            ratio: 'adaptive',
            referenceTaskType: 'edit',
            returnLastFrame: true,
            outputFormat: 'mov',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toStrictEqual({
        duration: -1,
        ratio: 'adaptive',
        reference_task_type: 'edit',
        return_last_frame: true,
        output_format: 'mov',
      });
    });

    it('should accept the 21:9 ratio', async () => {
      await createModel({ modelId: 'happywan-prime' }).doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: { ...defaultProviderOptions.alibaba, ratio: '21:9' },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters.ratio).toBe('21:9');
    });

    it('should warn about wan3-only options on older models', async () => {
      const result = await createModel({ modelId: 'wan2.7-t2v' }).doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            ...defaultProviderOptions.alibaba,
            referenceTaskType: 'extend',
            returnLastFrame: true,
            outputFormat: 'mov',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('reference_task_type');
      expect(body.parameters).not.toHaveProperty('return_last_frame');
      expect(body.parameters).not.toHaveProperty('output_format');
      for (const feature of [
        'referenceTaskType',
        'returnLastFrame',
        'outputFormat',
      ]) {
        expect(result.warnings).toContainEqual(
          expect.objectContaining({ type: 'unsupported', feature }),
        );
      }
    });

    it('should return the last frame URL and the mov media type', async () => {
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: {
          ...succeededTaskResponse,
          output: {
            ...succeededTaskResponse.output,
            video_url: 'https://dashscope-result.oss.aliyuncs.com/out.mov',
            last_frame_url:
              'https://dashscope-result.oss.aliyuncs.com/last.jpg',
          },
          usage: { ...succeededTaskResponse.usage, output_format: 'mov' },
        },
      };

      const result = await createModel({ modelId: 'happywan' }).doGenerate(
        defaultOptions,
      );

      expect(result.videos).toStrictEqual([
        {
          type: 'url',
          url: 'https://dashscope-result.oss.aliyuncs.com/out.mov',
          mediaType: 'video/quicktime',
        },
      ]);
      expect(result.providerMetadata?.alibaba.lastFrameUrl).toBe(
        'https://dashscope-result.oss.aliyuncs.com/last.jpg',
      );

      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: succeededTaskResponse,
      };
    });

    it('should warn about shotType, which wan3 dropped', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            shotType: 'multi',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).not.toHaveProperty('shot_type');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'shotType',
        }),
      );
    });

    it('should prefer frameImages first_frame over the legacy image option', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        image: { type: 'url', url: 'https://example.com/legacy.jpg' },
        frameImages: [
          {
            frameType: 'first_frame',
            image: { type: 'url', url: 'https://example.com/first.jpg' },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [{ type: 'first_frame', url: 'https://example.com/first.jpg' }],
      });
    });

    it('should send last_frame alone without warning', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        frameImages: [
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/last.jpg' },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [{ type: 'last_frame', url: 'https://example.com/last.jpg' }],
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'frameImages' }),
      );
    });

    it('should combine inputReferences with first and last frames', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/character.png' },
          { type: 'url', url: 'https://example.com/role.mp4' },
        ],
        frameImages: [
          {
            frameType: 'first_frame',
            image: { type: 'url', url: 'https://example.com/first.jpg' },
          },
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/last.jpg' },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          {
            type: 'reference_image',
            url: 'https://example.com/character.png',
          },
          { type: 'reference_video', url: 'https://example.com/role.mp4' },
          { type: 'first_frame', url: 'https://example.com/first.jpg' },
          { type: 'last_frame', url: 'https://example.com/last.jpg' },
        ],
      });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'frameImages' }),
      );
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'inputReferences' }),
      );
    });

    it.each([
      ['1280x720', '720P'],
      ['1920x1080', '1080P'],
      ['720x1280', '720P'],
      ['832x480', '480P'],
    ] as const)('should map resolution %s to %s', async (resolution, tier) => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        resolution,
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ resolution: tier });
      expect(body.parameters).not.toHaveProperty('size');
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'resolution' }),
      );
    });

    it('should derive a supported ratio from the resolution', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        resolution: '720x1280',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({
        resolution: '720P',
        ratio: '9:16',
      });
    });

    it('should map aspectRatio, including adaptive, without warning', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        aspectRatio: 'adaptive',
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ ratio: 'adaptive' });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'aspectRatio' }),
      );
    });

    it('should prefer providerOptions.alibaba.ratio over aspectRatio', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        aspectRatio: '9:16',
        providerOptions: {
          alibaba: {
            ratio: '1:1',
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ ratio: '1:1' });
    });

    it('should let generateAudio override the legacy audio option', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        generateAudio: false,
        providerOptions: {
          alibaba: {
            audio: true,
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ audio: false });
      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'generateAudio' }),
      );
    });

    it('should send the legacy audio option when generateAudio is omitted', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        providerOptions: {
          alibaba: {
            audio: false,
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.parameters).toMatchObject({ audio: false });
    });

    it('should still send audio_url, prompt rewrite, watermark, and seed', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        seed: 42,
        duration: 8,
        providerOptions: {
          alibaba: {
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
            audioUrl: 'https://example.com/soundtrack.mp3',
            negativePrompt: 'blurry, low quality',
            promptExtend: false,
            watermark: true,
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        input: {
          prompt,
          audio_url: 'https://example.com/soundtrack.mp3',
          negative_prompt: 'blurry, low quality',
        },
        parameters: {
          seed: 42,
          duration: 8,
          prompt_extend: false,
          watermark: true,
        },
      });
    });

    it('should send file images as data URIs for frames and references', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });
      const imageData = new Uint8Array([137, 80, 78, 71]);

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'file', data: imageData, mediaType: 'image/png' },
        ],
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'file',
              data: imageData,
              mediaType: 'image/png',
            },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          {
            type: 'reference_image',
            url: 'data:image/png;base64,iVBORw==',
          },
          {
            type: 'first_frame',
            url: 'data:image/png;base64,iVBORw==',
          },
        ],
      });
    });

    it('should warn and skip non-URL video references', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          {
            type: 'file',
            data: new Uint8Array([0, 0, 0, 24]),
            mediaType: 'video/mp4',
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).not.toHaveProperty('media');
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'inputReferences',
        }),
      );
    });

    it('should use providerOptions.alibaba.media as an override', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      await model.doGenerate({
        ...defaultOptions,
        inputReferences: [
          { type: 'url', url: 'https://example.com/ignored.png' },
        ],
        frameImages: [
          {
            frameType: 'first_frame',
            image: {
              type: 'url',
              url: 'https://example.com/ignored-first.jpg',
            },
          },
        ],
        providerOptions: {
          alibaba: {
            pollIntervalMs: 10,
            pollTimeoutMs: 5000,
            media: [
              {
                type: 'reference_video',
                url: 'https://example.com/character.mp4',
                referenceVoice: 'https://example.com/voice.mp3',
              },
              {
                type: 'last_frame',
                url: 'https://example.com/closing.png',
              },
            ],
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.input).toMatchObject({
        media: [
          {
            type: 'reference_video',
            url: 'https://example.com/character.mp4',
            reference_voice: 'https://example.com/voice.mp3',
          },
          { type: 'last_frame', url: 'https://example.com/closing.png' },
        ],
      });
    });

    it('should still warn about unsupported fps and n > 1', async () => {
      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({
        ...defaultOptions,
        fps: 24,
        n: 3,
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
          feature: 'n',
        }),
      );
    });
  });

  describe('doGenerate - resolution tier letter case', () => {
    // Tier names are not part of the typed WIDTHxHEIGHT option, but untyped
    // callers pass them (or other values), and the adapter forwards them.
    const asResolution = (value: string | number) =>
      value as unknown as `${number}x${number}`;

    const createRequestBodies = async () =>
      Promise.all(
        server.calls
          .filter(call => call.requestUrl === CREATE_URL)
          .map(call => call.requestBodyJson),
      );

    it.each([
      ['wan2.6-i2v', '720p', '720P'],
      ['wan2.6-i2v', '1080p', '1080P'],
      ['wan2.7-t2v', '720p', '720P'],
      ['wan2.7-t2v', '1080p', '1080P'],
      ['wan3.0-video', '480p', '480P'],
      ['wan3.0-video', '720p', '720P'],
      ['wan3.0-video', '1080p', '1080P'],
    ])(
      'should send %s tier %s exactly as %s',
      async (modelId, lowercase, uppercase) => {
        const model = createModel({ modelId });

        const lowercaseResult = await model.doGenerate({
          ...defaultOptions,
          resolution: asResolution(lowercase),
        });
        const uppercaseResult = await model.doGenerate({
          ...defaultOptions,
          resolution: asResolution(uppercase),
        });

        const [lowercaseBody, uppercaseBody] = await createRequestBodies();
        expect(lowercaseBody.parameters.resolution).toBe(uppercase);
        expect(lowercaseBody).toEqual(uppercaseBody);
        expect(lowercaseResult.warnings).toEqual(uppercaseResult.warnings);
        expect(lowercaseResult.warnings).not.toContainEqual(
          expect.objectContaining({ feature: 'resolution' }),
        );
      },
    );

    it.each([
      ['wan2.7-t2v', '480p'],
      ['wan2.7-t2v', '4k'],
      ['wan2.7-t2v', '832x480'],
      ['wan3.0-video', '4k'],
    ])(
      'should still warn on and drop the unsupported %s resolution %s',
      async (modelId, resolution) => {
        const model = createModel({ modelId });

        const result = await model.doGenerate({
          ...defaultOptions,
          resolution: asResolution(resolution),
        });

        const [body] = await createRequestBodies();
        expect(body.parameters).not.toHaveProperty('resolution');
        expect(result.warnings).toContainEqual(
          expect.objectContaining({
            type: 'unsupported',
            feature: 'resolution',
            details: expect.stringContaining(
              `The resolution "${resolution}" was ignored.`,
            ),
          }),
        );
      },
    );

    it.each(['480p', '4k'])(
      'should send the unsupported I2V resolution %s as given',
      async resolution => {
        const model = createModel({ modelId: 'wan2.6-i2v' });

        await model.doGenerate({
          ...defaultOptions,
          resolution: asResolution(resolution),
        });

        const [body] = await createRequestBodies();
        expect(body.parameters).toMatchObject({ resolution });
      },
    );

    it.each([
      ['constructor', {}],
      ['toString', {}],
      ['__proto__', { resolution: {} }],
      [720, { resolution: 720 }],
    ] as const)(
      'should leave the non-tier I2V resolution %s as before',
      async (resolution, parameters) => {
        const model = createModel({ modelId: 'wan2.6-i2v' });

        const result = await model.doGenerate({
          ...defaultOptions,
          image: { type: 'url', url: 'https://example.com/image.jpg' },
          resolution: asResolution(resolution),
        });

        const [body] = await createRequestBodies();
        expect(body.parameters).toEqual(parameters);
        expect(result.warnings).toEqual([]);
      },
    );

    it.each([
      [
        'wan2.7-t2v',
        'constructor',
        'wan2.7 models only support the 720P, 1080P',
      ],
      ['wan2.7-t2v', 'toString', 'wan2.7 models only support the 720P, 1080P'],
      ['wan2.7-t2v', '__proto__', 'wan2.7 models only support the 720P, 1080P'],
      ['wan2.7-i2v', 720, 'wan2.7 models only support the 720P, 1080P'],
      [
        'wan3.0-video',
        'constructor',
        'wan3 models only support the 480P, 720P, 1080P',
      ],
      [
        'wan3.0-video',
        '__proto__',
        'wan3 models only support the 480P, 720P, 1080P',
      ],
    ] as const)(
      'should still warn on and drop the non-tier %s resolution %s',
      async (modelId, resolution, supported) => {
        const model = createModel({ modelId });

        const result = await model.doGenerate({
          ...defaultOptions,
          image: modelId.includes('-i2v')
            ? { type: 'url', url: 'https://example.com/image.jpg' }
            : undefined,
          resolution: asResolution(resolution),
        });

        const [body] = await createRequestBodies();
        expect(body.parameters).toEqual({});
        expect(result.warnings).toEqual([
          {
            type: 'unsupported',
            feature: 'resolution',
            details: `${supported} resolution tiers. The resolution "${resolution}" was ignored.`,
          },
        ]);
      },
    );
  });

  describe('headers', () => {
    it('should send X-DashScope-Async header on task creation', async () => {
      const model = createModel();

      await model.doGenerate({ ...defaultOptions });

      expect(server.calls[0].requestHeaders).toMatchObject({
        'x-dashscope-async': 'enable',
      });
    });

    it('should send Authorization header', async () => {
      const model = createModel();

      await model.doGenerate({ ...defaultOptions });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
      });
    });

    it('should pass custom headers', async () => {
      const model = createModel({
        headers: {
          Authorization: 'Bearer custom-key',
          'X-Custom': 'value',
        },
      });

      await model.doGenerate({
        ...defaultOptions,
        headers: { 'X-Request-Header': 'request-value' },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer custom-key',
        'x-custom': 'value',
        'x-request-header': 'request-value',
      });
    });

    it('should not send X-DashScope-Async header on polling requests', async () => {
      const model = createModel();

      await model.doGenerate({ ...defaultOptions });

      // calls[0] = task creation, calls[1] = polling
      expect(server.calls[1].requestHeaders).not.toHaveProperty(
        'x-dashscope-async',
      );
    });
  });

  describe('warnings', () => {
    it('should warn about unsupported aspectRatio', async () => {
      const model = createModel();

      const result = await model.doGenerate({
        ...defaultOptions,
        aspectRatio: '16:9',
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      );
    });

    it('should warn about unsupported fps', async () => {
      const model = createModel();

      const result = await model.doGenerate({
        ...defaultOptions,
        fps: 30,
      });

      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'fps',
        }),
      );
    });

    it('should warn when n > 1', async () => {
      const model = createModel();

      const result = await model.doGenerate({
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

      const result = await model.doGenerate({
        ...defaultOptions,
        n: 1,
      });

      expect(result.warnings).not.toContainEqual(
        expect.objectContaining({ feature: 'n' }),
      );
    });

    it('should return empty warnings for supported features', async () => {
      const model = createModel();

      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.warnings).toStrictEqual([]);
    });
  });

  describe('response', () => {
    it('should return video with correct URL and media type', async () => {
      const model = createModel();

      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.videos).toHaveLength(1);
      expect(result.videos[0]).toStrictEqual({
        type: 'url',
        url: 'https://dashscope-result.oss.aliyuncs.com/output/video-001.mp4',
        mediaType: 'video/mp4',
      });
    });

    it('should include timestamp, modelId, and headers in response', async () => {
      const testDate = new Date('2024-01-01T00:00:00Z');
      const model = createModel({ currentDate: () => testDate });

      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.response).toStrictEqual({
        timestamp: testDate,
        modelId: 'wan2.6-t2v',
        headers: expect.any(Object),
      });
    });
  });

  describe('providerMetadata', () => {
    it('should include taskId, videoUrl, actualPrompt, and usage', async () => {
      const model = createModel();

      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.providerMetadata).toStrictEqual({
        alibaba: {
          taskId: 'task-abc-123',
          videoUrl:
            'https://dashscope-result.oss.aliyuncs.com/output/video-001.mp4',
          actualPrompt: 'An enhanced prompt with more cinematic details',
          usage: {
            duration: 5.0,
            outputVideoDuration: 5,
            resolution: 1080,
            size: '1920x1080',
          },
        },
      });
    });

    it('should surface wan3 usage facts when the task reports them', async () => {
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: {
          ...succeededTaskResponse,
          usage: {
            duration: 12,
            output_video_duration: 8,
            input_video_duration: 4,
            fps: 24,
            SR: 720,
            size: '1280x720',
            ratio: '16:9',
          },
        },
      };

      const model = createModel({ modelId: 'wan3.0-video' });

      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.providerMetadata?.alibaba.usage).toStrictEqual({
        duration: 12,
        outputVideoDuration: 8,
        inputVideoDuration: 4,
        fps: 24,
        resolution: 720,
        size: '1280x720',
        ratio: '16:9',
      });

      // Reset
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: succeededTaskResponse,
      };
    });
  });

  describe('error handling', () => {
    it('should throw when no task_id is returned', async () => {
      server.urls[CREATE_URL].response = {
        type: 'json-value',
        body: { output: null, request_id: 'req-003' },
      };

      const model = createModel();

      await expect(model.doGenerate({ ...defaultOptions })).rejects.toThrow(
        'No task_id',
      );

      // Reset
      server.urls[CREATE_URL].response = {
        type: 'json-value',
        body: createTaskResponse,
      };
    });

    it('should throw when task status is FAILED', async () => {
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: {
          output: {
            task_id: 'task-abc-123',
            task_status: 'FAILED',
            message: 'Content policy violation',
          },
          request_id: 'req-004',
        },
      };

      const model = createModel();

      await expect(model.doGenerate({ ...defaultOptions })).rejects.toThrow(
        /failed/i,
      );

      // Reset
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: succeededTaskResponse,
      };
    });

    it('should throw when task status is CANCELED', async () => {
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: {
          output: {
            task_id: 'task-abc-123',
            task_status: 'CANCELED',
          },
          request_id: 'req-005',
        },
      };

      const model = createModel();

      await expect(model.doGenerate({ ...defaultOptions })).rejects.toThrow(
        /canceled/i,
      );

      // Reset
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: succeededTaskResponse,
      };
    });

    it('should throw when no video URL in succeeded response', async () => {
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: {
          output: {
            task_id: 'task-abc-123',
            task_status: 'SUCCEEDED',
            video_url: null,
          },
          request_id: 'req-006',
        },
      };

      const model = createModel();

      await expect(model.doGenerate({ ...defaultOptions })).rejects.toThrow(
        'No video URL',
      );

      // Reset
      server.urls[TASK_URL].response = {
        type: 'json-value',
        body: succeededTaskResponse,
      };
    });
  });

  describe('polling', () => {
    it('should poll until SUCCEEDED status', async () => {
      const originalResponse = server.urls[TASK_URL].response;

      server.urls[TASK_URL].response = ({ callNumber }) => {
        if (callNumber < 3) {
          return {
            type: 'json-value' as const,
            body: {
              output: {
                task_id: 'task-abc-123',
                task_status: callNumber === 1 ? 'PENDING' : 'RUNNING',
              },
              request_id: `req-poll-${callNumber}`,
            },
          };
        }
        return {
          type: 'json-value' as const,
          body: succeededTaskResponse,
        };
      };

      const model = createModel();
      const result = await model.doGenerate({ ...defaultOptions });

      expect(result.videos).toHaveLength(1);

      // Reset
      server.urls[TASK_URL].response = originalResponse;
    });
  });
});
