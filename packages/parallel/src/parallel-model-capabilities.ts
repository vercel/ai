import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  parallelModelCatalog,
  parallelProviderOptions,
  type ParallelModelIds,
} from './parallel-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function parallelModelCapabilities(
  modelId: ParallelModelIds[keyof ParallelModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'parallel',
    modelId,
    catalog: parallelModelCatalog,
    providerOptions: parallelProviderOptions,
  });
}
