import { NoSuchModelError } from '@ai-sdk/provider';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MetaImageModel } from './meta-image-model';
import { metaModelCapabilities } from './meta-model-capabilities';
import { createMeta, meta } from './meta-provider';
import { MetaResponsesLanguageModel } from './meta-responses-language-model';
import { MetaVideoModel } from './meta-video-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const RESPONSES_URL = 'https://api.meta.ai/v1/responses';
const PROXY_RESPONSES_URL = 'https://proxy.example.com/meta/v1/responses';

const server = createTestServer({
  [RESPONSES_URL]: {},
  [PROXY_RESPONSES_URL]: {},
});

const responseBody = {
  id: 'resp_abc123',
  created_at: 1714502400,
  model: 'muse-spark-1.3',
  output: [
    {
      id: 'msg_abc123',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Hello', annotations: [] }],
    },
  ],
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
};

async function generate(
  provider = createMeta({ apiKey: 'test-api-key' }),
  url: typeof RESPONSES_URL | typeof PROXY_RESPONSES_URL = RESPONSES_URL,
) {
  server.urls[url].response = { type: 'json-value', body: responseBody };

  await provider('muse-spark-1.3').doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
  });

  return server.calls[0];
}

describe('createMeta', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates Responses API language models', () => {
    const provider = createMeta({ apiKey: 'test-api-key' });

    for (const model of [
      provider('muse-spark-1.3'),
      provider.languageModel('muse-spark-1.3'),
      provider.responses('muse-spark-1.3'),
    ]) {
      expect(model).toBeInstanceOf(MetaResponsesLanguageModel);
      expect(model.provider).toBe('meta.responses');
      expect(model.modelId).toBe('muse-spark-1.3');
      expect(model.specificationVersion).toBe('v4');
    }
  });

  it('creates image models', () => {
    const provider = createMeta({ apiKey: 'test-api-key' });

    for (const model of [
      provider.image('muse-image-1.0'),
      provider.imageModel('muse-image-1.0'),
    ]) {
      expect(model).toBeInstanceOf(MetaImageModel);
      expect(model.provider).toBe('meta.image');
      expect(model.modelId).toBe('muse-image-1.0');
    }
  });

  it('creates video models', () => {
    const provider = createMeta({ apiKey: 'test-api-key' });

    for (const model of [
      provider.video('muse-video-2.0'),
      provider.videoModel('muse-video-2.0'),
    ]) {
      expect(model).toBeInstanceOf(MetaVideoModel);
      expect(model.provider).toBe('meta.video');
      expect(model.modelId).toBe('muse-video-2.0');
      expect(model.specificationVersion).toBe('v4');
    }
  });

  it('throws for embedding models', () => {
    expect(() => createMeta().embeddingModel('embedding-model')).toThrow(
      NoSuchModelError,
    );
  });

  it('exposes the provider specification version and tools', () => {
    expect(meta.specificationVersion).toBe('v4');
    expect(
      meta.tools.webSearch({
        searchContextSize: 'low',
        onInputStart() {},
      }),
    ).toMatchObject({
      type: 'provider',
      id: 'meta.web_search',
      args: { searchContextSize: 'low' },
      onInputStart: expect.any(Function),
    });
  });

  it('sends the API key and the user agent', async () => {
    const call = await generate();

    expect(call.requestUrl).toBe(RESPONSES_URL);
    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer test-api-key',
    });
    expect(call.requestUserAgent).toContain('ai-sdk-meta/0.0.0-test');
  });

  it('loads the API key from META_API_KEY', async () => {
    vi.stubEnv('META_API_KEY', 'env-api-key');

    const call = await generate(createMeta());

    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer env-api-key',
    });
  });

  it('resolves the API key before each request', async () => {
    const apiKey = vi.fn(async () => 'resolved-api-key');

    const provider = createMeta({ apiKey });

    const call = await generate(provider);
    await generate(provider);

    expect(apiKey).toHaveBeenCalledTimes(2);
    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer resolved-api-key',
    });
  });

  it('uses the custom base URL and headers', async () => {
    const call = await generate(
      createMeta({
        apiKey: 'test-api-key',
        baseURL: 'https://proxy.example.com/meta/v1/',
        headers: { 'x-custom-header': 'custom' },
      }),
      PROXY_RESPONSES_URL,
    );

    expect(call.requestUrl).toBe(PROXY_RESPONSES_URL);
    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer test-api-key',
      'x-custom-header': 'custom',
    });
  });

  it('uses the custom fetch function', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify(responseBody), {
          headers: { 'content-type': 'application/json' },
        }),
    );

    await createMeta({ apiKey: 'test-api-key', fetch })(
      'muse-spark-1.3',
    ).doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(RESPONSES_URL);
  });
});

describe('metaModelCapabilities', () => {
  it('returns the capabilities of a language model', () => {
    expect(
      metaModelCapabilities('muse-spark-1.2')?.endpoints.responses,
    ).toMatchObject({
      operation: 'language',
      capabilities: {
        reasoning: {
          support: true,
          efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      },
      providerOptions: {
        reasoningEffort: { support: true },
      },
    });
  });

  it('returns the capabilities of an image model', () => {
    expect(
      metaModelCapabilities('muse-image-1.0')?.endpoints.image,
    ).toMatchObject({
      operation: 'image',
      capabilities: { fileInput: true, maskInput: false, maxImagesPerCall: 10 },
    });
  });

  it('returns the capabilities of a realtime model', () => {
    expect(
      metaModelCapabilities('muse-realtime-voice-1.0')?.endpoints.realtime,
    ).toMatchObject({
      operation: 'realtime',
      capabilities: {
        conversation: 'turn-based',
        transports: ['websocket'],
        connections: ['server-websocket'],
      },
      providerOptions: { delegation: { support: true } },
    });
  });

  it('returns the capabilities of a video model', () => {
    expect(
      metaModelCapabilities('muse-video-2.0')?.endpoints.video,
    ).toMatchObject({
      operation: 'video',
      capabilities: {
        inputs: {
          text: true,
          image: true,
          firstFrame: {
            condition:
              'Sent as an ordinary reference image; steer its role in the prompt.',
          },
          lastFrame: false,
          referenceImage: true,
          referenceVideo: true,
        },
        generateAudio: {
          condition: 'Audio is always generated; disabling it is unsupported.',
        },
        aspectRatio: true,
        resolution: true,
        duration: true,
        fps: { condition: 'Fixed at 24 fps.' },
        seed: false,
        maxVideosPerCall: 1,
      },
      providerOptions: {
        referenceImages: { support: true },
        referenceVideos: { support: true },
        referenceAudios: { support: true },
        previousVideo: { support: true },
        safetyIdentifier: { support: true },
      },
    });
  });

  it('returns undefined for unlisted models', () => {
    expect(metaModelCapabilities('unknown-model')).toBeUndefined();
  });
});
