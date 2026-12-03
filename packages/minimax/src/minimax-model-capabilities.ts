import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  minimaxModelCatalog,
  miniMaxProviderOptions,
  type MiniMaxModelIds,
} from './minimax-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function minimaxModelCapabilities(
  modelId: MiniMaxModelIds[keyof MiniMaxModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'minimax',
    modelId,
    catalog: minimaxModelCatalog,
    providerOptions: miniMaxProviderOptions,
    endpoints: { language: 'chat' },
  });
}
