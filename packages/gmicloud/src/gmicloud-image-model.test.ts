import type { ImageModelV4CallOptions } from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gmicloudImageModelId } from './gmicloud-image-model';
import { createGmicloud } from './gmicloud-provider';

const queue =
  'https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey/requests';
const imageURL =
  'https://storage.googleapis.com/gmi-generated-assets/image.png';
const image = new Uint8Array([137, 80, 78, 71]);
const requestId = 'request-123';
const outcome = { media_urls: [{ url: imageURL }] };
const args: ImageModelV4CallOptions = {
  prompt: 'A brushed steel trail bottle',
  n: 1,
  aspectRatio: '4:3',
  size: undefined,
  seed: undefined,
  files: undefined,
  mask: undefined,
  providerOptions: {},
};

function status(status: string, outcome?: unknown) {
  return Response.json({ request_id: requestId, status, outcome });
}

function createModel(fetch: typeof globalThis.fetch) {
  return createGmicloud({ apiKey: 'mock-token', fetch }).imageModel(
    gmicloudImageModelId,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GmicloudImageModel', () => {
  it('polls until the queued job returns an image and downloads bytes without credentials', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(status('queued'))
      .mockResolvedValueOnce(status('processing'))
      .mockResolvedValueOnce(status('success', outcome))
      .mockResolvedValueOnce(new Response(image));
    const model = createModel(fetch);
    const pending = model.doGenerate({
      ...args,
      headers: { 'x-organization-id': 'mock-org' },
    });
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(model.maxImagesPerCall).toBe(1);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      queue,
      `${queue}/${requestId}`,
      `${queue}/${requestId}`,
      imageURL,
    ]);
    const init = fetch.mock.calls[0][1];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(
      JSON.stringify({
        model: gmicloudImageModelId,
        payload: { prompt: args.prompt, aspect_ratio: '4:3' },
      }),
    );
    for (const call of fetch.mock.calls.slice(0, 3)) {
      const headers = new Headers(call[1]?.headers);
      expect(headers.get('authorization')).toBe('Bearer mock-token');
      expect(headers.get('x-organization-id')).toBe('mock-org');
    }
    const downloadHeaders = new Headers(fetch.mock.calls[3][1]?.headers);
    expect(downloadHeaders.has('authorization')).toBe(false);
    expect(downloadHeaders.has('x-organization-id')).toBe(false);
    expect(result.images).toEqual([image]);
    expect(result.response.modelId).toBe(gmicloudImageModelId);
    expect(result.providerMetadata).toEqual({
      gmicloud: { images: [{ requestId }] },
    });
  });

  it('fetches the request detail when a successful submission has no outcome yet', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(status('success'))
      .mockResolvedValueOnce(status('success', outcome))
      .mockResolvedValueOnce(new Response(image));
    const pending = createGmicloud({
      apiKey: 'mock-token',
      imageBaseURL: 'https://example.com/gmi/',
      fetch,
    })
      .imageModel(gmicloudImageModelId)
      .doGenerate(args);
    await vi.runAllTimersAsync();
    expect((await pending).images).toEqual([image]);
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://example.com/gmi/requests',
      `https://example.com/gmi/requests/${requestId}`,
      imageURL,
    ]);
  });

  it('downloads immediately when submission includes an outcome and warns on unsupported size and seed', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(status('success', outcome))
      .mockResolvedValueOnce(new Response(image));
    const result = await createModel(fetch).doGenerate({
      ...args,
      aspectRatio: undefined,
      size: '1024x768',
      seed: 22,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.warnings).toEqual([
      { type: 'unsupported', feature: 'size' },
      { type: 'unsupported', feature: 'seed' },
    ]);
  });

  it.each(['failed', 'cancelled'])(
    'reports a %s job and stops',
    async state => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(status(state));
      await expect(createModel(fetch).doGenerate(args)).rejects.toMatchObject({
        message: `GMI Cloud image generation ${state}.`,
        isRetryable: false,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it('marks polling errors non-retryable after submission to prevent a second job', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(status('queued'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const assertion = expect(
      createModel(fetch).doGenerate(args),
    ).rejects.toMatchObject({
      statusCode: 503,
      isRetryable: false,
    });
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry a successful submission whose response body is interrupted', async () => {
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(
            new TypeError('terminated', {
              cause: Object.assign(new Error('connection reset'), {
                code: 'ECONNRESET',
              }),
            }),
          );
        },
      }),
      { status: 200 },
    );
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response);
    await expect(createModel(fetch).doGenerate(args)).rejects.toMatchObject({
      statusCode: 200,
      isRetryable: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('preserves SDK retry behavior for a rejected rate-limited submission', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(createModel(fetch).doGenerate(args)).rejects.toMatchObject({
      statusCode: 429,
      isRetryable: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('stops before polling when the caller aborts after submission', async () => {
    const controller = new AbortController();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => {
        controller.abort();
        return status('queued');
      });
    await expect(
      createModel(fetch).doGenerate({
        ...args,
        abortSignal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-web artifact URL without fetching it', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      status('success', {
        media_urls: [{ url: 'file:///invalid-image.png' }],
      }),
    );
    await expect(createModel(fetch).doGenerate(args)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
