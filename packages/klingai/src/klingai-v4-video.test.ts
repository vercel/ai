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
  providerOptions: {
    klingai: {
      pollIntervalMs: 1,
    },
  },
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
    [`${TEST_BASE_URL}/v1/videos/text2video/legacy-123`]: {
      response: {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: {
            task_id: 'legacy-123',
            task_status: 'succeed',
            task_result: {
              videos: [
                {
                  id: 'vid-legacy',
                  url: 'https://cdn.klingai.example/legacy.mp4',
                  duration: '5',
                },
              ],
            },
          },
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
    [`${TEST_BASE_URL}/v1/videos/image2video/legacy-i2v-123`]: {
      response: {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          data: {
            task_id: 'legacy-i2v-123',
            task_status: 'succeed',
            task_result: {
              videos: [
                {
                  id: 'vid-legacy-i2v',
                  url: 'https://cdn.klingai.example/legacy-i2v.mp4',
                  duration: '5',
                },
              ],
            },
          },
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

  it('routes text-only prompts to /text-to-video/kling-4.0 and polls /tasks?task_ids=...', async () => {
    const model = createModel();

    const result = await model.doGenerate({
      ...baseOptions,
      duration: 8,
      resolution: '3840x2160',
      aspectRatio: '16:9',
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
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
        external_task_id: 'ext-v4-1',
        watermark_info: { enabled: true },
      },
    });
    expect(server.calls[1].requestUrl).toBe(
      `${TEST_BASE_URL}/tasks?task_ids=v4-task-987`,
    );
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
            watermarkUrl: 'https://cdn.klingai.example/output/video-4.0-wm.mp4',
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
  });

  it('routes keyframes without aspectRatio to /image-to-video/kling-4.0', async () => {
    const model = createModel();

    await model.doGenerate({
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

  it('routes Omni inputs (reference images, videos, elements) to /omni-video/kling-4.0', async () => {
    const model = createModel();

    await model.doGenerate({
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
          pollIntervalMs: 1,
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

  it('routes kling-4.0-flash and does not forward unknown keys', async () => {
    const model = createModel({ modelId: 'kling-4.0-flash' });

    const result = await model.doGenerate({
      ...baseOptions,
      resolution: '1920x1080',
      duration: 5,
      generateAudio: false,
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
          mode: 'pro',
          dynamicRange: 'hdr',
          settings: { dynamic_range: 'hdr' },
        },
      },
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
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        type: 'unsupported',
        feature: 'generateAudio',
      }),
    );
  });

  it('throws KLINGAI_VIDEO_GENERATION_FAILED when task fails', async () => {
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
    await expect(model.doGenerate({ ...baseOptions })).rejects.toThrow(
      'Content moderation failed',
    );
  });

  it('validates redirects on v4 task polling', async () => {
    const fetch: FetchFunction = async url => {
      if (url.toString().includes('/text-to-video/kling-4.0')) {
        return new Response(JSON.stringify(createV4TaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'http://169.254.169.254/latest/meta-data/',
        },
      });
    };

    const model = createModel({
      baseURL: 'http://localhost:3000',
      fetch,
    });

    await expect(model.doGenerate({ ...baseOptions })).rejects.toBeInstanceOf(
      DownloadError,
    );
  });

  it('polls pending statuses until succeeded', async () => {
    let pollCount = 0;
    const fetch: FetchFunction = async url => {
      if (url.toString().includes('/text-to-video/kling-4.0')) {
        return new Response(JSON.stringify(createV4TaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      pollCount++;
      const body =
        pollCount < 3
          ? {
              code: 0,
              message: 'SUCCEED',
              data: [
                {
                  id: 'v4-task-987',
                  status: pollCount === 1 ? 'submitted' : 'processing',
                },
              ],
            }
          : succeededV4TaskResponse;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const model = createModel({ fetch });
    const result = await model.doGenerate({ ...baseOptions });
    expect(pollCount).toBe(3);
    expect(result.videos).toHaveLength(1);
  });

  it('includes taskId when v4 polling times out', async () => {
    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [{ id: 'v4-task-987', status: 'processing' }],
      },
    };

    const model = createModel();
    await expect(
      model.doGenerate({
        ...baseOptions,
        providerOptions: {
          klingai: { pollIntervalMs: 5, pollTimeoutMs: 15 },
        },
      }),
    ).rejects.toMatchObject({
      name: 'KLINGAI_VIDEO_GENERATION_TIMEOUT',
      message: expect.stringMatching(/v4-task-987.*timed out/),
    });
  });

  it('aborts v4 polling when caller abortSignal fires without reporting a timeout', async () => {
    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [{ id: 'v4-task-987', status: 'processing' }],
      },
    };

    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('caller cancelled')), 10);

    const model = createModel();
    let caught: unknown;
    try {
      await model.doGenerate({
        ...baseOptions,
        abortSignal: controller.signal,
        providerOptions: {
          klingai: { pollIntervalMs: 50, pollTimeoutMs: 5000 },
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeDefined();
    expect((caught as { name?: string }).name).not.toBe(
      'KLINGAI_VIDEO_GENERATION_TIMEOUT',
    );
  });

  it('tolerates brief missing-task lag and fails after consecutive misses, non-zero code, HTTP 500, or unexpected status', async () => {
    let lagPollCount = 0;
    const lagFetch: FetchFunction = async url => {
      if (url.toString().includes('/text-to-video/kling-4.0')) {
        return new Response(JSON.stringify(createV4TaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      lagPollCount++;
      const body =
        lagPollCount <= 2
          ? { code: 0, message: 'SUCCEED', data: [] }
          : succeededV4TaskResponse;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const lagModel = createModel({ fetch: lagFetch });
    const lagResult = await lagModel.doGenerate({ ...baseOptions });
    expect(lagPollCount).toBe(3);
    expect(lagResult.videos).toHaveLength(1);

    const model = createModel();

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: { code: 1201, message: 'Internal error', data: [] },
    };
    await expect(model.doGenerate({ ...baseOptions })).rejects.toMatchObject({
      name: 'KLINGAI_VIDEO_GENERATION_FAILED',
      message: expect.stringMatching(/v4-task-987.*1201/),
    });

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [{ id: 'other-task', status: 'succeeded' }],
      },
    };
    await expect(model.doGenerate({ ...baseOptions })).rejects.toMatchObject({
      name: 'KLINGAI_VIDEO_GENERATION_FAILED',
      message: expect.stringMatching(/v4-task-987.*not found/),
    });

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [{ id: 'v4-task-987', status: 'cancelled' }],
      },
    };
    await expect(model.doGenerate({ ...baseOptions })).rejects.toMatchObject({
      name: 'KLINGAI_VIDEO_GENERATION_FAILED',
      message: expect.stringMatching(
        /Unexpected status "cancelled".*v4-task-987/,
      ),
    });

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'error',
      status: 500,
      body: JSON.stringify({ code: 500, message: 'Upstream failure' }),
    };
    await expect(model.doGenerate({ ...baseOptions })).rejects.toMatchObject({
      name: 'AI_APICallError',
      statusCode: 500,
    });
  });

  it('does not misreport a real polling failure as a timeout when pollTimeoutMs elapses', async () => {
    const slowFailFetch: FetchFunction = async url => {
      if (url.toString().includes('/text-to-video/kling-4.0')) {
        return new Response(JSON.stringify(createV4TaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      await new Promise(resolve => setTimeout(resolve, 25));
      return new Response(
        JSON.stringify({
          code: 0,
          message: 'SUCCEED',
          data: [
            {
              id: 'v4-task-987',
              status: 'failed',
              message: 'Provider rejected prompt',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const model = createModel({ fetch: slowFailFetch });
    await expect(
      model.doGenerate({
        ...baseOptions,
        providerOptions: {
          klingai: { pollIntervalMs: 1, pollTimeoutMs: 5 },
        },
      }),
    ).rejects.toMatchObject({
      name: 'KLINGAI_VIDEO_GENERATION_FAILED',
      message: expect.stringContaining('Provider rejected prompt'),
    });
  });

  it('omits id from first_frame on kling-4.0-flash image-to-video and warns on last_frame, imageTail, and middle_frame', async () => {
    const model = createModel({ modelId: 'kling-4.0-flash' });

    const r1 = await model.doGenerate({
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
    expect(r1.warnings).toStrictEqual([]);

    const r2 = await model.doGenerate({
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
    expect(r2.warnings).toContainEqual(
      expect.objectContaining({ type: 'unsupported', feature: 'frameImages' }),
    );
    expect(await server.calls[2].requestBodyJson).toStrictEqual({
      contents: [
        { type: 'prompt', text: baseOptions.prompt },
        { type: 'first_frame', url: 'https://example.com/start.png' },
      ],
    });

    const r3 = await model.doGenerate({
      ...baseOptions,
      image: {
        type: 'url',
        url: 'https://example.com/start.png',
        mediaType: 'image/png',
      },
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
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

    const r4 = await model.doGenerate({
      ...baseOptions,
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
          contents: [
            { type: 'prompt', text: 'Flash prompt' },
            { type: 'first_frame', url: 'https://example.com/start.png' },
            { type: 'middle_frame', url: 'https://example.com/mid.png' },
            { type: 'last_frame', url: 'https://example.com/end.png' },
          ],
        },
      },
    });
    expect(r4.warnings).toHaveLength(2);
    expect(await server.calls[6].requestBodyJson).toStrictEqual({
      contents: [
        { type: 'prompt', text: 'Flash prompt' },
        { type: 'first_frame', url: 'https://example.com/start.png' },
      ],
    });
  });

  it('routes top-level aspectRatio "adaptive" to /omni-video without dropping it', async () => {
    const model = createModel();

    const result = await model.doGenerate({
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

  it('supports explicit contents, T2V contents prompt precedence, callbackUrl, and validates aspectRatio', async () => {
    const model = createModel();

    await model.doGenerate({
      ...baseOptions,
      prompt: 'top-level prompt',
      aspectRatio: '3:2',
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
          endpoint: 'text-to-video',
          contents: [{ type: 'prompt', text: 'explicit contents prompt' }],
          callbackUrl: 'https://example.com/hook',
          externalTaskId: 'ext-1',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      prompt: 'explicit contents prompt',
      options: {
        callback_url: 'https://example.com/hook',
        external_task_id: 'ext-1',
      },
    });
  });

  it('routes future v4+ model IDs (e.g. kling-4.5) and throws NoSuchModelError before option validation for unknown models', async () => {
    const futureModel = createModel({ modelId: 'kling-4.5' });
    await futureModel.doGenerate({ ...baseOptions });
    expect(server.calls[0].requestUrl).toBe(
      `${TEST_BASE_URL}/text-to-video/kling-4.5`,
    );

    const imageModelAsVideo = createModel({ modelId: 'kling-image-4.0' });
    await expect(
      imageModelAsVideo.doGenerate({
        ...baseOptions,
        providerOptions: {
          klingai: { resolution: 'not-a-valid-enum' },
        },
      }),
    ).rejects.toThrow(/No such videoModel/);
  });

  it('preserves legacy passthrough options on legacy v1-v3 models', async () => {
    const model = createModel({ modelId: 'kling-v3.0-t2v' });
    await model.doGenerate({
      ...baseOptions,
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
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

  describe('kling-4.5-preview', () => {
    it('routes T2V with 480p/1080p resolutions, adaptive aspectRatio, duration 45, and promptMode without warnings', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const draftResult = await model.doGenerate({
        ...baseOptions,
        resolution: '848x480',
        aspectRatio: 'adaptive',
        duration: 45,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            promptMode: 'director',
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
          prompt_mode: 'director',
          aspect_ratio: 'adaptive',
        },
      });
      expect(draftResult.warnings).toStrictEqual([]);

      const hdResult = await model.doGenerate({
        ...baseOptions,
        aspectRatio: '16:9',
        duration: 30,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            resolution: '1080p',
            promptMode: 'precision',
          },
        },
      });

      expect(server.calls[2].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[2].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
        settings: {
          resolution: '1080p',
          duration: 30,
          prompt_mode: 'precision',
          aspect_ratio: '16:9',
        },
      });
      expect(hdResult.warnings).toStrictEqual([]);

      const unsupportedResResult = await model.doGenerate({
        ...baseOptions,
        resolution: '1280x720',
      });

      expect(unsupportedResResult.warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'resolution',
          details: expect.stringContaining('480p, 1080p'),
        }),
      );
      expect(await server.calls[4].requestBodyJson).toStrictEqual({
        prompt: baseOptions.prompt,
      });
    });

    it('keeps existing adaptive aspectRatio warning on explicit kling-4.0 text-to-video', async () => {
      const model = createModel({ modelId: 'kling-4.0' });

      const result = await model.doGenerate({
        ...baseOptions,
        aspectRatio: 'adaptive',
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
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

    it('routes I2V with first_frame and first_frame+last_frame, and keeps I2V with aspectRatio warning instead of routing to Omni', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const r1 = await model.doGenerate({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        duration: 15,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            resolution: '480p',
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
          resolution: '480p',
          duration: 15,
          prompt_mode: 'precision',
        },
      });
      expect(r1.warnings).toStrictEqual([]);

      const r2 = await model.doGenerate({
        ...baseOptions,
        frameImages: [
          {
            frameType: 'first_frame',
            image: { type: 'url', url: 'https://example.com/start.png' },
          },
          {
            frameType: 'last_frame',
            image: { type: 'url', url: 'https://example.com/end.png' },
          },
        ],
        aspectRatio: '16:9',
        resolution: '1920x1080',
      });

      expect(server.calls[2].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[2].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: baseOptions.prompt },
          {
            type: 'first_frame',
            url: 'https://example.com/start.png',
            id: 'frame_1',
          },
          {
            type: 'last_frame',
            url: 'https://example.com/end.png',
            id: 'last_frame',
          },
        ],
        settings: {
          resolution: '1080p',
        },
      });
      expect(r2.warnings).toStrictEqual([
        expect.objectContaining({
          type: 'unsupported',
          feature: 'aspectRatio',
        }),
      ]);
    });

    it.each<{
      label: string;
      callOptions: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      expectedMessage: string;
    }>([
      {
        label: 'last_frame alone via frameImages',
        callOptions: {
          frameImages: [
            {
              frameType: 'last_frame',
              image: { type: 'url', url: 'https://example.com/end.png' },
            },
          ],
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'last_frame alone via imageTail',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              imageTail: 'https://example.com/end.png',
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'last_frame alone via explicit contents',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              contents: [
                { type: 'prompt', text: 'Only end frame' },
                { type: 'last_frame', url: 'https://example.com/end.png' },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires a first frame; a last frame alone is not supported.',
      },
      {
        label: 'explicit endpoint image-to-video without a first frame',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              endpoint: 'image-to-video',
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires exactly one first frame.',
      },
      {
        label: 'explicit endpoint omni-video',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              endpoint: 'omni-video',
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview does not support the omni-video endpoint.',
      },
      {
        label: 'provider resolution 720p',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '720p',
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'provider resolution 4k',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '4k',
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'raw contents with more than one first_frame',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              contents: [
                { type: 'prompt', text: 'Two first frames' },
                {
                  type: 'first_frame',
                  url: 'https://example.com/first-1.png',
                },
                {
                  type: 'first_frame',
                  url: 'https://example.com/first-2.png',
                },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'raw contents with more than one last_frame',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              contents: [
                { type: 'prompt', text: 'Two last frames' },
                {
                  type: 'first_frame',
                  url: 'https://example.com/first.png',
                },
                {
                  type: 'last_frame',
                  url: 'https://example.com/last-1.png',
                },
                {
                  type: 'last_frame',
                  url: 'https://example.com/last-2.png',
                },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'raw contents with last_frame before first_frame',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              contents: [
                { type: 'prompt', text: 'Reversed frames' },
                {
                  type: 'last_frame',
                  url: 'https://example.com/last.png',
                },
                {
                  type: 'first_frame',
                  url: 'https://example.com/first.png',
                },
              ],
            },
          },
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
    ])(
      'rejects invalid kling-4.5-preview call before any request: $label',
      async ({ callOptions, expectedMessage }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });

        await expect(
          model.doGenerate({
            ...baseOptions,
            ...callOptions,
          }),
        ).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message: expectedMessage,
        });

        expect(server.calls).toHaveLength(0);
      },
    );

    it('warns and drops unsupported Omni inputs on kling-4.5-preview', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      const r1 = await model.doGenerate({
        ...baseOptions,
        resolution: '1280x720',
        inputReferences: [
          {
            type: 'url',
            url: 'https://example.com/ref.png',
            mediaType: 'image/png',
          },
        ],
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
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
      expect(r1.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'inputReferences',
          details:
            'kling-4.5-preview does not support inputReferences; they were ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.elements',
          details:
            'kling-4.5-preview does not support elements; they were ignored.',
        },
        {
          type: 'unsupported',
          feature: 'resolution',
          details:
            'Resolution 1280x720 does not map to a supported tier (480p, 1080p); the default resolution was used.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.referenceVideoType',
          details:
            'kling-4.5-preview does not support providerOptions.klingai.referenceVideoType; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.audio',
          details:
            'kling-4.5-preview does not support providerOptions.klingai.audio; it was ignored.',
        },
      ]);

      const r2 = await model.doGenerate({
        ...baseOptions,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            audio: 'native',
            contents: [
              { type: 'prompt', text: 'Mixed contents' },
              { type: 'first_frame', url: 'https://example.com/start.png' },
              { type: 'middle_frame', url: 'https://example.com/mid.png' },
              { type: 'refer_image', url: 'https://example.com/ref.png' },
              { type: 'feature_video', url: 'https://example.com/feat.mp4' },
              { type: 'base_video', url: 'https://example.com/base.mp4' },
              { type: 'element', elementId: 'el-1', id: 'char_1' },
            ],
          },
        },
      });

      expect(server.calls[2].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(await server.calls[2].requestBodyJson).toStrictEqual({
        contents: [
          { type: 'prompt', text: 'Mixed contents' },
          { type: 'first_frame', url: 'https://example.com/start.png' },
        ],
      });
      expect(r2.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.contents.middle_frame',
          details:
            'kling-4.5-preview does not support middle_frame; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.contents.refer_image',
          details:
            'kling-4.5-preview does not support refer_image; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.contents.feature_video',
          details:
            'kling-4.5-preview does not support feature_video; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.contents.base_video',
          details:
            'kling-4.5-preview does not support base_video; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.contents.element',
          details:
            'kling-4.5-preview does not support element; it was ignored.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.klingai.audio',
          details:
            'kling-4.5-preview does not support providerOptions.klingai.audio; it was ignored.',
        },
      ]);
    });

    it.each<{
      label: string;
      callOptions: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      expectedBody: Record<string, unknown>;
      expectedWarnings: Array<{
        type: 'unsupported';
        feature: string;
        details: string;
      }>;
    }>([
      {
        label: 'trims draftId and forwards explicit 1080p and options',
        callOptions: {
          prompt: '',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: ' 123 ',
              resolution: '1080p',
              callbackUrl: 'https://example.com/hook',
              externalTaskId: 'ext-draft-1',
              watermarkEnabled: false,
            },
          },
        },
        expectedBody: {
          draft_id: '123',
          settings: {
            resolution: '1080p',
          },
          options: {
            callback_url: 'https://example.com/hook',
            external_task_id: 'ext-draft-1',
            watermark_info: { enabled: false },
          },
        },
        expectedWarnings: [],
      },
      {
        label: 'maps top-level 1920x1080 to settings.resolution 1080p',
        callOptions: {
          prompt: '',
          resolution: '1920x1080',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-vid-1080',
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-vid-1080',
          settings: {
            resolution: '1080p',
          },
        },
        expectedWarnings: [],
      },
      {
        label: 'warns and omits settings for provider resolution 480p',
        callOptions: {
          prompt: '',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-vid-480p',
              resolution: '480p',
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-vid-480p',
        },
        expectedWarnings: [
          {
            type: 'unsupported',
            feature: 'resolution',
            details:
              'KlingAI draft-to-video only supports "1080p" resolution; "480p" was ignored.',
          },
        ],
      },
      {
        label: 'warns and omits settings for top-level resolution 848x480',
        callOptions: {
          prompt: '',
          resolution: '848x480',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-vid-848',
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-vid-848',
        },
        expectedWarnings: [
          {
            type: 'unsupported',
            feature: 'resolution',
            details:
              'Resolution 848x480 is not supported by KlingAI draft-to-video (only 1080p is supported); it was ignored.',
          },
        ],
      },
      {
        label: 'warns and omits settings for provider resolution 4k',
        callOptions: {
          prompt: '',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-vid-4k',
              resolution: '4k',
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-vid-4k',
        },
        expectedWarnings: [
          {
            type: 'unsupported',
            feature: 'resolution',
            details:
              'KlingAI draft-to-video only supports "1080p" resolution; "4k" was ignored.',
          },
        ],
      },
      {
        label: 'warns and omits all reused/unsupported parameters',
        callOptions: {
          prompt: 'Should not be forwarded',
          image: {
            type: 'url',
            url: 'https://example.com/start.png',
            mediaType: 'image/png',
          },
          frameImages: [
            {
              frameType: 'first_frame',
              image: { type: 'url', url: 'https://example.com/start.png' },
            },
          ],
          inputReferences: [
            {
              type: 'url',
              url: 'https://example.com/ref.png',
              mediaType: 'image/png',
            },
          ],
          duration: 20,
          aspectRatio: '16:9',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-vid-002',
              contents: [{ type: 'prompt', text: 'Ignored' }],
              elements: [{ elementId: 'el-1', id: 'char_1' }],
              promptMode: 'director',
              audio: 'native',
              referenceVideoType: 'feature',
              imageTail: 'https://example.com/end.png',
            },
          },
        },
        expectedBody: {
          draft_id: 'draft-vid-002',
        },
        expectedWarnings: [
          {
            type: 'unsupported',
            feature: 'prompt',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept prompt; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'image',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept image; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'frameImages',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept frameImages; they were ignored.',
          },
          {
            type: 'unsupported',
            feature: 'inputReferences',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept inputReferences; they were ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.contents',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept contents; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.elements',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept elements; they were ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.imageTail',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept imageTail; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'duration',
            details:
              'KlingAI draft-to-video reuses the original draft duration and does not accept duration; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'aspectRatio',
            details:
              'KlingAI draft-to-video reuses the original draft aspect ratio and does not accept aspectRatio; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.promptMode',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept promptMode; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.audio',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept audio; it was ignored.',
          },
          {
            type: 'unsupported',
            feature: 'providerOptions.klingai.referenceVideoType',
            details:
              'KlingAI draft-to-video reuses the original draft parameters and does not accept referenceVideoType; it was ignored.',
          },
        ],
      },
    ])(
      'draft-to-video: $label',
      async ({ callOptions, expectedBody, expectedWarnings }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });

        const result = await model.doGenerate({
          ...baseOptions,
          ...callOptions,
        });

        expect(server.calls[0].requestUrl).toBe(
          `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
        );
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.warnings).toStrictEqual(expectedWarnings);
      },
    );

    it.each<{
      label: string;
      klingaiOptions: Record<string, unknown>;
    }>([
      {
        label: 'explicit endpoint draft-to-video without draftId',
        klingaiOptions: { endpoint: 'draft-to-video' },
      },
      {
        label: 'empty draftId',
        klingaiOptions: { draftId: '' },
      },
      {
        label: 'whitespace-only draftId',
        klingaiOptions: { draftId: '   ' },
      },
    ])(
      'draft-to-video rejects missing or blank draftId: $label',
      async ({ klingaiOptions }) => {
        const model = createModel({ modelId: 'kling-4.5-preview' });

        await expect(
          model.doGenerate({
            ...baseOptions,
            prompt: undefined,
            providerOptions: {
              klingai: {
                pollIntervalMs: 1,
                ...klingaiOptions,
              },
            },
          }),
        ).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message:
            'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
        });

        expect(server.calls).toHaveLength(0);
      },
    );

    it.each<{
      label: string;
      modelId: string;
      callOptions: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      expectedUrl: string;
      expectedBody: Record<string, unknown>;
      expectedWarning: {
        type: 'unsupported';
        feature: string;
        details: string;
      };
    }>([
      {
        label: 'kling-4.0 ignores draftId without changing routing',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-ignored',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.draftId',
          details:
            'providerOptions.klingai.draftId is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0 accepts empty draftId without schema error',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: '',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.draftId',
          details:
            'providerOptions.klingai.draftId is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0-flash ignores draftId without changing routing',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              draftId: 'draft-ignored',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.draftId',
          details:
            'providerOptions.klingai.draftId is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0 ignores promptMode on T2V',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              promptMode: 'director',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.promptMode',
          details:
            'providerOptions.klingai.promptMode is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0 ignores promptMode on I2V',
        modelId: 'kling-4.0',
        callOptions: {
          image: {
            type: 'url',
            url: 'https://example.com/start.png',
            mediaType: 'image/png',
          },
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              promptMode: 'precision',
            },
          },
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
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.promptMode',
          details:
            'providerOptions.klingai.promptMode is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0-flash ignores promptMode precision',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              promptMode: 'precision',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.promptMode',
          details:
            'providerOptions.klingai.promptMode is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0 ignores provider resolution 480p',
        modelId: 'kling-4.0',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '480p',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.resolution',
          details:
            'providerOptions.klingai.resolution "480p" is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label:
          'kling-4.0 falls through to top-level 1280x720 when provider resolution 480p is ignored',
        modelId: 'kling-4.0',
        callOptions: {
          resolution: '1280x720',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '480p',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0`,
        expectedBody: {
          prompt: baseOptions.prompt,
          settings: { resolution: '720p' },
        },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.resolution',
          details:
            'providerOptions.klingai.resolution "480p" is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label: 'kling-4.0-flash ignores provider resolution 480p',
        modelId: 'kling-4.0-flash',
        callOptions: {
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '480p',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: { prompt: baseOptions.prompt },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.resolution',
          details:
            'providerOptions.klingai.resolution "480p" is only supported by kling-4.5-preview; it was ignored.',
        },
      },
      {
        label:
          'kling-4.0-flash falls through to top-level 1280x720 when provider resolution 480p is ignored',
        modelId: 'kling-4.0-flash',
        callOptions: {
          resolution: '1280x720',
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              resolution: '480p',
            },
          },
        },
        expectedUrl: `${TEST_BASE_URL}/text-to-video/kling-4.0-flash`,
        expectedBody: {
          prompt: baseOptions.prompt,
          settings: { resolution: '720p' },
        },
        expectedWarning: {
          type: 'unsupported',
          feature: 'providerOptions.klingai.resolution',
          details:
            'providerOptions.klingai.resolution "480p" is only supported by kling-4.5-preview; it was ignored.',
        },
      },
    ])(
      'non-4.5 v4 model isolation: $label',
      async ({
        modelId,
        callOptions,
        expectedUrl,
        expectedBody,
        expectedWarning,
      }) => {
        const model = createModel({ modelId });

        const result = await model.doGenerate({
          ...baseOptions,
          ...callOptions,
        });

        expect(server.calls[0].requestUrl).toBe(expectedUrl);
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.warnings).toStrictEqual([expectedWarning]);
      },
    );

    it.each(['kling-4.0', 'kling-4.0-flash'])(
      'rejects explicit endpoint draft-to-video on %s before any request',
      async modelId => {
        const model = createModel({ modelId });

        await expect(
          model.doGenerate({
            ...baseOptions,
            providerOptions: {
              klingai: {
                pollIntervalMs: 1,
                endpoint: 'draft-to-video',
                draftId: 'draft-001',
              },
            },
          }),
        ).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message:
            'The draft-to-video endpoint is only supported by kling-4.5-preview.',
        });

        expect(server.calls).toHaveLength(0);
      },
    );

    it.each<{
      modelId: string;
      optionKey: string;
      optionValue: string;
      image?: Parameters<KlingAIVideoModel['doGenerate']>[0]['image'];
      expectedUrl: string;
      expectedBody: Record<string, unknown>;
    }>([
      {
        modelId: 'kling-v3.0-t2v',
        optionKey: 'draftId',
        optionValue: 'draft-legacy',
        expectedUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          draftId: 'draft-legacy',
        },
      },
      {
        modelId: 'kling-v3.0-t2v',
        optionKey: 'promptMode',
        optionValue: 'precision',
        expectedUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          promptMode: 'precision',
        },
      },
      {
        modelId: 'kling-v3.0-t2v',
        optionKey: 'resolution',
        optionValue: '480p',
        expectedUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          resolution: '480p',
        },
      },
      {
        modelId: 'kling-v3.0-t2v',
        optionKey: 'endpoint',
        optionValue: 'draft-to-video',
        expectedUrl: `${TEST_BASE_URL}/v1/videos/text2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          endpoint: 'draft-to-video',
        },
      },
      {
        modelId: 'kling-v3.0-i2v',
        optionKey: 'draftId',
        optionValue: 'draft-legacy',
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        expectedUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          draftId: 'draft-legacy',
        },
      },
      {
        modelId: 'kling-v3.0-i2v',
        optionKey: 'promptMode',
        optionValue: 'precision',
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        expectedUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          promptMode: 'precision',
        },
      },
      {
        modelId: 'kling-v3.0-i2v',
        optionKey: 'resolution',
        optionValue: '480p',
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        expectedUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          resolution: '480p',
        },
      },
      {
        modelId: 'kling-v3.0-i2v',
        optionKey: 'endpoint',
        optionValue: 'draft-to-video',
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        expectedUrl: `${TEST_BASE_URL}/v1/videos/image2video`,
        expectedBody: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          image: 'https://example.com/start.png',
          endpoint: 'draft-to-video',
        },
      },
    ])(
      'legacy $modelId preserves passthrough for $optionKey=$optionValue without errors or warnings',
      async ({
        modelId,
        optionKey,
        optionValue,
        image,
        expectedUrl,
        expectedBody,
      }) => {
        const model = createModel({ modelId });

        const result = await model.doGenerate({
          ...baseOptions,
          ...(image != null ? { image } : {}),
          providerOptions: {
            klingai: {
              pollIntervalMs: 1,
              [optionKey]: optionValue,
            },
          },
        });

        expect(server.calls[0].requestUrl).toBe(expectedUrl);
        expect(await server.calls[0].requestBodyJson).toStrictEqual(
          expectedBody,
        );
        expect(result.warnings).toStrictEqual([]);
      },
    );

    it('maps usage.outputDuration, videos[].id, expiresAt (draft-only), and billing.listPriceOriginal across text-to-video (480p), image-to-video, and draft-to-video', async () => {
      const model = createModel({ modelId: 'kling-4.5-preview' });

      // 1. text-to-video at 480p (3s): no cash_type / list_price, includes expires_at
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-v45-t2v',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000000000,
              update_time: 1790000065000,
              outputs: [
                {
                  type: 'video',
                  id: 'vid-draft-t2v-001',
                  url: 'https://cdn.klingai.example/output/video-4.5-t2v-480p.mp4',
                  duration: '3.041',
                  expires_at: 1791209665000,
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

      const t2vResult = await model.doGenerate({
        ...baseOptions,
        duration: 3,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            resolution: '480p',
          },
        },
      });

      expect(server.calls[0].requestUrl).toBe(
        `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
      );
      expect(t2vResult.providerMetadata).toStrictEqual({
        klingai: {
          taskId: 'v4-task-987',
          videos: [
            {
              id: 'vid-draft-t2v-001',
              url: 'https://cdn.klingai.example/output/video-4.5-t2v-480p.mp4',
              duration: '3.041',
              expiresAt: 1791209665000,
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

      // 2. image-to-video at 480p (3s): draft video id + expires_at + outputDuration
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-v45-i2v',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000100000,
              update_time: 1790000165000,
              outputs: [
                {
                  type: 'video',
                  id: 'vid-draft-i2v-002',
                  url: 'https://cdn.klingai.example/output/video-4.5-i2v-480p.mp4',
                  duration: '3.041',
                  expires_at: 1791209765000,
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

      const i2vResult = await model.doGenerate({
        ...baseOptions,
        image: {
          type: 'url',
          url: 'https://example.com/start.png',
          mediaType: 'image/png',
        },
        duration: 3,
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            resolution: '480p',
          },
        },
      });

      expect(server.calls[2].requestUrl).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(i2vResult.providerMetadata).toStrictEqual({
        klingai: {
          taskId: 'v4-task-987',
          videos: [
            {
              id: 'vid-draft-i2v-002',
              url: 'https://cdn.klingai.example/output/video-4.5-i2v-480p.mp4',
              duration: '3.041',
              expiresAt: 1791209765000,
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

      // 3. draft-to-video at 1080p (3s): no expires_at on final 1080p output
      server.urls[`${TEST_BASE_URL}/tasks`].response = {
        type: 'json-value',
        body: {
          code: 0,
          message: 'SUCCEED',
          request_id: 'req-v45-d2v',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000200000,
              update_time: 1790000270000,
              outputs: [
                {
                  type: 'video',
                  id: 'vid-final-d2v-003',
                  url: 'https://cdn.klingai.example/output/video-4.5-1080p.mp4',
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

      const d2vResult = await model.doGenerate({
        ...baseOptions,
        prompt: '',
        providerOptions: {
          klingai: {
            pollIntervalMs: 1,
            draftId: 'vid-draft-t2v-001',
            resolution: '1080p',
          },
        },
      });

      expect(server.calls[4].requestUrl).toBe(
        `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
      );
      expect(d2vResult.providerMetadata).toStrictEqual({
        klingai: {
          taskId: 'v4-task-987',
          videos: [
            {
              id: 'vid-final-d2v-003',
              url: 'https://cdn.klingai.example/output/video-4.5-1080p.mp4',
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
      const d2vVideo = (
        d2vResult.providerMetadata?.klingai as
          | { videos?: Array<Record<string, unknown>> }
          | undefined
      )?.videos?.[0];
      expect(d2vVideo).toBeDefined();
      expect(d2vVideo).not.toHaveProperty('expiresAt');
    });
  });
});
