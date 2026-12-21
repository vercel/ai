import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  klingAIModelCatalog,
  klingAIProviderOptions,
  type KlingAIModelIds,
} from './klingai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function klingaiModelCapabilities(
  modelId: KlingAIModelIds[keyof KlingAIModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'klingai',
    modelId,
    catalog: klingAIModelCatalog,
    providerOptions: klingAIProviderOptions,
  });
}
