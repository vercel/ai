import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  metaModelCatalog,
  metaProviderOptions,
  type MetaModelIds,
} from './meta-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function metaModelCapabilities(
  modelId: MetaModelIds[keyof MetaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'meta',
    modelId,
    catalog: metaModelCatalog,
    providerOptions: metaProviderOptions,
    endpoints: { language: 'responses' },
  });
}
