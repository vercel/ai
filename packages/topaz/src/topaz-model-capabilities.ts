import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  topazModelCatalog,
  topazProviderOptions,
  type TopazModelIds,
} from './topaz-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function topazModelCapabilities(
  modelId: TopazModelIds[keyof TopazModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'topaz',
    modelId,
    catalog: topazModelCatalog,
    providerOptions: topazProviderOptions,
  });
}
