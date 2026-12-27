import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  heyGenModelCatalog,
  heyGenProviderOptions,
  type HeyGenModelIds,
} from './heygen-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function heygenModelCapabilities(
  modelId: HeyGenModelIds[keyof HeyGenModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'heygen',
    modelId,
    catalog: heyGenModelCatalog,
    providerOptions: heyGenProviderOptions,
  });
}
