import { NoSuchModelError } from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMeta, meta } from './meta-provider';
import { MetaVideoModel } from './meta-video-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

describe('createMeta (v6)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates video models via video() and videoModel()', () => {
    const provider = createMeta({ apiKey: 'test-api-key' });

    for (const model of [
      provider.video('muse-video-2.0'),
      provider.videoModel('muse-video-2.0'),
    ]) {
      expect(model).toBeInstanceOf(MetaVideoModel);
      expect(model.provider).toBe('meta.video');
      expect(model.modelId).toBe('muse-video-2.0');
      expect(model.specificationVersion).toBe('v3');
    }
  });

  it('exposes specificationVersion v3 and throws NoSuchModelError for non-video models', () => {
    expect(meta.specificationVersion).toBe('v3');
    expect(() => createMeta().languageModel('muse-spark-1.3')).toThrow(
      NoSuchModelError,
    );
    expect(() => createMeta().imageModel('muse-image-1.0')).toThrow(
      NoSuchModelError,
    );
    expect(() => createMeta().embeddingModel('embedding-model')).toThrow(
      NoSuchModelError,
    );
  });

  it('loads the API key from META_API_KEY and sends custom headers and baseURL', async () => {
    vi.stubEnv('META_API_KEY', 'env-api-key');

    const calls: Array<{ url: string; headers: Headers }> = [];
    const customFetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.endsWith('/videos')) {
        return new Response(
          JSON.stringify({
            id: 'video_env_1',
            status: 'queued',
            size: '1280x720',
            seconds: '4',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/content')) {
        return new Response(new Uint8Array([0, 0, 0, 24]), {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }
      return new Response(
        JSON.stringify({
          id: 'video_env_1',
          status: 'completed',
          size: '1280x720',
          seconds: '4',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const provider = createMeta({
      baseURL: 'https://proxy.example.com/meta/v1/',
      headers: { 'x-custom-header': 'custom' },
      fetch: customFetch,
    });

    await provider.video('muse-video-2.0').doGenerate({
      prompt: 'A quiet lake.',
      n: 1,
      aspectRatio: undefined,
      resolution: undefined,
      duration: 4,
      fps: undefined,
      seed: undefined,
      image: undefined,
      frameImages: undefined,
      inputReferences: undefined,
      generateAudio: undefined,
      providerOptions: { meta: { pollIntervalMs: 1, pollTimeoutMs: 5_000 } },
    });

    expect(calls[0].url).toBe('https://proxy.example.com/meta/v1/videos');
    expect(calls[0].headers.get('authorization')).toBe('Bearer env-api-key');
    expect(calls[0].headers.get('x-custom-header')).toBe('custom');
    expect(calls[0].headers.get('user-agent')).toContain(
      'ai-sdk-meta/0.0.0-test',
    );
  });
});
