import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  moonshotaiModelCatalog,
  moonshotAIProviderOptions,
  type MoonshotAIModelIds,
} from './moonshotai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function moonshotaiModelCapabilities(
  modelId: MoonshotAIModelIds[keyof MoonshotAIModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'moonshotai',
    modelId,
    catalog: moonshotaiModelCatalog,
    providerOptions: moonshotAIProviderOptions,
    endpoints: { language: 'chat' },
  });
}
