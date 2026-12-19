import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  humeModelCatalog,
  humeProviderOptions,
  type HumeModelIds,
} from './hume-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function humeModelCapabilities(
  modelId: HumeModelIds[keyof HumeModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'hume',
    modelId,
    catalog: humeModelCatalog,
    providerOptions: humeProviderOptions,
  });
}
