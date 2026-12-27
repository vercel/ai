import { resolve } from '@ai-sdk/provider-utils';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { resolveKlingAIAuthToken } from './klingai-auth';
import { KlingAIImageModel } from './klingai-image-model';
import { createKlingAI } from './klingai-provider';
import { KlingAIVideoModel } from './klingai-video-model';

vi.mock('./klingai-image-model', () => ({
  KlingAIImageModel: vi.fn(),
}));

vi.mock('./klingai-video-model', () => ({
  KlingAIVideoModel: vi.fn(),
}));

vi.mock('./klingai-auth', () => ({
  resolveKlingAIAuthToken: vi.fn().mockResolvedValue('mock-token'),
}));

describe('createKlingAI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('video', () => {
    it('should construct a video model with default configuration', () => {
      const provider = createKlingAI();
      const modelId = 'kling-v2.6-motion-control';

      provider.video(modelId);

      expect(KlingAIVideoModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          provider: 'klingai.video',
          baseURL: 'https://api-singapore.klingai.com',
        }),
      );
    });

    it('should respect custom baseURL', () => {
      const customBaseURL = 'https://custom.klingai.example.com';
      const provider = createKlingAI({
        baseURL: customBaseURL,
      });
      const modelId = 'kling-v2.6-motion-control';

      provider.video(modelId);

      expect(KlingAIVideoModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          baseURL: customBaseURL,
        }),
      );
    });

    it('should pass custom fetch function', () => {
      const mockFetch = vi.fn();
      const provider = createKlingAI({
        fetch: mockFetch,
      });
      const modelId = 'kling-v2.6-motion-control';

      provider.video(modelId);

      expect(KlingAIVideoModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          fetch: mockFetch,
        }),
      );
    });

    it('should pass headers as async function', () => {
      const provider = createKlingAI({
        accessKey: 'test-ak',
        secretKey: 'test-sk',
      });
      const modelId = 'kling-v2.6-motion-control';

      provider.video(modelId);

      expect(KlingAIVideoModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          headers: expect.any(Function),
        }),
      );
    });
  });

  describe('authentication', () => {
    const getResolvedHeaders = async (
      settings: Parameters<typeof createKlingAI>[0],
    ) => {
      const provider = createKlingAI(settings);
      provider.video('kling-v2.6-motion-control');

      const { headers } = vi.mocked(KlingAIVideoModel).mock.calls[0][1];

      return resolve(headers ?? {});
    };

    it('should send the resolved token as a bearer token', async () => {
      const headers = await getResolvedHeaders({ apiKey: 'test-api-key' });

      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenCalledWith({
        apiKey: 'test-api-key',
        accessKey: undefined,
        secretKey: undefined,
      });
      expect(headers.authorization).toBe('Bearer mock-token');
    });

    it('should forward legacy credentials to the token resolver', async () => {
      await getResolvedHeaders({ accessKey: 'test-ak', secretKey: 'test-sk' });

      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenCalledWith({
        apiKey: undefined,
        accessKey: 'test-ak',
        secretKey: 'test-sk',
      });
    });

    it('should merge custom headers', async () => {
      const headers = await getResolvedHeaders({
        apiKey: 'test-api-key',
        headers: { 'Custom-Header': 'custom-value' },
      });

      expect(headers['custom-header']).toBe('custom-value');
      expect(headers.authorization).toBe('Bearer mock-token');
    });
  });

  describe('image', () => {
    it('should construct an image model with default configuration', () => {
      const provider = createKlingAI();
      const modelId = 'kling-image-4.0';

      provider.image(modelId);

      expect(KlingAIImageModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          provider: 'klingai.image',
          baseURL: 'https://api-singapore.klingai.com',
        }),
      );
    });

    it('should expose imageModel as an alias for image', () => {
      const provider = createKlingAI();
      const modelId = 'kling-image-4.0';

      provider.imageModel(modelId);

      expect(KlingAIImageModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          provider: 'klingai.image',
        }),
      );
    });
  });

  describe('videoModel', () => {
    it('should be an alias for video', () => {
      const provider = createKlingAI();
      const modelId = 'kling-v2.6-motion-control';

      provider.videoModel(modelId);

      expect(KlingAIVideoModel).toHaveBeenCalledWith(
        modelId,
        expect.objectContaining({
          provider: 'klingai.video',
        }),
      );
    });

    it('should require API key authentication for Kling 4.0 video and image models', async () => {
      const provider = createKlingAI({
        accessKey: 'legacy-ak',
        secretKey: 'legacy-sk',
      });

      provider.video('kling-4.0');
      const v4VideoConfig = vi.mocked(KlingAIVideoModel).mock.calls.at(-1)?.[1];
      await resolve(v4VideoConfig?.headers);
      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenLastCalledWith({
        apiKey: undefined,
        accessKey: 'legacy-ak',
        secretKey: 'legacy-sk',
        apiKeyOnly: true,
      });

      provider.video('kling-4.5-preview');
      const v45PreviewConfig = vi
        .mocked(KlingAIVideoModel)
        .mock.calls.at(-1)?.[1];
      await resolve(v45PreviewConfig?.headers);
      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenLastCalledWith({
        apiKey: undefined,
        accessKey: 'legacy-ak',
        secretKey: 'legacy-sk',
        apiKeyOnly: true,
      });

      provider.image('kling-image-4.0');
      const imageConfig = vi.mocked(KlingAIImageModel).mock.calls.at(-1)?.[1];
      await resolve(imageConfig?.headers);
      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenLastCalledWith({
        apiKey: undefined,
        accessKey: 'legacy-ak',
        secretKey: 'legacy-sk',
        apiKeyOnly: true,
      });

      provider.video('kling-v3.0-t2v');
      const legacyVideoConfig = vi
        .mocked(KlingAIVideoModel)
        .mock.calls.at(-1)?.[1];
      await resolve(legacyVideoConfig?.headers);
      expect(vi.mocked(resolveKlingAIAuthToken)).toHaveBeenLastCalledWith({
        apiKey: undefined,
        accessKey: 'legacy-ak',
        secretKey: 'legacy-sk',
      });
    });
  });

  describe('unsupported model types', () => {
    it('should throw NoSuchModelError for languageModel', () => {
      const provider = createKlingAI();

      expect(() => provider.languageModel('some-model')).toThrow();
    });

    it('should throw NoSuchModelError for embeddingModel', () => {
      const provider = createKlingAI();

      expect(() => provider.embeddingModel('some-model')).toThrow();
    });
  });

  describe('specificationVersion', () => {
    it('should have specificationVersion v4', () => {
      const provider = createKlingAI();

      expect(provider.specificationVersion).toBe('v4');
    });
  });
});
