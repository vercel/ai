import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  prodiaModelCatalog,
  prodiaProviderOptions,
  type ProdiaModelIds,
} from './prodia-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function prodiaModelCapabilities(
  modelId: ProdiaModelIds[keyof ProdiaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'prodia',
    modelId,
    catalog: prodiaModelCatalog,
    providerOptions: prodiaProviderOptions,
    endpoints: { language: 'language' },
  });
}
