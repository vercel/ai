import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  voyageModelCatalog,
  voyageProviderOptions,
  type VoyageModelIds,
} from './voyage-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function voyageModelCapabilities(
  modelId: VoyageModelIds[keyof VoyageModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'voyage',
    modelId,
    catalog: voyageModelCatalog,
    providerOptions: voyageProviderOptions,
  });
}
