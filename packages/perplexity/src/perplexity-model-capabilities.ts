import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  perplexityModelCatalog,
  perplexityProviderOptions,
  type PerplexityModelIds,
} from './perplexity-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function perplexityModelCapabilities(
  modelId: PerplexityModelIds[keyof PerplexityModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'perplexity',
    modelId,
    catalog: perplexityModelCatalog,
    providerOptions: perplexityProviderOptions,
    endpoints: { language: 'agent' },
  });
}
