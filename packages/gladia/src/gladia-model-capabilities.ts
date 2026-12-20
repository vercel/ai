import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  gladiaModelCatalog,
  gladiaProviderOptions,
  type GladiaModelIds,
} from './gladia-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function gladiaModelCapabilities(
  modelId: GladiaModelIds[keyof GladiaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'gladia',
    modelId,
    catalog: gladiaModelCatalog,
    providerOptions: gladiaProviderOptions,
  });
}
