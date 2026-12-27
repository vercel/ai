import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import { DownloadError, type FetchFunction } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { KlingAIImageModel } from './klingai-image-model';

const TEST_BASE_URL = 'https://api-singapore.klingai.com';
const TEST_IMAGE_URL_1 = 'https://cdn.klingai.example/output/image-1.png';
const TEST_IMAGE_URL_2 = 'https://cdn.klingai.example/output/image-2.png';
const TEST_IMAGE_BYTES_1 = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const TEST_IMAGE_BYTES_2 = new Uint8Array([137, 80, 78, 71, 4, 5, 6]);

const createTaskResponse = {
  code: 0,
  message: 'SUCCEED',
  request_id: 'req-img-001',
  data: {
    id: 'img-task-123',
    status: 'submitted',
    create_time: 1790000000000,
    update_time: 1790000000000,
  },
};

const succeededTaskResponse = {
  code: 0,
  message: 'SUCCEED',
  request_id: 'req-img-002',
  data: [
    {
      id: 'img-task-123',
      status: 'succeeded',
      message: '',
      create_time: 1790000000000,
      update_time: 1790000005000,
      outputs: [
        {
          type: 'image',
          url: TEST_IMAGE_URL_1,
          watermark_url: 'https://cdn.klingai.example/output/image-1-wm.png',
        },
      ],
      billing: [
        {
          charge_type: 'unit',
          amount: '16',
          package_type: 'image',
        },
      ],
    },
  ],
};

describe('KlingAIImageModel', () => {
  const server = createTestServer({
    [`${TEST_BASE_URL}/image-generation/kling-4.0`]: {
      response: {
        type: 'json-value',
        body: createTaskResponse,
      },
    },
    [`${TEST_BASE_URL}/tasks`]: {
      response: {
        type: 'json-value',
        body: succeededTaskResponse,
      },
    },
    [TEST_IMAGE_URL_1]: {
      response: {
        type: 'binary',
        body: Buffer.from(TEST_IMAGE_BYTES_1),
        headers: { 'content-type': 'image/png' },
      },
    },
    [TEST_IMAGE_URL_2]: {
      response: {
        type: 'binary',
        body: Buffer.from(TEST_IMAGE_BYTES_2),
        headers: { 'content-type': 'image/png' },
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
    return new KlingAIImageModel(options.modelId ?? 'kling-image-4.0', {
      provider: 'klingai.image',
      baseURL: options.baseURL ?? TEST_BASE_URL,
      headers: options.headers ?? { Authorization: 'Bearer test-api-key' },
      fetch: options.fetch,
      _internal: {
        currentDate:
          options.currentDate ?? (() => new Date('2026-12-01T00:00:00Z')),
      },
    });
  }

  it('exposes expected model metadata', () => {
    const model = createModel();
    expect(model.specificationVersion).toBe('v4');
    expect(model.provider).toBe('klingai.image');
    expect(model.modelId).toBe('kling-image-4.0');
    expect(model.maxImagesPerCall).toBe(9);
    expect(model.supportsFileInputs).toBe(true);
    expect(model.supportsMaskInputs).toBe(false);
  });

  it('generates a single image from a text prompt and returns bytes and metadata', async () => {
    const model = createModel();

    const result = await model.doGenerate({
      prompt: 'A minimalist ceramic vase on a sunlit oak table',
      n: 1,
      size: undefined,
      aspectRatio: '16:9',
      seed: undefined,
      files: undefined,
      mask: undefined,
      providerOptions: {
        klingai: {
          resolution: '4k',
          watermarkEnabled: false,
          externalTaskId: 'ext-1',
        },
      },
    });

    expect(server.calls).toHaveLength(3);
    expect(server.calls[0].requestUrl).toBe(
      `${TEST_BASE_URL}/image-generation/kling-4.0`,
    );
    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      contents: [
        {
          type: 'prompt',
          text: 'A minimalist ceramic vase on a sunlit oak table',
        },
      ],
      settings: {
        n: 1,
        resolution: '4k',
        aspect_ratio: '16:9',
      },
      options: {
        external_task_id: 'ext-1',
        watermark_info: { enabled: false },
      },
    });
    expect(server.calls[1].requestUrl).toBe(
      `${TEST_BASE_URL}/tasks?task_ids=img-task-123`,
    );
    expect(server.calls[2].requestUrl).toBe(TEST_IMAGE_URL_1);
    expect(server.calls[2].requestHeaders.authorization).toBeUndefined();

    expect(result.images).toStrictEqual([TEST_IMAGE_BYTES_1]);
    expect(result.warnings).toStrictEqual([]);
    expect(result.response).toMatchObject({
      timestamp: new Date('2026-12-01T00:00:00Z'),
      modelId: 'kling-image-4.0',
    });
    expect(result.providerMetadata).toStrictEqual({
      klingai: {
        taskId: 'img-task-123',
        billing: [
          {
            chargeType: 'unit',
            amount: '16',
            packageType: 'image',
          },
        ],
        images: [
          {
            url: TEST_IMAGE_URL_1,
            watermarkUrl: 'https://cdn.klingai.example/output/image-1-wm.png',
            taskId: 'img-task-123',
            billing: [
              {
                chargeType: 'unit',
                amount: '16',
                packageType: 'image',
              },
            ],
          },
        ],
      },
    });
  });

  it('also maps raw kling-4.0 model IDs to /image-generation/kling-4.0', async () => {
    const model = createModel({ modelId: 'kling-4.0' });

    await model.doGenerate({
      prompt: 'A red apple',
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      files: undefined,
      mask: undefined,
      providerOptions: {},
    });

    expect(server.calls[0].requestUrl).toBe(
      `${TEST_BASE_URL}/image-generation/kling-4.0`,
    );
  });

  it('sends reference images (URL and binary) and elements with custom IDs', async () => {
    const model = createModel();

    const result = await model.doGenerate({
      prompt: 'Combine @dog and @scene with @hero',
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      files: [
        { type: 'url', url: 'https://example.com/dog.png' },
        {
          type: 'file',
          data: new Uint8Array([1, 2, 3]),
          mediaType: 'image/png',
          providerOptions: { klingai: { id: 'scene' } },
        },
      ],
      mask: undefined,
      providerOptions: {
        klingai: {
          fileIds: ['dog'],
          elements: [{ elementId: 'elem-42', id: 'hero' }],
          aspectRatio: 'auto',
          resolution: '2k',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      contents: [
        { type: 'prompt', text: 'Combine @dog and @scene with @hero' },
        { type: 'refer_image', url: 'https://example.com/dog.png', id: 'dog' },
        { type: 'refer_image', url: 'AQID', id: 'scene' },
        { type: 'element', element_id: 'elem-42', id: 'hero' },
      ],
      settings: {
        n: 1,
        resolution: '2k',
        aspect_ratio: 'auto',
      },
    });

    expect(result.providerMetadata?.klingai).toMatchObject({
      inputReferenceCount: 3,
      images: [expect.objectContaining({ inputReferenceCount: 3 })],
    });
  });

  it('supports series mode with seriesAmount and warns when n > 1', async () => {
    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [
          {
            id: 'img-task-123',
            status: 'succeeded',
            outputs: [
              { type: 'image', url: TEST_IMAGE_URL_1, group_id: 'grp-1' },
              { type: 'image', url: TEST_IMAGE_URL_2, group_id: 'grp-1' },
            ],
          },
        ],
      },
    };

    const model = createModel();
    const result = await model.doGenerate({
      prompt: 'Two-frame storyboard',
      n: 2,
      size: undefined,
      aspectRatio: '7:3',
      seed: undefined,
      files: undefined,
      mask: undefined,
      providerOptions: {
        klingai: {
          resultType: 'series',
          seriesAmount: 'auto',
        },
      },
    });

    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      contents: [{ type: 'prompt', text: 'Two-frame storyboard' }],
      settings: {
        result_type: 'series',
        series_amount: 'auto',
        aspect_ratio: '21:9',
      },
    });
    expect(result.images).toStrictEqual([
      TEST_IMAGE_BYTES_1,
      TEST_IMAGE_BYTES_2,
    ]);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ type: 'unsupported', feature: 'n' }),
    );
    expect(result.providerMetadata?.klingai.images).toStrictEqual([
      { url: TEST_IMAGE_URL_1, groupId: 'grp-1', taskId: 'img-task-123' },
      { url: TEST_IMAGE_URL_2, groupId: 'grp-1' },
    ]);
  });

  it('polls while status is submitted or processing', async () => {
    let pollCount = 0;
    server.urls[`${TEST_BASE_URL}/tasks`].response = () => {
      pollCount++;
      if (pollCount === 1) {
        return {
          type: 'json-value',
          body: {
            code: 0,
            message: 'SUCCEED',
            data: [{ id: 'img-task-123', status: 'processing' }],
          },
        };
      }
      return { type: 'json-value', body: succeededTaskResponse };
    };

    const model = createModel();
    const result = await model.doGenerate({
      prompt: 'A quiet forest',
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      files: undefined,
      mask: undefined,
      providerOptions: {
        klingai: {
          pollIntervalMs: 1,
        },
      },
    });

    expect(pollCount).toBe(2);
    expect(result.images).toStrictEqual([TEST_IMAGE_BYTES_1]);
  });

  it('throws UnsupportedFunctionalityError when mask is provided', async () => {
    const model = createModel();

    await expect(
      model.doGenerate({
        prompt: 'Edit',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: { type: 'url', url: 'https://example.com/mask.png' },
        providerOptions: {},
      }),
    ).rejects.toBeInstanceOf(UnsupportedFunctionalityError);
  });

  it('emits warnings for unsupported size, seed, and aspectRatio', async () => {
    const model = createModel();

    const result = await model.doGenerate({
      prompt: 'A mountain',
      n: 1,
      size: '1024x1024',
      aspectRatio: '4:7',
      seed: 42,
      files: undefined,
      mask: undefined,
      providerOptions: {},
    });

    expect(result.warnings).toHaveLength(3);
    expect(
      result.warnings.map(w => w.type === 'unsupported' && w.feature),
    ).toStrictEqual(['size', 'seed', 'aspectRatio']);
    expect(await server.calls[0].requestBodyJson).toStrictEqual({
      contents: [{ type: 'prompt', text: 'A mountain' }],
      settings: { n: 1 },
    });
  });

  it('throws when the task status is failed', async () => {
    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [
          {
            id: 'img-task-123',
            status: 'failed',
            message: 'Content safety policy triggered',
          },
        ],
      },
    };

    const model = createModel();
    await expect(
      model.doGenerate({
        prompt: 'Blocked',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: {},
      }),
    ).rejects.toThrow('Content safety policy triggered');
  });

  it('rejects unsafe redirect targets when downloading output images', async () => {
    const fetch: FetchFunction = async url => {
      const urlStr = url.toString();
      if (urlStr.includes('/image-generation/kling-4.0')) {
        return new Response(JSON.stringify(createTaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.includes('/tasks')) {
        return new Response(JSON.stringify(succeededTaskResponse), {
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

    const model = createModel({ fetch });
    await expect(
      model.doGenerate({
        prompt: 'Test redirect guard',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: {},
      }),
    ).rejects.toBeInstanceOf(DownloadError);
  });

  it('throws locally when prompt is empty', async () => {
    const model = createModel();
    await expect(
      model.doGenerate({
        prompt: '   ',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: {},
      }),
    ).rejects.toThrow(/non-empty prompt/);
    expect(server.calls).toHaveLength(0);
  });

  it('tolerates brief missing-task lag, then fails after consecutive misses or on unexpected status', async () => {
    let pollCount = 0;
    const lagFetch: FetchFunction = async url => {
      const urlStr = url.toString();
      if (urlStr.includes('/image-generation/kling-4.0')) {
        return new Response(JSON.stringify(createTaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.includes('/tasks')) {
        pollCount++;
        const body =
          pollCount <= 2
            ? { code: 0, message: 'SUCCEED', data: [] }
            : succeededTaskResponse;
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(TEST_IMAGE_BYTES_1, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    };

    const lagModel = createModel({ fetch: lagFetch });
    const lagResult = await lagModel.doGenerate({
      prompt: 'A flower',
      n: 1,
      size: undefined,
      aspectRatio: undefined,
      seed: undefined,
      files: undefined,
      mask: undefined,
      providerOptions: { klingai: { pollIntervalMs: 1 } },
    });
    expect(pollCount).toBe(3);
    expect(lagResult.images).toHaveLength(1);

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [],
      },
    };

    const model = createModel();
    await expect(
      model.doGenerate({
        prompt: 'A flower',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: { klingai: { pollIntervalMs: 1 } },
      }),
    ).rejects.toMatchObject({
      name: 'KLINGAI_IMAGE_GENERATION_ERROR',
      message: expect.stringContaining('img-task-123'),
    });

    server.urls[`${TEST_BASE_URL}/tasks`].response = {
      type: 'json-value',
      body: {
        code: 0,
        message: 'SUCCEED',
        data: [{ id: 'img-task-123', status: 'cancelled' }],
      },
    };

    await expect(
      model.doGenerate({
        prompt: 'Cancelled',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: { klingai: { pollIntervalMs: 1 } },
      }),
    ).rejects.toMatchObject({
      name: 'KLINGAI_IMAGE_GENERATION_ERROR',
      message: expect.stringContaining('Unexpected status "cancelled"'),
    });
  });

  it('does not misreport a real task failure as a timeout when pollTimeoutMs elapses', async () => {
    const slowFailFetch: FetchFunction = async url => {
      const urlStr = url.toString();
      if (urlStr.includes('/image-generation/kling-4.0')) {
        return new Response(JSON.stringify(createTaskResponse), {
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
              id: 'img-task-123',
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
        prompt: 'Slow fail',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: { klingai: { pollIntervalMs: 1, pollTimeoutMs: 5 } },
      }),
    ).rejects.toMatchObject({
      name: 'KLINGAI_IMAGE_GENERATION_ERROR',
      message: expect.stringContaining('Provider rejected prompt'),
    });
  });

  it('works with abortSignal even when AbortSignal.any is unavailable', async () => {
    const originalAny = AbortSignal.any;
    Object.defineProperty(AbortSignal, 'any', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      const controller = new AbortController();
      const model = createModel();
      const result = await model.doGenerate({
        prompt: 'A quiet pond',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        abortSignal: controller.signal,
        providerOptions: {},
      });
      expect(result.images).toHaveLength(1);
    } finally {
      Object.defineProperty(AbortSignal, 'any', {
        value: originalAny,
        configurable: true,
        writable: true,
      });
    }
  });

  it('rejects downloaded images that exceed the size limit', async () => {
    const fetch: FetchFunction = async url => {
      const urlStr = url.toString();
      if (urlStr.includes('/image-generation/kling-4.0')) {
        return new Response(JSON.stringify(createTaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.includes('/tasks')) {
        return new Response(JSON.stringify(succeededTaskResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(new Uint8Array([1]), {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': String(101 * 1024 * 1024),
        },
      });
    };

    const model = createModel({ fetch });
    let caught: unknown;
    try {
      await model.doGenerate({
        prompt: 'Oversized image',
        n: 1,
        size: undefined,
        aspectRatio: undefined,
        seed: undefined,
        files: undefined,
        mask: undefined,
        providerOptions: {},
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as { cause?: unknown }).cause).toBeInstanceOf(DownloadError);
  });
});
