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
    const run = (
      modelId: string,
      overrides: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]> = {},
      klingaiOptions: Record<string, unknown> = {},
    ) =>
      createModel({ modelId }).doGenerate({
        ...baseOptions,
        ...overrides,
        providerOptions: {
          klingai: { pollIntervalMs: 1, ...klingaiOptions },
        },
      });

    const lastSubmit = async () => {
      const call = server.calls.at(-2);
      return {
        url: call?.requestUrl,
        body: (await call?.requestBodyJson) as Record<string, unknown>,
      };
    };

    const warningFeatures = (
      warnings: Awaited<
        ReturnType<KlingAIVideoModel['doGenerate']>
      >['warnings'],
    ) => warnings.map(w => ('feature' in w ? w.feature : w.type));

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
          request_id: 'req-v45',
          data: [
            {
              id: 'v4-task-987',
              status: 'succeeded',
              message: '',
              create_time: 1790000000000,
              update_time: 1790000065000,
              ...task,
            },
          ],
        },
      };
    };

    it('routes T2V with 480p/1080p tiers, adaptive aspectRatio, promptMode, and duration 45', async () => {
      const draft = await run(
        'kling-4.5-preview',
        { resolution: '848x480', aspectRatio: 'adaptive', duration: 45 },
        { promptMode: 'director' },
      );
      expect(await lastSubmit()).toMatchObject({
        url: `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
        body: {
          prompt: baseOptions.prompt,
          settings: {
            resolution: '480p',
            duration: 45,
            aspect_ratio: 'adaptive',
            prompt_mode: 'director',
          },
        },
      });
      expect(draft.warnings).toStrictEqual([]);

      const hd = await run(
        'kling-4.5-preview',
        {},
        { resolution: '1080p', promptMode: 'precision' },
      );
      expect(await lastSubmit()).toMatchObject({
        url: `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
        body: {
          settings: { resolution: '1080p', prompt_mode: 'precision' },
        },
      });
      expect(hd.warnings).toStrictEqual([]);

      const unmapped = await run('kling-4.5-preview', {
        resolution: '1280x720',
      });
      expect((await lastSubmit()).body.settings).toBeUndefined();
      expect(warningFeatures(unmapped.warnings)).toStrictEqual(['resolution']);
    });

    it('routes I2V for first frame and first+last frame, ignoring aspectRatio without routing to omni', async () => {
      const r1 = await run(
        'kling-4.5-preview',
        {
          image: {
            type: 'url',
            url: 'https://example.com/start.png',
            mediaType: 'image/png',
          },
        },
        { resolution: '480p', promptMode: 'precision' },
      );
      expect(await lastSubmit()).toMatchObject({
        url: `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
        body: {
          contents: [
            { type: 'prompt', text: baseOptions.prompt },
            {
              type: 'first_frame',
              url: 'https://example.com/start.png',
              id: 'frame_1',
            },
          ],
          settings: { resolution: '480p', prompt_mode: 'precision' },
        },
      });
      expect(r1.warnings).toStrictEqual([]);

      const r2 = await run('kling-4.5-preview', {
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
      });
      const submit2 = await lastSubmit();
      expect(submit2.url).toBe(
        `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
      );
      expect(submit2.body.contents).toEqual(
        expect.arrayContaining([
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
        ]),
      );
      expect(submit2.body.settings).toBeUndefined();
      expect(warningFeatures(r2.warnings)).toStrictEqual(['aspectRatio']);
    });

    it('warns and drops unsupported omni-only inputs on kling-4.5-preview', async () => {
      const r1 = await run(
        'kling-4.5-preview',
        {
          inputReferences: [
            {
              type: 'url',
              url: 'https://example.com/ref.png',
              mediaType: 'image/png',
            },
          ],
        },
        {
          elements: [{ elementId: 'el-1', id: 'char_1' }],
          referenceVideoType: 'base',
          audio: 'original',
        },
      );
      expect(await lastSubmit()).toStrictEqual({
        url: `${TEST_BASE_URL}/text-to-video/kling-4.5-preview`,
        body: { prompt: baseOptions.prompt },
      });
      expect(warningFeatures(r1.warnings)).toStrictEqual([
        'inputReferences',
        'providerOptions.klingai.elements',
        'providerOptions.klingai.referenceVideoType',
        'providerOptions.klingai.audio',
      ]);

      const r2 = await run(
        'kling-4.5-preview',
        {},
        {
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
      );
      expect(await lastSubmit()).toMatchObject({
        url: `${TEST_BASE_URL}/image-to-video/kling-4.5-preview`,
        body: {
          contents: [
            { type: 'prompt', text: 'Mixed contents' },
            { type: 'first_frame', url: 'https://example.com/start.png' },
          ],
        },
      });
      expect(warningFeatures(r2.warnings)).toStrictEqual([
        'providerOptions.klingai.contents.middle_frame',
        'providerOptions.klingai.contents.refer_image',
        'providerOptions.klingai.contents.feature_video',
        'providerOptions.klingai.contents.base_video',
        'providerOptions.klingai.contents.element',
      ]);
    });

    it.each<{
      label: string;
      overrides?: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      klingaiOptions?: Record<string, unknown>;
      expectedMessage: string;
    }>([
      {
        label: 'last frame alone',
        overrides: {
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
        label: 'explicit image-to-video without first frame',
        klingaiOptions: { endpoint: 'image-to-video' },
        expectedMessage:
          'Kling 4.5 Preview image-to-video requires exactly one first frame.',
      },
      {
        label: 'invalid raw frame sequence',
        klingaiOptions: {
          contents: [
            { type: 'prompt', text: 'Reversed' },
            { type: 'last_frame', url: 'https://example.com/last.png' },
            { type: 'first_frame', url: 'https://example.com/first.png' },
          ],
        },
        expectedMessage:
          'Kling 4.5 Preview image-to-video accepts one first_frame followed by at most one last_frame.',
      },
      {
        label: 'explicit omni-video',
        klingaiOptions: { endpoint: 'omni-video' },
        expectedMessage:
          'Kling 4.5 Preview does not support the omni-video endpoint.',
      },
      {
        label: 'provider resolution 720p',
        klingaiOptions: { resolution: '720p' },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'provider resolution 4k',
        klingaiOptions: { resolution: '4k' },
        expectedMessage:
          'Kling 4.5 Preview supports only 480p and 1080p resolutions.',
      },
      {
        label: 'missing draftId',
        overrides: { prompt: undefined },
        klingaiOptions: { endpoint: 'draft-to-video' },
        expectedMessage:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
      {
        label: 'blank draftId',
        overrides: { prompt: undefined },
        klingaiOptions: { draftId: '   ' },
        expectedMessage:
          'Kling 4.5 Preview draft-to-video requires a non-empty draftId.',
      },
    ])(
      'rejects invalid kling-4.5-preview call before any request: $label',
      async ({ overrides, klingaiOptions, expectedMessage }) => {
        await expect(
          run('kling-4.5-preview', overrides, klingaiOptions),
        ).rejects.toMatchObject({
          name: 'KLINGAI_VIDEO_GENERATION_ERROR',
          message: expectedMessage,
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it.each<{
      label: string;
      overrides?: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      klingaiOptions: Record<string, unknown>;
      expectedBody: Record<string, unknown>;
      expectedWarningFeatures: string[];
    }>([
      {
        label: 'trims draftId and forwards options with explicit 1080p',
        overrides: { prompt: '' },
        klingaiOptions: {
          draftId: ' 123 ',
          resolution: '1080p',
          callbackUrl: 'https://example.com/hook',
          externalTaskId: 'ext-draft-1',
          watermarkEnabled: false,
        },
        expectedBody: {
          draft_id: '123',
          settings: { resolution: '1080p' },
          options: {
            callback_url: 'https://example.com/hook',
            external_task_id: 'ext-draft-1',
            watermark_info: { enabled: false },
          },
        },
        expectedWarningFeatures: [],
      },
      {
        label: 'maps top-level 1920x1080 to settings.resolution 1080p',
        overrides: { prompt: '', resolution: '1920x1080' },
        klingaiOptions: { draftId: 'draft-1' },
        expectedBody: {
          draft_id: 'draft-1',
          settings: { resolution: '1080p' },
        },
        expectedWarningFeatures: [],
      },
      {
        label: 'warns and omits settings for provider resolution 480p',
        overrides: { prompt: '' },
        klingaiOptions: { draftId: 'draft-1', resolution: '480p' },
        expectedBody: { draft_id: 'draft-1' },
        expectedWarningFeatures: ['resolution'],
      },
      {
        label: 'warns and omits settings for top-level resolution 848x480',
        overrides: { prompt: '', resolution: '848x480' },
        klingaiOptions: { draftId: 'draft-1' },
        expectedBody: { draft_id: 'draft-1' },
        expectedWarningFeatures: ['resolution'],
      },
      {
        label: 'warns and omits reused parameters',
        overrides: {
          prompt: 'Ignored prompt',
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
        },
        klingaiOptions: {
          draftId: 'draft-2',
          contents: [{ type: 'prompt', text: 'Ignored' }],
          elements: [{ elementId: 'el-1', id: 'char_1' }],
          imageTail: 'https://example.com/end.png',
          promptMode: 'director',
          audio: 'native',
          referenceVideoType: 'feature',
        },
        expectedBody: { draft_id: 'draft-2' },
        expectedWarningFeatures: [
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
        ],
      },
    ])(
      'draft-to-video: $label',
      async ({
        overrides,
        klingaiOptions,
        expectedBody,
        expectedWarningFeatures,
      }) => {
        const result = await run(
          'kling-4.5-preview',
          overrides,
          klingaiOptions,
        );
        expect(await lastSubmit()).toStrictEqual({
          url: `${TEST_BASE_URL}/draft-to-video/kling-4.5-preview`,
          body: expectedBody,
        });
        expect(warningFeatures(result.warnings)).toStrictEqual(
          expectedWarningFeatures,
        );
      },
    );

    it.each<{
      label: string;
      overrides?: Partial<Parameters<KlingAIVideoModel['doGenerate']>[0]>;
      klingaiOptions: Record<string, unknown>;
      expectedSettings?: Record<string, unknown>;
      expectedWarningFeature: string;
    }>([
      {
        label: 'draftId',
        klingaiOptions: { draftId: 'draft-ignored' },
        expectedWarningFeature: 'providerOptions.klingai.draftId',
      },
      {
        label: 'promptMode',
        klingaiOptions: { promptMode: 'director' },
        expectedWarningFeature: 'providerOptions.klingai.promptMode',
      },
      {
        label: 'provider resolution 480p',
        klingaiOptions: { resolution: '480p' },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
      {
        label: 'provider 480p falls back to top-level 1280x720',
        overrides: { resolution: '1280x720' },
        klingaiOptions: { resolution: '480p' },
        expectedSettings: { resolution: '720p' },
        expectedWarningFeature: 'providerOptions.klingai.resolution',
      },
    ])(
      'ignores 4.5-only option on kling-4.0: $label',
      async ({
        overrides,
        klingaiOptions,
        expectedSettings,
        expectedWarningFeature,
      }) => {
        const result = await run('kling-4.0', overrides, klingaiOptions);
        const submit = await lastSubmit();
        expect(submit.url).toBe(`${TEST_BASE_URL}/text-to-video/kling-4.0`);
        expect(submit.body).toStrictEqual({
          prompt: baseOptions.prompt,
          ...(expectedSettings != null ? { settings: expectedSettings } : {}),
        });
        expect(warningFeatures(result.warnings)).toStrictEqual([
          expectedWarningFeature,
        ]);
      },
    );

    it('rejects explicit endpoint draft-to-video on non-4.5 models before any request', async () => {
      await expect(
        run(
          'kling-4.0',
          {},
          { endpoint: 'draft-to-video', draftId: 'draft-001' },
        ),
      ).rejects.toMatchObject({
        name: 'KLINGAI_VIDEO_GENERATION_ERROR',
        message:
          'The draft-to-video endpoint is only supported by kling-4.5-preview.',
      });
      expect(server.calls).toHaveLength(0);
    });

    it('preserves legacy v1-v3 passthrough for 4.5 options without errors or warnings', async () => {
      const result = await run(
        'kling-v3.0-t2v',
        {},
        {
          draftId: 'draft-legacy',
          promptMode: 'precision',
          resolution: '480p',
          endpoint: 'draft-to-video',
        },
      );

      expect(await lastSubmit()).toStrictEqual({
        url: `${TEST_BASE_URL}/v1/videos/text2video`,
        body: {
          model_name: 'kling-v3',
          prompt: baseOptions.prompt,
          draftId: 'draft-legacy',
          promptMode: 'precision',
          resolution: '480p',
          endpoint: 'draft-to-video',
        },
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('maps 480p draft metadata (outputDuration, id, expiresAt, listPriceOriginal) and omits expiresAt on 1080p final', async () => {
      mockKlingV4Task({
        outputs: [
          {
            type: 'video',
            id: 'vid-draft-001',
            url: 'https://cdn.klingai.example/output/video-4.5-480p.mp4',
            duration: '3.041',
            expires_at: 1791209665000,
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

      const draft = await run(
        'kling-4.5-preview',
        { duration: 3 },
        { resolution: '480p' },
      );
      expect(draft.providerMetadata?.klingai).toMatchObject({
        videos: [
          {
            id: 'vid-draft-001',
            duration: '3.041',
            expiresAt: 1791209665000,
          },
        ],
        usage: { outputDuration: 3 },
        billing: [
          {
            chargeType: 'unit',
            amount: '0.93',
            packageType: 'video',
            listPriceOriginal: '1.26',
          },
        ],
      });

      mockKlingV4Task({
        outputs: [
          {
            type: 'video',
            id: 'vid-final-002',
            url: 'https://cdn.klingai.example/output/video-4.5-1080p.mp4',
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

      const finalCut = await run(
        'kling-4.5-preview',
        { prompt: '' },
        { draftId: 'vid-draft-001', resolution: '1080p' },
      );
      expect(finalCut.providerMetadata?.klingai).toMatchObject({
        videos: [{ id: 'vid-final-002', duration: '3.041' }],
        usage: { outputDuration: 3 },
        billing: [{ amount: '3.75', listPriceOriginal: '4.71' }],
      });
      const finalVideo = (
        finalCut.providerMetadata?.klingai as
          | { videos?: Array<Record<string, unknown>> }
          | undefined
      )?.videos?.[0];
      expect(finalVideo).not.toHaveProperty('expiresAt');
    });
  });
});
