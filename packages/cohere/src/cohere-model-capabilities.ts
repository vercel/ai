import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  cohereModelCatalog,
  cohereProviderOptions,
  type CohereModelIds,
} from './cohere-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function cohereModelCapabilities(
  modelId: CohereModelIds[keyof CohereModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'cohere',
    modelId,
    catalog: cohereModelCatalog,
    providerOptions: cohereProviderOptions,
    endpoints: { language: 'chat' },
  });
}
