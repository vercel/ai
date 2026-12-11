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
});
