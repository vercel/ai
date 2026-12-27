import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  zaiModelCatalog,
  zaiProviderOptions,
  type ZaiModelIds,
} from './zai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function zaiModelCapabilities(
  modelId: ZaiModelIds[keyof ZaiModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'zai',
    modelId,
    catalog: zaiModelCatalog,
    providerOptions: zaiProviderOptions,
    endpoints: { language: 'chat' },
  });
}
