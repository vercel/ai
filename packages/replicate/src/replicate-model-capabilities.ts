import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  replicateModelCatalog,
  replicateProviderOptions,
  type ReplicateModelIds,
} from './replicate-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function replicateModelCapabilities(
  modelId: ReplicateModelIds[keyof ReplicateModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'replicate',
    modelId,
    catalog: replicateModelCatalog,
    providerOptions: replicateProviderOptions,
  });
}
