import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  inworldModelCatalog,
  inworldProviderOptions,
  type InworldModelIds,
} from './inworld-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function inworldModelCapabilities(
  modelId: InworldModelIds[keyof InworldModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'inworld',
    modelId,
    catalog: inworldModelCatalog,
    providerOptions: inworldProviderOptions,
  });
}
