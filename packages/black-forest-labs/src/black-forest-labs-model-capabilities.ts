import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  blackForestLabsModelCatalog,
  blackForestLabsProviderOptions,
  type BlackForestLabsModelIds,
} from './black-forest-labs-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function blackForestLabsModelCapabilities(
  modelId:
    | BlackForestLabsModelIds[keyof BlackForestLabsModelIds]
    | (string & {}),
) {
  return getModelCapabilities({
    provider: 'black-forest-labs',
    modelId,
    catalog: blackForestLabsModelCatalog,
    providerOptions: blackForestLabsProviderOptions,
  });
}
