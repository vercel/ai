import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  revaiModelCatalog,
  revaiProviderOptions,
  type RevaiModelIds,
} from './revai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function revaiModelCapabilities(
  modelId: RevaiModelIds[keyof RevaiModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'revai',
    modelId,
    catalog: revaiModelCatalog,
    providerOptions: revaiProviderOptions,
  });
}
