import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  cartesiaModelCatalog,
  cartesiaProviderOptions,
  type CartesiaModelIds,
} from './cartesia-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function cartesiaModelCapabilities(
  modelId: CartesiaModelIds[keyof CartesiaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'cartesia',
    modelId,
    catalog: cartesiaModelCatalog,
    providerOptions: cartesiaProviderOptions,
  });
}
