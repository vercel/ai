import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  deepInfraModelCatalog,
  deepInfraProviderOptions,
  type DeepInfraModelIds,
} from './deepinfra-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function deepInfraModelCapabilities(
  modelId: DeepInfraModelIds[keyof DeepInfraModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'deepinfra',
    modelId,
    catalog: deepInfraModelCatalog,
    providerOptions: deepInfraProviderOptions,
    endpoints: { language: 'chat' },
  });
}
