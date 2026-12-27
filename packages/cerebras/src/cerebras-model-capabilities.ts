import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  cerebrasModelCatalog,
  cerebrasProviderOptions,
  type CerebrasModelIds,
} from './cerebras-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function cerebrasModelCapabilities(
  modelId: CerebrasModelIds[keyof CerebrasModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'cerebras',
    modelId,
    catalog: cerebrasModelCatalog,
    providerOptions: cerebrasProviderOptions,
    endpoints: { language: 'chat' },
  });
}
