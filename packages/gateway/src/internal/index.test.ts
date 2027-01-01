import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GatewayProvider } from '../gateway-provider';
import type * as Fallbacks from './index';

const modelFallbacks = [
  ['getGatewayLanguageFallback', 'languageModel'],
  ['getGatewayEmbeddingFallback', 'embeddingModel'],
  ['getGatewayImageFallback', 'imageModel'],
  ['getGatewayVideoFallback', 'videoModel'],
  ['getGatewayRerankingFallback', 'rerankingModel'],
  ['getGatewayDecisionFallback', 'decisionModel'],
  ['getGatewayDecisionFallback', 'evaluationModel'],
  ['getGatewayExtractionFallback', 'extractionModel'],
  ['getGatewaySpeechFallback', 'speechModel'],
  ['getGatewayTranscriptionFallback', 'transcriptionModel'],
] as const;

type ModelLike = {
  specificationVersion: string;
  provider: string;
  modelId?: string;
  config: Record<string, unknown>;
};

async function describeModel(model: unknown) {
  const { constructor, specificationVersion, provider, modelId, config } =
    model as ModelLike;
  const resolvedConfig: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    resolvedConfig[key] = typeof value === 'function' ? await value() : value;
  }
  return {
    type: constructor.name,
    specificationVersion,
    provider,
    modelId,
    configKeys: Object.keys(config).sort(),
    config: resolvedConfig,
  };
}

function createModel(
  provider: GatewayProvider,
  method: (typeof modelFallbacks)[number][1],
) {
  const create = provider[method] as (modelId: string) => unknown;
  return create.call(provider, 'test/model');
}

describe('default gateway fallbacks', () => {
  let fallbacks: typeof Fallbacks;

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    fallbacks = await import('./index');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('when the gateway singleton has not been evaluated', () => {
    it.each(modelFallbacks)(
      '%s creates the same %s as the singleton',
      async (fallback, method) => {
        const provider = fallbacks[fallback]();
        const actual = await describeModel(createModel(provider, method));

        const { gateway } = await import('../gateway-provider');
        expect(provider).not.toBe(gateway);
        expect(provider.specificationVersion).toBe('v4');
        expect(actual).toStrictEqual(
          await describeModel(createModel(gateway, method)),
        );
        expect(actual.config.headers).toMatchObject({
          authorization: 'Bearer test-key',
        });
      },
    );

    it('creates the same batch API as the singleton', async () => {
      const provider = fallbacks.getGatewayBatchFallback();
      const actual = await describeModel(provider.experimental_batch());

      const { gateway } = await import('../gateway-provider');
      expect(provider).not.toBe(gateway);
      expect(actual).toStrictEqual(
        await describeModel(gateway.experimental_batch()),
      );
    });

    it('has no speech translation factory, like the singleton', async () => {
      const provider = fallbacks.getGatewaySpeechTranslationFallback();
      const { gateway } = await import('../gateway-provider');

      expect('speechTranslationModel' in provider).toBe(false);
      expect('speechTranslationModel' in gateway).toBe(false);
    });
  });

  it('returns the gateway singleton once it has been evaluated', async () => {
    const { gateway } = await import('../gateway-provider');

    for (const getFallback of Object.values(fallbacks)) {
      expect(getFallback()).toBe(gateway);
    }
  });
});
